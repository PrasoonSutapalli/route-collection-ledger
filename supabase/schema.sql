-- Route Collection Ledger Schema for Supabase (Postgres)
-- Supports dynamic user cities, 4-char Customer IDs, ID templates, and 28-day retention.

create extension if not exists pgcrypto;

-- 1. User Settings table (stores Customer ID template)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  customer_id_template text not null default 'C0##' check (
    customer_id_template ~ '^[A-Z#][A-Z0-9#][0-9#]{2}$'
  ),
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "Users manage own settings" on public.user_settings;
create policy "Users manage own settings"
  on public.user_settings
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Cities table (user can add new cities and rename cities)
create table if not exists public.cities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists cities_user_name_idx
  on public.cities (user_id, lower(trim(name)));

alter table public.cities enable row level security;

drop policy if exists "Users manage own cities" on public.cities;
create policy "Users manage own cities"
  on public.cities
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Customers table
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  city text not null check (char_length(trim(city)) > 0),
  customer_code text check (
    customer_code is null or customer_code ~ '^[A-Z][A-Z0-9][0-9]{2}$'
  ),
  name text not null check (char_length(trim(name)) > 0),
  opening_balance numeric(12, 2) not null default 0,
  phone text default '',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migrate existing customers table if it was created with older fixed city list
alter table public.customers drop constraint if exists customers_city_check;
alter table public.customers add column if not exists customer_code text;
alter table public.customers drop constraint if exists customers_city_nonempty;
alter table public.customers add constraint customers_city_nonempty
  check (char_length(trim(city)) > 0);
alter table public.customers drop constraint if exists customers_customer_code_check;
alter table public.customers add constraint customers_customer_code_check
  check (customer_code is null or customer_code ~ '^[A-Z][A-Z0-9][0-9]{2}$');

-- Prevent duplicate customer names within the same city for the same user (case-insensitive)
create unique index if not exists customers_user_city_name_idx
  on public.customers (user_id, city, lower(trim(name)));

-- Prevent duplicate 4-char customer IDs per user
create unique index if not exists customers_user_code_idx
  on public.customers (user_id, upper(customer_code))
  where customer_code is not null;

-- 4. Transactions table (Debit increases balance owed; Credit = payment collected reduces balance)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  type text not null check (type in ('debit', 'credit')),
  amount numeric(12, 2) not null check (amount > 0),
  note text default '',
  tx_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists transactions_customer_idx
  on public.transactions (customer_id, tx_date desc, created_at desc);

-- 5. Automatic updated_at trigger on customers
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row
  execute function public.set_updated_at();

-- 6. Enable Row Level Security (RLS)
alter table public.customers enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "Users manage own customers" on public.customers;
create policy "Users manage own customers"
  on public.customers
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own transactions" on public.transactions;
create policy "Users manage own transactions"
  on public.transactions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 7. Atomic city rename RPC (updates both cities table and all customers in that city)
create or replace function public.rename_user_city(p_city_id uuid, p_new_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old_name text;
  v_clean_new text := trim(coalesce(p_new_name, ''));
  v_conflict boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_clean_new) = 0 then
    raise exception 'City name cannot be empty';
  end if;

  select name into v_old_name
  from public.cities
  where id = p_city_id and user_id = v_uid;

  if v_old_name is null then
    raise exception 'City not found';
  end if;

  select exists(
    select 1 from public.cities
    where user_id = v_uid
      and id <> p_city_id
      and lower(trim(name)) = lower(v_clean_new)
  ) into v_conflict;

  if v_conflict then
    raise exception 'City "%" already exists', v_clean_new;
  end if;

  update public.cities
  set name = v_clean_new
  where id = p_city_id and user_id = v_uid;

  update public.customers
  set city = v_clean_new
  where user_id = v_uid and city = v_old_name;

  return jsonb_build_object('id', p_city_id, 'old_name', v_old_name, 'new_name', v_clean_new);
end;
$$;

revoke all on function public.rename_user_city(uuid, text) from public, anon;
grant execute on function public.rename_user_city(uuid, text) to authenticated;

-- 8. Automatic 4-week (28-day) transaction retention with Opening Balance roll-up
create or replace function public.prune_user_old_transactions(p_retention_days integer default 28)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cutoff date := current_date - greatest(p_retention_days, 1);
  v_updated_customers integer := 0;
  v_deleted_tx integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  with expired as (
    select
      t.id,
      t.customer_id,
      case when t.type = 'debit' then t.amount else -t.amount end as signed_amount
    from public.transactions t
    where t.user_id = v_uid
      and t.tx_date < v_cutoff
  ),
  per_customer as (
    select
      customer_id,
      sum(signed_amount) as net_delta
    from expired
    group by customer_id
  ),
  upd as (
    update public.customers c
    set opening_balance = round((c.opening_balance + p.net_delta)::numeric, 2)
    from per_customer p
    where c.id = p.customer_id
      and c.user_id = v_uid
    returning c.id
  ),
  del as (
    delete from public.transactions t
    using expired e
    where t.id = e.id
      and t.user_id = v_uid
    returning t.id
  )
  select
    (select count(*) from upd),
    (select count(*) from del)
  into v_updated_customers, v_deleted_tx;

  return jsonb_build_object(
    'cutoff_date', v_cutoff,
    'updated_customers', v_updated_customers,
    'deleted_transactions', v_deleted_tx
  );
end;
$$;

revoke all on function public.prune_user_old_transactions(integer) from public, anon;
grant execute on function public.prune_user_old_transactions(integer) to authenticated;

create or replace function public.prune_all_old_transactions(p_retention_days integer default 28)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff date := current_date - greatest(p_retention_days, 1);
begin
  with expired as (
    select
      t.id,
      t.customer_id,
      case when t.type = 'debit' then t.amount else -t.amount end as signed_amount
    from public.transactions t
    where t.tx_date < v_cutoff
  ),
  per_customer as (
    select
      customer_id,
      sum(signed_amount) as net_delta
    from expired
    group by customer_id
  ),
  upd as (
    update public.customers c
    set opening_balance = round((c.opening_balance + p.net_delta)::numeric, 2)
    from per_customer p
    where c.id = p.customer_id
    returning c.id
  )
  delete from public.transactions t
  using expired e
  where t.id = e.id;
end;
$$;

revoke all on function public.prune_all_old_transactions(integer) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'prune-transactions-4-weeks',
      '15 0 * * *',
      'select public.prune_all_old_transactions(28);'
    );
  end if;
end;
$$;
