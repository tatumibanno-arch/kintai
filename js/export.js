// export.js — CSV 出力／印刷（PDF）
import { computeRow, computeSummary, minToHHMM } from './calc.js';
import { getCategory, getHolidayName } from './config.js';
import { listPeriodDates, toDateKey, weekdayLabel, getPeriodLabel } from './period.js';

const csvEsc = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// 月度の勤怠を CSV 文字列に
export function buildCSV(userName, periodKey, records, settings) {
  const byDate = Object.fromEntries(records.map((r) => [r.work_date, r]));
  const dates = listPeriodDates(periodKey, settings.closingDay);
  const lines = [];
  lines.push(`勤怠表,${getPeriodLabel(periodKey)},${userName || ''}`);
  lines.push(['日付', '曜日', '祝日', '区分', '出勤', '退勤', '休憩(分)', '実働', '残業', '深夜', '休日労働', '不足', '備考'].join(','));
  for (const d of dates) {
    const key = toDateKey(d);
    const rec = byDate[key] || {};
    const c = computeRow(rec, settings);
    lines.push([
      key, weekdayLabel(d), getHolidayName(d) || '',
      getCategory(rec.category || 'work').label,
      rec.clock_in || '', rec.clock_out || '', rec.break_minutes ?? '',
      minToHHMM(c.workedMin), minToHHMM(c.overtimeMin), minToHHMM(c.nightMin),
      minToHHMM(c.holidayWorkMin), minToHHMM(c.shortMin), rec.note || '',
    ].map(csvEsc).join(','));
  }
  const s = computeSummary(records, settings);
  lines.push('');
  lines.push('【月次集計】');
  lines.push(`出勤日数,${s.workDays}`);
  lines.push(`休日日数,${s.holidayDays}`);
  lines.push(`有給日数,${s.paidDays}`);
  lines.push(`欠勤日数,${s.absenceDays}`);
  lines.push(`総労働時間,${minToHHMM(s.totalWorkedMin)}`);
  lines.push(`所定内,${minToHHMM(s.scheduledInMin)}`);
  lines.push(`残業,${minToHHMM(s.overtimeMin)}`);
  lines.push(`うち法定外残業,${minToHHMM(s.statutoryOvertimeMin)}`);
  lines.push(`深夜労働,${minToHHMM(s.nightMin)}`);
  lines.push(`休日労働,${minToHHMM(s.holidayWorkMin)}`);
  lines.push(`不足,${minToHHMM(s.shortMin)}`);
  return '﻿' + lines.join('\r\n'); // BOM 付き（Excel の文字化け防止）
}

export function downloadCSV(userName, periodKey, records, settings) {
  const csv = buildCSV(userName, periodKey, records, settings);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `勤怠表_${getPeriodLabel(periodKey)}_${(userName || 'user').replace(/[\\/:*?"<>|]/g, '')}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 印刷（ブラウザの「PDFに保存」で PDF 化）
export function printView() { window.print(); }
