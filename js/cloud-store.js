// cloud-store.js — クラウドモードのバックエンド（Supabase）
// local-store.js と同じメソッドを実装。アクセス制御は DB の RLS に委ねる。
import { DEFAULT_SETTINGS } from './config.js';
import { getPeriodRange, toDateKey } from './period.js';

const rangeOf = (periodKey) => {
  const { start, end } = getPeriodRange(periodKey);
  return { from: toDateKey(start), to: toDateKey(end) };
};
const must = (error, msg) => { if (error) throw new Error(msg ? `${msg}: ${error.message}` : error.message); };
const nowISO = () => new Date().toISOString();
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function createCloudBackend(supabase) {
  const listeners = new Set();

  async function uidNow() {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || null;
  }

  return {
    mode: 'cloud',

    // ── 認証 ──
    async signUp({ email, password, name }) {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
      must(error);
      return { user: data.user };
    },
    async signIn({ email, password }) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      must(error, 'ログイン失敗');
      return { user: data.user };
    },
    async signOut() { await supabase.auth.signOut(); },
    async getCurrentUser() {
      const { data } = await supabase.auth.getUser();
      return data?.user ? { id: data.user.id, email: data.user.email } : null;
    },
    async getProfile(userId) {
      const id = userId || (await uidNow());
      if (!id) return null;
      const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
      must(error);
      return data;
    },
    async updateProfile(userId, patch) {
      const { data, error } = await supabase.from('profiles').update(patch).eq('id', userId).select().single();
      must(error, '更新失敗');
      return data;
    },
    onAuthChange(cb) {
      const { data } = supabase.auth.onAuthStateChange(() => cb());
      const sub = data?.subscription;
      listeners.add(cb);
      return () => { sub?.unsubscribe?.(); listeners.delete(cb); };
    },

    // ── 設定（settings は id=1 の 1 行に jsonb で保存）──
    async getSettings() {
      const { data, error } = await supabase.from('settings').select('data').eq('id', 1).maybeSingle();
      must(error);
      return { ...DEFAULT_SETTINGS, ...(data?.data || {}) };
    },
    async saveSettings(patch) {
      const cur = await this.getSettings();
      const next = { ...cur, ...patch };
      const { error } = await supabase.from('settings').upsert({ id: 1, data: next, updated_at: nowISO() });
      must(error, '設定の保存失敗');
      return next;
    },

    // ── 日次レコード ──
    async fetchRecords(userId, periodKey) {
      const { from, to } = rangeOf(periodKey);
      const { data, error } = await supabase.from('attendance_records').select('*')
        .eq('user_id', userId).gte('work_date', from).lte('work_date', to).order('work_date');
      must(error);
      return data || [];
    },
    async upsertRecord(record) {
      const me = await uidNow();
      // 修正履歴のため変更前を取得
      const { data: prev } = await supabase.from('attendance_records').select('*')
        .eq('user_id', record.user_id).eq('work_date', record.work_date).maybeSingle();
      const payload = {
        user_id: record.user_id, work_date: record.work_date,
        category: record.category ?? prev?.category ?? 'work',
        clock_in: record.clock_in ?? prev?.clock_in ?? '',
        clock_out: record.clock_out ?? prev?.clock_out ?? '',
        break_minutes: record.break_minutes ?? prev?.break_minutes ?? 0,
        note: record.note ?? prev?.note ?? '',
        updated_by: me, updated_at: nowISO(),
      };
      const { data, error } = await supabase.from('attendance_records')
        .upsert(payload, { onConflict: 'user_id,work_date' }).select().single();
      if (error) {
        if (/row-level security|policy/i.test(error.message)) throw new Error('承認済みなどの理由で編集できません');
        throw new Error(error.message);
      }
      await this._writeAudit(prev, data, me);
      return data;
    },
    async punch(userId, dateKey, type) {
      const { data: prev } = await supabase.from('attendance_records').select('*')
        .eq('user_id', userId).eq('work_date', dateKey).maybeSingle();
      const base = prev || { user_id: userId, work_date: dateKey, category: 'work', clock_in: '', clock_out: '', break_minutes: (await this.getSettings()).breakMinutes, note: '' };
      const patch = type === 'in' ? { clock_in: nowHHMM() } : { clock_out: nowHHMM() };
      return this.upsertRecord({ ...base, ...patch });
    },

    // ── 月度ステータス ──
    async fetchPeriodStatus(userId, periodKey) {
      const { data, error } = await supabase.from('period_status').select('*')
        .eq('user_id', userId).eq('period', periodKey).maybeSingle();
      must(error);
      return data || { user_id: userId, period: periodKey, status: 'draft', approved_by: null, approved_at: null };
    },
    async setPeriodStatus(userId, periodKey, status) {
      const me = await uidNow();
      const payload = {
        user_id: userId, period: periodKey, status,
        approved_by: status === 'approved' ? me : null,
        approved_at: status === 'approved' ? nowISO() : null,
        updated_at: nowISO(),
      };
      const { data, error } = await supabase.from('period_status')
        .upsert(payload, { onConflict: 'user_id,period' }).select().single();
      must(error, 'ステータス更新失敗');
      return data;
    },

    // ── 総務（管理者）──
    async fetchEmployees() {
      const { data, error } = await supabase.from('profiles').select('*').eq('active', true).order('name');
      must(error);
      return data || [];
    },
    async fetchAllRecords(periodKey) {
      const { from, to } = rangeOf(periodKey);
      const { data, error } = await supabase.from('attendance_records').select('*')
        .gte('work_date', from).lte('work_date', to);
      must(error);
      return data || [];
    },
    async fetchAuditLogs({ userId = null, periodKey = null } = {}) {
      let q = supabase.from('audit_logs').select('*').order('changed_at', { ascending: false }).limit(500);
      if (userId) q = q.eq('target_user_id', userId);
      if (periodKey) { const { from, to } = rangeOf(periodKey); q = q.gte('work_date', from).lte('work_date', to); }
      const { data, error } = await q;
      must(error);
      return data || [];
    },

    // ── 内部: 修正履歴 ──
    async _writeAudit(prev, next, changedBy) {
      const fields = ['category', 'clock_in', 'clock_out', 'break_minutes', 'note'];
      const rows = [];
      for (const f of fields) {
        const o = prev ? (prev[f] ?? '') : '';
        const n = next[f] ?? '';
        if (String(o) !== String(n)) {
          rows.push({ target_user_id: next.user_id, changed_by: changedBy, work_date: next.work_date, field: f, old_value: String(o), new_value: String(n), changed_at: nowISO() });
        }
      }
      if (rows.length) await supabase.from('audit_logs').insert(rows);
    },
  };
}
