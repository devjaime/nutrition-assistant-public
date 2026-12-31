-- Postgres 16 or newer. Applied whole at startup: every statement can be repeated safely.
create table if not exists households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  key_hash text not null unique,            -- only the hash of the access key
  lang text not null default 'es' check (lang in ('en', 'es')),
  settings jsonb not null,                  -- budget, stores, cooking, restaurant dishes
  pantry jsonb,                             -- what the household says it has; used by the next menu
  created_at timestamptz not null default now()
);
create table if not exists people (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  name text not null,
  profile jsonb not null,
  consent jsonb not null,                   -- who allowed the use of their data, whether as guardian, and when
  created_at timestamptz not null default now(),
  unique (household_id, name)
);
create table if not exists labs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  test text not null, value double precision not null, date date not null,
  unique (person_id, test, date)
);
create table if not exists logs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  date date not null, kind text not null, red_flags jsonb, approx_kcal double precision,
  created_at timestamptz not null default now()
);
create index if not exists logs_person on logs (person_id, date);
create table if not exists weigh_ins (
  person_id uuid not null references people on delete cascade,
  date date not null, kg double precision not null,
  primary key (person_id, date)
);
-- Meals of the menu the person says they ate.
create table if not exists meals_done (
  person_id uuid not null references people on delete cascade,
  date date not null, meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  primary key (person_id, date, meal)
);
create table if not exists reflections (
  person_id uuid not null references people on delete cascade,
  date date not null, mood integer not null check (mood between 1 and 5), question text, note text,
  primary key (person_id, date)
);
create table if not exists prices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  food text not null, store text not null, name text not null,
  grams double precision not null, price integer not null, date date not null,
  unique (household_id, store, name)
);
create table if not exists plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  starts_on date not null, ends_on date,    -- empty ends_on = current plan
  input jsonb not null, plan jsonb not null,
  created_at timestamptz not null default now()
);
create unique index if not exists one_current_plan on plans (household_id) where ends_on is null;
create table if not exists purchases (
  plan_id uuid not null references plans on delete cascade,
  week integer not null check (week between 1 and 4), food text not null,
  date date not null, actual_price integer,
  primary key (plan_id, week, food)
);
-- Changes to the food, product and recipe tables that come with the app. Empty data = hidden.
create table if not exists catalog_changes (
  kind text not null check (kind in ('food', 'product', 'recipe')), id text not null,
  data jsonb, updated_at timestamptz not null default now(),
  primary key (kind, id)
);
-- What was done and to what. Never names, weights or health data.
create table if not exists activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null check (actor in ('household', 'admin')),
  action text not null, household_id uuid, target text
);
-- What the family actually paid when eating out or ordering.
create table if not exists eating_out (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  date date not null, kind text not null check (kind in ('out', 'delivery')), cost integer not null, place text,
  created_at timestamptz not null default now()
);
-- The last price each store showed for a product, from the daily check. Without a price, the store no longer has it.
create table if not exists store_prices (
  product_id text primary key, store text not null, price integer, previous_price integer, available boolean not null,
  checked_at timestamptz not null, changed_at timestamptz
);
create table if not exists price_syncs (
  id bigint generated always as identity primary key, store text not null,
  started_at timestamptz not null, finished_at timestamptz,
  status text not null check (status in ('running', 'done', 'blocked', 'failed')),
  checked integer not null default 0, changed integer not null default 0, missing integer not null default 0, unclear integer not null default 0,
  detail text
);
