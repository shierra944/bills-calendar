-- Bill calendar database. Supabase runs this once, from GitHub. (Or paste it into Supabase > SQL Editor and choose Run.)
-- Every row belongs to one account, and row level security lets each account reach only its own rows.

create table public.billers (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (length(id) between 1 and 64),
  name       text not null check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create unique index billers_one_per_name on public.billers (user_id, lower(name));

create table public.bills (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (length(id) between 1 and 64),
  biller_id  text not null,
  due        date not null check (due between '1900-01-01' and '2999-12-31'),
  cents      bigint not null check (cents between 1 and 99999999999),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  -- A biller that still has bills can't be deleted, even from another device.
  foreign key (user_id, biller_id) references public.billers (user_id, id)
);
create index bills_by_biller on public.bills (user_id, biller_id);

create table public.settings (
  user_id  uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$')
);

alter table public.billers  enable row level security;
alter table public.bills    enable row level security;
alter table public.settings enable row level security;

create policy "Own billers" on public.billers for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own bills" on public.bills for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own settings" on public.settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.billers, public.bills, public.settings from anon, authenticated;
grant select, insert, update, delete on public.billers, public.bills, public.settings to authenticated;

-- Everything for the signed-in account in one reply, so it's never cut off by the API's row limit.
create function public.load_calendar() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'billers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.created_at, b.id)
      from public.billers b where b.user_id = (select auth.uid())), '[]'),
    'bills', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'date', b.due, 'billerId', b.biller_id, 'cents', b.cents) order by b.created_at, b.id)
      from public.bills b where b.user_id = (select auth.uid())), '[]'),
    'currency', (select s.currency from public.settings s where s.user_id = (select auth.uid()))
  );
$$;

-- Used by "Restore backup". Replaces everything or, if any row is refused, changes nothing.
create function public.replace_calendar(calendar jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.bills where user_id = (select auth.uid());
  delete from public.billers where user_id = (select auth.uid());
  insert into public.billers (id, name)
    select x ->> 'id', x ->> 'name' from jsonb_array_elements(calendar -> 'billers') x;
  insert into public.bills (id, due, biller_id, cents)
    select x ->> 'id', (x ->> 'date')::date, x ->> 'billerId', (x ->> 'cents')::bigint
    from jsonb_array_elements(calendar -> 'bills') x;
  insert into public.settings (currency) values (calendar ->> 'currency')
    on conflict (user_id) do update set currency = excluded.currency;
end;
$$;

revoke execute on function public.load_calendar(), public.replace_calendar(jsonb) from public, anon;
grant execute on function public.load_calendar(), public.replace_calendar(jsonb) to authenticated;
