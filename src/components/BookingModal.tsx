import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, Clock3, Loader2, X } from 'lucide-react'
import {
  createBooking, EMAIL_CONFIRMATIONS, fmtChip, fmtDateLong, fmtTime, friendlyError, getSlots,
  loadBarbersFor, loadServices, upcomingDates,
  type Confirmation, type DbBarber, type DbService,
} from '../lib/booking'
import { bookingEnabled } from '../lib/supabase'
import '../booking.css'

type Step = 'service' | 'barber' | 'when' | 'details' | 'done'
const TITLES: Record<Exclude<Step, 'done'>, string> = {
  service: 'What are we doing?', barber: 'Pick your barber.', when: 'Pick a time.', details: 'Almost there.',
}
const STEP_NO = { service: 1, barber: 2, when: 3, details: 4, done: 4 } as const
const PREVIOUS: Record<Exclude<Step, 'service' | 'done'>, Step> = { barber: 'service', when: 'barber', details: 'when' }
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export default function BookingModal({ open, onClose, initialService = '' }: { open: boolean; onClose: () => void; initialService?: string }) {
  const [step, setStep] = useState<Step>('service')
  const [services, setServices] = useState<DbService[] | null>(null)
  const [service, setService] = useState<DbService | null>(null)
  const [barbers, setBarbers] = useState<DbBarber[] | null>(null)
  const [barber, setBarber] = useState<DbBarber | null>(null)
  const dates = useMemo(() => upcomingDates(21), [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const [date, setDate] = useState(dates[0])
  const [slots, setSlots] = useState<string[] | null>(null)
  const [slot, setSlot] = useState('')
  const [form, setForm] = useState({ name: '', email: '', phone: '', notes: '', consent: false })
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Confirmation | null>(null)
  const [preselected, setPreselected] = useState(false)

  // Fresh start every time the dialog opens
  useEffect(() => {
    if (!open) return
    setStep('service'); setService(null); setBarber(null); setBarbers(null); setDate(dates[0])
    setSlots(null); setSlot(''); setError(''); setLoadError(''); setDone(null); setPreselected(false)
    setForm(f => ({ ...f, consent: false }))
  }, [open, dates])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Load the service list once
  useEffect(() => {
    if (!open || services || !bookingEnabled) return
    let live = true
    loadServices().then(s => live && setServices(s)).catch(e => live && setLoadError(friendlyError(e)))
    return () => { live = false }
  }, [open, services])

  // "Book this cut" buttons elsewhere on the page pre-select a service and skip ahead
  useEffect(() => {
    if (!open || !services || !initialService || preselected) return
    setPreselected(true)
    const match = services.find(s => s.name === initialService)
    if (match) { setService(match); setStep('barber') }
  }, [open, services, initialService, preselected])

  // Barbers who offer the chosen service
  useEffect(() => {
    if (!service) return
    let live = true
    setBarbers(null); setLoadError('')
    loadBarbersFor(service.id).then(b => live && setBarbers(b)).catch(e => live && setLoadError(friendlyError(e)))
    return () => { live = false }
  }, [service])

  // Free times for barber + service + date. `live` stops a slow, old response overwriting a newer one.
  useEffect(() => {
    if (step !== 'when' || !service || !barber || !date) return
    let live = true
    setSlots(null); setSlot(''); setLoadError('')
    getSlots(barber.id, service.id, date).then(s => live && setSlots(s)).catch(e => live && setLoadError(friendlyError(e)))
    return () => { live = false }
  }, [step, service, barber, date])

  if (!open) return null

  const goTo = (s: Step) => { setError(''); setLoadError(''); setStep(s) }
  const set = (k: 'name' | 'email' | 'phone' | 'notes') => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!service || !barber || !slot || busy) return
    const name = form.name.trim(), email = form.email.trim(), phone = form.phone.trim()
    if (name.length < 2 || !EMAIL_RE.test(email) || phone.replace(/\D/g, '').length < 9 || phone.length > 20) {
      setError('Check your name, email address and phone number.'); return
    }
    if (!form.consent) { setError('Please accept the privacy notice to book.'); return }
    setError(''); setBusy(true)
    try {
      setDone(await createBooking({ barberId: barber.id, serviceId: service.id, startsAt: slot, name, email, phone, notes: form.notes, consent: form.consent }))
      setStep('done')
    } catch (err) {
      const msg = friendlyError(err)
      setError(msg)
      if (/no longer available|just taken/i.test(msg)) setStep('when') // someone beat them to it: pick again
    } finally { setBusy(false) }
  }

  const summary = service && barber && <div className="bk-summary"><strong>{service.name}</strong><span>with {barber.name} · {service.duration_minutes} min · R{service.price_zar}</span>{slot && <span className="bk-when">{fmtDateLong(slot)} · {fmtTime(slot)}</span>}</div>

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title">
      <button className="modal-close" onClick={onClose} aria-label="Close booking dialog"><X /></button>

      {!bookingEnabled ? <div className="success-state"><p className="eyebrow">BOOKING OFFLINE</p><h2 id="booking-title">Back soon.</h2><p>Online booking isn’t switched on yet. Please phone the shop to book your chair.</p><button className="button button-lime" onClick={onClose}>Close</button></div>

      : step === 'done' && done && service && barber ? <div className="success-state">
        <span className="success-icon"><Check /></span><p className="eyebrow">BOOKING CONFIRMED</p><h2 id="booking-title">See you<br />there.</h2>
        <div className="bk-summary bk-summary-done"><strong>{service.name}</strong><span>with {barber.name} · {service.duration_minutes} min · R{service.price_zar}</span><span className="bk-when">{fmtDateLong(done.startsAt)} · {fmtTime(done.startsAt)}</span></div>
        <p>{EMAIL_CONFIRMATIONS ? <>A confirmation is on its way to <strong>{form.email.trim()}</strong>, with a link to cancel if your plans change. Check your spam folder if it doesn’t arrive in a few minutes. Pay in the shop on the day.</> : 'Screenshot or note these details. Pay in the shop on the day.'}</p>
        <button className="button button-lime" onClick={onClose}>Done</button>
      </div>

      : <>
        {step !== 'service' && <button className="bk-back" onClick={() => goTo(PREVIOUS[step as keyof typeof PREVIOUS])}><ArrowLeft size={14} /> Back</button>}
        <p className="eyebrow">STEP {STEP_NO[step]} OF 4</p>
        <h2 id="booking-title" className="bk-title">{TITLES[step as keyof typeof TITLES]}</h2>
        {loadError && <p className="form-error" role="alert">{loadError}</p>}

        {step === 'service' && (!services ? (loadError ? null : <p className="bk-loading"><Loader2 className="bk-spin" size={16} /> Loading services…</p>)
          : services.length === 0 ? <p className="bk-empty">No services are available to book yet.</p>
          : <div className="bk-list">{services.map(s => <button key={s.id} className="bk-option" onClick={() => { setService(s); setBarber(null); goTo('barber') }}>
            <span className="bk-option-main"><strong>{s.name}</strong><small><Clock3 size={11} /> {s.duration_minutes} min</small></span><span className="bk-price">R{s.price_zar}</span></button>)}</div>)}

        {step === 'barber' && (!barbers ? (loadError ? null : <p className="bk-loading"><Loader2 className="bk-spin" size={16} /> Finding barbers…</p>)
          : barbers.length === 0 ? <p className="bk-empty">No barbers are taking {service?.name} bookings right now.</p>
          : <div className="bk-list">{barbers.map(b => <button key={b.id} className="bk-option" onClick={() => { setBarber(b); goTo('when') }}>
            <span className="bk-avatar" aria-hidden="true">{b.name.charAt(0)}</span>
            <span className="bk-option-main"><strong>{b.name}</strong>{b.specialties.length > 0 && <small>{b.specialties.join(' · ')}</small>}</span></button>)}</div>)}

        {step === 'when' && <>
          {summary}
          <div className="bk-dates" role="group" aria-label="Choose a date">{dates.map(d => { const c = fmtChip(d); return <button key={d} className={`bk-date ${d === date ? 'active' : ''}`} aria-pressed={d === date} onClick={() => setDate(d)}><small>{c.weekday}</small><strong>{c.day}</strong><small>{c.month}</small></button> })}</div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {!slots ? (loadError ? null : <p className="bk-loading"><Loader2 className="bk-spin" size={16} /> Checking times…</p>)
            : slots.length === 0 ? <p className="bk-empty">No free times on this day. Try another date.</p>
            : <div className="bk-slots" role="group" aria-label="Available times">{slots.map(s => <button key={s} className={`bk-slot ${s === slot ? 'active' : ''}`} aria-pressed={s === slot} onClick={() => { setSlot(s); setError('') }}>{fmtTime(s)}</button>)}</div>}
          <button className="button button-lime form-submit bk-next" disabled={!slot} onClick={() => goTo('details')}>Continue</button>
        </>}

        {step === 'details' && <form className="booking-form" onSubmit={submit}>
          {summary}
          <label>Your name<input value={form.name} onChange={set('name')} autoComplete="name" placeholder="e.g. Kabelo M." required /></label>
          <label>Email address<input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" required /></label>
          <label>Phone number<input value={form.phone} onChange={set('phone')} autoComplete="tel" inputMode="tel" placeholder="+27 82 000 0000" required /></label>
          <label>Anything the barber should know? <span className="optional">(optional)</span><input value={form.notes} onChange={set('notes')} maxLength={500} placeholder="e.g. reference photo, sensitive scalp" /></label>
          <label className="bk-consent"><input type="checkbox" checked={form.consent} onChange={e => setForm(f => ({ ...f, consent: e.target.checked }))} /><span>I agree that Bro Code may store my name, email and phone number to manage this booking.</span></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-lime form-submit" disabled={busy}>{busy ? 'Booking…' : 'Confirm booking'}</button>
        </form>}
      </>}
    </section>
  </div>
}
