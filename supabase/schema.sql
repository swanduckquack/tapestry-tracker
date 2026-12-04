-- Run this SQL in your Supabase project's SQL Editor to set up Tapestry Tracker.
-- Multi-user mode with Email/Password Auth & Row Level Security (safe to re-run).

create table if not exists public.tapestry_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  colors jsonb not null default '[]'::jsonb,
  grid_rle jsonb not null default '[]'::jsonb,
  completed_count integer not null default 0 check (completed_count >= 0),
  direction text not null default 'bottom-up-serpentine',
  max_chunk_stitches integer not null default 0,
  queue_length integer not null default 5,
  updated_at timestamptz not null default now()
);

-- Upgrade existing table if it was created in single-user mode
alter table public.tapestry_projects
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid();

alter table public.tapestry_projects
  add column if not exists craft_mode text not null default 'tapestry';

alter table public.tapestry_projects
  add column if not exists tracking_mode text not null default 'sections';

create index if not exists idx_tapestry_projects_user_updated
  on public.tapestry_projects (user_id, updated_at desc);

alter table public.tapestry_projects enable row level security;

drop policy if exists "Personal tracker full access" on public.tapestry_projects;
drop policy if exists "Users manage own projects" on public.tapestry_projects;
create policy "Users manage own projects"
  on public.tapestry_projects
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tapestry_projects'
  ) then
    alter publication supabase_realtime add table public.tapestry_projects;
  end if;
end $$;

-- Session & daily progress tracking table (idempotent)
create table if not exists public.tapestry_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  project_id uuid not null references public.tapestry_projects(id) on delete cascade,
  kind text not null default 'timed' check (kind in ('timed', 'daily')),
  date text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_ms bigint not null default 0 check (duration_ms >= 0),
  ranges jsonb not null default '[]'::jsonb,
  stitch_count integer not null default 0 check (stitch_count >= 0),
  start_completed_count integer not null default 0 check (start_completed_count >= 0),
  end_completed_count integer not null default 0 check (end_completed_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.tapestry_sessions
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid();

create index if not exists idx_tapestry_sessions_user_project_date
  on public.tapestry_sessions (user_id, project_id, date desc);

alter table public.tapestry_sessions enable row level security;

drop policy if exists "Personal tracker sessions full access" on public.tapestry_sessions;
drop policy if exists "Users manage own sessions" on public.tapestry_sessions;
create policy "Users manage own sessions"
  on public.tapestry_sessions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tapestry_sessions'
  ) then
    alter publication supabase_realtime add table public.tapestry_sessions;
  end if;
end $$;

-- OPTIONAL ONE-TIME MIGRATION:
-- After signing up your own account in the app, run these two lines (replacing YOUR_USER_UUID
-- from Authentication -> Users) to claim any older rows created before auth was enabled:
--
-- update public.tapestry_projects set user_id = 'YOUR_USER_UUID' where user_id is null;
-- update public.tapestry_sessions set user_id = 'YOUR_USER_UUID' where user_id is null;
