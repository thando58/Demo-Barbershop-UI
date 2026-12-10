import { supabase } from '../lib/supabase'

export type StaffProfile = {
  userId: string
  role: 'manager' | 'barber'
  barberId: string | null
  displayName: string | null
}
export type StaffBarber = {
  id: string
  name: string
  specialties: string[]
  active: boolean
  commission_percent: number
}
export type StaffService = {
  id: string
  name: string
  category: string
  price_zar: number
  duration_minutes: number
  active: boolean
}
export type StaffBooking = {
  booking_id: string
  barber_id?: string
  barber_name?: string
  service_id?: string
  customer_name: string
  customer_email?: string
  customer_phone?: string
  notes?: string | null
  service_name: string
  price_zar: number
  starts_at: string
  ends_at: string
  status: 'confirmed' | 'completed' | 'cancelled' | 'no_show'
  commission_percent?: number
  is_walk_in?: boolean
}
export type Block = {
  id: string
  barber_id: string | null
  starts_at?: string
  ends_at?: string
  weekday?: number
  reason: string | null
  recurring: boolean
}
type TimeOffRow = Pick<Block, 'id' | 'barber_id' | 'starts_at' | 'ends_at' | 'reason'>
type RecurringBlockRow = TimeOffRow & Pick<Block, 'weekday'>

function client() {
  if (!supabase) throw new Error('Staff access is not configured. Contact the shop manager.')
  return supabase
}

export async function getStaffProfile(userId: string): Promise<StaffProfile | null> {
  const { data, error } = await client().from('staff_roles').select('role,barber_id').eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!data || (data.role !== 'manager' && data.role !== 'barber')) return null
  if (data.role === 'barber' && data.barber_id) {
    const { data: barber, error: barberError } = await client()
      .from('barbers').select('name').eq('id', data.barber_id).single()
    if (barberError) throw barberError
    return { userId, role: data.role, barberId: data.barber_id, displayName: barber.name }
  }
  return { userId, role: data.role, barberId: data.barber_id, displayName: null }
}

export async function managerData(filters: {
  from: string | null
  to: string | null
  barberId: string | null
  status: string | null
}) {
  const db = client()
  const [bookings, barbers, services, settings, timeOff, recurring] = await Promise.all([
    db.rpc('manager_list_bookings', {
      p_from: filters.from, p_to: filters.to, p_barber_id: filters.barberId, p_status: filters.status,
    }),
    db.rpc('manager_list_barbers'),
    db.from('services').select('id,name,category,price_zar,duration_minutes,active').order('sort_order'),
    db.from('shop_settings').select('is_open,opens_at,closes_at').eq('id', 1).single(),
    db.from('time_off').select('id,barber_id,starts_at,ends_at,reason').order('starts_at'),
    db.from('recurring_blocks').select('id,barber_id,weekday,starts_at,ends_at,reason').order('weekday'),
  ])
  for (const result of [bookings, barbers, services, settings, timeOff, recurring]) {
    if (result.error) throw result.error
  }
  const timeOffRows = (timeOff.data ?? []) as TimeOffRow[]
  const recurringRows = (recurring.data ?? []) as RecurringBlockRow[]
  const blocks: Block[] = [
    ...timeOffRows.map(row => ({ ...row, recurring: false })),
    ...recurringRows.map(row => ({ ...row, recurring: true })),
  ]
  return {
    bookings: (bookings.data ?? []) as StaffBooking[],
    barbers: (barbers.data ?? []) as StaffBarber[],
    services: (services.data ?? []) as StaffService[],
    settings: settings.data as { is_open: boolean; opens_at: string; closes_at: string },
    blocks,
  }
}

