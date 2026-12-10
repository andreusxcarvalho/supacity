-- Public city data; every mutation goes through the owner-aware RPCs below.
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create function app_private.valid_building_design(p_design jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_design) = 'object'
    and p_design ?& array['kind', 'color', 'roofColor', 'accentColor', 'floors', 'roof', 'decoration', 'sign']
    and p_design - array['kind', 'color', 'roofColor', 'accentColor', 'floors', 'roof', 'decoration', 'sign'] = '{}'::jsonb
    and jsonb_typeof(p_design -> 'kind') = 'string'
    and p_design ->> 'kind' in ('house', 'shop', 'tower', 'pavilion')
    and jsonb_typeof(p_design -> 'color') = 'string'
    and p_design ->> 'color' ~ '^#[0-9a-fA-F]{6}$'
    and jsonb_typeof(p_design -> 'roofColor') = 'string'
    and p_design ->> 'roofColor' ~ '^#[0-9a-fA-F]{6}$'
    and jsonb_typeof(p_design -> 'accentColor') = 'string'
    and p_design ->> 'accentColor' ~ '^#[0-9a-fA-F]{6}$'
    and jsonb_typeof(p_design -> 'floors') = 'number'
    and p_design ->> 'floors' ~ '^[1-5]$'
    and jsonb_typeof(p_design -> 'roof') = 'string'
    and p_design ->> 'roof' in ('flat', 'pitched', 'dome')
    and jsonb_typeof(p_design -> 'decoration') = 'string'
    and p_design ->> 'decoration' in ('garden', 'solar', 'chimney', 'none')
    and jsonb_typeof(p_design -> 'sign') = 'string'
    and char_length(p_design ->> 'sign') <= 18
    and p_design ->> 'sign' !~ '[[:cntrl:]]',
    false
  );
$$;
revoke all on function app_private.valid_building_design(jsonb) from public, anon, authenticated;

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  plot integer not null unique check (plot between 0 and 35),
  owner_id uuid unique references auth.users(id) on delete cascade,
  creator_name text not null check (char_length(btrim(creator_name)) between 1 and 40 and creator_name !~ '[[:cntrl:]]'),
  name text not null check (char_length(btrim(name)) between 1 and 60 and name !~ '[[:cntrl:]]'),
  prompt text not null check (char_length(btrim(prompt)) between 3 and 300),
  design jsonb not null check (app_private.valid_building_design(design)),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  constraint buildings_owner_or_demo check ((is_demo and owner_id is null) or (not is_demo and owner_id is not null))
);

alter table public.buildings enable row level security;
revoke all on public.buildings from public, anon, authenticated;
grant select on public.buildings to anon, authenticated;
create policy "Anyone can view the city" on public.buildings for select to anon, authenticated using (true);

