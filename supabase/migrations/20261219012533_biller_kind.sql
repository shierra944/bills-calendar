-- Lets a biller be classified as OLA (online lending app) or Legit. Existing billers start unclassified.

alter table public.billers add column kind text check (kind in ('ola', 'legit'));

create or replace function public.load_calendar() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'billers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'kind', b.kind) order by b.created_at, b.id)
      from public.billers b where b.user_id = (select auth.uid())), '[]'),
    'bills', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'date', b.due, 'billerId', b.biller_id, 'cents', b.cents, 'paid', b.paid) order by b.created_at, b.id)
      from public.bills b where b.user_id = (select auth.uid())), '[]'),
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
  insert into public.billers (id, name, kind)
    select x ->> 'id', x ->> 'name', x ->> 'kind' from jsonb_array_elements(calendar -> 'billers') x;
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
