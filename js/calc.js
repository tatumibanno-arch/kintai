// calc.js — 労働時間・残業・深夜・休日労働の計算（時間集計のみ／賃金計算は対象外）
// DOM 非依存の純粋モジュール（ブラウザ／Node 共用）。
import {
  DEFAULT_SETTINGS,
  isWorkCategory,
  isHolidayCategory,
  isLegalHolidayCategory,
  isPaidCategory,
  getCategory,
} from './config.js';

// 'HH:MM' → 0:00 からの分。空・不正は null。
export function parseTimeToMin(str) {
  if (!str) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 47 || mi > 59) return null;
  return h * 60 + mi;
}

// 分 → 'H:MM'（負値は -H:MM）
export function minToHHMM(min) {
  if (min == null || isNaN(min)) return '';
  const sign = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
}

// 分 → 小数時間（例 90 → "1.50"）
export function minToDecimalH(min) {
  if (min == null || isNaN(min)) return '';
  return (min / 60).toFixed(2);
}

// 区間 [aS,aE) と [bS,bE) の重なり（分）
function overlap(aS, aE, bS, bE) {
  return Math.max(0, Math.min(aE, bE) - Math.max(aS, bS));
}

// 丸め（roundingMinutes 単位、四捨五入。0 なら丸めなし）
function roundMin(min, unit) {
  if (!unit) return min;
  return Math.round(min / unit) * unit;
}

// 1 レコードの計算結果
// record: { category, clock_in, clock_out, break_minutes }
// 戻り値: { workedMin, scheduledInMin, overtimeMin, statutoryOvertimeMin,
//           nightMin, holidayWorkMin, shortMin, warnings:[] }
export function computeRow(record, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const cat = record.category || 'work';
  const warnings = [];

  const inMin = parseTimeToMin(record.clock_in);
  let outMin = parseTimeToMin(record.clock_out);
  const brk = Number(record.break_minutes) || 0;

  const empty = {
    workedMin: 0, scheduledInMin: 0, overtimeMin: 0, statutoryOvertimeMin: 0,
    nightMin: 0, holidayWorkMin: 0, shortMin: 0, warnings,
  };

  // 打刻の整合チェック（出勤のみ／退勤のみ）
  if ((inMin == null) !== (outMin == null)) {
    warnings.push('打刻漏れ（出勤・退勤の片方のみ）');
  }
  if (inMin == null || outMin == null) {
    return empty;
  }

  // 退勤 < 出勤 は翌日跨ぎとして +24h
  if (outMin <= inMin) outMin += 24 * 60;

  let span = outMin - inMin; // 拘束時間（分）
  span = roundMin(span, s.roundingMinutes);
  let worked = span - brk;   // 実労働
  if (worked < 0) { worked = 0; warnings.push('休憩が拘束時間を超過'); }

  // 休憩の妥当性（労基法の最低休憩）
  if (span > 8 * 60 && brk < 60) warnings.push('8時間超は休憩60分以上が必要');
  else if (span > 6 * 60 && brk < 45) warnings.push('6時間超は休憩45分以上が必要');

  // 深夜労働：勤務区間と 22:00〜翌5:00（日跨ぎぶんも）の重なり
  const nightWindows = [
    [0, 5 * 60],                 // 当日 0:00-5:00
    [22 * 60, 24 * 60 + 5 * 60], // 当日 22:00 - 翌 5:00
    [46 * 60, 48 * 60 + 5 * 60], // さらに翌日帯（長時間勤務の保険）
  ];
  let nightMin = 0;
  for (const [ws, we] of nightWindows) nightMin += overlap(inMin, outMin, ws, we);
  nightMin = Math.min(nightMin, worked);

  // 休日労働：休日区分の日に実労働があれば全量を休日労働とみなす
  const holidayWorkMin = isHolidayCategory(cat) && worked > 0 ? worked : 0;

  // 所定内／残業
  // 残業 ＝「就業前の超過（始業より前）」＋「終業後の超過（終業より後）」。実労働で頭打ち。
  // 休日は所定内の概念を持たず全量を残業扱い。
  let scheduledInMin, overtimeMin;
  if (isHolidayCategory(cat)) {
    scheduledInMin = 0;
    overtimeMin = worked;
  } else {
    const wsMin = parseTimeToMin(s.workStart); // 所定始業
    const weMin = parseTimeToMin(s.workEnd);   // 所定終業
    if (wsMin != null && weMin != null) {
      const beforeMin = Math.max(0, Math.min(outMin, wsMin) - inMin); // 就業前の超過
      const afterMin = Math.max(0, outMin - Math.max(inMin, weMin));   // 終業後の超過
      overtimeMin = Math.min(worked, beforeMin + afterMin);
    } else {
      overtimeMin = Math.max(0, worked - s.scheduledWorkMinutes);      // 設定不備時のフォールバック
    }
    scheduledInMin = Math.max(0, worked - overtimeMin);
  }
  // 法定外残業（1日8時間超）
  const statutoryOvertimeMin = isHolidayCategory(cat)
    ? 0
    : Math.max(0, worked - s.legalDailyMinutes);

  // 不足（所定に満たない＝遅刻・早退・中抜け等）。休日・休暇は対象外。
  const shortMin = (isWorkCategory(cat) && !isHolidayCategory(cat))
    ? Math.max(0, s.scheduledWorkMinutes - worked)
    : 0;

  return {
    workedMin: worked,
    scheduledInMin,
    overtimeMin,
    statutoryOvertimeMin,
    nightMin,
    holidayWorkMin,
    shortMin,
    warnings,
  };
}

// 月度の集計
// records: その月度の日次レコード配列
export function computeSummary(records, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const sum = {
    workDays: 0,        // 出勤日数（実労働のある日）
    holidayDays: 0,     // 休日日数
    paidDays: 0,        // 有給取得日数（半休=0.5）
    absenceDays: 0,     // 欠勤日数
    totalWorkedMin: 0,  // 総労働時間
    scheduledInMin: 0,  // 所定内
    overtimeMin: 0,     // 残業（所定超）
    statutoryOvertimeMin: 0, // 法定外残業
    nightMin: 0,        // 深夜
    holidayWorkMin: 0,  // 休日労働
    shortMin: 0,        // 不足
    overtimeAlert: false,
  };

  for (const rec of records) {
    const cat = getCategory(rec.category || 'work');
    const r = computeRow(rec, s);
    sum.totalWorkedMin += r.workedMin;
    sum.scheduledInMin += r.scheduledInMin;
    sum.overtimeMin += r.overtimeMin;
    sum.statutoryOvertimeMin += r.statutoryOvertimeMin;
    sum.nightMin += r.nightMin;
    sum.holidayWorkMin += r.holidayWorkMin;
    sum.shortMin += r.shortMin;

    if (r.workedMin > 0 && !cat.holiday) sum.workDays += 1;
    if (cat.holiday) sum.holidayDays += 1;
    if (cat.paid) sum.paidDays += cat.half ? 0.5 : 1;
    if (cat.absence) sum.absenceDays += 1;
  }

  // 36協定アラート（月残業上限）
  sum.overtimeAlert = sum.overtimeMin > s.overtimeMonthlyLimitMin;
  return sum;
}
