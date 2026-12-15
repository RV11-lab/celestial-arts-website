-- Celestial Arts orders. Customers never read the table directly:
-- they place orders and track them only through the two functions below.
create extension if not exists pg_net with schema extensions;

create sequence if not exists public.order_no_seq start 1025;

create table if not exists public.orders (
  id bigint generated always as identity primary key,
  order_no text not null unique default ('CA-' || nextval('public.order_no_seq')),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('shop','custom')),
  items jsonb not null,
  total integer not null default 0,
  name text not null,
  phone text not null,
  email text,
  addr text,
  city text,
  pin text,
  note text,
  pay text not null default 'upi' check (pay in ('upi','contact','quote')),
  upi_ref text,
  status smallint not null default 0 check (status between 0 and 5),
  courier text,
  awb text,
  status_log jsonb not null default '{}'::jsonb,
  notified_at timestamptz
);
create index if not exists orders_phone_idx on public.orders (phone);

-- Studio staff allowed to see and update orders (Fin's login).
create table if not exists public.studio_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.orders enable row level security;
alter table public.studio_admins enable row level security;

create or replace function public.is_studio_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.studio_admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_studio_admin() from public, anon;
grant execute on function public.is_studio_admin() to authenticated;

drop policy if exists "studio reads orders" on public.orders;
create policy "studio reads orders" on public.orders for select to authenticated using ((select public.is_studio_admin()));
drop policy if exists "studio updates orders" on public.orders;
create policy "studio updates orders" on public.orders for update to authenticated
  using ((select public.is_studio_admin())) with check ((select public.is_studio_admin()));
drop policy if exists "admins see themselves" on public.studio_admins;
create policy "admins see themselves" on public.studio_admins for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.orders from anon;
revoke insert, delete, truncate on public.orders from authenticated;
grant select, update (status, courier, awb, note) on public.orders to authenticated;
revoke all on public.studio_admins from anon;

-- Record the date each status was reached.
create or replace function public.orders_status_log() returns trigger
language plpgsql set search_path = '' as $$
declare i int; d text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
begin
  if tg_op = 'INSERT' then new.status_log := jsonb_build_object('0', d); return new; end if;
  if new.status is distinct from old.status then
    for i in 0..5 loop
      if i <= new.status and not (new.status_log ? i::text) then new.status_log := new.status_log || jsonb_build_object(i::text, d);
      elsif i > new.status then new.status_log := new.status_log - i::text; end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists orders_status_log on public.orders;
create trigger orders_status_log before insert or update on public.orders
  for each row execute function public.orders_status_log();

-- Customers place an order (shop or custom request). Returns the order number.
create or replace function public.place_order(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare ph text := right(regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g'), 10); n text;
begin
  if length(ph) <> 10 then raise exception 'phone'; end if;
  if coalesce(trim(p->>'name'),'') = '' then raise exception 'name'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') not between 1 and 30 then raise exception 'items'; end if;
  if (select count(*) from public.orders where phone = ph and created_at > now() - interval '1 hour') >= 5 then raise exception 'too many'; end if;
  insert into public.orders (kind, items, total, name, phone, email, addr, city, pin, note, pay, upi_ref)
  values (
    case when p->>'kind' = 'custom' then 'custom' else 'shop' end,
    p->'items', least(greatest(coalesce((p->>'total')::numeric, 0), 0), 10000000)::int,
    left(trim(p->>'name'), 80), ph, left(p->>'email', 120), left(p->>'addr', 400),
    left(p->>'city', 60), left(p->>'pin', 10), left(p->>'note', 800),
    case when p->>'pay' in ('upi','contact','quote') then p->>'pay' else 'contact' end,
    left(p->>'ref', 30))
  returning order_no into n;
  return n;
end $$;

-- Customers track an order with its number and their phone.
create or replace function public.track_order(p_order_no text, p_phone text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', order_no, 'date', to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
    'kind', kind, 'items', items, 'status', status, 'courier', courier, 'awb', awb, 'log', status_log)
  from public.orders
  where order_no = upper(trim(p_order_no))
    and phone = right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10)
    and length(regexp_replace(coalesce(p_phone,''), '\D', '', 'g')) >= 10;
$$;
revoke all on function public.place_order(jsonb) from public;
revoke all on function public.track_order(text, text) from public;
grant execute on function public.place_order(jsonb) to anon, authenticated;
grant execute on function public.track_order(text, text) to anon, authenticated;
