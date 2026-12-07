-- =====================================================================
-- Bro Code Barbershop — booking system: schema + security rules
-- ---------------------------------------------------------------------
-- HOW TO RUN: Supabase Dashboard → SQL Editor → New query → paste this
-- whole file → Run. Built for a NEW, EMPTY project (running it twice
-- will fail because the objects already exist).
--
-- DESIGN IN ONE PARAGRAPH
-- Customers never log in, so they must NOT be able to read the bookings
-- table (it holds other people's names, emails and phone numbers). They
-- only talk to the database through four small functions:
--   get_available_slots, create_booking, get_booking_by_token,
--   cancel_booking_by_token.
-- Staff (owner / barbers) log in with Supabase Auth, and Row Level
-- Security (RLS) decides what each one can see and change.
-- =====================================================================

create extension if not exists btree_gist with schema extensions;



-- =====================================================================
-- 1. TABLES
-- =====================================================================

create table public.barbers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  bio         text,
  photo_url   text,
  specialties text[] not null default '{}',
  active      boolean not null default true,   -- deactivate instead of deleting
  created_at  timestamptz not null default now()
);

create table public.services (
  id               uuid primary key default gen_random_uuid(),
  name             text not null unique,
  category         text not null check (category in ('Haircuts', 'Beard & Grooming', 'Combos')),
  price_zar        integer not null check (price_zar >= 0),
  duration_minutes integer not null check (duration_minutes between 5 and 240),
  description      text,
  popular          boolean not null default false,
  active           boolean not null default true,
  sort_order       integer not null default 0
);

