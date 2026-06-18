// app.js — 起動・認証ゲート・レイアウト・ルーティング
import { initStore, getMode } from './store.js';
import { signIn, signUp, signOut, getCurrentUser, getProfile, updateProfile } from './auth.js';
import { getSettings, saveSettings } from './attendance.js';
import { getCurrentPeriodKey, getPeriodLabel, shiftPeriod } from './period.js';
import { renderEmployeeView } from './ui-employee.js';
import { renderAdminView } from './ui-admin.js';
import { h, clear, toast } from './ui-common.js';

const app = document.getElementById('app');
const state = { profile: null, settings: null, periodKey: null, tab: 'me' };

boot();

async function boot() {
  await initStore();
  const user = await getCurrentUser();
  if (!user) return renderLogin();
  state.profile = await getProfile();
  if (!state.profile) {
    return renderMessage('プロフィールが見つかりません', 'クラウド設定直後の場合、Supabase 側の初期SQL（sql/schema.sql）実行をご確認ください。', true);
  }
  state.settings = await getSettings();
  state.periodKey = getCurrentPeriodKey(state.settings.closingDay);
  if (state.tab === 'admin' && state.profile.role !== 'admin') state.tab = 'me';
  renderShell();
}

// ───────── ログイン / 新規登録 ─────────
function renderLogin() {
  clear(app);
  let mode = 'login'; // 'login' | 'signup'
  const card = h('div', { class: 'auth-card' });
  const render = () => {
    clear(card);
    const email = h('input', { type: 'email', placeholder: 'メールアドレス', class: 'f-wide', autocomplete: 'username' });
    const pass = h('input', { type: 'password', placeholder: 'パスワード（6文字以上）', class: 'f-wide', autocomplete: 'current-password' });
    const name = h('input', { type: 'text', placeholder: '氏名', class: 'f-wide' });
    const submit = h('button', { class: 'btn primary f-wide', onClick: go }, mode === 'login' ? 'ログイン' : '新規登録');
    card.append(...[
      h('div', { class: 'brand-lg' }, h('span', { class: 'logo', text: '🕒' })),
      h('h1', { class: 'auth-title', text: '勤怠表' }),
      h('p', { class: 'muted', text: getMode() === 'cloud' ? 'クラウドモード（共有）' : 'ローカルモード（この端末に保存・無料ですぐ利用可）' }),
      mode === 'signup' ? name : null, email, pass, submit,
      getMode() === 'local' ? h('p', { class: 'auth-switch' }, [
        h('span', { text: mode === 'login' ? 'アカウントが未作成の方は ' : 'すでにアカウントをお持ちの方は ' }),
        h('a', { href: '#', onClick: (e) => { e.preventDefault(); mode = mode === 'login' ? 'signup' : 'login'; render(); } }, mode === 'login' ? '新規登録' : 'ログイン'),
      ]) : null,
      getMode() === 'local' ? h('p', { class: 'hint', text: '※ローカルモードでは最初に登録した方が「総務（管理者）」になります。' }) : null,
    ].filter(Boolean));
    async function go() {
      try {
        if (!email.value || !pass.value) return toast('メールとパスワードを入力してください', 'error');
        if (mode === 'signup') {
          await signUp({ email: email.value.trim(), password: pass.value, name: name.value.trim() });
          const u = await getCurrentUser();
          if (!u) return renderMessage('確認メールを送信しました', 'メール内のリンクで認証後、ログインしてください。', true);
        } else {
          await signIn({ email: email.value.trim(), password: pass.value });
        }
        boot();
      } catch (err) { toast(err.message, 'error'); }
    }
  };
  render();
  app.append(h('div', { class: 'auth-wrap' }, card));
}

function renderMessage(title, body, withLogin) {
  clear(app);
  app.append(h('div', { class: 'auth-wrap' }, h('div', { class: 'auth-card' }, [
    h('h1', { class: 'auth-title', text: title }),
    h('p', { class: 'muted', text: body }),
    withLogin ? h('button', { class: 'btn primary f-wide', onClick: renderLogin }, 'ログイン画面へ') : null,
  ])));
}

