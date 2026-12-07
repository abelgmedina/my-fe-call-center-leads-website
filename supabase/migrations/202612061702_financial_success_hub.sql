-- Phase One Financial Success Hub. REVIEW AND APPLY THROUGH THE APPROVED SUPABASE WORKFLOW; not applied by this change.
-- Intentionally no SSN, credentials, account/routing numbers, full credit reports, identity documents, or exact balances columns.
create table if not exists public.financial_success_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  assessment jsonb not null default '{}'::jsonb,
  roadmap jsonb not null default '[]'::jsonb,
  goal text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_success_goal_safe check (goal is null or (char_length(goal) <= 140 and goal !~* '(password|passcode|account[ ]*(number|credential)|routing[ ]*number|full[ ]*credit[ ]*report|exact[ ]*balance)')),
  constraint financial_success_assessment_object check (jsonb_typeof(assessment) = 'object'),
  constraint financial_success_roadmap_array check (jsonb_typeof(roadmap) = 'array')
);
create table if not exists public.financial_success_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  milestone_id text not null check (milestone_id ~ '^step-[1-9][0-9]?$'),
  completed boolean not null default false,
  note text,
  updated_at timestamptz not null default now(),
  primary key (user_id, milestone_id),
  constraint financial_success_note_safe check (note is null or (char_length(note) <= 280 and note !~* '(password|passcode|account[ ]*(number|credential)|routing[ ]*number|full[ ]*credit[ ]*report|exact[ ]*balance)'))
);
create table if not exists public.financial_success_content (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  summary text not null check (char_length(summary) between 1 and 500),
  category text not null,
  href text not null check (href ~ '^https://'),
  published boolean not null default false,
  created_by uuid not null references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now()
);
-- Owner-curated program and announcement records are deliberately generic and never contain agent financial data.
create table if not exists public.financial_success_programs (
  id uuid primary key default gen_random_uuid(), title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 500), published boolean not null default false,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.financial_success_announcements (
  id uuid primary key default gen_random_uuid(), title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 500), published boolean not null default false,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
alter table public.financial_success_profiles enable row level security;
alter table public.financial_success_progress enable row level security;
alter table public.financial_success_content enable row level security;
alter table public.financial_success_programs enable row level security;
alter table public.financial_success_announcements enable row level security;
-- Agents may only read/write their own non-sensitive preferences and completion state. Owners have no row policy here.
create policy "financial hub own profile" on public.financial_success_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "financial hub own progress" on public.financial_success_progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Published educational content is readable to authenticated users. Owner curation remains bound to the Upline agency owner role.
create policy "financial hub published content" on public.financial_success_content for select using (published = true);
create policy "financial hub owner content management" on public.financial_success_content for all using (
  exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent')
) with check (
  exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent')
);
create policy "financial hub published programs" on public.financial_success_programs for select using (published = true);
create policy "financial hub published announcements" on public.financial_success_announcements for select using (published = true);
create policy "financial hub owner program management" on public.financial_success_programs for all using (exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent')) with check (exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent'));
create policy "financial hub owner announcement management" on public.financial_success_announcements for all using (exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent')) with check (exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent'));
-- Aggregate-only owner insight. SECURITY DEFINER returns counts, never user ids, notes, assessment responses, roadmaps, or goals.
create or replace function public.financial_success_engagement_aggregate()
returns table(started_count bigint, completed_milestone_count bigint, resource_open_count bigint)
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.agency_memberships m join public.agencies a on a.id = m.agency_id where m.user_id = auth.uid() and m.disabled = false and m.role = 'owner' and a.slug = 'upline-agent') then
    raise exception 'owner access required';
  end if;
  return query select (select count(*) from public.financial_success_profiles), (select count(*) from public.financial_success_progress where completed), 0::bigint;
end; $$;
revoke all on function public.financial_success_engagement_aggregate() from public;
grant execute on function public.financial_success_engagement_aggregate() to authenticated;
