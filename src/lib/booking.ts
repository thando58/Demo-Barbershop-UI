import { supabase } from './supabase'

export const SHOP_TZ = 'Africa/Johannesburg'
// True once the send-booking-email function is deployed and the database webhook is set up.
export const EMAIL_CONFIRMATIONS = false

export type DbService = { id: string; name: string; category: 'Haircuts' | 'Beard & Grooming' | 'Combos'; price_zar: number; duration_minutes: number; description: string | null; popular: boolean }
export type DbBarber = { id: string; name: string; bio: string | null; photo_url: string | null; specialties: string[] }
export type PublicShopSettings = { is_open: boolean; opens_at: string; closes_at: string }
export type Confirmation = { bookingId: string; startsAt: string; endsAt: string }
export type ManagedBooking = { booking_id: string; status: 'confirmed' | 'cancelled' | 'completed' | 'no_show'; service_name: string; price_zar: number; barber_name: string; starts_at: string; ends_at: string; customer_name: string }
export type NewBooking = { barberId: string; serviceId: string; startsAt: string; name: string; email: string; phone: string; notes: string; consent: boolean }

function client() {
  if (!supabase) throw new Error('Online booking is not set up yet.')
  return supabase
}

// Our database functions raise readable messages with code P0001 — safe to show customers.
// Anything else (network, permissions) gets a generic message, and the detail goes to the console.
export function friendlyError(e: unknown): string {
  const err = e as { code?: string; message?: string }
  if (err?.code === 'P0001' && err.message) return err.message
  console.error(e)
  return 'Something went wrong. Please try again, or phone the shop.'
}

export async function loadServices(): Promise<DbService[]> {
  const { data, error } = await client()
    .from('services')
    .select('id,name,category,price_zar,duration_minutes,description,popular')
    .order('sort_order')
  if (error) throw error
  return (data ?? []) as DbService[]
}

export async function loadShopSettings(): Promise<PublicShopSettings> {
  const { data, error } = await client().from('shop_settings').select('is_open,opens_at,closes_at').eq('id', 1).single()
  if (error) throw error
  return data as PublicShopSettings
}

export async function loadBarbersFor(serviceId: string): Promise<DbBarber[]> {
  const { data, error } = await client()
    .from('barber_services')
    .select('barbers!inner(id,name,bio,photo_url,specialties)')
    .eq('service_id', serviceId)
  if (error) throw error
  const rows = (data ?? []) as unknown as { barbers: DbBarber }[]
  return rows.map(r => r.barbers).sort((a, b) => a.name.localeCompare(b.name))
}

export async function getSlots(barberId: string, serviceId: string, date: string): Promise<string[]> {
  const { data, error } = await client().rpc('get_available_slots', { p_barber_id: barberId, p_service_id: serviceId, p_date: date })
  if (error) throw error
  return ((data ?? []) as { slot_start: string }[]).map(r => r.slot_start)
}

export async function createBooking(b: NewBooking): Promise<Confirmation> {
  const { data, error } = await client().rpc('create_booking', {
    p_barber_id: b.barberId, p_service_id: b.serviceId, p_starts_at: b.startsAt,
    p_customer_name: b.name, p_customer_email: b.email, p_customer_phone: b.phone,
    p_notes: b.notes.trim() || null, p_consent: b.consent,
  })
  if (error) throw error
  const r = data as { booking_id: string; starts_at: string; ends_at: string }
  return { bookingId: r.booking_id, startsAt: r.starts_at, endsAt: r.ends_at }
}

// Manage a booking from the secret link in the confirmation email (no account needed)
export async function getBookingByToken(token: string): Promise<ManagedBooking | null> {
  const { data, error } = await client().rpc('get_booking_by_token', { p_token: token })
  if (error) throw error
  return (data as ManagedBooking | null) ?? null
}
export async function cancelBookingByToken(token: string): Promise<void> {
  const { error } = await client().rpc('cancel_booking_by_token', { p_token: token })
  if (error) throw error
}

// ---- dates & times: always shown in shop time (South Africa), whatever the visitor's device says ----
export function upcomingDates(count: number): string[] {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TZ }).format(new Date()) // YYYY-MM-DD
  const base = new Date(`${today}T12:00:00Z`).getTime()
  return Array.from({ length: count }, (_, i) => new Date(base + i * 86_400_000).toISOString().slice(0, 10))
}
export const fmtTime = (iso: string) =>
  new Intl.DateTimeFormat('en-ZA', { timeZone: SHOP_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
export const fmtDateLong = (iso: string) =>
  new Intl.DateTimeFormat('en-ZA', { timeZone: SHOP_TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
export const fmtChip = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00Z`)
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', ...o }).format(d)
  return { weekday: f({ weekday: 'short' }), day: f({ day: 'numeric' }), month: f({ month: 'short' }) }
}
