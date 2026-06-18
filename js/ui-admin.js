// ui-admin.js — 総務（管理者）画面：全員の確認・修正・承認・修正履歴
import {
  fetchEmployees, fetchAllRecords, fetchPeriodStatus, setPeriodStatus, fetchAuditLogs,
} from './attendance.js';
import { computeSummary, minToHHMM } from './calc.js';
import { getPeriodLabel } from './period.js';
import { getCategory } from './config.js';
import { renderDayTable } from './ui-employee.js';
import { h, clear, toast, confirmBox } from './ui-common.js';
import { downloadCSV, printView } from './export.js';

const STATUS_LABEL = { draft: '下書き', submitted: '提出済み', approved: '承認済み' };
const FIELD_LABEL = { category: '区分', clock_in: '出勤', clock_out: '退勤', break_minutes: '休憩', note: '備考' };

export async function renderAdminView(container, ctx) {
  const { periodKey, settings } = ctx;
  clear(container);
  container.append(h('div', { class: 'admin-head' }, [
    h('h2', { text: `総務｜${getPeriodLabel(periodKey)} 全従業員` }),
    h('span', { class: 'muted', text: '行の「開く」で確認・修正・承認ができます' }),
  ]));

  const [employees, allRecords] = await Promise.all([fetchEmployees(), fetchAllRecords(periodKey)]);
  const byUser = new Map();
  for (const r of allRecords) { if (!byUser.has(r.user_id)) byUser.set(r.user_id, []); byUser.get(r.user_id).push(r); }
  const statuses = await Promise.all(employees.map((e) => fetchPeriodStatus(e.id, periodKey)));
  const statusMap = new Map(employees.map((e, i) => [e.id, statuses[i]]));

  if (!employees.length) { container.append(h('p', { class: 'muted', text: '従業員が登録されていません。' })); return; }

  const table = h('table', { class: 'grid admin-grid' });
  table.append(h('thead', {}, h('tr', {}, ['氏名', '状態', '出勤', '総労働', '残業', '深夜', '休日', '有給', ''].map((t) => h('th', {}, t)))));
  const tbody = h('tbody');
  for (const e of employees) {
    const recs = byUser.get(e.id) || [];
    const s = computeSummary(recs, settings);
    const st = statusMap.get(e.id)?.status || 'draft';
    tbody.append(h('tr', {}, [
      h('td', { class: 'date' }, e.name + (e.role === 'admin' ? '（総務）' : '')),
      h('td', {}, h('span', { class: `badge st-${st}`, text: STATUS_LABEL[st] })),
      h('td', { class: 'num' }, `${s.workDays}日`),
      h('td', { class: 'num' }, minToHHMM(s.totalWorkedMin)),
      h('td', { class: `num ${s.overtimeAlert ? 'alert' : ''}` }, minToHHMM(s.overtimeMin)),
      h('td', { class: 'num' }, minToHHMM(s.nightMin)),
      h('td', { class: 'num' }, minToHHMM(s.holidayWorkMin)),
      h('td', { class: 'num' }, `${s.paidDays}日`),
      h('td', {}, h('button', { class: 'btn small', onClick: () => renderAdminEmployee(container, ctx, e) }, '開く')),
    ]));
  }
  table.append(tbody);
  container.append(h('div', { class: 'table-wrap' }, table));
}

async function renderAdminEmployee(container, ctx, emp) {
  const { periodKey, settings } = ctx;
  clear(container);
  const ps = await fetchPeriodStatus(emp.id, periodKey);

  const statusControls = h('div', { class: 'st-right' }, []);
  const rebuildControls = () => {
    clear(statusControls);
    statusControls.append(h('span', { class: `badge st-${ps.status}`, text: STATUS_LABEL[ps.status] }));
    if (ps.status === 'approved') {
      statusControls.append(h('button', { class: 'btn ghost', onClick: () => setStatus('draft', '承認を解除（再開）しますか？') }, '承認解除（再開）'));
    } else {
      statusControls.append(h('button', { class: 'btn primary', onClick: () => setStatus('approved', `${emp.name} さんの ${getPeriodLabel(periodKey)} を承認しますか？`) }, '承認'));
      if (ps.status === 'submitted') statusControls.append(h('button', { class: 'btn ghost', onClick: () => setStatus('draft', '差戻し（下書きに戻す）しますか？') }, '差戻し'));
    }
  };

  const statusBar = h('div', { class: 'statusbar' }, [
    h('div', { class: 'st-left' }, [
      h('button', { class: 'btn small ghost', onClick: () => renderAdminView(container, ctx) }, '← 一覧へ'),
      h('strong', { text: `${emp.name} さん` }),
      h('span', { class: 'muted', text: getPeriodLabel(periodKey) }),
    ]),
    statusControls,
  ]);
  rebuildControls();

  const toolbar = h('div', { class: 'toolbar' }, [
    h('button', { class: 'btn ghost', onClick: () => downloadCSV(emp.name, periodKey, controller.records(), settings) }, 'CSV出力'),
    h('button', { class: 'btn ghost', onClick: printView }, '印刷 / PDF'),
    h('button', { class: 'btn ghost', onClick: showAudit }, '修正履歴'),
  ]);

  const tableWrap = h('div', { class: 'table-wrap', id: 'printable' }, [
    h('div', { class: 'print-only print-title', text: `勤怠表 ${getPeriodLabel(periodKey)}　${emp.name}` }),
  ]);
  const auditPanel = h('div', { class: 'audit-panel' });
  container.append(statusBar, toolbar, tableWrap, auditPanel);

  const tableHost = h('div');
  tableWrap.append(tableHost);
  // 総務は承認済みでも修正可能（修正後は承認解除を促す運用）
  const controller = await renderDayTable(tableHost, { userId: emp.id, userName: emp.name, periodKey, settings, canEdit: true });

  async function setStatus(status, confirmMsg) {
    if (!(await confirmBox(confirmMsg))) return;
    try {
      await setPeriodStatus(emp.id, periodKey, status);
      ps.status = status;
      rebuildControls();
      toast('状態を更新しました', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }

  async function showAudit() {
    const logs = await fetchAuditLogs({ userId: emp.id, periodKey });
    clear(auditPanel);
    auditPanel.append(h('h3', { text: '修正履歴' }));
    if (!logs.length) { auditPanel.append(h('p', { class: 'muted', text: '履歴はありません。' })); return; }
    const t = h('table', { class: 'grid audit-grid' });
    t.append(h('thead', {}, h('tr', {}, ['変更日時', '対象日', '項目', '変更前', '変更後'].map((x) => h('th', {}, x)))));
    const tb = h('tbody');
    for (const l of logs) {
      tb.append(h('tr', {}, [
        h('td', {}, new Date(l.changed_at).toLocaleString('ja-JP')),
        h('td', {}, l.work_date),
        h('td', {}, FIELD_LABEL[l.field] || l.field),
        h('td', {}, fmtVal(l.field, l.old_value)),
        h('td', {}, fmtVal(l.field, l.new_value)),
      ]));
    }
    t.append(tb);
    auditPanel.append(t);
  }
  function fmtVal(field, v) {
    if (field === 'category') return getCategory(v).label;
    return v || '（空）';
  }
}
