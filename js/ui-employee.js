// ui-employee.js — 個人入力画面＋日次テーブル部品（総務画面からも再利用）
import {
  fetchRecords, upsertRecord, punch, fetchPeriodStatus, setPeriodStatus,
} from './attendance.js';
import { CATEGORIES, getCategory, getHolidayName, DEFAULT_SETTINGS } from './config.js';
import { computeRow, computeSummary, minToHHMM } from './calc.js';
import { listPeriodDates, toDateKey, weekdayLabel, getPeriodLabel } from './period.js';
import { h, clear, toast, confirmBox } from './ui-common.js';
import { downloadCSV, printView } from './export.js';

const STATUS_LABEL = { draft: '下書き', submitted: '提出済み', approved: '承認済み' };

// 日次テーブル部品。container に描画し、操作用コントローラを返す。
// opts: { userId, userName, periodKey, settings, canEdit }
export async function renderDayTable(container, opts) {
  const { userId, userName, periodKey, settings = DEFAULT_SETTINGS, canEdit = true } = opts;
  let map = new Map();

  async function build() {
  clear(container);
  const records = await fetchRecords(userId, periodKey);
  map = new Map(records.map((r) => [r.work_date, { ...r }]));
  const dates = listPeriodDates(periodKey, settings.closingDay);

  const summaryBox = h('div', { class: 'summary' });
  const table = h('table', { class: 'grid' });
  const thead = h('thead', {}, h('tr', {}, [
    '日付', '曜', '区分', '出勤', '退勤', '休憩(分)', '実働', '残業', '深夜', '備考', '',
  ].map((t, i) => h('th', { class: i >= 6 && i <= 8 ? 'num' : '' }, t))));
  const tbody = h('tbody');
  table.append(thead, tbody);

  const recOf = (key, d) => map.get(key) || { user_id: userId, work_date: key, category: 'work', clock_in: '', clock_out: '', break_minutes: '', note: '' };

  for (const d of dates) {
    const key = toDateKey(d);
    const dow = d.getDay();
    const hol = getHolidayName(d);
    const rec = recOf(key, d);
    const tr = h('tr', { dataset: { date: key }, class: [hol ? 'holiday' : '', dow === 0 ? 'sun' : '', dow === 6 ? 'sat' : ''].join(' ').trim() });

    const catSel = h('select', { class: 'f-cat', disabled: !canEdit },
      CATEGORIES.map((c) => h('option', { value: c.key, selected: (rec.category || 'work') === c.key }, c.label)));
    const inT = h('input', { type: 'time', class: 'f-in', value: rec.clock_in || '', disabled: !canEdit });
    const outT = h('input', { type: 'time', class: 'f-out', value: rec.clock_out || '', disabled: !canEdit });
    const brk = h('input', { type: 'number', class: 'f-brk', min: '0', step: '5', value: rec.break_minutes ?? '', disabled: !canEdit });
    const note = h('input', { type: 'text', class: 'f-note', value: rec.note || '', disabled: !canEdit });

    tr.append(
      h('td', { class: 'date' }, [h('span', { text: `${d.getMonth() + 1}/${d.getDate()}` }), hol ? h('span', { class: 'tag-hol', text: hol }) : null]),
      h('td', { class: `dow dow-${dow}` }, weekdayLabel(d)),
      h('td', {}, catSel),
      h('td', {}, inT),
      h('td', {}, outT),
      h('td', {}, brk),
      h('td', { class: 'num c-worked' }, ''),
      h('td', { class: 'num c-ot' }, ''),
      h('td', { class: 'num c-night' }, ''),
      h('td', {}, note),
      h('td', { class: 'c-warn' }, ''),
    );
    tbody.append(tr);
    refreshRow(tr, rec, settings);
  }
  container.append(table, summaryBox);
  refreshSummary();

  // 変更 → 保存 → 再計算（フォーカスを保つため部分更新）
  if (canEdit) {
    tbody.addEventListener('change', async (e) => {
      const tr = e.target.closest('tr'); if (!tr) return;
      const key = tr.dataset.date;
      const rec = {
        user_id: userId, work_date: key,
        category: tr.querySelector('.f-cat').value,
        clock_in: tr.querySelector('.f-in').value,
        clock_out: tr.querySelector('.f-out').value,
        break_minutes: tr.querySelector('.f-brk').value === '' ? 0 : Number(tr.querySelector('.f-brk').value),
        note: tr.querySelector('.f-note').value,
      };
      map.set(key, rec);
      refreshRow(tr, rec, settings);
      refreshSummary();
      try { await upsertRecord(rec); }
      catch (err) { toast(err.message, 'error'); }
    });
  }

  function refreshSummary() {
    const s = computeSummary([...map.values()], settings);
    clear(summaryBox);
    const item = (label, val, cls = '') => h('div', { class: `sum-item ${cls}` }, [h('span', { class: 'sum-l', text: label }), h('span', { class: 'sum-v', text: val })]);
    summaryBox.append(
      item('出勤日数', `${s.workDays} 日`),
      item('総労働', minToHHMM(s.totalWorkedMin)),
      item('所定内', minToHHMM(s.scheduledInMin)),
      item('残業', minToHHMM(s.overtimeMin), s.overtimeAlert ? 'alert' : ''),
      item('法定外残業', minToHHMM(s.statutoryOvertimeMin)),
      item('深夜', minToHHMM(s.nightMin)),
      item('休日労働', minToHHMM(s.holidayWorkMin)),
      item('有給', `${s.paidDays} 日`),
      item('欠勤', `${s.absenceDays} 日`),
      item('不足', minToHHMM(s.shortMin)),
    );
    if (s.overtimeAlert) summaryBox.append(h('div', { class: 'sum-warn', text: `⚠ 残業が月上限(${minToHHMM(settings.overtimeMonthlyLimitMin)})を超えています（36協定）` }));
  }

  }

  await build();
  return { records: () => [...map.values()], reload: build };
}

