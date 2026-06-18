// period.js — 締め期間（16日始まり〜翌月15日締め）の計算
// periodKey は「締め月」を 'YYYY-MM' で表す。例: 5/16〜6/15 → '2026-06'
// DOM 非依存の純粋モジュール（ブラウザ／Node 共用）。

const pad2 = (n) => String(n).padStart(2, '0');

// Date → periodKey（締め月基準）
// 日 >= 16 なら締め月は翌月、日 <= 15 なら締め月は当月。
export function getPeriodKey(date, closingDay = 15) {
  let y = date.getFullYear();
  let m = date.getMonth() + 1; // 1-12
  if (date.getDate() > closingDay) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return `${y}-${pad2(m)}`;
}

// periodKey → { start: Date, end: Date }
// 締め月 M に対し start=(M-1)月(closingDay+1)日, end=M月(closingDay)日
export function getPeriodRange(periodKey, closingDay = 15) {
  const [y, m] = periodKey.split('-').map(Number);
  const end = new Date(y, m - 1, closingDay);            // M月15日
  const start = new Date(y, m - 2, closingDay + 1);      // (M-1)月16日（月跨ぎは Date が正規化）
  return { start, end };
}

// periodKey → 'YYYY年M月度'（締め月基準）
export function getPeriodLabel(periodKey) {
  const [y, m] = periodKey.split('-').map(Number);
  return `${y}年${m}月度`;
}

// periodKey の全日付（16日〜15日）を Date 配列で返す
export function listPeriodDates(periodKey, closingDay = 15) {
  const { start, end } = getPeriodRange(periodKey, closingDay);
  const out = [];
  const cur = new Date(start);
  while (cur <= end) {
    out.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

// periodKey を delta か月ずらす（前月/翌月への移動）
export function shiftPeriod(periodKey, delta) {
  const [y, m] = periodKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

// 今日が属する periodKey
export function getCurrentPeriodKey(closingDay = 15) {
  return getPeriodKey(new Date(), closingDay);
}

// Date → 'YYYY-MM-DD'（ローカル日付。DB の work_date と一致させる）
export function toDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// 'YYYY-MM-DD' → Date（ローカル）
export function fromDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const WD = ['日', '月', '火', '水', '木', '金', '土'];
export function weekdayLabel(date) {
  return WD[date.getDay()];
}
