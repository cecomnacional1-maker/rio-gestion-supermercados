create extension if not exists pgcrypto;

create table if not exists public.regions (
  id bigint generated always as identity primary key,
  name text not null unique
);

create table if not exists public.stores (
  id bigint generated always as identity primary key,
  name text not null unique,
  region_id bigint not null references public.regions(id) on delete restrict
);

do $$
begin
  create type public.app_role as enum (
    'admin',
    'coordinator',
    'supervisor',
    'operator',
    'cecom'
  );
exception
  when duplicate_object then null;
end
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  full_name text not null,
  role public.app_role not null,
  region_id bigint references public.regions(id) on delete restrict,
  store_id bigint references public.stores(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_scope check (
    (role = 'admin' and region_id is null and store_id is null)
    or (role = 'coordinator' and region_id is not null and store_id is null)
    or (role = 'supervisor' and store_id is not null)
    or (role = 'operator' and store_id is not null)
    or (role = 'cecom')
  )
);

create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  store_id bigint not null references public.stores(id) on delete restrict,
  operator_id uuid not null references public.profiles(id) on delete restrict,
  position text not null default 'operator'
    check (position in ('inspector', 'operator', 'supervisor')),
  start_time time not null,
  end_time time not null,
  attendance text not null default 'pendiente'
    check (attendance in ('pendiente', 'presente', 'tarde', 'ausente', 'permiso')),
  attendance_updated_at timestamptz,
  attendance_updated_by uuid references public.profiles(id) on delete restrict,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_shift check (start_time <> end_time)
);

alter table public.schedules
  add column if not exists position text not null default 'operator'
  check (position in ('inspector', 'operator', 'supervisor'));

create table if not exists public.inspector_goals (
  id bigint generated always as identity primary key,
  store_id bigint not null references public.stores(id) on delete restrict,
  start_time time not null,
  end_time time not null,
  target_count integer not null check (target_count between 0 and 99),
  created_by uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inspector_goal_time_check check (start_time <> end_time),
  constraint inspector_goal_unique unique (store_id, start_time, end_time)
);

create table if not exists public.user_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.activity_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('login', 'insert', 'update', 'delete')),
  table_name text not null,
  record_id text not null,
  store_id bigint references public.stores(id) on delete set null,
  region_id bigint references public.regions(id) on delete set null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists schedules_date_store_idx on public.schedules(date, store_id);
create index if not exists schedules_operator_idx on public.schedules(operator_id, date);
create index if not exists inspector_goals_store_idx on public.inspector_goals(store_id);
create index if not exists user_presence_last_seen_idx on public.user_presence(last_seen_at desc);
create index if not exists activity_audit_created_at_idx on public.activity_audit(created_at desc);
create index if not exists activity_audit_store_created_idx on public.activity_audit(store_id, created_at desc);

insert into public.regions (name) values
  ('Capital'), ('Oriental'), ('Insular'), ('Occidental')
on conflict (name) do nothing;

insert into public.stores (name, region_id)
select store.name, region.id
from (
  values
    ('El Marqués', 'Capital'), ('Paraíso', 'Capital'), ('Recreo', 'Capital'),
    ('La Candelaria', 'Capital'), ('Guarenas', 'Capital'), ('Guatire', 'Capital'),
    ('Los Campitos', 'Capital'), ('Los Palos Grandes', 'Capital'),
    ('Lomas del Sol', 'Capital'), ('Cigarral', 'Capital'), ('Charallave', 'Capital'),
    ('Plaza Mayor (Lechería)', 'Oriental'), ('Puente Real', 'Oriental'),
    ('Valle de la Pascua', 'Oriental'), ('Puerto Ordaz', 'Oriental'),
    ('Maturín Juanico', 'Oriental'), ('Maturín Tipuro', 'Oriental'),
    ('Juan Bautista', 'Insular'), ('Playa El Ángel', 'Insular'),
    ('Terranova', 'Insular'), ('Juan Griego', 'Insular'),
    ('Sambil Margarita', 'Insular'), ('31 de Julio', 'Insular'),
    ('Barquisimeto', 'Occidental')
) as store(name, region_name)
join public.regions as region on region.name = store.region_name
on conflict (name) do nothing;

