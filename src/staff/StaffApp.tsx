import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, CalendarDays, Check, Clock3, KeyRound, LogOut, Plus, Scissors, ShieldCheck, Trash2 } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import {
  addRecurringBlock, addTimeOff, barberData, completeOwnBooking, createWalkIn,
  getStaffProfile, managerData, revenue, removeBlock, saveBarber, saveService,
  saveShopSettings, shopDate, shopDateTime, shopTime, showDate, showTime, updateBooking,
  type Block, type StaffBooking, type StaffProfile,
} from './staff-api'
import { appPath, currentAppPath } from './routing'
import './staff.css'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const statuses = ['Upcoming', 'Completed', 'Cancelled', 'No-Show'] as const
type StatusFilter = typeof statuses[number] | 'All'
type Range = 'today' | 'week' | 'month' | 'custom'
const dbStatus: Record<Exclude<StatusFilter, 'All'>, StaffBooking['status']> = {
  Upcoming: 'confirmed', Completed: 'completed', Cancelled: 'cancelled', 'No-Show': 'no_show',
}
const statusLabel = (status: StaffBooking['status']) => status === 'no_show' ? 'No-show' : status
const localInput = (iso: string) => {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date(iso))
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso))
  return { date, time }
}
const rangeDates = (range: Exclude<Range, 'custom'>, today: string) => {
  const current = new Date(`${today}T12:00:00Z`)
  if (range === 'today') return { from: today, to: today }
  if (range === 'week') {
    const weekday = current.getUTCDay()
    current.setUTCDate(current.getUTCDate() - ((weekday + 6) % 7))
    const from = current.toISOString().slice(0, 10)
    current.setUTCDate(current.getUTCDate() + 6)
    return { from, to: current.toISOString().slice(0, 10) }
  }
  return { from: `${today.slice(0, 7)}-01`, to: today }
}

function Login({ onLogin, onReset }: {
  onLogin: (email: string, password: string) => Promise<void>
  onReset: (email: string) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [resetMessage, setResetMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true); setError('')
    try { await onLogin(email.trim(), password) }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in. Try again.') }
    finally { setBusy(false) }
  }
  const resetPassword = async () => {
    if (!email.trim()) { setError('Enter your staff email address first.'); return }
    setBusy(true); setError(''); setResetMessage('')
    try {
      await onReset(email.trim())
      setResetMessage('If this email belongs to a staff account, a password reset link will be sent.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to send a password reset link.') }
    finally { setBusy(false) }
  }
  return <main className="staff-login">
    <a className="staff-brand" href={appPath('/')}><span className="staff-brand-mark"><Scissors size={19}/></span>BRO<span>.</span>CODE <small>STAFF ACCESS</small></a>
    <section className="staff-login-card">
      <p className="staff-eyebrow"><ShieldCheck size={14}/> PRIVATE STAFF PORTAL</p>
      <h1>Welcome<br/>back.</h1>
      <p className="staff-muted">Sign in with the email and password issued by your manager.</p>
      <form className="staff-form" onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required/></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required/></label>
        {error && <p className="staff-error" role="alert">{error}</p>}
        {resetMessage && <p className="staff-muted" role="status">{resetMessage}</p>}
        <button className="staff-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowLeft size={15}/></button>
        <button className="staff-text-button" type="button" disabled={busy} onClick={() => void resetPassword()}>Forgot password?</button>
      </form>
      <a className="staff-back-link" href={appPath('/')}>← Back to Bro Code</a>
    </section>
  </main>
}

function PasswordUpdate({ onUpdate, onDone, doneLabel = 'Done' }: {
  onUpdate: (password: string) => Promise<void>
  onDone: () => void
  doneLabel?: string
}) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < 10) { setError('Use at least 10 characters.'); return }
    if (password !== confirmation) { setError('The passwords do not match.'); return }
    setBusy(true); setError('')
    try { await onUpdate(password); setSaved(true) }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update password.') }
    finally { setBusy(false) }
  }
  return <section className="staff-panel staff-password-panel">
    {saved
      ? <><p className="staff-success" role="status">Password updated.</p><button className="staff-secondary" onClick={onDone}>{doneLabel}</button></>
      : <form className="staff-form-grid" onSubmit={submit}>
        <h3 className="staff-form-title">Set a new password</h3>
        <label>New password<input type="password" autoComplete="new-password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} required/></label>
        <label>Confirm password<input type="password" autoComplete="new-password" minLength={10} value={confirmation} onChange={e => setConfirmation(e.target.value)} required/></label>
        {error && <p className="staff-error" role="alert">{error}</p>}
        <div className="staff-password-actions"><button className="staff-primary" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button><button className="staff-secondary" type="button" onClick={onDone} disabled={busy}>Cancel</button></div>
      </form>}
  </section>
}

