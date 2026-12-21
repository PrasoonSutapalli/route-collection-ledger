-- Route Collection Ledger Schema for Supabase (Postgres)
-- Run this once in the Supabase SQL Editor (or via Supabase MCP).

create extension if not exists pgcrypto;

-- 1. Customers table
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  city text not null check (
    city in ('G.Madugulu', 'Paderu', 'Madugula', 'Kothakota', 'Chodavaram', 'Jollaput')
  ),
  name text not null check (char_length(trim(name)) > 0),
  opening_balance numeric(12, 2) not null default 0,
  phone text default '',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent duplicate customer names within the same city for the same user (case-insensitive)
create unique index if not exists customers_user_city_name_idx
  on public.customers (user_id, city, lower(trim(name)));

-- 2. Transactions table (Debit increases balance owed; Credit = payment collected reduces balance)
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

-- 3. Automatic updated_at trigger on customers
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

-- 4. Enable Row Level Security (RLS)
alter table public.customers enable row level security;
alter table public.transactions enable row level security;

-- Policies for customers
drop policy if exists "Users manage own customers" on public.customers;
create policy "Users manage own customers"
  on public.customers
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Policies for transactions
drop policy if exists "Users manage own transactions" on public.transactions;
create policy "Users manage own transactions"
  on public.transactions
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Automatic 4-week (28-day) transaction retention with Opening Balance roll-up
-- Rolls expired debits/credits into each customer's opening_balance before deleting
-- so Updated Balance remains 100% accurate.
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

-- Optional server-side background cleanup for pg_cron (if enabled in Supabase)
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

