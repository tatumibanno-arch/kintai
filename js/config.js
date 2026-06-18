// config.js — 既定設定・勤務区分・日本の祝日判定
// ブラウザ／Node どちらでも import できる純粋モジュール（DOM 非依存）

// ───────────────────────── 既定設定 ─────────────────────────
// settings テーブルが無い／未設定のときのフォールバック値。
// 管理者（総務）は設定画面から変更でき、変更値は DB の settings に保存される。
export const DEFAULT_SETTINGS = {
  closingDay: 15,            // 締め日（15日 → 16日始まり〜翌月15日締め）
  scheduledWorkMinutes: 480, // 所定労働時間（分）= 8時間
  workStart: '09:00',        // 所定始業
  workEnd: '18:00',          // 所定終業
  breakMinutes: 60,          // 所定休憩（分）
  nightStart: '22:00',       // 深夜帯の開始
  nightEnd: '05:00',         // 深夜帯の終了（翌日）
  legalDailyMinutes: 480,    // 法定労働時間/日（8時間）
  roundingMinutes: 0,        // 打刻丸め（0=丸めなし、15=15分単位 など）
  overtimeMonthlyLimitMin: 2700, // 36協定アラートの月残業上限（45時間）
  periodLabelBase: 'closing',// 月度ラベル基準: 'closing'=締め月基準（5/16〜6/15=6月度）
};

// ───────────────────────── 勤務区分 ─────────────────────────
// work       : 実労働として時間集計の対象
// holiday     : 休日（所定／法定／振替／代休）
// legal       : 法定休日（休日割増の対象）
// paid        : 有給系（賃金が出る休暇）
// absence     : 欠勤
// half        : 半日（0.5日カウント）
export const CATEGORIES = [
  { key: 'work',                label: '出勤',       work: true },
  { key: 'telework',            label: 'テレワーク', work: true },
  { key: 'business_trip',       label: '出張',       work: true },
  { key: 'half_paid',           label: '半休',       work: true, paid: true, half: true },
  { key: 'scheduled_holiday',   label: '所定休日',   holiday: true },
  { key: 'legal_holiday',       label: '法定休日',   holiday: true, legal: true },
  { key: 'substitute_holiday',  label: '振替休日',   holiday: true },
  { key: 'comp_off',            label: '代休',       holiday: true },
  { key: 'paid_leave',          label: '有給',       paid: true },
  { key: 'special_leave',       label: '特別休暇',   paid: true },
  { key: 'absence',             label: '欠勤',       absence: true },
];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

export function getCategory(key) {
  return CATEGORY_MAP[key] || CATEGORIES[0];
}
export function isWorkCategory(key) {
  return !!getCategory(key).work;
}
export function isHolidayCategory(key) {
  return !!getCategory(key).holiday;
}
export function isLegalHolidayCategory(key) {
  return !!getCategory(key).legal;
}
export function isPaidCategory(key) {
  return !!getCategory(key).paid;
}

// ───────────────────────── 日本の祝日 ─────────────────────────
// 2000〜2099 を対象とした近似計算（ハッピーマンデー・春分/秋分の近似式・
// 振替休日・国民の休日を含む）。年に1回算出してキャッシュする。
const _holidayCache = {};

function nthMondayDate(year, month, n) {
  // month: 1-12, 第 n 月曜の「日」を返す
  const firstDow = new Date(year, month - 1, 1).getDay(); // 0=日
  const offset = (1 - firstDow + 7) % 7; // 最初の月曜までの日数
  return 1 + offset + (n - 1) * 7;
}
function vernalEquinoxDay(year) {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}
function autumnalEquinoxDay(year) {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}
function ymd(year, month, day) {
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function buildHolidays(year) {
  // 1) 法定の祝日
  const base = new Map();
  const add = (month, day, name) => base.set(ymd(year, month, day), name);
  add(1, 1, '元日');
  base.set(ymd(year, 1, nthMondayDate(year, 1, 2)), '成人の日');
  add(2, 11, '建国記念の日');
  if (year >= 2020) add(2, 23, '天皇誕生日');
  add(3, vernalEquinoxDay(year), '春分の日');
  add(4, 29, '昭和の日');
  add(5, 3, '憲法記念日');
  add(5, 4, 'みどりの日');
  add(5, 5, 'こどもの日');
  // 海の日（2021は7/22、2020は7/23の特例。通常は7月第3月曜）
  if (year === 2020) add(7, 23, '海の日');
  else if (year === 2021) add(7, 22, '海の日');
  else base.set(ymd(year, 7, nthMondayDate(year, 7, 3)), '海の日');
  // 山の日（2021は8/8、2020は8/10の特例。通常は8/11）
  if (year === 2020) add(8, 10, '山の日');
  else if (year === 2021) add(8, 8, '山の日');
  else if (year >= 2016) add(8, 11, '山の日');
  base.set(ymd(year, 9, nthMondayDate(year, 9, 3)), '敬老の日');
  add(9, autumnalEquinoxDay(year), '秋分の日');
  // スポーツの日（2020は7/24、2021は7/23の特例。通常は10月第2月曜）
  if (year === 2020) add(7, 24, 'スポーツの日');
  else if (year === 2021) add(7, 23, 'スポーツの日');
  else base.set(ymd(year, 10, nthMondayDate(year, 10, 2)), 'スポーツの日');
  add(11, 3, '文化の日');
  add(11, 23, '勤労感謝の日');

  // 2) 国民の休日（前後を祝日に挟まれた平日）
  const isHol = (date) => base.has(ymd(date.getFullYear(), date.getMonth() + 1, date.getDate()));
  for (const key of [...base.keys()]) {
    const [y, m, d] = key.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    const next = new Date(y, m - 1, d + 1);
    const after = new Date(y, m - 1, d + 2);
    // 「祝日・平日・祝日」かつ中日が日曜でない → 中日を国民の休日に
    if (isHol(day) && !isHol(next) && isHol(after) && next.getDay() !== 0) {
      base.set(ymd(next.getFullYear(), next.getMonth() + 1, next.getDate()), '国民の休日');
    }
  }

  // 3) 振替休日（祝日が日曜 → 次の非祝日を休日に）
  for (const key of [...base.keys()]) {
    const [y, m, d] = key.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    if (day.getDay() === 0) {
      let sub = new Date(y, m - 1, d + 1);
      while (base.has(ymd(sub.getFullYear(), sub.getMonth() + 1, sub.getDate()))) {
        sub = new Date(sub.getFullYear(), sub.getMonth(), sub.getDate() + 1);
      }
      base.set(ymd(sub.getFullYear(), sub.getMonth() + 1, sub.getDate()), '振替休日');
    }
  }
  return base;
}

function holidaysOf(year) {
  if (!_holidayCache[year]) _holidayCache[year] = buildHolidays(year);
  return _holidayCache[year];
}

// Date を渡すと祝日名（なければ null）を返す
export function getHolidayName(date) {
  const y = date.getFullYear();
  const key = ymd(y, date.getMonth() + 1, date.getDate());
  return holidaysOf(y).get(key) || null;
}
export function isPublicHoliday(date) {
  return getHolidayName(date) !== null;
}
