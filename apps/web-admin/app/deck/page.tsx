'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { slides } from '../../lib/deck'
import { saveCsv } from '../../lib/export'

function Slide({index}: {index: number}) {
  const slide = slides[index]
  return <><p className="eyebrow">{slide.section}</p><h2>{slide.title}</h2><p className="muted">{slide.body}</p>
    <div className="row">{slide.metrics.map(item => <span className="panel mono" key={item}>{item}</span>)}</div>
    {index === 10 && <Link className="button primary no-print" href="/valuation">Open financial model</Link>}
  </>
}
export default function Deck() {
  const [index, setIndex] = useState(0)
  const reduce = useReducedMotion()
  function move(delta: number) {setIndex(current => Math.min(slides.length - 1, Math.max(0, current + delta)))}
  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement) return
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1)}
    }
    window.addEventListener('keydown', navigate)
    return () => window.removeEventListener('keydown', navigate)
  }, [])
  return <>
    <div className="heading no-print"><div><p className="eyebrow">Investor suite</p><h1>Investment thesis</h1></div><div className="row"><button onClick={() => window.print()}>Print / PDF</button><button onClick={() => saveCsv('shramik-investor-deck.csv', [['Section','Title','Narrative','Metrics'], ...slides.map(slide => [slide.section,slide.title,slide.body,slide.metrics.join(' / ')])])}>Export CSV</button></div></div>
    <section className="screen-only"><AnimatePresence mode="wait" initial={false}><motion.article key={index} className="slide" initial={reduce ? false : {opacity:0,y:10}} animate={{opacity:1,y:0}} exit={reduce ? undefined : {opacity:0,y:-10}} transition={{duration:.16}}><Slide index={index}/></motion.article></AnimatePresence></section>
    <div className="deck-controls row spread no-print"><button disabled={index === 0} onClick={() => move(-1)}>Previous</button><output aria-live="polite">{index+1} / {slides.length}</output><button className="primary" disabled={index === slides.length-1} onClick={() => move(1)}>Next</button></div>
    <p className="muted section no-print">Market, pricing, pilot and funding figures are planning assumptions.</p>
    <section className="print-only">{slides.map((slide, i) => <article className="slide" key={slide.section}><Slide index={i}/></article>)}</section>
  </>
}