create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select p.* from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.touch_presence()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  heartbeat_at timestamptz := clock_timestamp();
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles
    where id = auth.uid() and active
  ) then
    raise exception 'Active authenticated profile required';
  end if;

  insert into public.user_presence (user_id, last_seen_at)
  values (auth.uid(), heartbeat_at)
  on conflict (user_id) do update
    set last_seen_at = excluded.last_seen_at;

  return heartbeat_at;
end;
$$;

create or replace function public.capture_activity_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_record jsonb;
  new_record jsonb;
  changed_record jsonb;
  row_id text;
  affected_store_id bigint;
  affected_region_id bigint;
begin
  if tg_op <> 'INSERT' then
    old_record := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_record := to_jsonb(new);
  end if;
  changed_record := coalesce(new_record, old_record);
  row_id := changed_record ->> 'id';
  affected_store_id := nullif(changed_record ->> 'store_id', '')::bigint;
  affected_region_id := nullif(changed_record ->> 'region_id', '')::bigint;

  insert into public.activity_audit (
    actor_id, action, table_name, record_id, store_id, region_id, before_data, after_data
  )
  select auth.uid(), lower(tg_op), tg_table_name, row_id, affected_store_id,
         coalesce(affected_region_id, store.region_id), old_record, new_record
  from (select 1) as singleton
  left join public.stores store on store.id = affected_store_id;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.record_login_event()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  signed_in_profile public.profiles%rowtype;
begin
  select * into signed_in_profile
  from public.profiles
  where id = auth.uid() and active;

  if auth.uid() is null or not found then
    raise exception 'Active authenticated profile required';
  end if;

  insert into public.activity_audit (
    actor_id, action, table_name, record_id, store_id, region_id
  ) values (
    signed_in_profile.id, 'login', 'auth', signed_in_profile.id::text,
    signed_in_profile.store_id, signed_in_profile.region_id
  );
end;
$$;

drop trigger if exists schedules_capture_activity on public.schedules;
create trigger schedules_capture_activity
after insert or update or delete on public.schedules
for each row execute function public.capture_activity_audit();

drop trigger if exists profiles_capture_activity on public.profiles;
create trigger profiles_capture_activity
after insert or update or delete on public.profiles
for each row execute function public.capture_activity_audit();

drop trigger if exists inspector_goals_capture_activity on public.inspector_goals;
create trigger inspector_goals_capture_activity
after insert or update or delete on public.inspector_goals
for each row execute function public.capture_activity_audit();

revoke all on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;
revoke all on function public.record_login_event() from public, anon;
grant execute on function public.record_login_event() to authenticated;

alter table public.regions enable row level security;
alter table public.stores enable row level security;
alter table public.profiles enable row level security;
alter table public.schedules enable row level security;
alter table public.inspector_goals enable row level security;
alter table public.user_presence enable row level security;
alter table public.activity_audit enable row level security;
grant select on public.user_presence, public.activity_audit to authenticated;

drop policy if exists "profiles_read_access" on public.profiles;
drop policy if exists "profiles_admin_manage" on public.profiles;
drop policy if exists "regions_read" on public.regions;
drop policy if exists "stores_read" on public.stores;
drop policy if exists "schedules_read" on public.schedules;
drop policy if exists "schedules_write" on public.schedules;
drop policy if exists "inspector_goals_read" on public.inspector_goals;
drop policy if exists "inspector_goals_manage" on public.inspector_goals;
drop policy if exists "user_presence_read_scope" on public.user_presence;
drop policy if exists "activity_audit_read_scope" on public.activity_audit;

