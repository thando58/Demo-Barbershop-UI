-- Bro Code staff portals. Run after 001_booking_schema.sql.
-- Staff roles are provisioned manually for the first manager, then only
-- through the manager-only create-staff Edge Function.

alter table public.staff_roles drop constraint staff_roles_role_check;
update public.staff_roles set role = 'manager' where role = 'owner';
alter table public.staff_roles
  add constraint staff_roles_role_check check (role in ('manager', 'barber'));

alter table public.barbers
  add column commission_percent numeric(5,2) not null default 100
    check (commission_percent between 0 and 100);

alter table public.time_off alter column barber_id drop not null;
alter table public.bookings add column is_walk_in boolean not null default false;
alter table public.bookings
  add column barber_commission_percent numeric(5,2) not null default 100
    check (barber_commission_percent between 0 and 100);
update public.bookings bk
set barber_commission_percent = b.commission_percent
from public.barbers b
where b.id = bk.barber_id;

create function public.snapshot_booking_commission()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  select commission_percent into new.barber_commission_percent
  from public.barbers where id = new.barber_id;
  if new.barber_commission_percent is null then
    raise exception 'Barber commission is not configured.';
  end if;
  return new;
end $$;
create trigger bookings_snapshot_commission
  before insert on public.bookings
  for each row execute function public.snapshot_booking_commission();
revoke all on function public.snapshot_booking_commission() from public, anon, authenticated;

create table public.shop_settings (
  id integer primary key check (id = 1),
  is_open boolean not null default true,
  opens_at time not null default time '09:00',
  closes_at time not null default time '21:00',
  updated_at timestamptz not null default now(),
  check (closes_at > opens_at)
);
insert into public.shop_settings (id) values (1);

create table public.recurring_blocks (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid references public.barbers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  reason text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

revoke all on table public.shop_settings, public.recurring_blocks
  from public, anon, authenticated;

alter table public.shop_settings enable row level security;
alter table public.recurring_blocks enable row level security;

create policy "Public reads shop settings" on public.shop_settings
  for select to anon, authenticated using (true);
create policy "Manager manages shop settings" on public.shop_settings
  for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy "Barbers read own and shop recurring blocks" on public.recurring_blocks
  for select to authenticated
  using (barber_id is null or barber_id = public.my_barber_id());
create policy "Manager manages recurring blocks" on public.recurring_blocks
  for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy "Barbers read own and shop time off" on public.time_off
  for select to authenticated
  using (barber_id is null or barber_id = public.my_barber_id());

create or replace function public.is_owner()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.staff_roles
    where user_id = auth.uid() and role = 'manager'
  );
$$;

