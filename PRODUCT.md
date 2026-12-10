# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite, React, TypeScript, Tailwind CSS, and Supabase (Postgres, Auth, Row Level Security, and Edge Functions).

## Users

Public customers looking for a barbershop service at Mall of Africa in Midrand, Gauteng; managers operating the shop; and barbers checking their own schedules and earnings.

## Product Purpose

Bro Code's website helps customers explore the shop, check live appointment availability, and book a service. It also provides separate, role-protected portals for managers and barbers to operate the booking system.

## Positioning

Positioning is undecided. The requested before-and-after and hairstyle viewer are demonstrations, not evidence of actual shop work.

## Operating Context

South African barbershop; prices use South African rand. Visitors may use the site on mobile while planning a mall visit.

## Capabilities and Constraints

The public site includes a before-and-after comparison, categorized service menu, interactive hairstyle viewer, contact form, and directions. When the Supabase schema and public credentials are configured, customers can book from live service, barber, and availability data, and manage cancellations using a private booking link. The contact form remains a demo form.

Staff sign in at `/login`. Managers can review and manage bookings, create walk-ins, manage barber accounts, control shop hours and services, and add one-off or recurring blockouts. Barbers can view only their own appointments, see client names without contact details, mark appointments completed, and review their earnings and blocked time. Database policies and role-checked functions enforce access; hiding controls in the UI is not the security boundary.

The database migration must be applied and the manager-provisioning Edge Function deployed before staff workflows are operational. The initial manager is registered manually in Supabase Auth and `staff_roles`. Public booking availability excludes shop closures, barber schedules, existing bookings, and configured blockouts.

## Brand Commitments

The requested name is Bro Code. Location is Mall of Africa, Midrand, Gauteng. Use dummy contact and social details until replaced.

## Evidence on Hand

The codebase contains a Supabase booking system and staff portals, but deployment and database setup are environment-specific. The current service list, prices, demo barbers, hours, imagery, phone number, email address, and social handle are placeholders and must be confirmed by the shop before launch. Booking confirmation emails also require the email Edge Function, provider credentials, and database webhook to be configured.

## Product Principles

- Make services, prices, and location easy to find.
- Make the key interactions work on touch and keyboard.
- Keep demo content distinct from verified shop information.
- Enforce staff permissions and client privacy in Supabase, not only in the interface.
