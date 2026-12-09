-- Build the Person game plan. Additive schema only; apply through the approved preview workflow.
create or replace function public.btp_text_is_safe(value text)
returns boolean
language sql
immutable
as $$
  select value is null or (
    value !~ '\d{3}-?\d{2}-?\d{4}'
    and value !~ '(\d[ -]?){13,19}'
    and value !~* '(password|passcode|login|account\s*(number|credential)|routing\s*number|full\s*credit\s*report|exact\s*balance|bank\s*account)'
    and position(chr(8211) in value) = 0
    and position(chr(8212) in value) = 0
  );
$$;
revoke all on function public.btp_text_is_safe(text) from public, anon;
grant execute on function public.btp_text_is_safe(text) to authenticated, service_role;

create table if not exists public.btp_tracks (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z][a-z0-9_]{1,48}$'),
  title text not null check (char_length(title) between 1 and 80),
  summary text not null default '' check (char_length(summary) <= 400),
  sort_order int not null default 0,
  is_active boolean not null default true,
  is_system boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint btp_tracks_title_safe check (public.btp_text_is_safe(title)),
  constraint btp_tracks_summary_safe check (public.btp_text_is_safe(summary)),
  unique (agency_id, slug),
  unique (id, agency_id)
);

create table if not exists public.btp_step_templates (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  track_id uuid not null,
  path text,
  slug text not null check (slug ~ '^[a-z][a-z0-9_]{1,64}$'),
  title text not null check (char_length(title) between 1 and 140),
  detail text not null default '' check (char_length(detail) <= 1000),
  why_it_matters text not null default '' check (char_length(why_it_matters) <= 500),
  sort_order int not null default 0,
  default_due_offset_days int check (default_due_offset_days is null or default_due_offset_days between 0 and 730),
  link_target text check (link_target is null or link_target in ('credit_reports', 'resources', 'agent_portal', 'contracting')),
  is_placeholder boolean not null default false,
  is_active boolean not null default true,
  is_system boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint btp_step_templates_path_safe check (public.btp_text_is_safe(path)),
  constraint btp_step_templates_title_safe check (public.btp_text_is_safe(title)),
  constraint btp_step_templates_detail_safe check (public.btp_text_is_safe(detail)),
  constraint btp_step_templates_why_safe check (public.btp_text_is_safe(why_it_matters)),
  unique (track_id, slug),
  unique (id, agency_id),
  foreign key (track_id, agency_id) references public.btp_tracks(id, agency_id) on delete cascade
);

create table if not exists public.btp_checklist_templates (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  step_template_id uuid not null,
  label text not null check (char_length(label) between 1 and 200),
  sort_order int not null default 0,
  is_required boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint btp_checklist_templates_label_safe check (public.btp_text_is_safe(label)),
  unique (id, agency_id),
  unique (step_template_id, label),
  foreign key (step_template_id, agency_id) references public.btp_step_templates(id, agency_id) on delete cascade
);

create table if not exists public.btp_step_resources (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  step_template_id uuid not null,
  content_id uuid references public.financial_success_content(id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  href text not null check (href ~ '^https://'),
  is_partner boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint btp_step_resources_title_safe check (public.btp_text_is_safe(title)),
  foreign key (step_template_id, agency_id) references public.btp_step_templates(id, agency_id) on delete cascade
);

create table if not exists public.btp_agent_plans (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  focus_track_id uuid,
  weekly_commitment_minutes int check (weekly_commitment_minutes in (15, 30, 60)),
  share_progress_with_manager boolean not null default false,
  share_notes_with_manager boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (agency_id, user_id),
  foreign key (focus_track_id) references public.btp_tracks(id) on delete set null
);

create table if not exists public.btp_step_progress (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  step_template_id uuid not null,
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'done', 'skipped')),
  due_date date,
  started_at timestamptz,
  completed_at timestamptz,
  agent_note text,
  updated_at timestamptz not null default now(),
  primary key (agency_id, user_id, step_template_id),
  constraint btp_agent_note_len check (agent_note is null or char_length(agent_note) <= 500),
  constraint btp_agent_note_safe check (public.btp_text_is_safe(agent_note)),
  foreign key (step_template_id, agency_id) references public.btp_step_templates(id, agency_id) on delete cascade
);

create table if not exists public.btp_checklist_progress (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  checklist_template_id uuid not null,
  completed boolean not null default false,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (agency_id, user_id, checklist_template_id),
  foreign key (checklist_template_id, agency_id) references public.btp_checklist_templates(id, agency_id) on delete cascade
);

