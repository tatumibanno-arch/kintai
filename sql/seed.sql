-- 勤怠表 初期データ
-- schema.sql / rls.sql の後に実行してください。

-- 会社の既定設定（存在しなければ投入）
insert into public.settings (id, data) values (1, '{
  "closingDay": 15,
  "scheduledWorkMinutes": 480,
  "workStart": "09:00",
  "workEnd": "18:00",
  "breakMinutes": 60,
  "nightStart": "22:00",
  "nightEnd": "05:00",
  "legalDailyMinutes": 480,
  "roundingMinutes": 0,
  "overtimeMonthlyLimitMin": 2700,
  "periodLabelBase": "closing"
}'::jsonb)
on conflict (id) do nothing;

-- ───────────────────────────────────────────────
-- 最初の管理者（総務）の設定
-- ───────────────────────────────────────────────
-- 1) まずアプリ（または Supabase の Authentication）でサインアップしてユーザーを作成
-- 2) 下の 'you@example.com' を自分のメールに変更し、コメントを外して実行
--
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'you@example.com');
