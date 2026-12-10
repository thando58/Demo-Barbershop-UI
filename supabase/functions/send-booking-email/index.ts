// Supabase Edge Function: emails the customer when a booking is created, cancelled, or rescheduled.
// Triggered by a Database Webhook on public.bookings (INSERT + UPDATE), so it runs
// on the server and cannot be skipped or faked from the browser.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { buildIcs, renderEmail, type Booking, type Kind, type Shop } from './email.ts'

const env = (k: string, fallback = '') => Deno.env.get(k) ?? fallback
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// Compare secrets without leaking timing information
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  // 1. Only our database webhook may call this function
  const secret = env('WEBHOOK_SECRET')
  if (!secret || !safeEqual(req.headers.get('x-webhook-secret') ?? '', secret)) return json({ error: 'unauthorized' }, 401)

  const siteUrl = env('SITE_URL').replace(/\/+$/, '')
  if (!siteUrl || !env('RESEND_API_KEY')) {
    console.error('Missing SITE_URL or RESEND_API_KEY secret')
    return json({ error: 'server not configured' }, 500)
  }

  // 2. Decide whether this event needs an email
  let payload: { type?: string; record?: Record<string, unknown>; old_record?: Record<string, unknown> | null }
  try { payload = await req.json() } catch { return json({ error: 'bad json' }, 400) }
  const rec = payload.record as (Booking & {
    status: string; barber_id: string; email_sent_at: string | null; is_walk_in?: boolean
  }) | undefined
  if (!rec) return json({ skipped: 'no record' })
  if (rec.is_walk_in) return json({ skipped: 'walk-in booking' })

  let kind: Kind | null = null
  if (payload.type === 'INSERT' && rec.status === 'confirmed') kind = 'confirmed'
  else if (payload.type === 'UPDATE' && rec.status === 'cancelled' && payload.old_record?.status !== 'cancelled') {
    kind = 'cancelled'
  } else if (
    payload.type === 'UPDATE' &&
    rec.status === 'confirmed' &&
    payload.old_record?.status === 'confirmed' &&
    (rec.starts_at !== payload.old_record.starts_at ||
      rec.ends_at !== payload.old_record.ends_at ||
      rec.barber_id !== payload.old_record.barber_id)
  ) {
    kind = 'rescheduled'
  }
  if (!kind) return json({ skipped: 'nothing to send' })
  if (kind === 'confirmed' && rec.email_sent_at) return json({ skipped: 'already sent' })

  // 3. Look up the barber's name
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: barber } = await db.from('barbers').select('name').eq('id', rec.barber_id).maybeSingle()
  const barberName = (barber as { name?: string } | null)?.name ?? 'your barber'

  const shop: Shop = {
    name: env('SHOP_NAME', 'Bro Code Barbershop'),
    address: env('SHOP_ADDRESS', 'Mall of Africa, Midrand, Gauteng'),
    phone: env('SHOP_PHONE', '+27 11 000 0000'),
    siteUrl,
    mapsUrl: env('SHOP_MAPS_URL', 'https://www.google.com/maps/search/?api=1&query=Mall+of+Africa+Midrand+Gauteng'),
  }
  const { subject, html, text } = renderEmail(kind, rec, barberName, shop)

  // 4. Send through Resend. The Idempotency-Key means a repeated webhook can never double-send.
  const replyTo = env('REPLY_TO')
  const idempotencyKey = kind === 'rescheduled'
    ? `booking-${rec.id}-${kind}-${rec.barber_id}-${rec.starts_at}-${rec.ends_at}`
    : `booking-${rec.id}-${kind}`
  const res = await fetch(env('RESEND_API_URL', 'https://api.resend.com/emails'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env('RESEND_API_KEY')}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      from: env('EMAIL_FROM', 'Bro Code <onboarding@resend.dev>'),
      to: [rec.customer_email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject, html, text,
      ...(kind !== 'cancelled' ? { attachments: [{ filename: 'booking.ics', content: toBase64(buildIcs(rec, barberName, shop)) }] } : {}),
    }),
  })
  if (!res.ok) {
    console.error('Resend rejected the email', res.status, await res.text())
    return json({ error: 'email provider error', status: res.status }, 502)
  }

  // 5. Record that the confirmation went out
  if (kind === 'confirmed') await db.from('bookings').update({ email_sent_at: new Date().toISOString() }).eq('id', rec.id)
  return json({ sent: kind })
})