// ───────── メインシェル ─────────
function renderShell() {
  clear(app);
  const isAdmin = state.profile.role === 'admin';
  const tabs = h('nav', { class: 'tabs' }, [
    tabBtn('me', '自分の勤怠'),
    isAdmin ? tabBtn('admin', '総務（全員）') : null,
    tabBtn('settings', '設定'),
  ]);
  const header = h('header', { class: 'app-header' }, [
    h('div', { class: 'brand' }, [h('span', { class: 'logo', text: '🕒' }), h('span', { text: '勤怠表' }), h('span', { class: `mode-badge ${getMode()}`, text: getMode() === 'cloud' ? '共有' : 'ローカル' })]),
    h('div', { class: 'period-nav' }, [
      h('button', { class: 'btn small ghost', onClick: () => { state.periodKey = shiftPeriod(state.periodKey, -1); renderContent(); } }, '◀'),
      h('strong', { class: 'period-label', text: getPeriodLabel(state.periodKey) }),
      h('button', { class: 'btn small ghost', onClick: () => { state.periodKey = shiftPeriod(state.periodKey, 1); renderContent(); } }, '▶'),
      h('button', { class: 'btn small ghost', onClick: () => { state.periodKey = getCurrentPeriodKey(state.settings.closingDay); renderContent(); } }, '今月度'),
    ]),
    h('div', { class: 'user-box' }, [
      h('span', { class: 'user-name', text: `${state.profile.name}${isAdmin ? '（総務）' : ''}` }),
      h('button', { class: 'btn small ghost', onClick: doLogout }, 'ログアウト'),
    ]),
  ]);
  const content = h('main', { class: 'content', id: 'content' });
  app.append(header, tabs, content);
  renderContent();

  function tabBtn(key, label) {
    return h('button', { class: `tab ${state.tab === key ? 'active' : ''}`, onClick: () => { state.tab = key; renderShell(); } }, label);
  }
  async function doLogout() { await signOut(); state.profile = null; renderLogin(); }
}

function renderContent() {
  const content = document.getElementById('content');
  if (!content) return;
  // 期間ラベルの即時更新
  const lbl = document.querySelector('.period-label');
  if (lbl) lbl.textContent = getPeriodLabel(state.periodKey);
  if (state.tab === 'admin' && state.profile.role === 'admin') return renderAdminView(content, state);
  if (state.tab === 'settings') return renderSettings(content);
  return renderEmployeeView(content, state);
}

// ───────── 設定 ─────────
async function renderSettings(container) {
  clear(container);
  const isAdmin = state.profile.role === 'admin';

  // プロフィール（本人）
  const nameInput = h('input', { type: 'text', value: state.profile.name, class: 'f-wide' });
  const profCard = h('div', { class: 'card' }, [
    h('h3', { text: 'プロフィール' }),
    field('氏名', nameInput),
    h('button', { class: 'btn primary', onClick: async () => {
      try { state.profile = await updateProfile(state.profile.id, { name: nameInput.value.trim() }); toast('保存しました', 'success'); renderShell(); }
      catch (e) { toast(e.message, 'error'); }
    } }, '氏名を保存'),
  ]);
  container.append(profCard);

  // 会社設定（総務のみ）
  if (isAdmin) {
    const s = state.settings;
    const fSched = h('input', { type: 'number', min: '0', step: '30', value: s.scheduledWorkMinutes });
    const fStart = h('input', { type: 'time', value: s.workStart });
    const fEnd = h('input', { type: 'time', value: s.workEnd });
    const fBrk = h('input', { type: 'number', min: '0', step: '5', value: s.breakMinutes });
    const fNS = h('input', { type: 'time', value: s.nightStart });
    const fNE = h('input', { type: 'time', value: s.nightEnd });
    const fLimit = h('input', { type: 'number', min: '0', step: '60', value: s.overtimeMonthlyLimitMin });
    container.append(h('div', { class: 'card' }, [
      h('h3', { text: '会社設定（総務のみ）' }),
      h('p', { class: 'muted', text: '締め：15日締め（16日始まり）固定。労働時間の計算に使われます。' }),
      h('div', { class: 'grid2' }, [
        field('所定労働（分／日）', fSched), field('所定休憩（分）', fBrk),
        field('始業', fStart), field('終業', fEnd),
        field('深夜開始', fNS), field('深夜終了（翌日）', fNE),
        field('月残業アラート上限（分）', fLimit),
      ]),
      h('button', { class: 'btn primary', onClick: async () => {
        try {
          state.settings = await saveSettings({
            scheduledWorkMinutes: Number(fSched.value), workStart: fStart.value, workEnd: fEnd.value,
            breakMinutes: Number(fBrk.value), nightStart: fNS.value, nightEnd: fNE.value,
            legalDailyMinutes: 480, overtimeMonthlyLimitMin: Number(fLimit.value),
          });
          toast('会社設定を保存しました', 'success');
        } catch (e) { toast(e.message, 'error'); }
      } }, '会社設定を保存'),
    ]));
  }

  function field(label, input) { return h('label', { class: 'field' }, [h('span', { class: 'field-l', text: label }), input]); }
}
