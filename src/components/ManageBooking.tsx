import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import { cancelBookingByToken, fmtDateLong, fmtTime, friendlyError, getBookingByToken, type ManagedBooking } from '../lib/booking'
import { bookingEnabled } from '../lib/supabase'
import '../booking.css'

// The confirmation email links to  <site>/#manage=<secret token>.
// The part after # is never sent to the web server, so the token stays out of server logs.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const readToken = () => { const m = window.location.hash.match(/^#manage=(.+)$/); return m ? decodeURIComponent(m[1]) : '' }

export default function ManageBooking({ onBookAgain }: { onBookAgain: () => void }) {
  const [token, setToken] = useState(readToken)
  const [state, setState] = useState<'loading' | 'ready' | 'notfound' | 'error'>('loading')
  const [booking, setBooking] = useState<ManagedBooking | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onHash = () => setToken(readToken())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!token) return
    setState('loading'); setBooking(null); setConfirming(false); setError('')
    if (!UUID_RE.test(token) || !bookingEnabled) { setState('notfound'); return }
    let live = true
    getBookingByToken(token)
      .then(b => { if (!live) return; if (b) { setBooking(b); setState('ready') } else setState('notfound') })
      .catch(e => { if (live) { setError(friendlyError(e)); setState('error') } })
    return () => { live = false }
  }, [token])

  const close = useCallback(() => {
    history.replaceState(null, '', window.location.pathname + window.location.search)
    setToken('')
  }, [])

  useEffect(() => {
    if (!token) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [token, close])

  if (!token) return null

  const cancel = async () => {
    setBusy(true); setError('')
    try {
      await cancelBookingByToken(token)
      setBooking(b => b && { ...b, status: 'cancelled' })
    } catch (e) { setError(friendlyError(e)) }
    finally { setBusy(false); setConfirming(false) }
  }
  const bookAgain = () => { close(); onBookAgain() }
  const upcoming = booking ? new Date(booking.starts_at).getTime() > Date.now() : false

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && close()}>
    <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="manage-title">
      <button className="modal-close" onClick={close} aria-label="Close"><X /></button>

      {state === 'loading' && <p className="bk-loading"><Loader2 className="bk-spin" size={16} /> Finding your booking…</p>}

      {state === 'notfound' && <><p className="eyebrow">YOUR BOOKING</p><h2 id="manage-title" className="bk-title">Not found.</h2>
        <p className="bk-empty">We couldn’t find a booking for this link. Check that you opened the whole link from your email, or phone the shop.</p>
        <button className="button button-lime" onClick={close}>Close</button></>}

      {state === 'error' && <><p className="eyebrow">YOUR BOOKING</p><h2 id="manage-title" className="bk-title">Hmm.</h2>
        <p className="form-error" role="alert">{error}</p><button className="button button-lime" onClick={close}>Close</button></>}

      {state === 'ready' && booking && <>
        <p className="eyebrow">YOUR BOOKING · <span className={`bk-status bk-status-${booking.status}`}>{booking.status.replace('_', ' ').toUpperCase()}</span></p>
        <h2 id="manage-title" className="bk-title">{booking.status === 'cancelled' ? 'Cancelled.' : upcoming ? 'See you soon.' : 'Past booking.'}</h2>
        <div className="bk-summary"><strong>{booking.service_name}</strong><span>with {booking.barber_name} · R{booking.price_zar}</span><span className="bk-when">{fmtDateLong(booking.starts_at)} · {fmtTime(booking.starts_at)}</span></div>
        {error && <p className="form-error" role="alert">{error}</p>}

        {booking.status === 'confirmed' && upcoming && (!confirming
          ? <><button className="button bk-danger" onClick={() => setConfirming(true)}>Cancel this booking</button>
              <p className="bk-empty">Online cancellation closes 2 hours before your appointment. After that, please phone the shop.</p></>
          : <div className="bk-confirm"><p>Cancel this booking? This frees your slot for someone else.</p>
              <div className="bk-actions"><button className="button bk-danger" onClick={cancel} disabled={busy}>{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>
              <button className="button button-lime" onClick={() => setConfirming(false)} disabled={busy}>Keep it</button></div></div>)}

        {booking.status === 'cancelled' && <><p className="bk-empty"><Check size={15} /> This booking has been cancelled. A confirmation email is on its way.</p><button className="button button-lime" onClick={bookAgain}>Book again</button></>}
        {booking.status !== 'cancelled' && !(booking.status === 'confirmed' && upcoming) && <button className="button button-lime" onClick={bookAgain}>Book another time</button>}
      </>}
    </section>
  </div>
}
