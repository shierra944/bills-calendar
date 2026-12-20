-- Subcategories that people name themselves. Each biller can be in one. Existing billers start in none.

create table public.subcategories (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (length(id) between 1 and 64),
  name       text not null check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create unique index subcategories_one_per_name on public.subcategories (user_id, lower(name));
alter table public.subcategories enable row level security;
create policy "Own subcategories" on public.subcategories for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.subcategories from anon, authenticated;
grant select, insert, update, delete on public.subcategories to authenticated;

-- Deleting a subcategory keeps its billers and their bills; they just stop being in one.
alter table public.billers add column subcategory_id text;
alter table public.billers add constraint billers_subcategory_fkey
  foreign key (user_id, subcategory_id) references public.subcategories (user_id, id)
  on delete set null (subcategory_id);
create index billers_by_subcategory on public.billers (user_id, subcategory_id);

create or replace function public.load_calendar() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'billers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'kind', b.kind, 'subcategoryId', b.subcategory_id) order by b.created_at, b.id)
      from public.billers b where b.user_id = (select auth.uid())), '[]'),
    'bills', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'date', b.due, 'billerId', b.biller_id, 'cents', b.cents, 'paid', b.paid) order by b.created_at, b.id)
      from public.bills b where b.user_id = (select auth.uid())), '[]'),
    'subcategories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.created_at, c.id)
      from public.subcategories c where c.user_id = (select auth.uid())), '[]'),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body) order by n.created_at, n.id)
      from public.notes n where n.user_id = (select auth.uid())), '[]'),
    'currency', (select s.currency from public.settings s where s.user_id = (select auth.uid()))
  );
$$;

create or replace function public.replace_calendar(calendar jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.bills where user_id = (select auth.uid());
  delete from public.billers where user_id = (select auth.uid());
  -- Backups from before subcategories existed leave the subcategories alone.
  if calendar ? 'subcategories' then
    delete from public.subcategories where user_id = (select auth.uid());
    insert into public.subcategories (id, name)
      select x ->> 'id', x ->> 'name' from jsonb_array_elements(calendar -> 'subcategories') x;
  end if;
  insert into public.billers (id, name, kind, subcategory_id)
    select x ->> 'id', x ->> 'name', x ->> 'kind', x ->> 'subcategoryId' from jsonb_array_elements(calendar -> 'billers') x;
  insert into public.bills (id, due, biller_id, cents, paid)
    select x ->> 'id', (x ->> 'date')::date, x ->> 'billerId', (x ->> 'cents')::bigint, coalesce((x ->> 'paid')::boolean, false)
    from jsonb_array_elements(calendar -> 'bills') x;
  -- Backups from before notes existed leave the notes alone.
  if calendar ? 'notes' then
    delete from public.notes where user_id = (select auth.uid());
    insert into public.notes (id, body)
      select x ->> 'id', x ->> 'body' from jsonb_array_elements(calendar -> 'notes') x;
  end if;
  insert into public.settings (currency) values (calendar ->> 'currency')
    on conflict (user_id) do update set currency = excluded.currency;
end;
$$;
