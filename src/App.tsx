import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Clock3, Instagram, MapPin, Menu, Phone, Scissors, Sparkles, X } from 'lucide-react'
import { services, addOns } from './data/services'
import CutFinder from './components/CutFinder'

const MAPS = 'https://www.google.com/maps/search/?api=1&query=Mall+of+Africa+Midrand+Gauteng'
const MEDIA_ROOT = `${import.meta.env.BASE_URL}images/`
const categories = ['All', 'Haircuts', 'Beard & Grooming', 'Combos'] as const
type Filter = typeof categories[number]

function Portrait({ src, alt }: { src: string; alt: string }) {
  return <img className="portrait-photo" src={src} alt={alt} />
}

function BookingModal({ open, onClose, initialService='' }: { open:boolean; onClose:()=>void; initialService?:string }) {
  const [sent,setSent]=useState(false)
  const [service,setService]=useState(initialService)
  const [error,setError]=useState('')
  useEffect(()=>{ if(open){ setSent(false); setService(initialService); setError('') } },[open,initialService])
  if(!open)return null
  const submit=(e:FormEvent<HTMLFormElement>)=>{ e.preventDefault(); const fd=new FormData(e.currentTarget); if(!fd.get('name')||!fd.get('phone')||!service){setError('Add your name, phone number and a service to send an inquiry.');return} setError('');setSent(true) }
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title">
    <button className="modal-close" onClick={onClose} aria-label="Close booking dialog"><X/></button>
    {sent ? <div className="success-state"><span className="success-icon"><Check/></span><p className="eyebrow">INQUIRY RECEIVED</p><h2>We’ll be in touch.</h2><p>This is a demo confirmation. Connect a booking system before taking real appointments.</p><button className="button button-lime" onClick={onClose}>Done <ArrowRight size={16}/></button></div> : <>
      <p className="eyebrow">SAVE YOUR SEAT</p><h2 id="booking-title">Let’s get you<br/>looking fresh.</h2><p className="modal-intro">Send an inquiry and the shop can follow up to confirm a time.</p>
      <form onSubmit={submit} className="booking-form"><label>Your name<input name="name" autoFocus placeholder="e.g. Kabelo M." required/></label><label>Phone number<input name="phone" inputMode="tel" placeholder="+27 82 000 0000" required/></label><label>What are we doing?<select value={service} onChange={e=>setService(e.target.value)} required><option value="">Choose a service</option>{services.map(s=><option key={s.name} value={s.name}>{s.name} — R{s.price}</option>)}</select></label><label>Preferred day <span className="optional">(optional)</span><input name="date" type="date"/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button button-lime form-submit">Send booking inquiry <ArrowRight size={16}/></button><small>Demo only — no appointment is actually booked.</small></form>
    </>}
  </section></div>
}

