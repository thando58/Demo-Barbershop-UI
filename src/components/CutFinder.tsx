import { useState, type AnimationEvent, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Clock3 } from 'lucide-react'
import { services } from '../data/services'
import '../journal.css'

const MEDIA_ROOT = `${import.meta.env.BASE_URL}images/`

type Look = { name:string; service:string; kicker:string; description:string; sides:string; top:string; finish:string; mark:string; image?:string; imageAlt?:string; imageFit?:'cover'|'contain' }
const looks:Look[] = [
  { name:'Mid Skin Fade', service:'Mid Skin Fade', kicker:'CLEAN FROM EVERY ANGLE', description:'Crisp at the temples, blended tight through the sides, and finished with a clean line-up. A fresh reset that keeps the top yours.', sides:'Skin-close fade', top:'Keep your texture', finish:'Sharp line-up', mark:'MF', image:`${MEDIA_ROOT}after.png`, imageAlt:'Short textured haircut with a fresh skin fade and line-up' },
  { name:'Classic Side Part', service:'Classic Side Part', kicker:'A LITTLE OLD SCHOOL. ALL YOU.', description:'A defined part gives this classic shape its character. Keep the top neat, then let the low fade do the quiet work around the sides.', sides:'Low fade', top:'Combed side part', finish:'Neat neckline', mark:'SP', image:`${MEDIA_ROOT}classic-side-part.png`, imageAlt:'Six reference angles for a classic side part with a low fade', imageFit:'contain' },
  { name:'Low Taper', service:'Low Taper', kicker:'SUBTLE WHERE IT COUNTS', description:'A softer clean-up around the temples and neckline. Keep the shape natural, with enough length to style your way.', sides:'Low temple taper', top:'Leave some length', finish:'Natural neckline', mark:'LT' },
  { name:'Textured Crop', service:'Textured Crop', kicker:'TEXTURE UP TOP', description:'Short sides keep the outline tidy while the top stays broken-up and easy to wear. Ask your barber to shape the fringe to suit you.', sides:'Tight sides', top:'Choppy texture', finish:'Soft fringe', mark:'TC' },
  { name:'Buzz Cut', service:'Buzz Cut', kicker:'LESS FUSS. MORE FRESH.', description:'An even, close cut that puts the outline in focus. Add an edge-up for extra definition, or keep it natural.', sides:'Close all over', top:'One length', finish:'Optional edge-up', mark:'BC' },
]

function PageContent({look,index,onBook}:{look:Look;index:number;onBook:(service:string)=>void}) {
  const service=services.find(item=>item.name===look.service)
  return <div className="journal-spread">
    <div className={`journal-visual ${look.image?'has-photo':'type-art'}`}>
      {look.image ? <img className={`journal-photo ${look.imageFit==='contain'?'photo-contain':''}`} src={look.image} alt={look.imageAlt ?? `${look.name} haircut reference`} /> : <div className="journal-artwork"><span className="art-index">BRO CODE · STYLE NOTES</span><strong className="art-monogram">{look.mark}</strong><span className="art-name">{look.name}</span><span className="art-bottom">LOOK {String(index+1).padStart(2,'0')} · GAUTENG</span></div>}
      {look.image&&<span className="image-credit">STYLE REFERENCE</span>}
      <span className="journal-visual-index">{String(index+1).padStart(2,'0')}</span>
    </div>
    <div className="journal-copy">
      <div className="journal-masthead"><span>BRO CODE / THE CUT JOURNAL</span><span>VOL. 01&nbsp; — &nbsp;{String(index+1).padStart(2,'0')}</span></div>
      <div className="journal-story"><p className="journal-kicker">{look.kicker}</p><h3>{look.name}</h3><p className="journal-description">{look.description}</p>
        <div className="look-details"><div><span>THE SIDES</span><strong>{look.sides}</strong></div><div><span>THE TOP</span><strong>{look.top}</strong></div><div><span>THE FINISH</span><strong>{look.finish}</strong></div></div>
        <div className="journal-price"><div><span>IN THE CHAIR</span><strong>{service?`R${service.price}`:'Ask in store'}</strong></div><span>{service&&<><Clock3 size={13}/>{service.duration}</>}</span></div>
        <button className="journal-book" onClick={()=>onBook(look.service)}>ASK FOR THIS CUT <ArrowUpRight size={15}/></button>
      </div>
      <div className="journal-folio"><span>FIND YOUR FRESH</span><span>{String(index+1).padStart(2,'0')} / {String(looks.length).padStart(2,'0')}</span></div>
    </div>
  </div>
}

export default function CutFinder({onBook}:{onBook:(service:string)=>void}) {
  const [page,setPage]=useState(0)
  const [turn,setTurn]=useState<{from:number;to:number;direction:'next'|'previous'}|null>(null)
  const active=turn?.to??page
  const flip=(direction:'next'|'previous')=>{
    if(turn)return
    const next=page+(direction==='next'?1:-1)
    if(next<0||next>=looks.length)return
    setTurn({from:page,to:next,direction})
  }
  const finishTurn=(event:AnimationEvent<HTMLDivElement>)=>{
    if(event.currentTarget!==event.target||!turn)return
    setPage(turn.to);setTurn(null)
  }
  const onKeys=(event:KeyboardEvent<HTMLDivElement>)=>{
    if(event.key==='ArrowRight'){event.preventDefault();flip('next')}
    if(event.key==='ArrowLeft'){event.preventDefault();flip('previous')}
  }
  return <section id="showcase" className="cut-finder-section section-pad" onKeyDown={onKeys}>
    <div className="cut-finder-heading"><div><p className="eyebrow">THE BRO CODE CUT JOURNAL</p><h2>Find your<br/><em>fresh.</em></h2></div><div className="cut-finder-intro"><p>Turn through the looks. Find the one that feels like you.</p><span>YOUR NEXT CUT, A PAGE AT A TIME.</span></div></div>
    <div className="journal-reader" aria-label="Cut style lookbook">
      <div className="journal-pages" aria-live="polite">
        <div className="journal-underpage"><PageContent look={looks[active]} index={active} onBook={onBook}/></div>
        {turn&&<div className={`journal-turn-leaf turn-${turn.direction}`} onAnimationEnd={finishTurn} aria-hidden="true"><PageContent look={looks[turn.from]} index={turn.from} onBook={onBook}/></div>}
        <div className="journal-edge" aria-hidden="true"/><div className="journal-shadow" aria-hidden="true"/>
      </div>
      <div className="journal-controls"><button className="journal-arrow" aria-label="Previous style" onClick={()=>flip('previous')} disabled={page===0||!!turn}><ArrowLeft size={16}/><span>PREVIOUS</span></button><div className="journal-progress" aria-label={`Style ${page+1} of ${looks.length}`}>{looks.map((look,i)=><button key={look.name} aria-label={`View ${look.name}`} aria-current={i===page?'page':undefined} onClick={()=>{if(!turn&&i!==page){setTurn({from:page,to:i,direction:i>page?'next':'previous'})}}}><span/></button>)}</div><button className="journal-arrow next-arrow" aria-label="Next style" onClick={()=>flip('next')} disabled={page===looks.length-1||!!turn}><span>NEXT STYLE</span><ArrowRight size={16}/></button></div>
    </div>
    <div className="cut-finder-footer"><span>HAVE A REFERENCE IN MIND?</span><button className="text-link" onClick={()=>onBook(looks[page].service)}>Ask for {looks[page].name} <ArrowRight size={15}/></button></div>
  </section>
}