function refreshRow(tr, rec, settings) {
  const c = computeRow(rec, settings);
  tr.querySelector('.c-worked').textContent = c.workedMin ? minToHHMM(c.workedMin) : '';
  tr.querySelector('.c-ot').textContent = c.overtimeMin ? minToHHMM(c.overtimeMin) : '';
  tr.querySelector('.c-night').textContent = c.nightMin ? minToHHMM(c.nightMin) : '';
  const warn = tr.querySelector('.c-warn');
  if (c.warnings.length) { warn.textContent = '⚠'; warn.title = c.warnings.join(' / '); warn.classList.add('on'); }
  else { warn.textContent = ''; warn.title = ''; warn.classList.remove('on'); }
}

// 個人入力画面（自分の勤怠）
export async function renderEmployeeView(container, ctx) {
  const { profile, periodKey, settings } = ctx;
  clear(container);
  const ps = await fetchPeriodStatus(profile.id, periodKey);
  const approved = ps.status === 'approved';

  // ステータスバー
  const statusBar = h('div', { class: 'statusbar' }, [
    h('div', { class: 'st-left' }, [
      h('span', { class: `badge st-${ps.status}`, text: STATUS_LABEL[ps.status] || ps.status }),
      h('span', { class: 'muted', text: `${getPeriodLabel(periodKey)} / ${profile.name} さん` }),
    ]),
    h('div', { class: 'st-right' }, [
      approved
        ? h('span', { class: 'muted', text: '🔒 承認済み（編集不可）' })
        : ps.status === 'submitted'
          ? h('button', { class: 'btn ghost', onClick: () => changeStatus('draft') }, '提出を取消')
          : h('button', { class: 'btn primary', onClick: () => changeStatus('submitted') }, 'この月度を提出'),
    ]),
  ]);

  // 今日の打刻パネル
  const today = new Date();
  const todayKey = toDateKey(today);
  const inPeriod = listPeriodDates(periodKey, settings.closingDay).some((d) => toDateKey(d) === todayKey);
  const punchPanel = h('div', { class: 'punch' }, [
    h('div', { class: 'punch-now' }, [h('span', { class: 'punch-date', text: `${today.getMonth() + 1}/${today.getDate()}（${weekdayLabel(today)}）` }), h('span', { class: 'punch-clock', id: 'punch-clock' })]),
    h('div', { class: 'punch-btns' }, [
      h('button', { class: 'btn punch-in', disabled: approved || !inPeriod, onClick: () => doPunch('in') }, '出勤'),
      h('button', { class: 'btn punch-out', disabled: approved || !inPeriod, onClick: () => doPunch('out') }, '退勤'),
    ]),
    !inPeriod ? h('span', { class: 'muted', text: '※今日は表示中の月度外です' }) : null,
  ]);

  // ツールバー
  const toolbar = h('div', { class: 'toolbar' }, [
    !approved ? h('button', { class: 'btn ghost', onClick: fillStandard }, '平日を定時で一括入力') : null,
    h('button', { class: 'btn ghost', onClick: () => downloadCSV(profile.name, periodKey, controller.records(), settings) }, 'CSV出力'),
    h('button', { class: 'btn ghost', onClick: printView }, '印刷 / PDF'),
  ]);

  const tableWrap = h('div', { class: 'table-wrap', id: 'printable' }, [
    h('div', { class: 'print-only print-title', text: `勤怠表 ${getPeriodLabel(periodKey)}　${profile.name}` }),
  ]);
  container.append(statusBar, punchPanel, toolbar, tableWrap);

  const tableHost = h('div');
  tableWrap.append(tableHost);
  const controller = await renderDayTable(tableHost, { userId: profile.id, userName: profile.name, periodKey, settings, canEdit: !approved });

  // 時計
  tickClock();
  function tickClock() {
    const el = document.getElementById('punch-clock');
    if (!el) return;
    const n = new Date();
    el.textContent = `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}:${String(n.getSeconds()).padStart(2, '0')}`;
    if (el.isConnected) setTimeout(tickClock, 1000);
  }

  async function doPunch(type) {
    try {
      await punch(profile.id, todayKey, type);
      toast(type === 'in' ? '出勤を打刻しました' : '退勤を打刻しました', 'success');
      await controller.reload();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function fillStandard() {
    if (!(await confirmBox('平日（土日祝を除く）の空欄を、所定時刻（始業・終業・休憩）で埋めます。よろしいですか？'))) return;
    const dates = listPeriodDates(periodKey, settings.closingDay);
    let n = 0;
    for (const d of dates) {
      const key = toDateKey(d);
      if (d.getDay() === 0 || d.getDay() === 6 || getHolidayName(d)) continue;
      const existing = controller.records().find((r) => r.work_date === key);
      if (existing && existing.clock_in) continue;
      await upsertRecord({ user_id: profile.id, work_date: key, category: 'work', clock_in: settings.workStart, clock_out: settings.workEnd, break_minutes: settings.breakMinutes, note: existing?.note || '' });
      n++;
    }
    toast(`${n} 日分を入力しました`, 'success');
    await controller.reload();
  }

  async function changeStatus(status) {
    try {
      await setPeriodStatus(profile.id, periodKey, status);
      toast(status === 'submitted' ? '提出しました' : '提出を取消しました', 'success');
      renderEmployeeView(container, ctx);
    } catch (err) { toast(err.message, 'error'); }
  }
}
