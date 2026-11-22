'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { motion, useReducedMotion } from 'motion/react'
import { CircleAlert, MapPin, Radio, Route, ShieldCheck } from 'lucide-react'
import { ShiftType, type TelemetryEvent } from '@shramik/shared-types'
import { api, request, today, type Live, type Overview } from '../lib/ops'
import { inr } from '../lib/finance'

const FleetMap = dynamic(() => import('./map'), {ssr:false, loading: () => <div className="map panel" aria-busy="true">Loading fleet map…</div>})
export default function Operations() {
  const [session,setSession] = useState('')
  const [token,setToken] = useState('')
  const [cluster,setCluster] = useState('chakan')
  const [activeCluster,setActiveCluster] = useState('chakan')
  const [date,setDate] = useState(today)
  const [shift,setShift] = useState<ShiftType>('NIGHT_2200')
  const [data,setData] = useState<Overview>()
  const [live,setLive] = useState<Live>({})
  const [factory,setFactory] = useState('')
  const [csv,setCsv] = useState('')
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(false)
  const [mutating,setMutating] = useState(false)
  const [telemetryTrip,setTelemetryTrip] = useState('')
  const [connected,setConnected] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const reduced = useReducedMotion()
  const base = '/api/v1/clusters/' + encodeURIComponent(activeCluster)
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const result = await request<Overview>(base + '/overview?date=' + date,session,{signal})
    if (!signal?.aborted) setData(result)
  }, [base,date,session])
  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    setLoading(true);setData(undefined);setError('');setLive({});setTelemetryTrip('')
    void refresh(controller.signal).catch(error => {if (!controller.signal.aborted) setError(error.message)}).finally(() => {if (!controller.signal.aborted) setLoading(false)})
    const timer = setInterval(() => {void refresh(controller.signal).catch(() => {})}, 15000)
    return () => {clearInterval(timer);controller.abort()}
  },[refresh,session])
  useEffect(() => {
    if (!session || !telemetryTrip) return
    const socket = new WebSocket(api.replace(/^http/,'ws') + '/ws/telemetry/' + encodeURIComponent(telemetryTrip),['shramik.v1','bearer.'+session])
    socket.onopen = () => setConnected(true)
    socket.onclose = () => setConnected(false)
    socket.onmessage = ({data}) => {
      try {const event = JSON.parse(data) as TelemetryEvent;if(event.tripId === telemetryTrip) setLive(current => ({...current,[event.tripId]:event}))} catch {}
    }
    return () => {socket.close();setConnected(false)}
  },[session,telemetryTrip])
  async function act(action: () => Promise<void>) {
    setMutating(true);setError('');setStatus('')
    try {await action()} catch (error) {setError((error as Error).message)} finally {setMutating(false)}
  }
  const trips = data?.trips ?? []
  const seats = trips.reduce((sum,trip) => sum + trip.vehicle.seatCapacity,0)
  const riders = trips.reduce((sum,trip) => sum + trip._count.bookings,0)
  const occupancy = seats ? Math.round(riders/seats*100) : 0
  const alerts = trips.flatMap(trip => trip.incidents?.map(incident => ({...incident, registration: trip.vehicle.registration})) ?? [])
  const ledger = (account:string) => (data?.ledger.find(item => item.account === account)?._sum.amountPaise ?? 0) / 100
  const abort = () => {setSession('');setToken('');setData(undefined);setLive({});setError('');setStatus('')}
  return <><div className="heading"><div><p className="eyebrow">Mobility operations · India</p><h1>Shift command centre</h1><p className="muted lede">{data?.cluster.name ?? 'Plan shift routes, track fleet activity and reconcile verified rides.'}</p></div>{session && <button onClick={abort}>Disconnect</button>}</div>
    {error && <p className="alert" role="alert">{error}</p>}{status && <p className="good" role="status">{status}</p>}
    {!session ? <section className="panel stack"><h2>Connect to operations</h2><form className="grid two" onSubmit={event => {event.preventDefault();setActiveCluster(cluster);setSession(token.trim());setToken('')}}>
      <label>Cluster ID<input value={cluster} onChange={event => setCluster(event.target.value)} required/></label><label>Access token<input type="password" value={token} onChange={event => setToken(event.target.value)} autoComplete="off" required/></label><div className="row"><button className="primary">Connect</button><button type="button" disabled={mutating} onClick={() => void act(async () => {const demo = await request<{token:string;clusterId:string}>('/api/v1/demo/session','',{method:'POST',body:JSON.stringify({role:'INDUSTRIAL_PARK_OPERATOR'})});setActiveCluster(demo.clusterId);setSession(demo.token)})}>Open seeded demo</button></div></form></section> : <>
      <section className="row section"><label>Service date<input type="date" value={date} onChange={event => {if(event.target.value) setDate(event.target.value)}}/></label><label>Shift<select value={shift} onChange={event => setShift(ShiftType.parse(event.target.value))}>{ShiftType.options.map(value => <option key={value}>{value}</option>)}</select></label><button className="primary" disabled={mutating || loading} onClick={() => void act(async () => {
        const result = await request<{trips:unknown[];unassignedWorkerIds:string[]}>(base+'/optimize-trips',session,{method:'POST',body:JSON.stringify({shiftType:shift,serviceDate:date})})
        setStatus(result.trips.length+' routes created · '+result.unassignedWorkerIds.length+' workers unassigned');await refresh()
      })}><Route size={16}/> Optimize routes</button><button disabled={!data?.cluster.factories.length} onClick={() => {setFactory(data?.cluster.factories[0]?.id ?? '');dialog.current?.showModal()}}>Upload attendance</button></section>
      <section className="grid four section" aria-label="Current page shift metrics">{[['Trips',trips.length],['Seat occupancy',occupancy+'%'],['Booked seats',riders],['Open incidents',alerts.length]].map(([label,value],i) => <motion.div key={label} className="panel kpi" initial={reduced ? false : {opacity:0,y:6}} animate={{opacity:1,y:0}} transition={{delay:reduced ? 0 : i*.045}}><span className="muted">{label}</span><strong>{loading ? '…' : data ? value : '—'}</strong></motion.div>)}</section>
      <div className="grid ops-layout section"><section className="panel"><div className="row spread"><h2 className="row"><MapPin size={20}/> Fleet map</h2><span className="muted row"><Radio size={15}/>{connected ? 'Telemetry connected' : 'Select a trip for telemetry'}</span></div>{data ? <FleetMap data={data} live={live}/> : <div className="map panel" aria-busy={loading}>{loading ? 'Loading fleet…' : 'Fleet data unavailable'}</div>}</section>
      <aside className="panel stack"><h2 className="row"><ShieldCheck size={20}/> Safety & shift roster</h2>{alerts.length ? alerts.map(alert => <details className="alert" key={alert.id}><summary><CircleAlert size={14} style={{display:'inline'}}/> {alert.type.replaceAll('_',' ')}</summary><p>{alert.registration}</p></details>) : <p className="muted">No open incidents on the loaded trips.</p>}<div className="stack scroll-list">{trips.length ? trips.map(trip => <div className="stack" key={trip.id}><div className="row spread"><button aria-pressed={telemetryTrip===trip.id} onClick={() => setTelemetryTrip(telemetryTrip===trip.id ? '' : trip.id)}>{trip.vehicle.registration}</button><span className="mono">{trip._count.bookings}/{trip.vehicle.seatCapacity}</span></div><div className="bar" aria-label="Seat occupancy"><span style={{width:Math.min(100,trip._count.bookings/trip.vehicle.seatCapacity*100)+'%'}}/></div><p className="muted">{trip.status} {live[trip.id] ? ' · ETA '+live[trip.id].etaMinutes+' min' : ''}</p>{trip.requiresSecurityEscort && (trip.escortVerifiedAt ? <p className="good">Escort verified</p> : ['SCHEDULED','IN_PROGRESS'].includes(trip.status) && <button disabled={mutating} onClick={() => void act(async () => {await request('/api/v1/trips/'+trip.id+'/escort',session,{method:'POST',body:'{}'});await refresh()})}>Verify escort</button>)}</div>) : <p className="muted">No trips for this service date.</p>}</div>{data?.nextCursor && <button disabled={mutating} onClick={() => void act(async () => {
        const next = await request<Overview>(base+'/overview?date='+date+'&cursor='+data.nextCursor,session);setData(next);setTelemetryTrip('')
      })}>Next trip page</button>}</aside></div>
      <section className="panel stack section"><h2>Settlement & emissions</h2><div className="grid four">{[['Employer subsidy',inr(ledger('EMPLOYER_SUBSIDY'))],['Worker co-pay',inr(ledger('WORKER_COPAY'))],['Unverified boarded rides',data?.counts.find(row=>!row.attendanceVerified)?._count ?? 0],['Trip tailpipe CO₂',trips.reduce((sum,trip)=>sum+trip.kgCo2Tailpipe,0).toFixed(1)+' kg']].map(([label,value]) => <div key={label} className="kpi"><span className="muted">{label}</span><strong>{value}</strong></div>)}</div></section>
      <dialog ref={dialog} className="panel" style={{margin:'auto',width:'min(92vw,540px)'}}><form className="stack" onSubmit={event => {event.preventDefault();void act(async () => {
        const result = await request<{verified:number;released:number;payouts:number}>('/api/v1/integrations/biometric-attendance',session,{method:'POST',body:JSON.stringify({factoryId:factory,csv})})
        dialog.current?.close();setCsv('');setStatus(result.verified+' verified · '+result.released+' seats released · '+result.payouts+' payouts booked');await refresh()
      })}}><h2>Import biometric attendance</h2>{error && <p className="alert" role="alert">{error}</p>}<label>Factory<select value={factory} onChange={event=>setFactory(event.target.value)} required>{data?.cluster.factories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>CSV file<input type="file" accept=".csv,text/csv" onChange={event => {const file=event.target.files?.[0];if(file && file.size<=200000) void file.text().then(setCsv); else if(file) {setCsv('');setError('Choose a CSV under 200 KB')}}}/></label><label>CSV contents<textarea value={csv} onChange={event=>setCsv(event.target.value)} maxLength={200000} rows={5} required/></label><p className="muted">Headers are employeeCode,punchedAt,present. Use ISO timestamps with timezone offsets.</p><div className="row"><button type="button" onClick={()=>dialog.current?.close()}>Close</button><button className="primary" disabled={mutating}>Reconcile</button></div></form></dialog>
    </>}
  </>
}
