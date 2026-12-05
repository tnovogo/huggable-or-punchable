-- Huggable or Punchable: Supabase schema
-- Run once in Supabase > SQL Editor > New query > Run.
-- Security model: every player is an anonymous Supabase user.
--   * Anyone signed in can read visible prompts and aggregate tallies.
--   * Individual votes are private: players read/write only their own.
--   * Players add/delete only their own prompts (max 50 each).
--   * Admins (rows in public.admins) can hide or delete any prompt, and clear votes.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.prompts (
  id          uuid primary key default gen_random_uuid(),
  text        text not null check (char_length(btrim(text)) between 3 and 80),
  created_by  uuid default auth.uid() references auth.users(id) on delete cascade,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index if not exists prompts_text_uniq on public.prompts (lower(btrim(text)));

create table if not exists public.votes (
  prompt_id   uuid not null references public.prompts(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  vote        char(1) not null check (vote in ('h','p')),
  updated_at  timestamptz not null default now(),
  primary key (prompt_id, user_id)
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.prompts enable row level security;
alter table public.votes   enable row level security;
alter table public.admins  enable row level security;   -- no policies: not reachable from the app

-- ---------- helpers ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.enforce_prompt_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.prompts where created_by = new.created_by) >= 50 then
    raise exception 'prompt_limit';
  end if;
  return new;
end $$;

drop trigger if exists prompt_limit on public.prompts;
create trigger prompt_limit before insert on public.prompts
  for each row execute function public.enforce_prompt_limit();

-- Aggregates only; never exposes who voted what.
create or replace function public.get_tallies()
returns table (prompt_id uuid, hugs int, punches int)
language sql stable security definer set search_path = public as $$
  select v.prompt_id,
         count(*) filter (where v.vote = 'h')::int,
         count(*) filter (where v.vote = 'p')::int
  from public.votes v
  join public.prompts p on p.id = v.prompt_id
  where not p.hidden
  group by v.prompt_id;
$$;

create or replace function public.player_count()
returns int language sql stable security definer set search_path = public as $$
  select count(distinct user_id)::int from public.votes;
$$;

-- Admin-only vote removal.
create or replace function public.admin_clear_votes(p_prompt uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  delete from public.votes where prompt_id = p_prompt;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.admin_clear_all_votes()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  delete from public.votes where true;
  get diagnostics n = row_count; return n;
end $$;

revoke execute on function public.admin_clear_votes(uuid), public.admin_clear_all_votes() from public, anon;
grant  execute on function public.admin_clear_votes(uuid), public.admin_clear_all_votes() to authenticated;

revoke execute on function public.is_admin(), public.get_tallies(), public.player_count() from public, anon;
grant  execute on function public.is_admin(), public.get_tallies(), public.player_count() to authenticated;
revoke execute on function public.enforce_prompt_limit() from public, anon, authenticated;

-- ---------- policies: prompts ----------
drop policy if exists "read visible prompts" on public.prompts;
create policy "read visible prompts" on public.prompts
  for select to authenticated using (not hidden or public.is_admin());

drop policy if exists "add own prompts" on public.prompts;
create policy "add own prompts" on public.prompts
  for insert to authenticated with check (created_by = auth.uid() and hidden = false);

drop policy if exists "delete own or admin" on public.prompts;
create policy "delete own or admin" on public.prompts
  for delete to authenticated using (created_by = auth.uid() or public.is_admin());

drop policy if exists "admin moderates" on public.prompts;
create policy "admin moderates" on public.prompts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- policies: votes (own rows only) ----------
drop policy if exists "own votes read"   on public.votes;
drop policy if exists "own votes insert" on public.votes;
drop policy if exists "own votes update" on public.votes;
drop policy if exists "own votes delete" on public.votes;
create policy "own votes read"   on public.votes for select to authenticated using (user_id = auth.uid());
create policy "own votes insert" on public.votes for insert to authenticated with check (user_id = auth.uid());
create policy "own votes update" on public.votes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own votes delete" on public.votes for delete to authenticated using (user_id = auth.uid());

-- ---------- starting options (no owner; only admins can remove) ----------
insert into public.prompts (text, created_by) values
  ('Sarah Weber', null),
  ('Don Weber', null),
  ('Alison Bindl', null),
  ('Dan Bindl', null),
  ('Stacey Novogoratz', null),
  ('Tyler Novogoratz', null),
  ('Holly Spahn', null),
  ('Scott Grosse', null)
on conflict do nothing;

-- ---------- make yourself admin (run AFTER first opening the app) ----------
-- Copy "Your player ID" from the app's Add tab, then run:
-- insert into public.admins (user_id) values ('PASTE-YOUR-PLAYER-ID-HERE');