function StaffShell({ profile, onSignOut, onPasswordChange, children }: {
  profile: StaffProfile; onSignOut: () => void; onPasswordChange: (password: string) => Promise<void>; children: ReactNode
}) {
  const [changingPassword, setChangingPassword] = useState(false)
  return <main className="staff-app">
    <header className="staff-header">
      <a className="staff-brand" href={appPath('/')}><span className="staff-brand-mark"><Scissors size={17}/></span>BRO<span>.</span>CODE <small>{profile.role.toUpperCase()} PORTAL</small></a>
      <div className="staff-header-actions"><span className="staff-role-pill">{profile.role}</span><button className="staff-quiet-button" onClick={() => setChangingPassword(v => !v)}><KeyRound size={15}/>{changingPassword ? 'Close password' : 'Change password'}</button><button className="staff-quiet-button" onClick={onSignOut}><LogOut size={15}/> Sign out</button></div>
    </header>
    <div className="staff-content">
      {changingPassword && <PasswordUpdate onUpdate={onPasswordChange} onDone={() => setChangingPassword(false)}/>}
      {children}
    </div>
  </main>
}

function ManagerDashboard() {
  const today = shopDate()
  const [range, setRange] = useState<Range>('today')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [barberFilter, setBarberFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [data, setData] = useState<Awaited<ReturnType<typeof managerData>> | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [newBarber, setNewBarber] = useState({ name: '', email: '', specialty: '', commission: '100', password: '' })
  const [walkIn, setWalkIn] = useState({ barberId: '', serviceId: '', date: today, time: shopTime(), name: '' })
  const [block, setBlock] = useState({
    barberId: '', reason: '', date: today, start: '12:00', end: '13:00',
    recurring: false, weekday: '1',
  })
  const [serviceEdits, setServiceEdits] = useState<Record<string, { price: string; duration: string }>>({})
  const [shop, setShop] = useState({ is_open: true, opens_at: '09:00', closes_at: '21:00' })

  const refresh = useCallback(async () => {
    setError('')
    try {
      const loaded = await managerData({ from, to, barberId: null, status: null })
      setData(loaded)
      setShop({ ...loaded.settings, opens_at: loaded.settings.opens_at.slice(0, 5), closes_at: loaded.settings.closes_at.slice(0, 5) })
      setServiceEdits(Object.fromEntries(loaded.services.map(s => [
        s.id, { price: String(s.price_zar), duration: String(s.duration_minutes) },
      ])))
      setWalkIn(w => ({
        ...w,
        barberId: w.barberId || loaded.barbers.find(b => b.active)?.id || '',
        serviceId: w.serviceId || loaded.services.find(s => s.active)?.id || '',
      }))
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load manager data.') }
  }, [from, to, version])

  useEffect(() => { void refresh() }, [refresh])

  const bookings = useMemo(() => (data?.bookings ?? []).filter(b => {
    if (barberFilter && b.barber_id !== barberFilter) return false
    if (statusFilter !== 'All' && b.status !== dbStatus[statusFilter]) return false
    if (statusFilter === 'Upcoming' && new Date(b.starts_at).getTime() < Date.now()) return false
    return true
  }), [data, barberFilter, statusFilter])
  const completed = (data?.bookings ?? []).filter(b => b.status === 'completed')
  const projected = (data?.bookings ?? []).filter(b => b.status === 'confirmed' && new Date(b.starts_at).getTime() >= Date.now())
  const completedTotal = completed.reduce((sum, b) => sum + b.price_zar, 0)
  const projectedTotal = projected.reduce((sum, b) => sum + b.price_zar, 0)
  const avgTicket = completed.length ? completedTotal / completed.length : 0
  const perBarber = Object.entries((data?.bookings ?? []).filter(b => b.status === 'completed')
    .reduce<Record<string, number>>((acc, b) => {
      const key = b.barber_name ?? 'Barber'; acc[key] = (acc[key] ?? 0) + b.price_zar; return acc
    }, {}))
  const perService = Object.entries((data?.bookings ?? []).filter(b => b.status === 'completed')
    .reduce<Record<string, number>>((acc, b) => {
      acc[b.service_name] = (acc[b.service_name] ?? 0) + b.price_zar; return acc
    }, {}))

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true); setError(''); setMessage('')
    try { await action(); setMessage(success); setVersion(v => v + 1) }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed. Please try again.') }
    finally { setBusy(false) }
  }
  const chooseRange = (next: Exclude<Range, 'custom'>) => {
    const dates = rangeDates(next, today)
    setRange(next); setFrom(dates.from); setTo(dates.to)
  }
  const addBarber = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await saveBarber({
        action: 'create', name: newBarber.name, email: newBarber.email,
        specialty: newBarber.specialty, commissionPercent: Number(newBarber.commission),
        temporaryPassword: newBarber.password,
      })
      setNewBarber({ name: '', email: '', specialty: '', commission: '100', password: '' })
    }, 'Barber login and profile created.')
  }
  const addBooking = (event: FormEvent) => {
    event.preventDefault()
    void run(() => createWalkIn({
      barberId: walkIn.barberId, serviceId: walkIn.serviceId,
      startsAt: shopDateTime(walkIn.date, walkIn.time), customerName: walkIn.name,
    }), 'Walk-in booking created.')
  }
  const addBlock = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      if (block.recurring) {
        await addRecurringBlock({
          barberId: block.barberId || null, weekday: Number(block.weekday),
          startsAt: block.start, endsAt: block.end, reason: block.reason,
        })
      } else {
        await addTimeOff({
          barberId: block.barberId || null,
          startsAt: shopDateTime(block.date, block.start), endsAt: shopDateTime(block.date, block.end),
          reason: block.reason,
        })
      }
    }, 'Booking time blocked.')
  }
  const saveSettings = (event: FormEvent) => {
    event.preventDefault()
    void run(() => saveShopSettings(shop), 'Shop controls updated.')
  }

  return <section>
    <div className="staff-page-heading">
      <div><p className="staff-eyebrow">BRO CODE · OPERATIONS</p><h1>Manager<br/><em>dashboard.</em></h1></div>
      <div className={`shop-status ${shop.is_open ? 'is-open' : 'is-closed'}`}><span/> Shop {shop.is_open ? 'open' : 'closed'}</div>
    </div>
    {error && <p className="staff-alert staff-error" role="alert">{error}</p>}
    {message && <p className="staff-alert staff-success" role="status"><Check size={15}/>{message}</p>}

    <div className="staff-section-heading"><div><p className="staff-eyebrow">THE NUMBERS</p><h2>Revenue overview</h2></div>
      <div className="staff-range-tabs">{(['today', 'week', 'month', 'custom'] as const).map(item =>
        <button key={item} className={range === item ? 'selected' : ''} onClick={() => item === 'custom' ? setRange(item) : chooseRange(item)}>{item}</button>)}</div>
    </div>
    <div className="staff-inline-filters staff-range-inputs">
      <label>From<input type="date" value={from} onChange={e => { setRange('custom'); setFrom(e.target.value) }}/></label>
      <label>To<input type="date" value={to} onChange={e => { setRange('custom'); setTo(e.target.value) }}/></label>
    </div>
    <div className="staff-metrics staff-metrics-four">
      <article><span>TOTAL REVENUE</span><strong>{revenue(completedTotal + projectedTotal)}</strong><small>Completed plus scheduled work</small></article>
      <article><span>COMPLETED REVENUE</span><strong>{revenue(completedTotal)}</strong><small>Collected from completed bookings</small></article>
      <article><span>PROJECTED UPCOMING</span><strong>{revenue(projectedTotal)}</strong><small>{projected.length} confirmed future bookings</small></article>
      <article><span>AVERAGE TICKET</span><strong>{revenue(avgTicket)}</strong><small>{completed.length} completed appointments</small></article>
    </div>
    <div className="staff-breakdown-grid">
      <article className="staff-panel"><h3>Revenue by barber</h3>{perBarber.length ? perBarber.map(([name, amount]) =>
        <div className="staff-breakdown-row" key={name}><span>{name}</span><strong>{revenue(amount)}</strong></div>) : <p className="staff-empty">No completed bookings in this range.</p>}</article>
      <article className="staff-panel"><h3>Revenue by service</h3>{perService.length ? perService.map(([name, amount]) =>
        <div className="staff-breakdown-row" key={name}><span>{name}</span><strong>{revenue(amount)}</strong></div>) : <p className="staff-empty">No completed bookings in this range.</p>}</article>
    </div>
    <div className="staff-section-heading"><div><p className="staff-eyebrow">THE CHAIR BOOK</p><h2>All bookings</h2></div><CalendarDays size={21}/></div>
    <div className="staff-inline-filters">
      <label>Barber<select value={barberFilter} onChange={e => setBarberFilter(e.target.value)}><option value="">All barbers</option>{data?.barbers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value as StatusFilter)}><option>All</option>{statuses.map(s => <option key={s}>{s}</option>)}</select></label>
    </div>
    <div className="staff-booking-list">
      {bookings.map(b => <BookingRow key={b.booking_id} booking={b} barbers={data?.barbers ?? []} busy={busy}
        onChange={async changes => run(() => updateBooking({ bookingId: b.booking_id, ...changes }), 'Booking updated.')}/>)}
      {!bookings.length && <p className="staff-empty">No bookings match these filters and dates.</p>}
    </div>

    <div className="staff-section-heading"><div><p className="staff-eyebrow">ON THE SPOT</p><h2>Walk-in booking</h2></div></div>
    <form className="staff-panel staff-form-grid" onSubmit={addBooking}>
      <label>Client name<input value={walkIn.name} onChange={e => setWalkIn({ ...walkIn, name: e.target.value })} minLength={2} required/></label>
      <label>Service<select value={walkIn.serviceId} onChange={e => setWalkIn({ ...walkIn, serviceId: e.target.value })} required>{data?.services.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.name} · R{s.price_zar}</option>)}</select></label>
      <label>Barber<select value={walkIn.barberId} onChange={e => setWalkIn({ ...walkIn, barberId: e.target.value })} required>{data?.barbers.filter(b => b.active).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Date<input type="date" value={walkIn.date} onChange={e => setWalkIn({ ...walkIn, date: e.target.value })} required/></label>
      <label>Start time<input type="time" value={walkIn.time} onChange={e => setWalkIn({ ...walkIn, time: e.target.value })} required/></label>
      <button className="staff-primary" disabled={busy}><Plus size={16}/> Create walk-in</button>
    </form>

    <div className="staff-section-heading"><div><p className="staff-eyebrow">TIME AND BREAKS</p><h2>Block booking slots</h2></div><Clock3 size={21}/></div>
    <form className="staff-panel staff-form-grid" onSubmit={addBlock}>
      <label>Applies to<select value={block.barberId} onChange={e => setBlock({ ...block, barberId: e.target.value })}><option value="">Entire shop</option>{data?.barbers.filter(b => b.active).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Reason<input value={block.reason} onChange={e => setBlock({ ...block, reason: e.target.value })} placeholder="Lunch, leave, holiday…" required/></label>
      <label className="staff-checkbox"><input type="checkbox" checked={block.recurring} onChange={e => setBlock({ ...block, recurring: e.target.checked })}/> Recurring weekly</label>
      {block.recurring
        ? <label>Weekday<select value={block.weekday} onChange={e => setBlock({ ...block, weekday: e.target.value })}>{DAYS.map((day, i) => <option value={i} key={day}>{day}</option>)}</select></label>
        : <label>Date<input type="date" value={block.date} onChange={e => setBlock({ ...block, date: e.target.value })} required/></label>}
      <label>Starts<input type="time" value={block.start} onChange={e => setBlock({ ...block, start: e.target.value })} required/></label>
      <label>Ends<input type="time" value={block.end} onChange={e => setBlock({ ...block, end: e.target.value })} required/></label>
      <button className="staff-primary" disabled={busy}><Plus size={16}/> Block time</button>
    </form>
    <div className="staff-block-list">{data?.blocks.map(b => <div className="staff-block-row" key={`${b.recurring ? 'r' : 'o'}-${b.id}`}>
      <div><strong>{b.reason || 'Unavailable'}</strong><span>{b.barber_id ? data.barbers.find(x => x.id === b.barber_id)?.name ?? 'Barber' : 'Entire shop'} · {b.recurring ? `Every ${DAYS[b.weekday ?? 0]}, ${b.starts_at?.slice(0, 5)}–${b.ends_at?.slice(0, 5)}` : `${showDate(b.starts_at ?? '')}, ${showTime(b.starts_at ?? '')}–${showTime(b.ends_at ?? '')}`}</span></div>
      <button aria-label="Remove blocked time" onClick={() => void run(() => removeBlock(b), 'Block removed.')}><Trash2 size={15}/></button>
    </div>)}</div>

    <div className="staff-section-heading"><div><p className="staff-eyebrow">TEAM</p><h2>Barber management</h2></div></div>
    <div className="staff-team-list">{data?.barbers.map(b => <div className="staff-team-row" key={b.id}>
      <div><strong>{b.name}</strong><span>{b.specialties.join(' · ') || 'Specialty not set'} · {b.commission_percent}% commission · {b.active ? 'Active' : 'Inactive'}</span></div>
      {b.active && <button className="staff-danger-link" disabled={busy} onClick={() => void run(() => saveBarber({ action: 'deactivate', barberId: b.id }), 'Barber deactivated; booking history retained.')}>Deactivate</button>}
    </div>)}</div>
    <form className="staff-panel staff-form-grid" onSubmit={addBarber}>
      <h3 className="staff-form-title">Add a barber and login</h3>
      <label>Name<input value={newBarber.name} onChange={e => setNewBarber({ ...newBarber, name: e.target.value })} minLength={2} required/></label>
      <label>Email<input type="email" value={newBarber.email} onChange={e => setNewBarber({ ...newBarber, email: e.target.value })} required/></label>
      <label>Specialty<input value={newBarber.specialty} onChange={e => setNewBarber({ ...newBarber, specialty: e.target.value })} placeholder="Fades, beard grooming"/></label>
      <label>Commission %<input type="number" min="0" max="100" step="0.01" value={newBarber.commission} onChange={e => setNewBarber({ ...newBarber, commission: e.target.value })} required/></label>
      <label>Temporary password<input type="password" minLength={10} value={newBarber.password} onChange={e => setNewBarber({ ...newBarber, password: e.target.value })} required/></label>
      <button className="staff-primary" disabled={busy}><Plus size={16}/> Create staff login</button>
      <p className="staff-form-hint">Share this temporary password securely with the barber. Accounts are confirmed immediately.</p>
    </form>

    <div className="staff-section-heading"><div><p className="staff-eyebrow">SHOP CONTROLS</p><h2>Hours and menu</h2></div></div>
    <form className="staff-panel staff-form-grid" onSubmit={saveSettings}>
      <label className="staff-checkbox"><input type="checkbox" checked={shop.is_open} onChange={e => setShop({ ...shop, is_open: e.target.checked })}/> Shop open for online bookings</label>
      <label>Opens at<input type="time" value={shop.opens_at} onChange={e => setShop({ ...shop, opens_at: e.target.value })} required/></label>
      <label>Closes at<input type="time" value={shop.closes_at} onChange={e => setShop({ ...shop, closes_at: e.target.value })} required/></label>
      <button className="staff-primary" disabled={busy}>Save shop hours</button>
    </form>
    <div className="staff-services">
      {data?.services.map(s => <form className="staff-service-row" key={s.id} onSubmit={e => {
        e.preventDefault()
        const edit = serviceEdits[s.id]
        void run(() => saveService({
          id: s.id, price_zar: Number(edit.price), duration_minutes: Number(edit.duration), active: s.active,
        }), `${s.name} updated.`)
      }}>
        <strong>{s.name}</strong><label>Price (R)<input type="number" min="0" value={serviceEdits[s.id]?.price ?? ''} onChange={e => setServiceEdits({ ...serviceEdits, [s.id]: { ...serviceEdits[s.id], price: e.target.value } })}/></label>
        <label>Minutes<input type="number" min="5" max="240" value={serviceEdits[s.id]?.duration ?? ''} onChange={e => setServiceEdits({ ...serviceEdits, [s.id]: { ...serviceEdits[s.id], duration: e.target.value } })}/></label>
        <label className="staff-checkbox"><input type="checkbox" checked={s.active} onChange={e => void run(() => saveService({ id: s.id, price_zar: s.price_zar, duration_minutes: s.duration_minutes, active: e.target.checked }), 'Service availability updated.')}/> Active</label>
        <button className="staff-secondary" disabled={busy}>Save</button>
      </form>)}
    </div>
  </section>
}

function BookingRow({ booking, barbers, busy, onChange }: {
  booking: StaffBooking
  barbers: { id: string; name: string; active: boolean }[]
  busy: boolean
  onChange: (changes: { status?: StaffBooking['status']; startsAt?: string; barberId?: string }) => Promise<void>
}) {
  const initial = localInput(booking.starts_at)
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [barberId, setBarberId] = useState(booking.barber_id ?? '')
  useEffect(() => {
    const next = localInput(booking.starts_at); setDate(next.date); setTime(next.time); setBarberId(booking.barber_id ?? '')
  }, [booking.starts_at, booking.barber_id])
  return <article className="staff-booking-card">
    <div className="staff-booking-main">
      <div><span className={`staff-status status-${booking.status}`}>{statusLabel(booking.status)}</span><strong>{booking.customer_name}</strong></div>
      <span>{booking.is_walk_in ? 'Walk-in · ' : ''}{booking.service_name} · {booking.barber_name} · {revenue(booking.price_zar)}</span>
      <small>{showDate(booking.starts_at)} · {showTime(booking.starts_at)}–{showTime(booking.ends_at)}</small>
      {booking.customer_email && !booking.is_walk_in && <small className="staff-contact">{booking.customer_email} · {booking.customer_phone}</small>}
    </div>
    <div className="staff-booking-actions">
      <select aria-label="Reassign barber" value={barberId} onChange={e => setBarberId(e.target.value)}>{barbers.filter(b => b.active || b.id === booking.barber_id).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <input aria-label="Reschedule date" type="date" value={date} onChange={e => setDate(e.target.value)}/>
      <input aria-label="Reschedule time" type="time" value={time} onChange={e => setTime(e.target.value)}/>
      <button className="staff-secondary" disabled={busy} onClick={() => void onChange({ barberId, startsAt: shopDateTime(date, time) })}>Save schedule</button>
      {(booking.status === 'cancelled' || booking.status === 'no_show') && <button className="staff-secondary" disabled={busy} onClick={() => void onChange({ status: 'confirmed' })}>Confirm</button>}
      {booking.status === 'confirmed' && <button className="staff-secondary" disabled={busy} onClick={() => void onChange({ status: 'completed' })}>Complete</button>}
      {booking.status !== 'cancelled' && <button className="staff-danger-link" disabled={busy} onClick={() => void onChange({ status: 'cancelled' })}>Cancel</button>}
      {booking.status === 'confirmed' && <button className="staff-danger-link" disabled={busy} onClick={() => void onChange({ status: 'no_show' })}>No-show</button>}
    </div>
  </article>
}

function BarberDashboard({ profile }: { profile: StaffProfile }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof barberData>> | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!profile.barberId) return
    let active = true
    barberData(profile.barberId).then(result => { if (active) setData(result) })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Unable to load your schedule.') })
    return () => { active = false }
  }, [profile.barberId, version])
  const today = shopDate()
  const now = Date.now()
  const unresolvedPast = (data?.bookings ?? []).filter(b => b.status === 'confirmed' && new Date(b.starts_at).getTime() < now)
  const upcoming = (data?.bookings ?? []).filter(b => b.status === 'confirmed' && new Date(b.starts_at).getTime() >= now)
  const completed = (data?.bookings ?? []).filter(b => b.status === 'completed')
  const commission = (b: StaffBooking) => b.price_zar * (b.commission_percent ?? 100) / 100
  const earnings = completed.reduce((sum, b) => sum + commission(b), 0)
  const scheduled = upcoming.reduce((sum, b) => sum + commission(b), 0)
  const ownBlock = (b: Block) => !b.barber_id || b.barber_id === profile.barberId
  const initials = (profile.displayName ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(name => name[0].toUpperCase()).join('') || 'BC'
  const complete = async (id: string) => {
    setBusyId(id); setError('')
    try { await completeOwnBooking(id); setVersion(v => v + 1) }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to complete appointment.') }
    finally { setBusyId('') }
  }
  return <section>
    <div className="staff-page-heading">
      <div><p className="staff-eyebrow">YOUR CHAIR · {today}</p><h1>My<br/><em>schedule.</em></h1></div>
      <div className="staff-avatar">{initials}</div>
    </div>
    {error && <p className="staff-alert staff-error" role="alert">{error}</p>}
    <div className="staff-metrics">
      <article><span>COMPLETED EARNINGS</span><strong>{revenue(earnings)}</strong><small>{completed.length} completed appointments</small></article>
      <article><span>UPCOMING PAYOUT</span><strong>{revenue(scheduled)}</strong><small>{upcoming.length} confirmed appointments</small></article>
    </div>
    <div className="staff-section-heading"><div><p className="staff-eyebrow">TODAY AND AHEAD</p><h2>My bookings</h2></div></div>
    {unresolvedPast.length > 0 && <>
      <div className="staff-section-heading staff-subsection-heading"><div><p className="staff-eyebrow">FOLLOW UP</p><h2>Past bookings to update</h2></div></div>
      <div className="staff-booking-list">
        {unresolvedPast.map(b => <article className="staff-booking-card barber-booking" key={b.booking_id}>
          <div className="staff-booking-main"><div><span className="staff-status status-confirmed">Needs update</span><strong>{b.customer_name}</strong></div>
            <span>{b.service_name} · {revenue(b.price_zar)}</span><small>{showDate(b.starts_at)} · {showTime(b.starts_at)}–{showTime(b.ends_at)}</small>
            <small className="staff-payout">Payout · {revenue(commission(b))}</small></div>
          <button className="staff-primary" disabled={busyId === b.booking_id} onClick={() => void complete(b.booking_id)}><Check size={15}/> Mark completed</button>
        </article>)}
      </div>
    </>}
    <div className="staff-booking-list">
      {upcoming.map(b => <article className="staff-booking-card barber-booking" key={b.booking_id}>
        <div className="staff-booking-main"><div><span className="staff-status status-confirmed">confirmed</span><strong>{b.customer_name}</strong></div>
          <span>{b.service_name} · {revenue(b.price_zar)}</span><small>{showDate(b.starts_at)} · {showTime(b.starts_at)}–{showTime(b.ends_at)}</small>
          <small className="staff-payout">Your payout · {revenue(commission(b))}</small></div>
        <button className="staff-primary" disabled={busyId === b.booking_id} onClick={() => void complete(b.booking_id)}><Check size={15}/> Mark completed</button>
      </article>)}
      {!upcoming.length && <p className="staff-empty">No upcoming appointments. Enjoy the breather.</p>}
    </div>
    <div className="staff-section-heading"><div><p className="staff-eyebrow">PLANNED TIME OFF</p><h2>Blocked slots</h2></div></div>
    <div className="staff-block-list">{(data?.blocks ?? []).filter(ownBlock).map(b => <div className="staff-block-row" key={`${b.recurring ? 'r' : 'o'}-${b.id}`}>
      <div><strong>{b.reason || 'Unavailable'}</strong><span>{b.recurring ? `Every ${DAYS[b.weekday ?? 0]}, ${b.starts_at?.slice(0, 5)}–${b.ends_at?.slice(0, 5)}` : `${showDate(b.starts_at ?? '')}, ${showTime(b.starts_at ?? '')}–${showTime(b.ends_at ?? '')}`}</span></div>
    </div>)}</div>
    <div className="staff-section-heading"><div><p className="staff-eyebrow">YOUR HISTORY</p><h2>Completed earnings</h2></div></div>
    <div className="staff-booking-list">{completed.slice(0, 30).map(b => <article className="staff-booking-card" key={b.booking_id}>
      <div className="staff-booking-main"><div><span className="staff-status status-completed">completed</span><strong>{b.customer_name}</strong></div>
        <span>{b.service_name} · {showDate(b.starts_at)} · {showTime(b.starts_at)}</span></div>
      <strong className="staff-payout">{revenue(commission(b))}</strong>
    </article>)}</div>
  </section>
}

