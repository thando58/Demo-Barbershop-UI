# Bro Code Barbershop

Bro Code is a Vite/React public booking site backed by Supabase. Staff sign in at `/login`; managers use `/dashboard/manager` and barbers use `/dashboard/barber`.

## Supabase setup

1. In Supabase SQL Editor, run `supabase/001_booking_schema.sql` for a new project (skip it if the booking schema is already installed).
2. Run `supabase/002_staff_portals.sql`. This upgrades the legacy `owner` role to `manager`, adds shop controls and blockouts, and installs role-checked dashboard functions and booking privacy rules.
3. Run `supabase/003_staff_portal_fixes.sql` after `002`. This is also the follow-up migration to apply if `002` was already run on an existing database.
4. In **Authentication → Users**, create the first manager user with the intended email, a secure password, and email confirmation enabled.
5. In SQL Editor, register that exact Auth user as the first manager. Replace the sample email:

   ```sql
   insert into public.staff_roles (user_id, role)
   select id, 'manager'
   from auth.users
   where lower(email) = lower('manager@example.com')
   on conflict (user_id)
   do update set role = 'manager', barber_id = null;
   ```

   Confirm the email matched exactly:

   ```sql
   select u.email, r.role
   from auth.users u
   join public.staff_roles r on r.user_id = u.id
   where r.role = 'manager';
   ```

6. Disable public account creation in **Authentication → Settings → User Signups**. Staff accounts are created by a signed-in manager, not public signup.
7. In **Authentication → URL Configuration**, allow the password-reset callback URLs for local development (`http://localhost:5173/login?mode=reset`) and production (`https://<your-github-username>.github.io/Demo-Barbershop-UI/login?mode=reset`).
8. Deploy the protected staff-provisioning Edge Function from the repository root:

   ```powershell
   supabase link --project-ref kcrumbxhttufluyavqlp
   supabase functions deploy manage-staff
   ```

   Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. The service role key must never be added to the frontend or `.env` file. The function verifies the caller's access token and manager role before creating or deactivating a barber.
9. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` for local work, or in the GitHub Actions repository variables for deployment. These are publishable browser credentials; database RLS is the security boundary.

The manager dashboard provisions a confirmed Supabase Auth account with a temporary password, creates the matching barber profile and role, assigns active services, and initializes demo working hours. Share the temporary password with the barber through a secure channel. Deactivating a barber disables their public booking profile and removes their login role while preserving their row and historical bookings/revenue.

The SQL migration defaults new barbers to 100% commission and 09:00–21:00 availability for all weekdays. Managers can change commission, shop hours, services, and blockouts in the dashboard.

Signed-in staff can change their password in the portal or request a reset link from `/login`. Customer reschedule/reassignment emails are sent by `send-booking-email` when the bookings database webhook includes `UPDATE` events with both the new record and `old_record`; email delivery also requires the function's Resend secrets and webhook secret to be configured.

## Staff portal verification

1. Sign in with the seeded manager at `/login`. Confirm `/dashboard/manager` loads and the public footer has a **Staff Login** link.
2. Add a barber with a test email and temporary password. Check **Authentication → Users**, `public.staff_roles`, `public.barbers`, `public.barber_services`, and `public.working_hours` for the newly created records.
3. Sign out and sign in as that barber. Confirm `/dashboard/barber` shows only assigned bookings and only client names (no email, phone, or notes). Mark a test booking completed and confirm the earnings update.
4. As manager, create a time-off block and a recurring break. Check that the corresponding time no longer appears in the public booking form; remove each block afterward.
5. Test manager booking filters and actions (confirm, cancel, no-show, complete, reschedule/reassign, and walk-in), then update one service price/duration and shop hours. Confirm the public menu and available slots reflect the updates.
6. Reschedule and reassign a booking as manager; if email/webhook delivery is configured, confirm the customer receives updated appointment details and a refreshed calendar invite.
7. Change the barber password in the portal, then test the forgot-password link and confirm the redirect URLs are allow-listed.
8. As barber, check that yesterday's still-confirmed booking appears under **Past bookings to update**.
9. While signed in as a barber, visit `/dashboard/manager` and call `manager_list_bookings` from the client. Both must be denied. A direct `bookings` table read must also fail; the barber portal obtains only its limited fields through `barber_list_bookings`.
10. Test a deactivated barber login and confirm existing booking rows and revenue history remain intact.

The production build targets this repository's GitHub Pages path and includes a 404 redirect for refreshing staff deep links.
