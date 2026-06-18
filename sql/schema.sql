-- 勤怠表 スキーマ（Supabase / PostgreSQL）
-- Supabase ダッシュボード → SQL Editor に貼り付けて実行してください。
-- 実行順：schema.sql → rls.sql → seed.sql

create extension if not exists pgcrypto;

-- プロフィール（auth.users と 1:1）
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'employee' check (role in ('employee','admin')),
  scheduled_work_minutes int not null default 480,
  work_start text not null default '09:00',
  work_end text not null default '18:00',
  break_minutes int not null default 60,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 日次レコード（1人1日1行）
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  work_date date not null,
  category text not null default 'work',
  clock_in text default '',
  clock_out text default '',
  break_minutes int not null default 0,
  note text default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (user_id, work_date)
);
create index if not exists idx_att_user_date on public.attendance_records(user_id, work_date);

-- 月度ステータス（提出・承認）
create table if not exists public.period_status (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  period text not null,                  -- 'YYYY-MM'（締め月）
  status text not null default 'draft' check (status in ('draft','submitted','approved')),
  approved_by uuid,
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, period)
);

-- 修正履歴（監査ログ）
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null,
  changed_by uuid,
  work_date date,
  field text,
  old_value text,
  new_value text,
  changed_at timestamptz not null default now()
);
create index if not exists idx_audit_user on public.audit_logs(target_user_id, work_date);

-- 会社設定（1 行のみ。設定オブジェクトを jsonb で保持）
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ── 関数 ──

-- 管理者（総務）判定。RLS から使用。
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- 締め月（'YYYY-MM'）。16日始まり〜15日締め（日>15 は翌月度）。
create or replace function public.period_of(d date)
returns text language sql immutable as $$
  select to_char(case when extract(day from d) > 15 then (d + interval '1 month') else d end, 'YYYY-MM');
$$;

-- 当該日が属する月度が承認済みか。
create or replace function public.is_period_approved(p_user uuid, d date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.period_status
    where user_id = p_user and period = public.period_of(d) and status = 'approved'
  );
$$;

-- ── トリガー ──

-- サインアップ時に profiles を自動作成（既定 role=employee）。
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), 'employee')
  on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- role 昇格の防止（管理者以外は自分の role を変更できない）。
-- サーバ側 SQL（auth.uid() が null）からの promote は許可。
create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.role is distinct from old.role and not public.is_admin() then
    raise exception '権限がありません（role の変更は管理者のみ）';
  end if;
  return new;
end; $$;
drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before update on public.profiles for each row execute function public.guard_profile_role();

-- 承認は管理者のみ。承認済み月度の変更も管理者のみ。
create or replace function public.guard_period_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.status = 'approved' or (tg_op = 'UPDATE' and old.status = 'approved') then
      raise exception '承認操作は管理者（総務）のみ可能です';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists trg_guard_period_status on public.period_status;
create trigger trg_guard_period_status
  before insert or update on public.period_status for each row execute function public.guard_period_status();
