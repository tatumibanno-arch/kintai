// local-store.js — ローカルモードのバックエンド（localStorage 保存）
// Supabase 未設定時に自動で使われる。アカウント不要・この端末内に保存。
// cloud-store.js と同じメソッドシグネチャを実装する。
import { DEFAULT_SETTINGS } from './config.js';
import { getPeriodKey, toDateKey } from './period.js';

// localStorage が無い環境（Node テスト等）ではメモリで代替
const _mem = {};
const storage = (typeof localStorage !== 'undefined') ? localStorage : {
  getItem: (k) => (k in _mem ? _mem[k] : null),
  setItem: (k, v) => { _mem[k] = String(v); },
  removeItem: (k) => { delete _mem[k]; },
};

const K = {
  users: 'kintai.users', session: 'kintai.session', profiles: 'kintai.profiles',
  records: 'kintai.records', periods: 'kintai.periods', audit: 'kintai.audit',
  settings: 'kintai.settings',
};
const getJSON = (k, def) => { try { return JSON.parse(storage.getItem(k)) ?? def; } catch { return def; } };
const setJSON = (k, v) => storage.setItem(k, JSON.stringify(v));
const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'id-' + Math.abs(Date.now ? Date.now() : 0) + '-' + Object.keys(_mem).length);
const nowISO = () => new Date().toISOString();
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function createLocalBackend() {
  const listeners = new Set();
  const notify = () => listeners.forEach((cb) => cb());

  const settings = () => ({ ...DEFAULT_SETTINGS, ...getJSON(K.settings, {}) });
  const currentUserId = () => storage.getItem(K.session) || null;

  function isApproved(userId, periodKey) {
    const ps = getJSON(K.periods, {})[`${userId}|${periodKey}`];
    return ps?.status === 'approved';
  }
  function currentRole() {
    const id = currentUserId();
    if (!id) return null;
    return getJSON(K.profiles, {})[id]?.role || 'employee';
  }

  return {
    mode: 'local',

    // ── 認証 ──
    async signUp({ email, password, name }) {
      const users = getJSON(K.users, {});
      if (users[email]) throw new Error('このメールアドレスは登録済みです');
      const id = uid();
      const isFirst = Object.keys(users).length === 0; // 最初の登録者は総務(admin)
      users[email] = { id, email, password };
      setJSON(K.users, users);
      const profiles = getJSON(K.profiles, {});
      profiles[id] = {
        id, name: name || email.split('@')[0],
        role: isFirst ? 'admin' : 'employee',
        scheduled_work_minutes: DEFAULT_SETTINGS.scheduledWorkMinutes,
        work_start: DEFAULT_SETTINGS.workStart, work_end: DEFAULT_SETTINGS.workEnd,
        break_minutes: DEFAULT_SETTINGS.breakMinutes, active: true,
      };
      setJSON(K.profiles, profiles);
      storage.setItem(K.session, id);
      notify();
      return { user: { id, email } };
    },
    async signIn({ email, password }) {
      const users = getJSON(K.users, {});
      const u = users[email];
      if (!u || u.password !== password) throw new Error('メールアドレスまたはパスワードが違います');
      storage.setItem(K.session, u.id);
      notify();
      return { user: { id: u.id, email } };
    },
    async signOut() { storage.removeItem(K.session); notify(); },
    async getCurrentUser() {
      const id = currentUserId();
      if (!id) return null;
      const users = getJSON(K.users, {});
      const email = Object.keys(users).find((e) => users[e].id === id) || '';
      return { id, email };
    },
    async getProfile(userId) {
      const id = userId || currentUserId();
      if (!id) return null;
      return getJSON(K.profiles, {})[id] || null;
    },
    async updateProfile(userId, patch) {
      const profiles = getJSON(K.profiles, {});
      if (!profiles[userId]) throw new Error('プロフィールがありません');
      // 自分の role 昇格は不可（admin のみ変更可）
      if ('role' in patch && currentRole() !== 'admin') delete patch.role;
      profiles[userId] = { ...profiles[userId], ...patch };
      setJSON(K.profiles, profiles);
      notify();
      return profiles[userId];
    },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },

    // ── 設定 ──
    async getSettings() { return settings(); },
    async saveSettings(patch) {
      if (currentRole() !== 'admin') throw new Error('設定の変更は総務（管理者）のみ可能です');
      const next = { ...settings(), ...patch };
      setJSON(K.settings, next);
      notify();
      return next;
    },

    // ── 日次レコード ──
    async fetchRecords(userId, periodKey) {
      const all = getJSON(K.records, {});
      const cd = settings().closingDay;
      return Object.values(all)
        .filter((r) => r.user_id === userId && getPeriodKey(new Date(r.work_date.replace(/-/g, '/')), cd) === periodKey)
        .sort((a, b) => a.work_date.localeCompare(b.work_date));
    },
    async upsertRecord(record) {
      const cd = settings().closingDay;
      const me = currentUserId();
      const role = currentRole();
      const pk = getPeriodKey(new Date(record.work_date.replace(/-/g, '/')), cd);
      if (role !== 'admin' && record.user_id === me && isApproved(me, pk)) {
        throw new Error('承認済みの月度は編集できません（総務にご連絡ください）');
      }
      const all = getJSON(K.records, {});
      const key = `${record.user_id}|${record.work_date}`;
      const prev = all[key] || null;
      const next = {
        id: prev?.id || uid(),
        user_id: record.user_id, work_date: record.work_date,
        category: record.category ?? prev?.category ?? 'work',
        clock_in: record.clock_in ?? prev?.clock_in ?? '',
        clock_out: record.clock_out ?? prev?.clock_out ?? '',
        break_minutes: record.break_minutes ?? prev?.break_minutes ?? 0,
        note: record.note ?? prev?.note ?? '',
        updated_by: me, updated_at: nowISO(),
      };
      all[key] = next;
      setJSON(K.records, all);
      this._writeAudit(prev, next, me);
      notify();
      return next;
    },
    async punch(userId, dateKey, type) {
      const all = getJSON(K.records, {});
      const key = `${userId}|${dateKey}`;
      const prev = all[key] || { user_id: userId, work_date: dateKey, category: 'work', clock_in: '', clock_out: '', break_minutes: settings().breakMinutes, note: '' };
      const patch = type === 'in' ? { clock_in: nowHHMM() } : { clock_out: nowHHMM() };
      return this.upsertRecord({ ...prev, ...patch });
    },

    // ── 月度ステータス（提出・承認）──
    async fetchPeriodStatus(userId, periodKey) {
      const ps = getJSON(K.periods, {})[`${userId}|${periodKey}`];
      return ps || { user_id: userId, period: periodKey, status: 'draft', approved_by: null, approved_at: null };
    },
    async setPeriodStatus(userId, periodKey, status) {
      const role = currentRole();
      const me = currentUserId();
      if (status === 'approved' && role !== 'admin') throw new Error('承認は総務（管理者）のみ可能です');
      const periods = getJSON(K.periods, {});
      const k = `${userId}|${periodKey}`;
      const cur = periods[k];
      if (cur?.status === 'approved' && role !== 'admin') throw new Error('承認済みのため変更できません');
      periods[k] = {
        user_id: userId, period: periodKey, status,
        approved_by: status === 'approved' ? me : null,
        approved_at: status === 'approved' ? nowISO() : null,
        updated_at: nowISO(),
      };
      setJSON(K.periods, periods);
      notify();
      return periods[k];
    },

    // ── 総務（管理者）──
    async fetchEmployees() {
      return Object.values(getJSON(K.profiles, {})).filter((p) => p.active !== false)
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    },
    async fetchAllRecords(periodKey) {
      const all = getJSON(K.records, {});
      const cd = settings().closingDay;
      return Object.values(all).filter((r) => getPeriodKey(new Date(r.work_date.replace(/-/g, '/')), cd) === periodKey);
    },
    async fetchAuditLogs({ userId = null, periodKey = null } = {}) {
      const cd = settings().closingDay;
      let logs = getJSON(K.audit, []);
      if (userId) logs = logs.filter((l) => l.target_user_id === userId);
      if (periodKey) logs = logs.filter((l) => getPeriodKey(new Date(l.work_date.replace(/-/g, '/')), cd) === periodKey);
      return logs.sort((a, b) => b.changed_at.localeCompare(a.changed_at)).slice(0, 500);
    },

    // ── 内部: 修正履歴 ──
    _writeAudit(prev, next, changedBy) {
      const fields = ['category', 'clock_in', 'clock_out', 'break_minutes', 'note'];
      const logs = getJSON(K.audit, []);
      for (const f of fields) {
        const o = prev ? (prev[f] ?? '') : '';
        const n = next[f] ?? '';
        if (String(o) !== String(n)) {
          logs.push({
            id: uid(), target_user_id: next.user_id, changed_by: changedBy,
            work_date: next.work_date, field: f, old_value: String(o), new_value: String(n),
            changed_at: nowISO(),
          });
        }
      }
      setJSON(K.audit, logs);
    },
  };
}