create policy "profiles_read_access" on public.profiles
for select using (
  id = auth.uid()
  or (select role from public.current_profile()) = 'admin'
  or (select role from public.current_profile()) = 'cecom'
  or (
    (select role from public.current_profile()) = 'coordinator'
    and region_id = (select region_id from public.current_profile())
  )
  or (
    (select role from public.current_profile()) = 'supervisor'
    and store_id = (select store_id from public.current_profile())
  )
);

create policy "profiles_admin_manage" on public.profiles
for all using ((select role from public.current_profile()) = 'admin')
with check ((select role from public.current_profile()) = 'admin');

create policy "regions_read" on public.regions
for select using (auth.uid() is not null);

create policy "stores_read" on public.stores
for select using (auth.uid() is not null);

create policy "schedules_read" on public.schedules
for select using (
  exists (
    select 1
    from public.profiles viewer
    join public.stores store on store.id = schedules.store_id
    where viewer.id = auth.uid()
      and viewer.active
      and (
        viewer.role in ('admin', 'cecom')
        or (viewer.role = 'coordinator' and store.region_id = viewer.region_id)
        or (viewer.role = 'supervisor' and store.id = viewer.store_id)
        or (viewer.role = 'operator' and schedules.operator_id = viewer.id)
      )
  )
);

create policy "schedules_write" on public.schedules
for all using (
  exists (
    select 1
    from public.profiles editor
    join public.stores store on store.id = schedules.store_id
    where editor.id = auth.uid()
      and editor.active
      and (
        editor.role = 'admin'
        or (editor.role = 'coordinator' and store.region_id = editor.region_id)
        or (editor.role = 'supervisor' and store.id = editor.store_id)
      )
  )
)
with check (
  exists (
    select 1
    from public.profiles editor
    join public.stores store on store.id = schedules.store_id
    where editor.id = auth.uid()
      and editor.active
      and (
        editor.role = 'admin'
        or (editor.role = 'coordinator' and store.region_id = editor.region_id)
        or (editor.role = 'supervisor' and store.id = editor.store_id)
      )
  )
);

create policy "inspector_goals_read" on public.inspector_goals
for select using (
  exists (
    select 1
    from public.profiles viewer
    join public.stores store on store.id = inspector_goals.store_id
    where viewer.id = auth.uid()
      and viewer.active
      and (
        viewer.role in ('admin', 'cecom')
        or (
          viewer.role = 'coordinator'
          and coalesce(activity_audit.region_id, store.region_id) = viewer.region_id
        )
        or (viewer.role = 'supervisor' and store.id = viewer.store_id)
      )
  )
);

create policy "inspector_goals_manage" on public.inspector_goals
for all using (
  exists (
    select 1 from public.profiles editor
    where editor.id = auth.uid()
      and editor.active
      and editor.role = 'admin'
  )
)
with check (
  exists (
    select 1 from public.profiles editor
    where editor.id = auth.uid()
      and editor.active
      and editor.role = 'admin'
  )
);

create policy "user_presence_read_scope" on public.user_presence
for select using (
  exists (
    select 1
    from public.profiles viewer
    join public.profiles member on member.id = user_presence.user_id
    where viewer.id = auth.uid()
      and viewer.active
      and member.active
      and (
        viewer.role in ('admin', 'cecom')
        or (viewer.role = 'coordinator' and member.region_id = viewer.region_id)
        or (viewer.role = 'supervisor' and member.store_id = viewer.store_id)
        or (viewer.role = 'operator' and member.id = viewer.id)
      )
  )
);

create policy "activity_audit_read_scope" on public.activity_audit
for select using (
  exists (
    select 1
    from public.profiles viewer
    left join public.stores store on store.id = activity_audit.store_id
    where viewer.id = auth.uid()
      and viewer.active
      and (
        viewer.role in ('admin', 'cecom')
        or (viewer.role = 'coordinator' and store.region_id = viewer.region_id)
        or (viewer.role = 'supervisor' and store.id = viewer.store_id)
      )
  )
);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_presence'
    ) then
      alter publication supabase_realtime add table public.user_presence;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_audit'
    ) then
      alter publication supabase_realtime add table public.activity_audit;
    end if;
  end if;
end
$$;