export default function StaffApp() {
  const route = currentAppPath()
  const loginRoute = ['/login', '/staff'].includes(route)
  const passwordRecovery = loginRoute && new URLSearchParams(window.location.search).get('mode') === 'reset'
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<StaffProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileLoading, setProfileLoading] = useState(true)
  const [profileError, setProfileError] = useState('')
  const [refreshProfile, setRefreshProfile] = useState(0)

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setProfile(null)
      setProfileLoading(Boolean(session?.user))
      setLoading(false)
    })
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) setProfileError(error.message)
      setUser(data.session?.user ?? null)
      setProfile(null)
      setProfileLoading(Boolean(data.session?.user))
      setLoading(false)
    })
    return () => subscription.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    let active = true
    setProfile(null); setProfileError('')
    if (!user || !supabase) {
      setProfileLoading(false)
      return () => { active = false }
    }
    setProfileLoading(true)
    getStaffProfile(user.id).then(result => {
      if (!active) return
      setProfile(result)
      setProfileLoading(false)
      if (result && loginRoute && !passwordRecovery) window.location.replace(appPath(`/dashboard/${result.role}`))
    }).catch(e => {
      if (active) {
        setProfileError(e instanceof Error ? e.message : 'Unable to check staff access.')
        setProfileLoading(false)
      }
    })
    return () => { active = false }
  }, [user, loginRoute, passwordRecovery, refreshProfile])

  const signIn = async (email: string, password: string) => {
    if (!supabase) throw new Error('Staff login is not configured.')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    setRefreshProfile(v => v + 1)
  }
  const sendPasswordReset = async (email: string) => {
    if (!supabase) throw new Error('Staff login is not configured.')
    const redirectTo = `${window.location.origin}${appPath('/login')}?mode=reset`
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
    if (error) throw error
  }
  const updatePassword = async (password: string) => {
    if (!supabase) throw new Error('Staff login is not configured.')
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw error
  }
  const signOut = async () => {
    if (supabase) await supabase.auth.signOut()
    setProfile(null)
    window.location.replace(appPath('/login'))
  }

  if (loading) return <main className="staff-login"><p className="staff-muted">Loading staff portal…</p></main>
  if (!user && !loginRoute) {
    window.location.replace(appPath('/login'))
    return null
  }
  if (passwordRecovery) {
    if (!user) return <main className="staff-login"><section className="staff-login-card">
      <p className="staff-eyebrow">PASSWORD RESET</p><h1>Link<br/>expired.</h1>
      <p className="staff-muted">This reset link is invalid or expired. Request a new one from the staff login page.</p>
      <a className="staff-primary" href={appPath('/login')}>Back to staff login</a>
    </section></main>
    return <main className="staff-login">
      <a className="staff-brand" href={appPath('/')}><span className="staff-brand-mark"><Scissors size={19}/></span>BRO<span>.</span>CODE <small>STAFF ACCESS</small></a>
      <PasswordUpdate onUpdate={updatePassword} onDone={() => window.location.replace(appPath('/login'))} doneLabel="Continue to portal"/>
    </main>
  }
  if (!user) return <Login onLogin={signIn} onReset={sendPasswordReset}/>
  if (profileLoading) return <main className="staff-login"><p className="staff-muted">Checking staff access…</p></main>
  if (!profile) return <main className="staff-login">
    <a className="staff-brand" href={appPath('/')}><span className="staff-brand-mark"><Scissors size={19}/></span>BRO<span>.</span>CODE <small>STAFF ACCESS</small></a>
    <section className="staff-login-card">
      {profileError
        ? <><p className="staff-eyebrow">STAFF ACCESS CHECK</p><h1>Couldn’t<br/>verify.</h1><p className="staff-error" role="alert">{profileError}</p></>
        : <><p className="staff-eyebrow">NO STAFF ROLE ASSIGNED</p><h1>Access<br/>restricted.</h1><p className="staff-muted">This account is not registered as Bro Code staff. Contact the manager if you need access.</p></>}
      <button className="staff-secondary" onClick={() => void signOut()}>Sign out</button>
    </section>
  </main>

  const requestedRole = route.startsWith('/dashboard/manager') ? 'manager'
    : route.startsWith('/dashboard/barber') ? 'barber' : null
  if (requestedRole && requestedRole !== profile.role) return <StaffShell profile={profile} onSignOut={() => void signOut()} onPasswordChange={updatePassword}>
    <section className="staff-access-denied"><p className="staff-eyebrow">ROLE CHECK</p><h1>Access<br/><em>restricted.</em></h1>
      <p className="staff-muted">This portal is not available for your staff role.</p><a className="staff-primary" href={appPath(`/dashboard/${profile.role}`)}>Go to my portal</a>
    </section>
  </StaffShell>

  return <StaffShell profile={profile} onSignOut={() => void signOut()} onPasswordChange={updatePassword}>
    {profile.role === 'manager' ? <ManagerDashboard/> : <BarberDashboard profile={profile}/>}
  </StaffShell>
}
