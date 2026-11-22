'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect } from 'react'
import Lenis from 'lenis'
import { BusFront, LayoutDashboard, Presentation, ChartNoAxesCombined, FileText } from 'lucide-react'

const tabs = [
  ['/', 'Command centre', LayoutDashboard], ['/deck', 'Investor deck', Presentation],
  ['/valuation', 'Valuation model', ChartNoAxesCombined], ['/one-pager', 'Executive brief', FileText],
] as const

export function Shell({children}: {children: React.ReactNode}) {
  const pathname = usePathname()
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    const lenis = new Lenis({autoRaf: true, anchors: true})
    return () => lenis.destroy()
  }, [reduced])
  return <><header className="topbar"><div className="top-inner">
    <Link className="brand" href="/"><span className="brand-icon"><BusFront size={22}/></span><span>SHRAMIK<span className="brand-secondary">TRANSIT</span></span></Link>
    <nav aria-label="Main navigation">{tabs.map(([href, label, Icon]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon size={16}/>{label}{pathname === href && <motion.span layoutId={reduced ? undefined : 'active-tab'} className="active-tab"/>}</Link>)}</nav>
  </div></header><main id="main">{children}</main></>
}