-- Public availability also respects shop opening hours, shop-wide blocks,
-- and recurring barber/shop breaks.
create or replace function public.get_available_slots(
  p_barber_id uuid,
  p_service_id uuid,
  p_date date
)
returns table (slot_start timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  c_tz constant text := 'Africa/Johannesburg';
  c_step constant interval := interval '15 minutes';
  c_lead constant interval := interval '60 minutes';
  c_horizon constant integer := 60;
  v_duration integer;
  v_start time;
  v_end time;
  v_open timestamptz;
  v_close timestamptz;
  v_shop public.shop_settings%rowtype;
begin
  if p_date < (now() at time zone c_tz)::date
     or p_date > (now() at time zone c_tz)::date + c_horizon then
    return;
  end if;

  select * into v_shop from public.shop_settings where id = 1;
  if not found or not v_shop.is_open then return; end if;

  select s.duration_minutes into v_duration
  from public.services s
  join public.barber_services bs on bs.service_id = s.id and bs.barber_id = p_barber_id
  join public.barbers b on b.id = bs.barber_id and b.active
  where s.id = p_service_id and s.active;
  if v_duration is null then return; end if;

  select w.start_time, w.end_time into v_start, v_end
  from public.working_hours w
  where w.barber_id = p_barber_id
    and w.weekday = extract(dow from p_date)::smallint;
  if v_start is null then return; end if;

  v_start := greatest(v_start, v_shop.opens_at);
  v_end := least(v_end, v_shop.closes_at);
  if v_end <= v_start then return; end if;
  v_open := (p_date + v_start) at time zone c_tz;
  v_close := (p_date + v_end) at time zone c_tz;

  return query
  select g.t
  from generate_series(v_open, v_close - make_interval(mins => v_duration), c_step) as g(t)
  where g.t >= now() + c_lead
    and not exists (
      select 1 from public.bookings bk
      where bk.barber_id = p_barber_id and bk.status <> 'cancelled'
        and tstzrange(bk.starts_at, bk.ends_at)
            && tstzrange(g.t, g.t + make_interval(mins => v_duration))
    )
    and not exists (
      select 1 from public.time_off o
      where (o.barber_id is null or o.barber_id = p_barber_id)
        and tstzrange(o.starts_at, o.ends_at)
            && tstzrange(g.t, g.t + make_interval(mins => v_duration))
    )
    and not exists (
      select 1 from public.recurring_blocks rb
      where (rb.barber_id is null or rb.barber_id = p_barber_id)
        and rb.weekday = extract(dow from p_date)::smallint
        and (p_date + rb.starts_at) at time zone c_tz
              < g.t + make_interval(mins => v_duration)
        and (p_date + rb.ends_at) at time zone c_tz > g.t
    )
  order by g.t;
end $$;

-- Do not allow direct table reads of booking rows: the barber RLS row filter
-- alone is insufficient because it would also expose customer contact fields.
drop policy if exists "Owner reads all bookings" on public.bookings;
drop policy if exists "Barber reads own bookings" on public.bookings;
drop policy if exists "Owner updates bookings" on public.bookings;
drop policy if exists "Barber updates own bookings" on public.bookings;
revoke select, insert, update, delete on public.bookings from anon, authenticated;

create or replace function public.manager_list_bookings(
  p_from date default null,
  p_to date default null,
  p_barber_id uuid default null,
  p_status text default null
)
returns table (
  booking_id uuid, barber_id uuid, barber_name text, service_id uuid,
  service_name text, price_zar integer, starts_at timestamptz, ends_at timestamptz,
  customer_name text, customer_email text, customer_phone text, notes text, status text,
  is_walk_in boolean
)
language plpgsql stable security definer
set search_path = public, pg_temp as $$
begin
  if not public.is_owner() then raise exception 'Manager access required.' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('confirmed', 'completed', 'cancelled', 'no_show') then
    raise exception 'Invalid booking status.' using errcode = '22023';
  end if;
  return query
  select bk.id, bk.barber_id, b.name, bk.service_id, bk.service_name, bk.price_zar,
         bk.starts_at, bk.ends_at, bk.customer_name, bk.customer_email,
         bk.customer_phone, bk.notes, bk.status, bk.is_walk_in
  from public.bookings bk join public.barbers b on b.id = bk.barber_id
  where (p_from is null or bk.starts_at >= (p_from::timestamp at time zone 'Africa/Johannesburg'))
    and (p_to is null or bk.starts_at < ((p_to + 1)::timestamp at time zone 'Africa/Johannesburg'))
    and (p_barber_id is null or bk.barber_id = p_barber_id)
    and (p_status is null or bk.status = p_status)
  order by bk.starts_at;
end $$;

create or replace function public.manager_list_barbers()
returns table (id uuid, name text, specialties text[], active boolean, commission_percent numeric)
language plpgsql stable security definer
set search_path = public, pg_temp as $$
begin
  if not public.is_owner() then raise exception 'Manager access required.' using errcode = '42501'; end if;
  return query
  select b.id, b.name, b.specialties, b.active, b.commission_percent
  from public.barbers b
  order by b.name;
end $$;

create or replace function public.barber_list_bookings()
returns table (
  booking_id uuid, customer_name text, service_name text, price_zar integer,
  starts_at timestamptz, ends_at timestamptz, status text, commission_percent numeric
)
language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_barber_id uuid := public.my_barber_id();
begin
  if v_barber_id is null or public.is_owner() then
    raise exception 'Barber access required.' using errcode = '42501';
  end if;
  return query
  select bk.id, bk.customer_name, bk.service_name, bk.price_zar,
         bk.starts_at, bk.ends_at, bk.status, bk.barber_commission_percent
  from public.bookings bk
  where bk.barber_id = v_barber_id
  order by bk.starts_at;
end $$;

create or replace function public.barber_complete_booking(p_booking_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if public.my_barber_id() is null or public.is_owner() then
    raise exception 'Barber access required.' using errcode = '42501';
  end if;
  update public.bookings set status = 'completed'
  where id = p_booking_id and barber_id = public.my_barber_id() and status = 'confirmed';
  if not found then raise exception 'Booking not found or no longer active.' using errcode = 'P0001'; end if;
end $$;

create or replace function public.manager_update_booking(
  p_booking_id uuid,
  p_status text default null,
  p_starts_at timestamptz default null,
  p_barber_id uuid default null
)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_booking public.bookings%rowtype;
  v_shop public.shop_settings%rowtype;
  v_barber uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_duration interval;
  v_work_start time;
  v_work_end time;
  v_local_date date;
begin
  if not public.is_owner() then raise exception 'Manager access required.' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('confirmed', 'completed', 'cancelled', 'no_show') then
    raise exception 'Invalid booking status.' using errcode = '22023';
  end if;
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found.' using errcode = 'P0001'; end if;
  v_barber := coalesce(p_barber_id, v_booking.barber_id);
  v_start := coalesce(p_starts_at, v_booking.starts_at);
  v_duration := v_booking.ends_at - v_booking.starts_at;
  v_end := v_start + v_duration;

  if p_starts_at is not null or p_barber_id is not null
     or (p_status = 'confirmed' and v_booking.status <> 'confirmed') then
    if v_start < now() and coalesce(p_status, v_booking.status) = 'confirmed' then
      raise exception 'An active booking cannot be scheduled in the past.' using errcode = 'P0001';
    end if;
    if not exists (
      select 1 from public.barbers b
      join public.barber_services bs on bs.barber_id = b.id and bs.service_id = v_booking.service_id
      where b.id = v_barber and b.active
    ) then raise exception 'This barber is not available for the service.' using errcode = 'P0001'; end if;
    select * into v_shop from public.shop_settings where id = 1;
    if not found or not v_shop.is_open then raise exception 'The shop is closed.' using errcode = 'P0001'; end if;
    v_local_date := (v_start at time zone 'Africa/Johannesburg')::date;
    select start_time, end_time into v_work_start, v_work_end
    from public.working_hours
    where barber_id = v_barber and weekday = extract(dow from v_local_date)::smallint;
    if v_work_start is null
       or (v_start at time zone 'Africa/Johannesburg')::time < greatest(v_work_start, v_shop.opens_at)
       or (v_end at time zone 'Africa/Johannesburg')::time > least(v_work_end, v_shop.closes_at) then
      raise exception 'The selected time is outside working hours.' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from public.time_off o
      where (o.barber_id is null or o.barber_id = v_barber)
        and tstzrange(o.starts_at, o.ends_at) && tstzrange(v_start, v_end)
    ) or exists (
      select 1 from public.recurring_blocks rb
      where (rb.barber_id is null or rb.barber_id = v_barber)
        and rb.weekday = extract(dow from v_local_date)::smallint
        and (v_local_date + rb.starts_at) at time zone 'Africa/Johannesburg' < v_end
        and (v_local_date + rb.ends_at) at time zone 'Africa/Johannesburg' > v_start
    ) then raise exception 'That time is blocked.' using errcode = 'P0001'; end if;
    if exists (
      select 1 from public.bookings other
      where other.id <> v_booking.id and other.barber_id = v_barber
        and other.status <> 'cancelled'
        and tstzrange(other.starts_at, other.ends_at) && tstzrange(v_start, v_end)
    ) then raise exception 'That time is already booked.' using errcode = 'P0001'; end if;
  end if;
  update public.bookings
  set barber_id = v_barber, starts_at = v_start, ends_at = v_end,
      barber_commission_percent = case
        when v_barber <> v_booking.barber_id then
          (select b.commission_percent from public.barbers b where b.id = v_barber)
        else v_booking.barber_commission_percent
      end,
      status = coalesce(p_status, status)
  where id = v_booking.id;
end $$;

create or replace function public.manager_create_walkin(
  p_barber_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_customer_name text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_service public.services%rowtype;
  v_shop public.shop_settings%rowtype;
  v_end timestamptz;
  v_date date;
  v_open time;
  v_close time;
  v_work_start time;
  v_work_end time;
  v_booking_id uuid;
  v_name text := btrim(coalesce(p_customer_name, ''));
begin
  if not public.is_owner() then raise exception 'Manager access required.' using errcode = '42501'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Enter the client name.' using errcode = 'P0001';
  end if;
  select * into v_service from public.services where id = p_service_id and active;
  if not found then raise exception 'Service is not available.' using errcode = 'P0001'; end if;
  if not exists (
    select 1 from public.barbers b join public.barber_services bs on bs.barber_id = b.id
    where b.id = p_barber_id and b.active and bs.service_id = p_service_id
  ) then raise exception 'Barber is not available for this service.' using errcode = 'P0001'; end if;
  select * into v_shop from public.shop_settings where id = 1;
  if not found or not v_shop.is_open then raise exception 'The shop is closed.' using errcode = 'P0001'; end if;
  v_end := p_starts_at + make_interval(mins => v_service.duration_minutes);
  v_date := (p_starts_at at time zone 'Africa/Johannesburg')::date;
  select start_time, end_time into v_work_start, v_work_end from public.working_hours
  where barber_id = p_barber_id and weekday = extract(dow from v_date)::smallint;
  v_open := greatest(v_shop.opens_at, v_work_start);
  v_close := least(v_shop.closes_at, v_work_end);
  if p_starts_at < now() - interval '15 minutes' then
    raise exception 'Walk-in start time cannot be more than 15 minutes in the past.' using errcode = 'P0001';
  end if;
  if v_work_start is null
     or (p_starts_at at time zone 'Africa/Johannesburg')::time < v_open
     or (v_end at time zone 'Africa/Johannesburg')::time > v_close then
    raise exception 'The selected time is outside working hours.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.time_off o
    where (o.barber_id is null or o.barber_id = p_barber_id)
      and tstzrange(o.starts_at, o.ends_at) && tstzrange(p_starts_at, v_end)
  ) or exists (
    select 1 from public.recurring_blocks rb
    where (rb.barber_id is null or rb.barber_id = p_barber_id)
      and rb.weekday = extract(dow from v_date)::smallint
      and (v_date + rb.starts_at) at time zone 'Africa/Johannesburg' < v_end
      and (v_date + rb.ends_at) at time zone 'Africa/Johannesburg' > p_starts_at
  ) then raise exception 'That time is blocked.' using errcode = 'P0001'; end if;
  begin
    insert into public.bookings (
      barber_id, service_id, service_name, price_zar, starts_at, ends_at,
      customer_name, customer_email, customer_phone, consent_given_at, is_walk_in
    ) values (
      p_barber_id, p_service_id, v_service.name, v_service.price_zar, p_starts_at, v_end,
      v_name, 'walkin+' || gen_random_uuid()::text || '@walkin.invalid', 'Walk-in',
      now(), true
    ) returning id into v_booking_id;
  exception when exclusion_violation then
    raise exception 'That time is already booked.' using errcode = 'P0001';
  end;
  return v_booking_id;
end $$;

grant select, update on public.shop_settings to authenticated;
grant select, insert, update, delete on public.recurring_blocks to authenticated;
grant select on public.shop_settings to anon;
revoke select on public.barbers from anon, authenticated;
grant select (id, name, bio, photo_url, specialties, active) on public.barbers to anon, authenticated;
revoke insert, update, delete on public.barbers from authenticated;
revoke insert, update, delete on public.staff_roles from authenticated;
grant update (name, category, price_zar, duration_minutes, description, popular, active, sort_order)
  on public.services to authenticated;
grant select, insert, update, delete on public.time_off to authenticated;

revoke all on function public.manager_list_bookings(date, date, uuid, text) from public, anon;
revoke all on function public.manager_list_barbers() from public, anon;
revoke all on function public.barber_list_bookings() from public, anon;
revoke all on function public.barber_complete_booking(uuid) from public, anon;
revoke all on function public.manager_update_booking(uuid, text, timestamptz, uuid) from public, anon;
revoke all on function public.manager_create_walkin(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.manager_list_bookings(date, date, uuid, text),
  public.manager_list_barbers(),
  public.manager_update_booking(uuid, text, timestamptz, uuid),
  public.manager_create_walkin(uuid, uuid, timestamptz, text)
  to authenticated;
grant execute on function public.barber_list_bookings(),
  public.barber_complete_booking(uuid)
  to authenticated;

-- Register the first manager after creating their Auth user:
-- insert into public.staff_roles (user_id, role)
-- select id, 'manager' from auth.users where lower(email) = lower('manager@example.com');
-- Disable public sign-ups in Supabase Auth settings.