export async function barberData(myBarberId: string) {
  const db = client()
  const [bookings, blocks, recurring] = await Promise.all([
    db.rpc('barber_list_bookings'),
    db.from('time_off').select('id,barber_id,starts_at,ends_at,reason').order('starts_at'),
    db.from('recurring_blocks').select('id,barber_id,weekday,starts_at,ends_at,reason').order('weekday'),
  ])
  if (bookings.error) throw bookings.error
  if (blocks.error) throw blocks.error
  if (recurring.error) throw recurring.error
  const timeOffRows = (blocks.data ?? []) as TimeOffRow[]
  const recurringRows = (recurring.data ?? []) as RecurringBlockRow[]
  return {
    bookings: (bookings.data ?? []) as StaffBooking[],
    blocks: [
      ...timeOffRows.filter(row => row.barber_id === null || row.barber_id === myBarberId)
        .map(row => ({ ...row, recurring: false })),
      ...recurringRows.map(row => ({ ...row, recurring: true })),
    ] as Block[],
  }
}

export async function completeOwnBooking(bookingId: string) {
  const { error } = await client().rpc('barber_complete_booking', { p_booking_id: bookingId })
  if (error) throw error
}

export async function updateBooking(input: {
  bookingId: string
  status?: StaffBooking['status']
  startsAt?: string
  barberId?: string
}) {
  const { error } = await client().rpc('manager_update_booking', {
    p_booking_id: input.bookingId,
    p_status: input.status ?? null,
    p_starts_at: input.startsAt ?? null,
    p_barber_id: input.barberId ?? null,
  })
  if (error) throw error
}

export async function createWalkIn(input: {
  barberId: string
  serviceId: string
  startsAt: string
  customerName: string
}) {
  const { error } = await client().rpc('manager_create_walkin', {
    p_barber_id: input.barberId,
    p_service_id: input.serviceId,
    p_starts_at: input.startsAt,
    p_customer_name: input.customerName,
  })
  if (error) throw error
}

export async function saveShopSettings(settings: { is_open: boolean; opens_at: string; closes_at: string }) {
  const { error } = await client().from('shop_settings')
    .update({ ...settings, updated_at: new Date().toISOString() }).eq('id', 1)
  if (error) throw error
}

export async function saveService(service: Pick<StaffService, 'id' | 'price_zar' | 'duration_minutes' | 'active'>) {
  const { error } = await client().from('services')
    .update({ price_zar: service.price_zar, duration_minutes: service.duration_minutes, active: service.active })
    .eq('id', service.id)
  if (error) throw error
}

export async function addTimeOff(input: {
  barberId: string | null
  startsAt: string
  endsAt: string
  reason: string
}) {
  const { error } = await client().from('time_off').insert({
    barber_id: input.barberId, starts_at: input.startsAt, ends_at: input.endsAt, reason: input.reason,
  })
  if (error) throw error
}

export async function addRecurringBlock(input: {
  barberId: string | null
  weekday: number
  startsAt: string
  endsAt: string
  reason: string
}) {
  const { error } = await client().from('recurring_blocks').insert({
    barber_id: input.barberId, weekday: input.weekday, starts_at: input.startsAt,
    ends_at: input.endsAt, reason: input.reason,
  })
  if (error) throw error
}

export async function removeBlock(block: Block) {
  const { error } = await client().from(block.recurring ? 'recurring_blocks' : 'time_off').delete().eq('id', block.id)
  if (error) throw error
}

export async function saveBarber(input: {
  action: 'create' | 'deactivate'
  barberId?: string
  name?: string
  email?: string
  specialty?: string
  commissionPercent?: number
  temporaryPassword?: string
}) {
  const { data, error } = await client().functions.invoke('manage-staff', { body: input })
  if (error) {
    if (typeof error === 'object' && error !== null && 'context' in error && error.context instanceof Response) {
      const body: unknown = await error.context.json()
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
        throw new Error(body.error)
      }
    }
    throw error
  }
  if (data?.error) throw new Error(String(data.error))
}

export function shopDate(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(value)
}

export function shopTime(value = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(value)
}

export function shopDateTime(date: string, time: string) {
  return new Date(`${date}T${time}:00+02:00`).toISOString()
}

export function showDate(value: string) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg', weekday: 'short', day: 'numeric', month: 'short',
  }).format(new Date(value))
}

export function showTime(value: string) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(value))
}

export function revenue(value: number) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(value)
}