create function app_private.validate_building_input(p_creator_name text, p_name text, p_prompt text, p_design jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_creator_name is null or char_length(btrim(p_creator_name)) not between 1 and 40
      or p_creator_name ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Creator name must contain 1–40 characters.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 60 or p_name ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'Building name must contain 1–60 characters.';
  end if;
  if p_prompt is null or char_length(btrim(p_prompt)) not between 3 and 300 then
    raise exception using errcode = '22023', message = 'Describe your building in 3–300 characters.';
  end if;
  if not app_private.valid_building_design(p_design) then
    raise exception using errcode = '22023', message = 'The building design is invalid.';
  end if;
end;
$$;
revoke all on function app_private.validate_building_input(text, text, text, jsonb) from public, anon, authenticated;

create function public.claim_plot(p_plot integer, p_creator_name text, p_name text, p_prompt text, p_design jsonb)
returns public.buildings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_building public.buildings;
begin
  if v_owner is null then
    raise exception using errcode = '42501', message = 'Sign in before claiming a plot.';
  end if;
  if p_plot is null or p_plot not between 0 and 35 then
    raise exception using errcode = '22023', message = 'Choose a plot between 0 and 35.';
  end if;
  perform app_private.validate_building_input(p_creator_name, p_name, p_prompt, p_design);
  -- Serialize all actions for this owner, including concurrent requests for different plots.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supacity:owner:' || v_owner::text, 0));
  if exists (select 1 from public.buildings where owner_id = v_owner) then
    raise exception using errcode = '23505', message = 'You already have a building. Edit it or remove it before claiming another plot.';
  end if;
  begin
    insert into public.buildings (plot, owner_id, creator_name, name, prompt, design)
    values (p_plot, v_owner, btrim(p_creator_name), btrim(p_name), btrim(p_prompt), p_design)
    returning * into v_building;
  exception when unique_violation then
    -- The unique plot index resolves concurrent claims, even across different owners.
    raise exception using errcode = '23505', message = 'That plot has just been claimed. Choose another empty plot.';
  end;
  return v_building;
end;
$$;

create function public.update_my_building(p_name text, p_prompt text, p_design jsonb, p_creator_name text)
returns public.buildings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_building public.buildings;
begin
  if v_owner is null then
    raise exception using errcode = '42501', message = 'Sign in before editing a building.';
  end if;
  perform app_private.validate_building_input(p_creator_name, p_name, p_prompt, p_design);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supacity:owner:' || v_owner::text, 0));
  update public.buildings
  set name = btrim(p_name), prompt = btrim(p_prompt), design = p_design, creator_name = btrim(p_creator_name)
  where owner_id = v_owner and not is_demo
  returning * into v_building;
  if not found then
    raise exception using errcode = 'P0002', message = 'You do not have a building to edit yet.';
  end if;
  return v_building;
end;
$$;

create function public.delete_my_building()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
begin
  if v_owner is null then
    raise exception using errcode = '42501', message = 'Sign in before removing a building.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supacity:owner:' || v_owner::text, 0));
  delete from public.buildings where owner_id = v_owner and not is_demo returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.claim_plot(integer, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.update_my_building(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.delete_my_building() from public, anon, authenticated;
grant execute on function public.claim_plot(integer, text, text, text, jsonb) to authenticated;
grant execute on function public.update_my_building(text, text, jsonb, text) to authenticated;
grant execute on function public.delete_my_building() to authenticated;

-- Private accounting survives user deletion, so global usage cannot be reset by removing an account.
create table app_private.design_requests (
  id bigint generated always as identity primary key,
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index design_requests_owner_time_idx on app_private.design_requests (owner_id, created_at);
create index design_requests_time_idx on app_private.design_requests (created_at);
alter table app_private.design_requests enable row level security;
revoke all on app_private.design_requests from public, anon, authenticated;
revoke all on sequence app_private.design_requests_id_seq from public, anon, authenticated;

create function public.record_design_request()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_day_start timestamptz := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';
begin
  if v_owner is null then
    raise exception using errcode = '42501', message = 'Sign in before designing a building.';
  end if;
  -- A shared lock protects both counts and the insert as one operation across all users.
  perform pg_catalog.pg_advisory_xact_lock(1946281049, 1);
  delete from app_private.design_requests where created_at < v_now - interval '2 days';
  if (select count(*) from app_private.design_requests where owner_id = v_owner and created_at > v_now - interval '1 hour') >= 8 then
    raise exception using errcode = 'P0001', message = 'Your AI design limit is 8 per hour. Try again later or use the instant design.';
  end if;
  if (select count(*) from app_private.design_requests where created_at >= v_day_start) >= 300 then
    raise exception using errcode = 'P0001', message = 'The city has reached its daily AI design limit. Use the instant design or return tomorrow.';
  end if;
  insert into app_private.design_requests (owner_id, created_at) values (v_owner, v_now);
end;
$$;
revoke all on function public.record_design_request() from public, anon, authenticated;
grant execute on function public.record_design_request() to authenticated;

-- Include the tiny city in Postgres Changes. Public SELECT RLS also applies to subscriptions.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'buildings') then
    alter publication supabase_realtime add table public.buildings;
  end if;
end;
$$;

insert into public.buildings (plot, creator_name, name, prompt, design, is_demo) values
  (7, 'SupaCity', 'Miso Happy', 'A peach ramen shop with a cherry red roof and a tiny rooftop garden.', '{"kind":"shop","color":"#f6b095","roofColor":"#c85853","accentColor":"#f6d475","floors":1,"roof":"flat","decoration":"garden","sign":"MISO HAPPY"}', true),
  (8, 'SupaCity', 'The Greenhouse', 'A sage green garden home filled with plants and warm sunlight.', '{"kind":"house","color":"#a5c5a1","roofColor":"#537e65","accentColor":"#f4d48d","floors":2,"roof":"pitched","decoration":"garden","sign":"GREENHOUSE"}', true),
  (10, 'SupaCity', 'Cloud Nine', 'An airy lavender tower with a sky blue dome and golden details.', '{"kind":"tower","color":"#b9b2db","roofColor":"#879fc5","accentColor":"#efd693","floors":5,"roof":"dome","decoration":"none","sign":"CLOUD NINE"}', true),
  (13, 'SupaCity', 'Daydream Books', 'A buttery yellow bookshop with a blue pitched roof and a chimney.', '{"kind":"shop","color":"#efcd7f","roofColor":"#7196a8","accentColor":"#a46358","floors":2,"roof":"pitched","decoration":"chimney","sign":"DAYDREAM BOOKS"}', true),
  (16, 'SupaCity', 'Peach & Petal', 'A little pink flower pavilion with a terracotta dome and a garden.', '{"kind":"pavilion","color":"#edb4b6","roofColor":"#c47a68","accentColor":"#f1d599","floors":1,"roof":"dome","decoration":"garden","sign":"PEACH & PETAL"}', true),
  (19, 'SupaCity', 'Sunbeam Studio', 'A warm apricot artist home with a pale olive roof and solar panels.', '{"kind":"house","color":"#eab383","roofColor":"#83916c","accentColor":"#f6e0ae","floors":2,"roof":"flat","decoration":"solar","sign":"SUNBEAM"}', true),
  (22, 'SupaCity', 'Bluebird Bakery', 'A powder blue neighborhood bakery with a warm brown roof and chimney.', '{"kind":"shop","color":"#9fc1ce","roofColor":"#997567","accentColor":"#f2cf8c","floors":1,"roof":"pitched","decoration":"chimney","sign":"BLUEBIRD BAKERY"}', true),
  (28, 'SupaCity', 'The Observatory', 'A mint green observatory with a deep teal dome and brass accents.', '{"kind":"pavilion","color":"#a6cfc0","roofColor":"#4c8284","accentColor":"#d9b56a","floors":2,"roof":"dome","decoration":"none","sign":"LOOK UP"}', true);
