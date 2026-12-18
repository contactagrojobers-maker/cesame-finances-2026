-- À exécuter une seule fois dans Supabase : SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  name text not null,
  role text not null check (role in ('Promoteur','Directeur','Scolarité')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.app_state (
  id smallint primary key check (id = 1),
  document jsonb not null default '{"incomes":[],"expenses":[],"planned":[],"teachers":[],"requests":[],"audit":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.profiles enable row level security;
alter table public.app_state enable row level security;
-- Les données passent uniquement par les API Vercel avec la clé serveur.

-- Ajouté le 18/12/2026 (déjà appliqué sur la base en ligne) :
-- numéro de version pour que deux enregistrements simultanés ne s'écrasent jamais,
-- et historique automatique de chaque version des données pendant 90 jours.
alter table public.app_state add column if not exists version bigint not null default 0;

create table if not exists public.app_state_history (
  version_id bigserial primary key,
  document jsonb not null,
  updated_at timestamptz,
  updated_by uuid,
  saved_at timestamptz not null default now()
);
create index if not exists app_state_history_saved_at_idx on public.app_state_history (saved_at);
alter table public.app_state_history enable row level security;

create or replace function public.archive_app_state() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.document is distinct from new.document then
    insert into public.app_state_history (document, updated_at, updated_by) values (old.document, old.updated_at, old.updated_by);
    delete from public.app_state_history where saved_at < now() - interval '90 days';
  end if;
  return new;
end $$;
revoke execute on function public.archive_app_state() from public, anon, authenticated;

drop trigger if exists app_state_archive on public.app_state;
create trigger app_state_archive before update on public.app_state
for each row execute function public.archive_app_state();
