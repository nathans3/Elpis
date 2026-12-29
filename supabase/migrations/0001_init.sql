-- ===========================================================================
-- Elpis EB-1A Petition Builder - initial schema
-- Security model: every row is owned (directly or transitively) by an
-- authenticated user. Row-Level Security enforces that a user can only read or
-- write their own petitions and everything hanging off them.
-- ===========================================================================

create extension if not exists "pgcrypto";

-- --- Profiles ---------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  field text not null default '',
  locale text not null default 'en' check (locale in ('en', 'ta')),
  consent_accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- --- Petitions --------------------------------------------------------------
create table if not exists public.petitions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  locale text not null default 'en' check (locale in ('en', 'ta')),
  status text not null default 'draft'
    check (status in ('draft', 'assembled', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists petitions_owner_idx on public.petitions (owner_id);

-- --- Evidence items (shared repository) -------------------------------------
create table if not exists public.evidence_items (
  id uuid primary key default gen_random_uuid(),
  petition_id uuid not null references public.petitions (id) on delete cascade,
  title text not null,
  order_index integer not null default 0,
  source text not null default 'user_upload'
    check (source in ('user_upload', 'agent_research')),
  storage_path text,
  mime_type text not null default 'application/pdf',
  byte_size bigint not null default 0,
  checksum text,
  extraction_date date,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'rejected')),
  scan_clean boolean not null default false,
  criterion_keys text[] not null default '{}',
  research_meta jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists evidence_petition_idx
  on public.evidence_items (petition_id, order_index);

-- --- Structured criterion rows ---------------------------------------------
create table if not exists public.evidence_rows (
  id uuid primary key default gen_random_uuid(),
  petition_id uuid not null references public.petitions (id) on delete cascade,
  criterion_key text not null,
  table_key text not null,
  row_index integer not null default 0,
  values jsonb not null default '{}'::jsonb,
  evidence_item_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists evidence_rows_petition_idx
  on public.evidence_rows (petition_id, criterion_key, table_key, row_index);

-- --- Free-form criterion inputs --------------------------------------------
create table if not exists public.criterion_inputs (
  petition_id uuid not null references public.petitions (id) on delete cascade,
  criterion_key text not null,
  values jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (petition_id, criterion_key)
);

-- --- Generated section drafts ----------------------------------------------
create table if not exists public.section_drafts (
  petition_id uuid not null references public.petitions (id) on delete cascade,
  criterion_key text not null,
  status text not null default 'empty',
  blocks jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  generator_version text not null default '',
  updated_at timestamptz not null default now(),
  primary key (petition_id, criterion_key)
);

-- --- Audit log --------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  petition_id uuid references public.petitions (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_petition_idx on public.audit_logs (petition_id);

-- ===========================================================================
-- Row-Level Security
-- ===========================================================================
alter table public.profiles enable row level security;
alter table public.petitions enable row level security;
alter table public.evidence_items enable row level security;
alter table public.evidence_rows enable row level security;
alter table public.criterion_inputs enable row level security;
alter table public.section_drafts enable row level security;
alter table public.audit_logs enable row level security;

-- Helper: is the given petition owned by the current user?
create or replace function public.owns_petition(pid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.petitions p
    where p.id = pid and p.owner_id = auth.uid()
  );
$$;

-- Profiles: a user manages only their own profile row.
drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

-- Petitions: owner-only.
drop policy if exists petitions_owner on public.petitions;
create policy petitions_owner on public.petitions
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Child tables: access requires ownership of the parent petition.
drop policy if exists evidence_items_owner on public.evidence_items;
create policy evidence_items_owner on public.evidence_items
  for all using (public.owns_petition(petition_id))
  with check (public.owns_petition(petition_id));

drop policy if exists evidence_rows_owner on public.evidence_rows;
create policy evidence_rows_owner on public.evidence_rows
  for all using (public.owns_petition(petition_id))
  with check (public.owns_petition(petition_id));

drop policy if exists criterion_inputs_owner on public.criterion_inputs;
create policy criterion_inputs_owner on public.criterion_inputs
  for all using (public.owns_petition(petition_id))
  with check (public.owns_petition(petition_id));

drop policy if exists section_drafts_owner on public.section_drafts;
create policy section_drafts_owner on public.section_drafts
  for all using (public.owns_petition(petition_id))
  with check (public.owns_petition(petition_id));

-- Audit logs: readable by the petition owner; inserts happen server-side.
drop policy if exists audit_logs_owner on public.audit_logs;
create policy audit_logs_owner on public.audit_logs
  for select using (public.owns_petition(petition_id));

-- ===========================================================================
-- Private evidence storage bucket + policies
-- Objects are stored under "{petition_id}/{evidence_id}.pdf". Access is granted
-- only to the owner of the referenced petition.
-- ===========================================================================
insert into storage.buckets (id, name, public)
values ('evidence', 'evidence', false)
on conflict (id) do nothing;

drop policy if exists evidence_objects_read on storage.objects;
create policy evidence_objects_read on storage.objects
  for select using (
    bucket_id = 'evidence'
    and public.owns_petition((storage.foldername(name))[1]::uuid)
  );

drop policy if exists evidence_objects_write on storage.objects;
create policy evidence_objects_write on storage.objects
  for insert with check (
    bucket_id = 'evidence'
    and public.owns_petition((storage.foldername(name))[1]::uuid)
  );

drop policy if exists evidence_objects_delete on storage.objects;
create policy evidence_objects_delete on storage.objects
  for delete using (
    bucket_id = 'evidence'
    and public.owns_petition((storage.foldername(name))[1]::uuid)
  );

-- ===========================================================================
-- New-user hook: create a profile row automatically.
-- ===========================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