function App() {
  const [split,setSplit]=useState(50)
  const [view,setView]=useState<'before'|'split'|'after'>('split')
  const slider=useRef<HTMLDivElement>(null)
  const [filter,setFilter]=useState<Filter>('All')
  const [booking,setBooking]=useState(false)
  const [bookingService,setBookingService]=useState('')
  const [mobileMenu,setMobileMenu]=useState(false)
  const [contactSent,setContactSent]=useState(false)
  const [contactError,setContactError]=useState('')
  const shownServices=useMemo(()=>services.filter(s=>filter==='All'||s.category===filter),[filter])
  const setBookingFor=(name='')=>{setBookingService(name);setBooking(true)}
  const onSliderKey=(e:KeyboardEvent<HTMLDivElement>)=>{if(e.key==='ArrowLeft'){e.preventDefault();setSplit(v=>Math.max(0,v-5));setView('split')}if(e.key==='ArrowRight'){e.preventDefault();setSplit(v=>Math.min(100,v+5));setView('split')}if(e.key==='Home'){setSplit(0);setView('before')}if(e.key==='End'){setSplit(100);setView('after')}}
  const scrollTo=(id:string)=>{document.getElementById(id)?.scrollIntoView({behavior:'smooth'});setMobileMenu(false)}
  const contactSubmit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;if(!form.checkValidity()){setContactError('Check your name, email and message, then try again.');form.reportValidity();return}setContactError('');setContactSent(true);form.reset()}
  return <>
    <header className="site-header"><a className="brand" href="#home" aria-label="Bro Code home"><span className="brand-mark"><Scissors size={19}/></span><span>BRO<span className="brand-dot">.</span>CODE<small>MALL OF AFRICA</small></span></a>
      <nav className={`main-nav ${mobileMenu?'nav-open':''}`} aria-label="Main navigation"><button onClick={()=>scrollTo('services')}>Styles & Prices</button><button onClick={()=>scrollTo('showcase')}>Cut Finder</button><button onClick={()=>scrollTo('location')}>Location</button><button onClick={()=>scrollTo('contact')}>Contact</button></nav>
      <button className="button header-cta" onClick={()=>scrollTo('location')}>Book / Directions <ArrowUpRight size={15}/></button>
      <button className="menu-button" aria-label={mobileMenu?'Close menu':'Open menu'} onClick={()=>setMobileMenu(v=>!v)}>{mobileMenu?<X/>:<Menu/>}</button>
    </header>

    <main id="home">
      <section className="hero-section">
        <div className="hero-copy"><div className="open-pill"><span className="status-dot"/> MALL OF AFRICA · MIDRAND</div><h1>GOOD CUT.<br/><span>GOOD ENERGY.</span></h1><p className="hero-deck">Your chair. Your people. Your next fresh start.<br/>Pull up at Bro Code, Mall of Africa.</p><div className="hero-actions"><button className="button button-lime" onClick={()=>scrollTo('services')}>Explore the menu <ArrowDownRight size={17}/></button><a className="text-link" href={MAPS} target="_blank" rel="noreferrer">Get directions <ArrowUpRight size={15}/></a></div><div className="hero-note"><span className="hero-rule"/> CLEAN WORK. NO COMPLICATED RULES.</div></div>
        <div className="comparison-shell"><div className="comparison" ref={slider} style={{'--split':`${view==='before'?100:view==='after'?0:split}%`} as CSSProperties} onKeyDown={onSliderKey} tabIndex={0} role="slider" aria-label="Before and after haircut comparison" aria-valuemin={0} aria-valuemax={100} aria-valuenow={view==='before'?100:view==='after'?0:split}>
          <div className="portrait-panel after-panel"><div className="portrait-backdrop after-backdrop"/><Portrait src={`${MEDIA_ROOT}after.png`} alt="Fresh skin fade and lineup after the haircut"/><span className="portrait-tag tag-after"><span className="tag-dot"/> AFTER · THE FRESH ONE</span></div>
          <div className="portrait-panel before-panel"><div className="portrait-backdrop before-backdrop"/><Portrait src={`${MEDIA_ROOT}before.png`} alt="Overgrown haircut before the cut"/><span className="portrait-tag tag-before"><span className="tag-dot"/> BEFORE · THE GROWN-OUT</span></div>
          <div className="compare-line" aria-hidden="true"><span className="compare-handle"><span>↔</span></span></div>
          <input className="compare-input" type="range" min="0" max="100" value={view==='before'?100:view==='after'?0:split} aria-label="Drag to compare before and after" onChange={e=>{setSplit(Number(e.target.value));setView('split')}} />
          <div className="compare-title"><span>THE TRANSFORMATION</span><span>BC / 001</span></div>
        </div><div className="compare-controls"><div className="toggle-group" role="group" aria-label="Comparison view">{(['before','split','after'] as const).map(x=><button key={x} className={view===x?'active':''} onClick={()=>setView(x)}>{x[0].toUpperCase()+x.slice(1)}</button>)}</div><span className="compare-caption">A LITTLE OFF THE TOP CHANGES EVERYTHING.</span></div></div>
        <div className="hero-scroll">SCROLL TO FIND YOUR FRESH <span>↓</span></div>
      </section>

      <section id="services" className="services-section section-pad"><div className="section-top"><div><p className="eyebrow">THE MENU</p><h2>Pick your<br className="mobile-break"/> <em>fresh.</em></h2></div><p className="section-intro">Good cuts, clean finishes, and time in the chair that’s yours. Find your fit.</p></div>
        <div className="service-toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter services">{categories.map(c=><button key={c} role="tab" aria-selected={filter===c} className={filter===c?'active':''} onClick={()=>setFilter(c)}>{c}</button>)}</div><span className="price-note">PRICES IN ZAR · ILLUSTRATIVE</span></div>
        <div className="service-list">{shownServices.map((s,i)=><article className="service-row" key={s.name}><span className="service-index">{String(i+1).padStart(2,'0')}</span><div className="service-main"><div className="service-title-line"><h3>{s.name}</h3>{s.popular&&<span className="popular-tag">THE PEOPLE’S PICK</span>}</div><p>{s.description}</p></div><span className="service-duration"><Clock3 size={13}/>{s.duration}</span><strong className="service-price">R{s.price}</strong><button className="row-book" onClick={()=>setBookingFor(s.name)} aria-label={`Book ${s.name}`}><ArrowUpRight size={18}/></button></article>)}</div>
        <div className="addons"><div><Sparkles size={16}/><strong>Make it yours</strong><span>Small extras, big finish.</span></div>{addOns.map(a=><span key={a.name} className="addon-item">{a.name}<strong>+R{a.price}</strong></span>)}</div><p className="price-disclaimer">Menu and prices are examples for this demo. Confirm the Bro Code service list and pricing before launch.</p>
        <div className="menu-bottom"><span>NOT SURE? WE’LL HELP YOU PICK.</span><button className="text-link" onClick={()=>setBookingFor()}>Ask about a cut <ArrowRight size={15}/></button></div>
      </section>

      <CutFinder onBook={setBookingFor}/>

      <section className="manifesto"><div className="manifesto-text">A GOOD CUT<br/>IS A <span>GOOD</span><br/>RESET.</div><div className="manifesto-side"><span className="manifesto-mark"><Scissors size={29}/></span><p>Come as you are.<br/>Leave a little sharper.</p><button onClick={()=>scrollTo('location')}>FIND THE SHOP <ArrowDownRight size={15}/></button></div><div className="manifesto-stamp">BC<br/>MOA</div></section>

      <section id="location" className="location-section section-pad"><div className="section-top"><div><p className="eyebrow">PULL UP</p><h2>Your local<br/><em>chair.</em></h2></div><p className="section-intro">In the middle of the mall. Easy to find, even easier to come back to.</p></div><div className="location-grid"><div className="map-card"><div className="map-graphic"><div className="map-grid"/><div className="map-road road-one"/><div className="map-road road-two"/><div className="map-road road-three"/><div className="map-pin"><MapPin size={20} fill="currentColor"/></div><div className="map-label mall-label">MALL OF AFRICA</div><div className="map-label city-label">MIDRAND · GAUTENG</div><div className="map-coords">25°59' S&nbsp; 28°06' E</div></div><div className="map-card-footer"><span><span className="status-dot"/> YOUR NEXT STOP</span><a href={MAPS} target="_blank" rel="noreferrer">Open map <ArrowUpRight size={14}/></a></div></div>
        <div className="location-info"><span className="eyebrow">BRO CODE BARBERSHOP</span><h3>Mall of Africa,<br/>Midrand, Gauteng</h3><p className="loc-detail"><MapPin size={17}/>Shop number and floor to be confirmed<br/><span>Midrand, Gauteng, South Africa</span></p><a className="button button-lime directions-button" href={MAPS} target="_blank" rel="noreferrer">Get Google Maps directions <ArrowUpRight size={16}/></a><div className="hours"><span className="eyebrow">SHOP HOURS <span className="demo-label">DEMO HOURS</span></span><div><span>Monday – Sunday</span><strong>9:00 – 21:00</strong></div><div><span>Public holidays</span><strong>Confirm with the shop</strong></div></div><button className="text-link book-link" onClick={()=>setBookingFor()}>Send a booking inquiry <ArrowRight size={15}/></button></div>
      </div></section>

      <section id="contact" className="contact-section section-pad"><div className="contact-left"><p className="eyebrow">SAY WHAT’S UP</p><h2>Questions?<br/><em>We’re here.</em></h2><p>Ask about a cut, a time, or anything you need before you pull up.</p><div className="contact-details"><a href="tel:+27110000000"><Phone size={16}/><span>+27 11 000 0000</span></a><a href="mailto:hello@brocodebarbershop-example.co.za"><span className="at-icon">@</span><span>hello@brocodebarbershop-example.co.za</span></a><span className="social-link"><Instagram size={16}/><span>@brocode_moa <small>DEMO HANDLE</small></span></span></div></div><form className="contact-form" onSubmit={contactSubmit}><label>Your name<input name="name" placeholder="What should we call you?" required/></label><label>Email address<input type="email" name="email" placeholder="you@example.com" required/></label><label>What’s on your mind?<textarea name="message" rows={4} placeholder="Tell us how we can help..." required/></label>{contactError&&<p className="form-error" role="alert">{contactError}</p>}{contactSent&&<p className="form-success" role="status"><Check size={16}/> Message received. This is a demo form, so nothing has been sent to the shop.</p>}<button className="button button-lime form-submit">Send a message <ArrowRight size={16}/></button><small>Demo form — connect an inbox before launch.</small></form></section>
    </main>
    <footer className="site-footer"><a className="brand footer-brand" href="#home"><span className="brand-mark"><Scissors size={17}/></span><span>BRO<span className="brand-dot">.</span>CODE<small>MALL OF AFRICA</small></span></a><span className="footer-center">GOOD CUTS. GOOD COMPANY.</span><span className="footer-copy">© 2026 BRO CODE · DEMO WEBSITE</span><button className="back-top" onClick={()=>scrollTo('home')}>BACK TO TOP ↑</button></footer>
    <BookingModal open={booking} onClose={()=>setBooking(false)} initialService={bookingService}/>
  </>
}

export default App
