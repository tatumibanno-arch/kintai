-- 勤怠表 RLS（Row Level Security）ポリシー
-- schema.sql の後に実行してください。
-- 方針：従業員は自分の行のみ／総務(admin)は全員。承認済み月度は従業員は編集不可。

alter table public.profiles          enable row level security;
alter table public.attendance_records enable row level security;
alter table public.period_status     enable row level security;
alter table public.audit_logs        enable row level security;
alter table public.settings          enable row level security;

-- profiles：自分の行 or 管理者
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update using (id = auth.uid() or public.is_admin());

-- attendance_records：参照は自分 or 管理者。書込は「自分 かつ 未承認」or 管理者。
drop policy if exists att_select on public.attendance_records;
create policy att_select on public.attendance_records
  for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists att_write on public.attendance_records;
create policy att_write on public.attendance_records
  for all
  using (public.is_admin() or (user_id = auth.uid() and not public.is_period_approved(user_id, work_date)))
  with check (public.is_admin() or (user_id = auth.uid() and not public.is_period_approved(user_id, work_date)));

-- period_status：自分 or 管理者（承認操作の制限はトリガーで担保）
drop policy if exists ps_select on public.period_status;
create policy ps_select on public.period_status
  for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists ps_write on public.period_status;
create policy ps_write on public.period_status
  for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- audit_logs：参照は自分 or 管理者。挿入は本人の操作としてのみ。
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs
  for select using (target_user_id = auth.uid() or public.is_admin());
drop policy if exists audit_insert on public.audit_logs;
create policy audit_insert on public.audit_logs
  for insert with check (changed_by = auth.uid());

-- settings：参照は全ログインユーザー、更新は管理者のみ。
drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings
  for select using (auth.uid() is not null);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings
  for all using (public.is_admin()) with check (public.is_admin());
