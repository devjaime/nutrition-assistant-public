-- Postgres 16 or newer. Applied whole at startup: every statement can be repeated safely.
-- Columns called data, summary, email or data_key are sealed with vault.ts. Dates, ids, ticks and prices are in the clear.
create table if not exists meta (key text primary key, value text not null);
create table if not exists households (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique,            -- only the hash of the access key
  data_key text not null,                   -- the household's own key, wrapped with the data key
  lang text not null default 'es' check (lang in ('en', 'es')),
  data text not null,                       -- name, settings and pantry (what the household says it has, for the next menu)
  created_at timestamptz not null default now()
);
create table if not exists people (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  data text not null,                       -- profile and consent: who allowed the use of their data, whether as guardian, and when
  created_at timestamptz not null default now()
);
-- Who sees the health data of someone with their own account: only them, or the whole household.
alter table people add column if not exists sharing text not null default 'private' check (sharing in ('private', 'household'));
create table if not exists labs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  tag text not null, data text not null, date date not null, -- the tag tells one test from another without naming it
  unique (person_id, tag, date)
);
create table if not exists logs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  date date not null, data text not null,
  created_at timestamptz not null default now()
);
create index if not exists logs_person on logs (person_id, date);
create table if not exists weigh_ins (
  person_id uuid not null references people on delete cascade,
  date date not null, data text not null,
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
  date date not null, data text not null,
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
  data text not null, summary text not null, -- the whole menu, and the little that lists need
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
  date date not null, kind text not null check (kind in ('out', 'delivery')), data text not null,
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
alter table activity add column if not exists account_id uuid;

-- Accounts. Emails are sealed and found by their tag; passwords, codes and tokens are only kept as hashes.
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  person_id uuid unique references people on delete cascade, -- who they are in the household
  role text not null check (role in ('owner', 'member')),
  email_tag text not null unique, email text not null,
  password text not null, recovery_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists accounts_household on accounts (household_id);
create table if not exists sessions (
  token_hash text primary key,
  account_id uuid not null references accounts on delete cascade,
  created_at timestamptz not null default now(), used_at timestamptz not null default now()
);
-- Links that work once: for a person to make their account, or to choose a new password.
create table if not exists invitations (
  token_hash text primary key,
  household_id uuid not null references households on delete cascade,
  person_id uuid references people on delete cascade,
  account_id uuid references accounts on delete cascade,
  expires_at timestamptz not null,
  check ((person_id is null) <> (account_id is null))
);
-- The plan of each household. Without a row, or without a kind, it is on the free one. No payment data is kept here.
create table if not exists subscriptions (
  household_id uuid primary key references households on delete cascade,
  kind text check (kind in ('trial', 'gift')), until date, -- empty until = without an end
  trial_used boolean not null default false,
  created_at timestamptz not null default now(), changed_at timestamptz not null default now()
);
-- To limit attempts. The bucket is a tag of the address or the email, never the address itself.
create table if not exists attempts (bucket text not null, at timestamptz not null default now());
create index if not exists attempts_bucket on attempts (bucket, at);
-- Phones that get notifications, each one for one person.
create table if not exists push_devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households on delete cascade,
  person_id uuid not null references people on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null,
  lang text not null check (lang in ('en', 'es')),
  choices jsonb not null,                   -- which reminders and at what time
  changed_at timestamptz not null, created_at timestamptz not null default now()
);
-- With accounts, the session that turned them on: when it ends, the phone is forgotten.
alter table push_devices add column if not exists session_hash text references sessions on delete cascade;
-- So that no reminder goes out twice. Kept for a week.
create table if not exists push_sent (
  device_id uuid not null references push_devices on delete cascade,
  date date not null, kind text not null,
  primary key (device_id, date, kind)
);
-- Keys the app makes for itself, such as the pair that signs notifications.
create table if not exists app_keys (name text primary key, value jsonb not null); -- sealed, as a JSON string
-- Entering with Google: a tag of that account's id. Someone who only uses Google has no password or recovery code.
alter table accounts add column if not exists google_tag text unique;
alter table accounts alter column password drop not null, alter column recovery_hash drop not null;
-- When someone who made their own household accepted the privacy notice.
alter table accounts add column if not exists agreed_on date;
