// コアロジックの検証（period / calc / config）。実行: node test/logic.test.mjs
import {
  getPeriodKey, getPeriodRange, getPeriodLabel, listPeriodDates, shiftPeriod, toDateKey,
} from '../js/period.js';
import { parseTimeToMin, minToHHMM, computeRow, computeSummary } from '../js/calc.js';
import { getHolidayName } from '../js/config.js';

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n      got : ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}`); }
}
const D = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

console.log('— 締め期間（16日〜15日）—');
eq('5/16 は 6月度', getPeriodKey(D('2026-05-16')), '2026-06');
eq('6/15 は 6月度', getPeriodKey(D('2026-06-15')), '2026-06');
eq('6/16 は 7月度', getPeriodKey(D('2026-06-16')), '2026-07');
eq('12/16 は翌年1月度', getPeriodKey(D('2026-12-16')), '2027-01');
eq('1/15 は 1月度', getPeriodKey(D('2026-01-15')), '2026-01');
{
  const r = getPeriodRange('2026-06');
  eq('6月度の開始は 5/16', toDateKey(r.start), '2026-05-16');
  eq('6月度の終了は 6/15', toDateKey(r.end), '2026-06-15');
}
eq('6月度ラベル', getPeriodLabel('2026-06'), '2026年6月度');
eq('6月度の日数(5/16-6/15)=31', listPeriodDates('2026-06').length, 31);
eq('2月度の日数(1/16-2/15)=31', listPeriodDates('2026-02').length, 31);
eq('前月へ', shiftPeriod('2026-01', -1), '2025-12');

console.log('— 時刻パース —');
eq('09:00 → 540', parseTimeToMin('09:00'), 540);
eq('空 → null', parseTimeToMin(''), null);
eq('不正 → null', parseTimeToMin('25:99'), null);
eq('540 → 9:00', minToHHMM(540), '9:00');

console.log('— 労働時間計算 —');
{ // 定時 9:00-18:00 休憩60 → 実労働480・残業0
  const r = computeRow({ category: 'work', clock_in: '09:00', clock_out: '18:00', break_minutes: 60 });
  eq('定時 実労働=480', r.workedMin, 480);
  eq('定時 残業=0', r.overtimeMin, 0);
  eq('定時 不足=0', r.shortMin, 0);
}
{ // 終業後残業 9:00-20:00 休憩60 → 終業18:00後2時間が残業
  const r = computeRow({ category: 'work', clock_in: '09:00', clock_out: '20:00', break_minutes: 60 });
  eq('残業 実労働=600', r.workedMin, 600);
  eq('残業 残業=120(終業後)', r.overtimeMin, 120);
}
{ // 早出残業 8:00-18:00 休憩60 → 始業9:00前1時間が残業
  const r = computeRow({ category: 'work', clock_in: '08:00', clock_out: '18:00', break_minutes: 60 });
  eq('早出 実労働=540', r.workedMin, 540);
  eq('早出 残業=60(就業前)', r.overtimeMin, 60);
  eq('早出 所定内=480', r.scheduledInMin, 480);
}
{ // 早出+早退 7:00-17:00 休憩60 → 就業前2時間が残業、所定内7時間
  const r = computeRow({ category: 'work', clock_in: '07:00', clock_out: '17:00', break_minutes: 60 });
  eq('7-17 残業=120(就業前のみ)', r.overtimeMin, 120);
  eq('7-17 所定内=420', r.scheduledInMin, 420);
}
{ // 早出+残業 8:00-20:00 休憩60 → 前1h+後2h=3h
  const r = computeRow({ category: 'work', clock_in: '08:00', clock_out: '20:00', break_minutes: 60 });
  eq('8-20 残業=180(前60+後120)', r.overtimeMin, 180);
}
{ // 定時通りなら残業0  9:00-18:00 休憩60
  const r = computeRow({ category: 'work', clock_in: '09:00', clock_out: '18:00', break_minutes: 60 });
  eq('定時 残業=0', r.overtimeMin, 0);
}
{ // 深夜跨ぎ 22:00→翌06:00 休憩60 → 実労働420・深夜=(22-24)+(0-5)=420 を実労働で頭打ち→420
  const r = computeRow({ category: 'work', clock_in: '22:00', clock_out: '06:00', break_minutes: 60 });
  eq('深夜跨ぎ 実労働=420', r.workedMin, 420);
  eq('深夜跨ぎ 深夜=420', r.nightMin, 420);
}
{ // 早退 9:00-15:00 休憩60 → 実労働300・不足180
  const r = computeRow({ category: 'work', clock_in: '09:00', clock_out: '15:00', break_minutes: 60 });
  eq('早退 不足=180', r.shortMin, 180);
}
{ // 法定休日勤務 → 全量が休日労働・残業
  const r = computeRow({ category: 'legal_holiday', clock_in: '10:00', clock_out: '15:00', break_minutes: 0 });
  eq('休日労働=300', r.holidayWorkMin, 300);
  eq('休日は所定内0', r.scheduledInMin, 0);
}
{ // 打刻漏れ警告
  const r = computeRow({ category: 'work', clock_in: '09:00', clock_out: '', break_minutes: 0 });
  eq('打刻漏れ警告あり', r.warnings.length > 0, true);
}

console.log('— 月次集計 —');
{
  const recs = [
    { category: 'work', clock_in: '09:00', clock_out: '18:00', break_minutes: 60 }, // 480
    { category: 'work', clock_in: '09:00', clock_out: '20:00', break_minutes: 60 }, // 600 (ot120)
    { category: 'paid_leave' },
    { category: 'legal_holiday' },
    { category: 'half_paid', clock_in: '09:00', clock_out: '13:00', break_minutes: 0 }, // 240
  ];
  const s = computeSummary(recs);
  eq('出勤日数=3(work2+half1)', s.workDays, 3);
  eq('有給日数=1.5(有給1+半休0.5)', s.paidDays, 1.5);
  eq('総労働=1320', s.totalWorkedMin, 480 + 600 + 240);
  eq('残業合計=120', s.overtimeMin, 120);
}

console.log('— 祝日判定 —');
eq('2026-01-01 元日', getHolidayName(D('2026-01-01')), '元日');
eq('2026-01-12 成人の日', getHolidayName(D('2026-01-12')), '成人の日');
eq('2026-03-20 春分の日', getHolidayName(D('2026-03-20')), '春分の日');
eq('2026-05-06 振替休日', getHolidayName(D('2026-05-06')), '振替休日');
eq('平日は null', getHolidayName(D('2026-06-18')), null);

console.log(`\n結果: ${pass} 件成功 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
