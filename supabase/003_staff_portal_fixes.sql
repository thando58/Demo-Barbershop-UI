-- Apply after 002_staff_portals.sql on databases where that migration has run.

revoke all on table public.shop_settings, public.recurring_blocks
  from public, anon, authenticated;
grant select on public.shop_settings to anon, authenticated;
grant update on public.shop_settings to authenticated;
grant select, insert, update, delete on public.recurring_blocks to authenticated;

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
  if p_starts_at is null then raise exception 'Choose a start time.' using errcode = 'P0001'; end if;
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

revoke all on function public.manager_create_walkin(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.manager_create_walkin(uuid, uuid, timestamptz, text) to authenticated;
