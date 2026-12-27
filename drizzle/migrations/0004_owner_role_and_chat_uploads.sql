create type public.app_role as enum ('owner');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users can view their own roles" on public.user_roles
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create table public.chat_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('photo', 'video')),
  name text not null,
  media_type text not null,
  size_bytes bigint not null,
  storage_path text not null,
  plan text not null,
  device_id text,
  network_hash text,
  thread_id uuid,
  created_at timestamptz not null default now()
);
grant all on public.chat_uploads to service_role;
alter table public.chat_uploads enable row level security;
create index chat_uploads_user_idx on public.chat_uploads (user_id, created_at desc);
create index chat_uploads_device_idx on public.chat_uploads (device_id, created_at desc);
create index chat_uploads_network_idx on public.chat_uploads (network_hash, created_at desc);
create index chat_uploads_thread_idx on public.chat_uploads (thread_id);