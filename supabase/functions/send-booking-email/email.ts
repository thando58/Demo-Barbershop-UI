// Pure helpers for the booking emails: no network, no Deno APIs, easy to test.
export const TZ = 'Africa/Johannesburg'

export type Booking = {
  id: string
  service_name: string
  price_zar: number
  starts_at: string
  ends_at: string
  customer_name: string
  customer_email: string
  cancel_token: string
}
export type Shop = { name: string; address: string; phone: string; siteUrl: string; mapsUrl: string }
export type Kind = 'confirmed' | 'cancelled' | 'rescheduled'

// Customer-supplied text (their name!) goes into HTML, so it MUST be escaped.
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-ZA', { timeZone: TZ, ...o }).format(new Date(iso))
export const dateLong = (iso: string) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const dateShort = (iso: string) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' })
export const timeOf = (iso: string) => fmt(iso, { hour: '2-digit', minute: '2-digit', hour12: false })
const minutes = (b: Booking) => Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000)

export const manageUrl = (shop: Shop, token: string) => `${shop.siteUrl}/#manage=${token}`

export function renderEmail(kind: Kind, b: Booking, barberName: string, shop: Shop) {
  const first = b.customer_name.trim().split(/\s+/)[0]
  const when = `${dateLong(b.starts_at)} at ${timeOf(b.starts_at)}`
  const cancelled = kind === 'cancelled'
  const confirmed = kind === 'confirmed'
  const done = !cancelled
  const subject = confirmed
    ? `Booking confirmed: ${b.service_name}, ${dateShort(b.starts_at)} at ${timeOf(b.starts_at)}`
    : cancelled
      ? `Booking cancelled: ${b.service_name}, ${dateShort(b.starts_at)}`
      : `Booking updated: ${b.service_name}, ${dateShort(b.starts_at)} at ${timeOf(b.starts_at)}`
  const heading = confirmed ? 'You’re booked.' : cancelled ? 'Booking cancelled.' : 'Your booking changed.'
  const intro = confirmed
    ? `Hi ${first}, your chair is reserved. Here are the details.`
    : cancelled
      ? `Hi ${first}, this booking has been cancelled. If that wasn’t you, please phone the shop.`
      : `Hi ${first}, your appointment details have been updated. Here is the latest schedule.`
  const buttonLabel = cancelled ? 'Book again' : confirmed ? 'View or cancel booking' : 'View updated booking'
  const buttonUrl = cancelled ? shop.siteUrl : manageUrl(shop, b.cancel_token)
  const rows: [string, string][] = [
    ['Service', b.service_name],
    ['Barber', barberName],
    ['When', when],
    ['Duration', `${minutes(b)} min`],
    ['Price', `R${b.price_zar} (pay in the shop)`],
    ['Where', `${shop.name}, ${shop.address}`],
  ]
  const note = confirmed
    ? `Online cancellation closes 2 hours before your appointment. After that, please phone the shop on ${shop.phone}. A calendar invite is attached.`
    : cancelled
      ? `We’d love to see you another time.`
      : `Please use the updated appointment details above. A refreshed calendar invite is attached.`

  const preheader = cancelled
    ? `Your ${b.service_name} booking was cancelled`
    : `${b.service_name} with ${barberName}, ${when}`
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1eee5;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#171815">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1eee5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #d9d6ca">
<tr><td style="background:#171815;padding:18px 28px;font-size:20px;font-weight:700;letter-spacing:.06em;color:#ffffff">BRO<span style="color:#d7ff50">.</span>CODE <span style="font-size:10px;font-weight:600;letter-spacing:.14em;color:#a9a79c;margin-left:6px">${esc(shop.address.split(',')[0].toUpperCase())}</span></td></tr>
<tr><td style="padding:32px 28px 8px"><h1 style="margin:0 0 10px;font-size:34px;line-height:1.1;font-weight:600">${esc(heading)}</h1><p style="margin:0;font-size:15px;line-height:1.6;color:#4a4943">${esc(intro)}</p></td></tr>
<tr><td style="padding:20px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #d9d6ca">
${rows.map(([k, v]) => `<tr><td style="padding:12px 0;border-bottom:1px solid #d9d6ca;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#77756d;width:92px;vertical-align:top">${esc(k)}</td><td style="padding:12px 0;border-bottom:1px solid #d9d6ca;font-size:15px;line-height:1.5;font-weight:${k === 'When' ? 700 : 500}">${esc(v)}</td></tr>`).join('\n')}
</table></td></tr>
<tr><td style="padding:22px 28px 8px"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#d7ff50;color:#171815;text-decoration:none;font-weight:700;font-size:14px;padding:14px 26px;border:1px solid #171815">${esc(buttonLabel)}</a>${done ? ` &nbsp; <a href="${esc(shop.mapsUrl)}" style="font-size:13px;color:#171815">Get directions</a>` : ''}</td></tr>
<tr><td style="padding:18px 28px 30px"><p style="margin:0;font-size:12px;line-height:1.6;color:#77756d">${esc(note)}</p></td></tr>
<tr><td style="padding:16px 28px;background:#f6f4ec;border-top:1px solid #d9d6ca;font-size:11px;line-height:1.6;color:#8a887f">You received this email because a booking was made with this address at ${esc(shop.name)}.</td></tr>
</table></td></tr></table></body></html>`

  const text = [
    heading, '', intro, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '',
    `${buttonLabel}: ${buttonUrl}`,
    ...(done ? [`Directions: ${shop.mapsUrl}`] : []), '',
    note, '',
    `You received this email because a booking was made with this address at ${shop.name}.`,
  ].join('\n')

  return { subject, html, text }
}

// ---- Calendar invite (.ics) ----
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
// Lines over 75 characters must be folded (continuation lines start with a space)
const fold = (line: string) => (line.match(/.{1,73}/gu) ?? ['']).map((p, i) => (i ? ' ' + p : p)).join('\r\n')

export function buildIcs(b: Booking, barberName: string, shop: Shop): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bro Code//Booking//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.id}@brocode-booking`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(b.starts_at)}`,
    `DTEND:${icsDate(b.ends_at)}`,
    `SUMMARY:${icsEsc(`${b.service_name} at ${shop.name}`)}`,
    `LOCATION:${icsEsc(`${shop.name}, ${shop.address}`)}`,
    `DESCRIPTION:${icsEsc(`${b.service_name} with ${barberName}. R${b.price_zar}, pay in the shop. Manage: ${manageUrl(shop, b.cancel_token)}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Haircut in 1 hour', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}