-- Which barber offers which service (e.g. a barber who doesn't do shaves)
create table public.barber_services (
  barber_id  uuid not null references public.barbers(id)  on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (barber_id, service_id)
);

-- Links a login (auth.users) to a role. No row here = no staff access.
-- An owner who also cuts hair can have role 'owner' AND a barber_id.
create table public.staff_roles (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  role      text not null check (role in ('owner', 'barber')),
  barber_id uuid references public.barbers(id) on delete restrict,
  constraint barber_role_needs_barber check (role <> 'barber' or barber_id is not null)
);

-- Weekly pattern. Times are LOCAL shop time (Africa/Johannesburg).
-- One shift per barber per weekday; use time_off for lunch breaks.
create table public.working_hours (
  id         uuid primary key default gen_random_uuid(),
  barber_id  uuid not null references public.barbers(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),  -- 0 = Sunday … 6 = Saturday
  start_time time not null,
  end_time   time not null,
  unique (barber_id, weekday),
  check (end_time > start_time)
);

-- One-off blocks: leave, sick day, lunch, public holiday
create table public.time_off (
  id         uuid primary key default gen_random_uuid(),
  barber_id  uuid not null references public.barbers(id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  reason     text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index time_off_barber_idx on public.time_off (barber_id, starts_at);

create table public.bookings (
  id               uuid primary key default gen_random_uuid(),
  barber_id        uuid not null references public.barbers(id)  on delete restrict,
  service_id       uuid not null references public.services(id) on delete restrict,
  -- Snapshots, so changing the menu later never rewrites history:
  service_name     text not null,
  price_zar        integer not null,
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  customer_name    text not null check (char_length(customer_name) between 2 and 100),
  customer_email   text not null check (customer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  customer_phone   text not null check (char_length(customer_phone) between 7 and 20),
  notes            text check (char_length(notes) <= 500),
  status           text not null default 'confirmed'
                   check (status in ('confirmed', 'cancelled', 'completed', 'no_show')),
  -- Secret in the customer's email link: lets them view/cancel WITHOUT an account.
  cancel_token     uuid not null unique default gen_random_uuid(),
  consent_given_at timestamptz not null default now(),   -- POPIA: when they accepted the privacy notice
  email_sent_at    timestamptz,                           -- filled by the email function (Step 3)
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  check (ends_at > starts_at),

  -- THE double-booking guard. The database itself refuses two active
  -- bookings for the same barber whose time ranges overlap, even if two
  -- customers click "Book" at the same millisecond.
  constraint no_double_booking exclude using gist (
    barber_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled')
);
create index bookings_barber_time_idx on public.bookings (barber_id, starts_at);
create index bookings_email_idx       on public.bookings (lower(customer_email));

-- Stamp cancelled_at automatically whenever a booking becomes cancelled
create function public.set_cancelled_at()
returns trigger language plpgsql as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
  end if;
  return new;
end $$;

create trigger bookings_set_cancelled_at
  before update on public.bookings
  for each row execute function public.set_cancelled_at();


-- =====================================================================
-- 2. HELPER FUNCTIONS FOR THE SECURITY RULES
-- SECURITY DEFINER = runs with the function owner's rights, so they can
-- read staff_roles without triggering RLS on staff_roles again (which
-- would loop forever). search_path is pinned for safety.
-- =====================================================================

create function public.is_owner()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.staff_roles
    where user_id = auth.uid() and role = 'owner'
  );
$$;

create function public.my_barber_id()
returns uuid language sql stable security definer
set search_path = public, pg_temp as $$
  select barber_id from public.staff_roles where user_id = auth.uid();
$$;


-- =====================================================================
-- 3. CUSTOMER-FACING FUNCTIONS (the ONLY way anonymous visitors book)
-- =====================================================================

-- 3a. Free start times for one barber + service on one day.
--     = working hours − existing bookings − time off − too-soon slots.
create function public.get_available_slots(
  p_barber_id  uuid,
  p_service_id uuid,
  p_date       date
)
returns table (slot_start timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  c_tz      constant text     := 'Africa/Johannesburg';
  c_step    constant interval := interval '15 minutes';  -- slot grid
  c_lead    constant interval := interval '60 minutes';  -- no bookings sooner than this
  c_horizon constant integer  := 60;                     -- how many days ahead
  v_duration integer;
  v_start    time;
  v_end      time;
  v_open     timestamptz;
  v_close    timestamptz;
begin
  -- Outside the booking window? Nothing to offer.
  if p_date < (now() at time zone c_tz)::date
     or p_date > (now() at time zone c_tz)::date + c_horizon then
    return;
  end if;

  -- Active service, offered by an active barber?
  select s.duration_minutes into v_duration
  from public.services s
  join public.barber_services bs on bs.service_id = s.id and bs.barber_id = p_barber_id
  join public.barbers b          on b.id = bs.barber_id and b.active
  where s.id = p_service_id and s.active;
  if v_duration is null then return; end if;

  -- Does the barber work that weekday?
  select w.start_time, w.end_time into v_start, v_end
  from public.working_hours w
  where w.barber_id = p_barber_id
    and w.weekday = extract(dow from p_date)::smallint;
  if v_start is null then return; end if;

  -- Local wall-clock time → absolute timestamps
  v_open  := (p_date + v_start) at time zone c_tz;
  v_close := (p_date + v_end)   at time zone c_tz;

  return query
  select g.t
  from generate_series(v_open, v_close - make_interval(mins => v_duration), c_step) as g(t)
  where g.t >= now() + c_lead
    and not exists (
      select 1 from public.bookings bk
      where bk.barber_id = p_barber_id
        and bk.status <> 'cancelled'
        and tstzrange(bk.starts_at, bk.ends_at)
            && tstzrange(g.t, g.t + make_interval(mins => v_duration))
    )
    and not exists (
      select 1 from public.time_off o
      where o.barber_id = p_barber_id
        and tstzrange(o.starts_at, o.ends_at)
            && tstzrange(g.t, g.t + make_interval(mins => v_duration))
    )
  order by g.t;
end $$;


-- 3b. Create a booking. Re-checks everything server-side: never trust the browser.
create function public.create_booking(
  p_barber_id      uuid,
  p_service_id     uuid,
  p_starts_at      timestamptz,
  p_customer_name  text,
  p_customer_email text,
  p_customer_phone text,
  p_notes          text    default null,
  p_consent        boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  c_tz         constant text    := 'Africa/Johannesburg';
  c_max_active constant integer := 3;   -- upcoming bookings allowed per email
  v_name    text;
  v_email   text;
  v_phone   text;
  v_service public.services%rowtype;
  v_ends    timestamptz;
  v_booking public.bookings%rowtype;
begin
  if p_consent is not true then
    raise exception 'Please accept the privacy notice to book.' using errcode = 'P0001';
  end if;

  v_name  := btrim(coalesce(p_customer_name, ''));
  v_email := lower(btrim(coalesce(p_customer_email, '')));
  v_phone := btrim(coalesce(p_customer_phone, ''));

  if char_length(v_name) < 2 then
    raise exception 'Please enter your name.' using errcode = 'P0001';
  end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please enter a valid email address.' using errcode = 'P0001';
  end if;
  if char_length(v_phone) < 7 or char_length(v_phone) > 20 then
    raise exception 'Please enter a valid phone number.' using errcode = 'P0001';
  end if;

  select * into v_service from public.services where id = p_service_id and active;
  if not found then
    raise exception 'That service is not available.' using errcode = 'P0001';
  end if;

  -- The slot must be one the availability function would actually offer
  -- (covers working hours, time off, barber/service match, lead time, horizon).
  if not exists (
    select 1
    from public.get_available_slots(
           p_barber_id, p_service_id, (p_starts_at at time zone c_tz)::date
         ) a
    where a.slot_start = p_starts_at
  ) then
    raise exception 'That time is no longer available. Please pick another slot.' using errcode = 'P0001';
  end if;

  -- Basic anti-abuse: cap upcoming bookings per email address
  if (select count(*) from public.bookings
      where lower(customer_email) = v_email
        and status = 'confirmed' and starts_at > now()) >= c_max_active then
    raise exception 'You already have the maximum number of upcoming bookings. Please cancel one or phone the shop.'
      using errcode = 'P0001';
  end if;

  v_ends := p_starts_at + make_interval(mins => v_service.duration_minutes);

  begin
    insert into public.bookings (
      barber_id, service_id, service_name, price_zar,
      starts_at, ends_at,
      customer_name, customer_email, customer_phone, notes
    ) values (
      p_barber_id, p_service_id, v_service.name, v_service.price_zar,
      p_starts_at, v_ends,
      v_name, v_email, v_phone, nullif(btrim(coalesce(p_notes, '')), '')
    )
    returning * into v_booking;
  exception when exclusion_violation then
    -- Someone else grabbed it between the check above and the insert
    raise exception 'That time was just taken by someone else. Please pick another slot.'
      using errcode = 'P0001';
  end;

  return jsonb_build_object(
    'booking_id',   v_booking.id,
    'cancel_token', v_booking.cancel_token,
    'starts_at',    v_booking.starts_at,
    'ends_at',      v_booking.ends_at
  );
end $$;


-- 3c. Look up ONE booking from the secret token in the email link.
create function public.get_booking_by_token(p_token uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'booking_id',    bk.id,
    'status',        bk.status,
    'service_name',  bk.service_name,
    'price_zar',     bk.price_zar,
    'barber_name',   b.name,
    'starts_at',     bk.starts_at,
    'ends_at',       bk.ends_at,
    'customer_name', bk.customer_name
  )
  from public.bookings bk
  join public.barbers b on b.id = bk.barber_id
  where bk.cancel_token = p_token;
$$;


-- 3d. Cancel using the secret token (up to 2 hours before the appointment).
create function public.cancel_booking_by_token(p_token uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  c_min_notice constant interval := interval '2 hours';
  v_booking public.bookings%rowtype;
begin
  select * into v_booking from public.bookings where cancel_token = p_token for update;

  if not found then
    raise exception 'We could not find that booking.' using errcode = 'P0001';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'This booking can no longer be cancelled.' using errcode = 'P0001';
  end if;
  if v_booking.starts_at < now() + c_min_notice then
    raise exception 'Online cancellation closes 2 hours before your appointment. Please phone the shop.'
      using errcode = 'P0001';
  end if;

  update public.bookings set status = 'cancelled' where id = v_booking.id;
end $$;


-- =====================================================================
-- 4. ROW LEVEL SECURITY
-- With RLS on and no matching policy, access is DENIED by default.
-- =====================================================================

alter table public.barbers         enable row level security;
alter table public.services        enable row level security;
alter table public.barber_services enable row level security;
alter table public.staff_roles     enable row level security;
alter table public.working_hours   enable row level security;
alter table public.time_off        enable row level security;
alter table public.bookings        enable row level security;

-- barbers: the public sees active barbers; only the owner manages them
create policy "Public reads active barbers" on public.barbers
  for select to anon, authenticated using (active);
create policy "Owner manages barbers" on public.barbers
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- services: same pattern
create policy "Public reads active services" on public.services
  for select to anon, authenticated using (active);
create policy "Owner manages services" on public.services
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- barber_services: public read, owner manages
create policy "Public reads barber services" on public.barber_services
  for select to anon, authenticated using (true);
create policy "Owner manages barber services" on public.barber_services
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- staff_roles: you can see your OWN role; only the owner can grant/change roles
create policy "Read own role" on public.staff_roles
  for select to authenticated using (user_id = auth.uid());
create policy "Owner manages roles" on public.staff_roles
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- working_hours: barbers read their own; owner manages everyone's
create policy "Barber reads own hours" on public.working_hours
  for select to authenticated using (barber_id = public.my_barber_id());
create policy "Owner manages hours" on public.working_hours
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- time_off: barbers manage their OWN time off; owner manages all
create policy "Barber manages own time off" on public.time_off
  for all to authenticated
  using (barber_id = public.my_barber_id())
  with check (barber_id = public.my_barber_id());
create policy "Owner manages time off" on public.time_off
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- bookings: owner sees all; a barber sees only their own. Nobody anonymous sees any.
-- There is deliberately NO insert/delete policy: bookings are created only by
-- create_booking() and are cancelled (never deleted) so there is always a record.
create policy "Owner reads all bookings" on public.bookings
  for select to authenticated using (public.is_owner());
create policy "Barber reads own bookings" on public.bookings
  for select to authenticated using (barber_id = public.my_barber_id());
create policy "Owner updates bookings" on public.bookings
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "Barber updates own bookings" on public.bookings
  for update to authenticated
  using (barber_id = public.my_barber_id())
  with check (barber_id = public.my_barber_id());


-- =====================================================================
-- 5. PRIVILEGES (second lock, on top of RLS)
-- Supabase grants broad table access by default and relies on RLS alone.
-- We strip it and grant back only what is needed.
-- =====================================================================

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select on public.barbers, public.services, public.barber_services to anon, authenticated;
grant insert, update, delete
  on public.barbers, public.services, public.barber_services to authenticated;
grant select, insert, update, delete
  on public.working_hours, public.time_off, public.staff_roles to authenticated;

-- Bookings: staff may READ, and may change ONLY status and notes.
-- (Customer details and times can't be edited, even by staff.)
grant select on public.bookings to authenticated;
grant update (status, notes) on public.bookings to authenticated;

grant execute on function public.is_owner(), public.my_barber_id() to authenticated;

grant execute on function
  public.get_available_slots(uuid, uuid, date),
  public.create_booking(uuid, uuid, timestamptz, text, text, text, text, boolean),
  public.get_booking_by_token(uuid),
  public.cancel_booking_by_token(uuid)
to anon, authenticated;


-- =====================================================================
-- 6. STARTER DATA  (all placeholders: edit freely in Table Editor)
-- Services mirror src/data/services.ts. Prices are the site's
-- illustrative demo prices.
-- =====================================================================

insert into public.services (name, category, price_zar, duration_minutes, description, popular, sort_order) values
  ('Standard Cut',      'Haircuts',         180, 35, 'A clean classic cut, finished to suit your style.',      false,  1),
  ('Mid Skin Fade',     'Haircuts',         230, 45, 'A seamless fade, sharp blend and crisp finish.',          true,   2),
  ('Low Taper',         'Haircuts',         220, 40, 'A softer taper around the temples and neckline.',         false,  3),
  ('Buzz Cut',          'Haircuts',         120, 20, 'One length, all over. Quick, confident and clean.',       false,  4),
  ('Kids Cut',          'Haircuts',         150, 30, 'A fresh, fuss-free cut for the young gents.',             false,  5),
  ('Textured Crop',     'Haircuts',         210, 40, 'Short sides with a textured, easy-to-style top.',         false,  6),
  ('Classic Side Part', 'Haircuts',         220, 40, 'A timeless, neatly tapered cut with a defined part.',     false,  7),
  ('Lineup / Edge-Up',  'Beard & Grooming', 100, 15, 'Bring the edges back into focus.',                       false,  8),
  ('Beard Trim',        'Beard & Grooming', 150, 25, 'Shape, tidy and define your beard.',                      false,  9),
  ('Hot Towel Shave',   'Beard & Grooming', 190, 30, 'A close shave with a warm towel finish.',                 false, 10),
  ('Cut + Beard',       'Combos',           320, 60, 'A full reset: haircut, beard detail and finish.',         true,  11),
  ('Cut + Hot Towel',   'Combos',           350, 70, 'The full chair experience, head to chin.',                false, 12);

insert into public.barbers (name, bio, specialties) values
  ('Demo Barber 1', 'Placeholder profile. Replace with the real barber.', '{Fades,Tapers}'),
  ('Demo Barber 2', 'Placeholder profile. Replace with the real barber.', '{Beards,Hot towel shaves}'),
  ('Demo Barber 3', 'Placeholder profile. Replace with the real barber.', '{Classic cuts,Kids}');

-- Every demo barber offers every service
insert into public.barber_services (barber_id, service_id)
select b.id, s.id from public.barbers b cross join public.services s;

-- Demo hours: 09:00–21:00, all 7 days (matches the site's demo hours)
insert into public.working_hours (barber_id, weekday, start_time, end_time)
select b.id, d, time '09:00', time '21:00'
from public.barbers b cross join generate_series(0, 6) as d;


-- =====================================================================
-- 7. CREATING THE OWNER AND BARBER LOGINS (do this AFTER the script ran)
-- =====================================================================
-- a) Dashboard → Authentication → Users → "Add user" → email + password,
--    tick "Auto Confirm User". Copy the new user's UUID.
-- b) In the SQL Editor (it runs as admin, so it bypasses RLS):
--
--    -- the owner:
--    insert into public.staff_roles (user_id, role)
--    values ('<OWNER-USER-UUID>', 'owner');
--
--    -- a barber (link the login to their row in public.barbers):
--    insert into public.staff_roles (user_id, role, barber_id)
--    values ('<BARBER-USER-UUID>', 'barber', '<BARBER-ROW-UUID>');
--
-- c) Authentication → Sign In / Providers (or Settings) → DISABLE
--    "Allow new users to sign up". Staff accounts are created by you only.


-- =====================================================================
-- 8. SMOKE TESTS (uncomment and run one at a time)
-- =====================================================================
-- Free slots tomorrow for the first barber + Standard Cut:
--   select * from public.get_available_slots(
--     (select id from public.barbers order by name limit 1),
--     (select id from public.services where name = 'Standard Cut'),
--     current_date + 1);
--
-- Book the first free slot:
--   select public.create_booking(
--     (select id from public.barbers order by name limit 1),
--     (select id from public.services where name = 'Standard Cut'),
--     (select slot_start from public.get_available_slots(
--        (select id from public.barbers order by name limit 1),
--        (select id from public.services where name = 'Standard Cut'),
--        current_date + 1) limit 1),
--     'Test Customer', 'test@example.com', '0821234567', null, true);
--
-- Prove an anonymous visitor CANNOT read bookings (expect "permission denied"):
--   set role anon;
--   select * from public.bookings;
--   reset role;