create table if not exists public.btp_manager_notes (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  agent_user_id uuid not null references auth.users(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  step_template_id uuid,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  constraint btp_manager_notes_body_safe check (public.btp_text_is_safe(body)),
  foreign key (step_template_id, agency_id) references public.btp_step_templates(id, agency_id) on delete cascade
);

create table if not exists public.btp_upline_links (
  agency_id uuid not null references public.agencies(id) on delete cascade,
  agent_user_id uuid not null references auth.users(id) on delete cascade,
  upline_user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (agency_id, agent_user_id),
  check (agent_user_id <> upline_user_id)
);

create index if not exists btp_step_templates_agency_track_sort_idx
  on public.btp_step_templates (agency_id, track_id, sort_order);
create index if not exists btp_checklist_templates_agency_step_sort_idx
  on public.btp_checklist_templates (agency_id, step_template_id, sort_order);
create index if not exists btp_step_progress_agency_user_status_idx
  on public.btp_step_progress (agency_id, user_id, status);
create index if not exists btp_step_progress_agency_due_date_idx
  on public.btp_step_progress (agency_id, due_date);
create index if not exists btp_manager_notes_agency_agent_created_idx
  on public.btp_manager_notes (agency_id, agent_user_id, created_at desc);

create or replace function public.btp_can_view_agent_progress(target_agency_id uuid, target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_agency_owner(target_agency_id)
    or (
      exists (
        select 1
        from public.agency_memberships m
        where m.agency_id = target_agency_id
          and m.user_id = auth.uid()
          and m.disabled = false
          and m.role in ('admin', 'manager')
      )
      and exists (
        select 1
        from public.btp_agent_plans p
        where p.agency_id = target_agency_id
          and p.user_id = target_user_id
          and p.share_progress_with_manager = true
      )
      and (
        not exists (
          select 1
          from public.btp_upline_links l
          where l.agency_id = target_agency_id
            and l.agent_user_id = target_user_id
        )
        or exists (
          select 1
          from public.btp_upline_links l
          where l.agency_id = target_agency_id
            and l.agent_user_id = target_user_id
            and l.upline_user_id = auth.uid()
        )
      )
    );
$$;
revoke all on function public.btp_can_view_agent_progress(uuid, uuid) from public, anon;
grant execute on function public.btp_can_view_agent_progress(uuid, uuid) to authenticated;

alter table public.btp_tracks enable row level security;
alter table public.btp_step_templates enable row level security;
alter table public.btp_checklist_templates enable row level security;
alter table public.btp_step_resources enable row level security;
alter table public.btp_agent_plans enable row level security;
alter table public.btp_step_progress enable row level security;
alter table public.btp_checklist_progress enable row level security;
alter table public.btp_manager_notes enable row level security;
alter table public.btp_upline_links enable row level security;

revoke all on table public.btp_tracks, public.btp_step_templates, public.btp_checklist_templates,
  public.btp_step_resources, public.btp_agent_plans, public.btp_step_progress,
  public.btp_checklist_progress, public.btp_manager_notes, public.btp_upline_links from anon;

create policy "btp tracks active member read" on public.btp_tracks for select
  using (public.is_agency_member(agency_id) and is_active);
create policy "btp tracks owner manage" on public.btp_tracks for all
  using (public.is_agency_owner(agency_id)) with check (public.is_agency_owner(agency_id));

create policy "btp steps active member read" on public.btp_step_templates for select
  using (public.is_agency_member(agency_id) and is_active);
create policy "btp steps owner manage" on public.btp_step_templates for all
  using (public.is_agency_owner(agency_id)) with check (public.is_agency_owner(agency_id));

create policy "btp checklist active member read" on public.btp_checklist_templates for select
  using (public.is_agency_member(agency_id) and is_active);
create policy "btp checklist owner manage" on public.btp_checklist_templates for all
  using (public.is_agency_owner(agency_id)) with check (public.is_agency_owner(agency_id));

create policy "btp resources active member read" on public.btp_step_resources for select
  using (
    public.is_agency_member(agency_id)
    and exists (
      select 1 from public.btp_step_templates s
      where s.id = step_template_id and s.agency_id = btp_step_resources.agency_id and s.is_active
    )
  );
create policy "btp resources owner manage" on public.btp_step_resources for all
  using (public.is_agency_owner(agency_id)) with check (public.is_agency_owner(agency_id));

create policy "btp plans own or manager read" on public.btp_agent_plans for select
  using (user_id = auth.uid() or public.btp_can_view_agent_progress(agency_id, user_id));
create policy "btp plans own manage" on public.btp_agent_plans for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_agency_member(agency_id));

create policy "btp step progress own or manager read" on public.btp_step_progress for select
  using (user_id = auth.uid() or public.btp_can_view_agent_progress(agency_id, user_id));
create policy "btp step progress own manage" on public.btp_step_progress for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_agency_member(agency_id));

create policy "btp checklist progress own or manager read" on public.btp_checklist_progress for select
  using (user_id = auth.uid() or public.btp_can_view_agent_progress(agency_id, user_id));
create policy "btp checklist progress own manage" on public.btp_checklist_progress for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_agency_member(agency_id));

create policy "btp manager notes scoped read" on public.btp_manager_notes for select
  using (
    agent_user_id = auth.uid()
    or author_user_id = auth.uid()
    or public.btp_can_view_agent_progress(agency_id, agent_user_id)
  );
create policy "btp manager notes staff insert" on public.btp_manager_notes for insert
  with check (
    exists (
      select 1 from public.agency_memberships m
      where m.agency_id = btp_manager_notes.agency_id
        and m.user_id = auth.uid()
        and m.disabled = false
        and m.role in ('owner', 'admin', 'manager')
    )
    and public.btp_can_view_agent_progress(agency_id, agent_user_id)
  );
create policy "btp manager notes author delete" on public.btp_manager_notes for delete
  using (author_user_id = auth.uid());

create policy "btp upline links scoped read" on public.btp_upline_links for select
  using (
    public.is_agency_owner(agency_id)
    or agent_user_id = auth.uid()
    or upline_user_id = auth.uid()
  );
create policy "btp upline links owner manage" on public.btp_upline_links for all
  using (public.is_agency_owner(agency_id)) with check (public.is_agency_owner(agency_id));
