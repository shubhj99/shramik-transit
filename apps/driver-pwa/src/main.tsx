import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { motion, useReducedMotion } from 'motion/react'
import { api, languages, request, type Language } from './api'
import { enqueue, queued, remove, subject, type Queued, type Scan } from './queue'
import './style.css'

type Trip = {id:string;status:string;scheduledDeparture:string;requiresSecurityEscort:boolean;escortVerifiedAt?:string}
type Passenger = {id:string;workerId:string;status:string;safeDropAt?:string;worker:{name:string;gender:string};pickupStop:{name:string}}
type Roster = {trip:Trip;passengers:Passenger[]}
const words = {
  en:['Driver console','Scan boarding pass','Board passenger','Safe drop','Finish trip','Read actions aloud','Escort check-in','Send SOS'],
  hi:['चालक कंसोल','बोर्डिंग पास स्कैन करें','यात्री चढ़ाएँ','सुरक्षित उतरना','यात्रा पूरी करें','निर्देश सुनें','सुरक्षा एस्कॉर्ट जाँच','एसओएस भेजें'],
  mr:['चालक कन्सोल','बोर्डिंग पास स्कॅन करा','प्रवासी चढवा','सुरक्षित उतरणे','प्रवास पूर्ण करा','सूचना ऐका','सुरक्षा रक्षक तपासणी','एसओएस पाठवा'],
  ta:['ஓட்டுநர் முகப்பு','போர்டிங் பாஸை ஸ்கேன் செய்','பயணியை ஏற்று','பாதுகாப்பாக இறக்கு','பயணத்தை முடி','வழிமுறையைக் கேள்','பாதுகாப்பு சரிபார்ப்பு','அவசர உதவி'],
}
const speechLang = {en:'en-IN',hi:'hi-IN',mr:'mr-IN',ta:'ta-IN'}

function Driver() {
  const [language,setLanguage] = useState<Language>('en')
  const [credentials,setCredentials] = useState('')
  const [demoId,setDemoId] = useState('driver-01')
  const [session,setSession] = useState('')
  const [rides,setRides] = useState<Trip[]>([])
  const [tripId,setTripId] = useState('')
  const [roster,setRoster] = useState<Roster>()
  const [scans,setScans] = useState<Queued[]>([])
  const [optimistic,setOptimistic] = useState<string[]>([])
  const [online,setOnline] = useState(navigator.onLine)
  const [busy,setBusy] = useState(false)
  const [syncing,setSyncing] = useState(false)
  const [positioning,setPositioning] = useState(false)
  const [scanOpen,setScanOpen] = useState(false)
  const [finish,setFinish] = useState(0)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const scanning = useRef<HTMLDialogElement>(null)
  const telemetry = useRef<{socket:WebSocket;watch?:number} | null>(null)
  const scanningTrip = useRef('')
  const lock = useRef(false)
  const owner = subject(session)
  const reduce = useReducedMotion()
  const t = words[language]
  const rosterRefresh = useCallback(async (id:string, signal?:AbortSignal) => {
    const value = await request<Roster>('/trips/'+encodeURIComponent(id),session,undefined,signal)
    if (!signal?.aborted) setRoster(current => current?.trip.id === id || !current ? value : current)
  },[session])
  const refreshQueue = useCallback(async () => {if(owner) setScans(await queued(owner))},[owner])

  useEffect(() => {
    const update=()=>setOnline(navigator.onLine)
    window.addEventListener('online',update);window.addEventListener('offline',update)
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}
  },[])
  useEffect(() => {document.documentElement.lang=language},[language])
  useEffect(() => {
    if (!session) return
    const controller=new AbortController()
    setNotice('Loading trips…')
    void request<Trip[]>('/driver/trips',session,undefined,controller.signal).then(available=>{
      setRides(available);setTripId(available[0]?.id ?? '');setNotice(available.length ? '' : 'No upcoming trips.')
    }).catch(error=>{if (!controller.signal.aborted) {setError(error.message);setNotice('')}})
    void refreshQueue().catch(error=>setError(error.message))
    return ()=>controller.abort()
  },[session,refreshQueue])
  useEffect(() => {
    if(!tripId || !online) return
    const controller=new AbortController()
    setFinish(0)
    void rosterRefresh(tripId,controller.signal).catch(error=>{if(!controller.signal.aborted)setError(error.message)})
    const timer=setInterval(()=>{void rosterRefresh(tripId,controller.signal).catch(()=>{})},15000)
    return ()=>{controller.abort();clearInterval(timer)}
  },[rosterRefresh,tripId,online])
  const flush = useCallback(async () => {
    if(!online || !owner || lock.current || !session) return
    lock.current=true;setSyncing(true)
    try {
      const events=(await queued(owner)).filter(event=>!event.error)
      for(const id of new Set(events.map(event=>event.tripId))) {
        const group=events.filter(event=>event.tripId===id)
        for(let i=0;i<group.length;i+=50) {
          const batch=group.slice(i,i+50)
          const result=await request<{results:Array<{scanId:string;error?:string;statusCode?:number}>}>('/trips/'+id+'/sync-offline-boardings',session,{events:batch})
          const accepted=result.results.filter(item=>!item.error).map(item=>item.scanId)
          await remove(accepted)
          for(const item of result.results) {
            const prior=batch.find(event=>event.scanId===item.scanId)
            if(item.error && prior) await enqueue({...prior,error:item.error})
          }
        }
        if(id===tripId) await rosterRefresh(tripId)
      }
    } catch(error) {setError((error as Error).message)}
    finally {
      try {await refreshQueue()} catch(error){setError((error as Error).message)}
      setOptimistic([]);setSyncing(false);lock.current=false
    }
  },[online,owner,session,refreshQueue,rosterRefresh,tripId])
  useEffect(()=>{void flush()},[flush])

  const add = useCallback(async (entry:{token:string}|{workerId:string}) => {
    if(!owner || !tripId) return
    const scan:Scan={...entry,scanId:crypto.randomUUID(),scannedAt:new Date().toISOString()}
    try {
      await enqueue({...scan,tripId,owner})
      if('workerId' in entry) setOptimistic(current=>[...current,entry.workerId])
      navigator.vibrate?.(35)
      await refreshQueue()
      await flush()
    } catch(error){setError((error as Error).message)}
  },[owner,tripId,refreshQueue,flush])
  useEffect(()=>{
    if(!scanOpen) return
    let mounted=true
    let stop: (()=>Promise<void>)|undefined
    scanningTrip.current=tripId
    void import('html5-qrcode').then(async ({Html5Qrcode})=>{
      if(!mounted)return
      const camera=new Html5Qrcode('scanner')
      let accepted=false
      await camera.start({facingMode:'environment'},{fps:8,qrbox:190},code=>{
        if(!mounted||accepted||scanningTrip.current!==tripId)return
        accepted=true;scanning.current?.close();void add({token:code})
      },()=>{})
      stop=()=>camera.stop().then(()=>camera.clear())
      if(!mounted)await stop()
    }).catch(error=>{if(mounted)setError('Camera unavailable: '+String(error))})
    return ()=>{mounted=false;void stop?.().catch(()=>{})}
  },[scanOpen,add,tripId])

  function stopGps() {
    if(telemetry.current?.watch!==undefined)navigator.geolocation.clearWatch(telemetry.current.watch)
    telemetry.current?.socket.close();telemetry.current=null;setPositioning(false)
  }
  useEffect(()=>()=>{stopGps()},[tripId,session])
  function gps() {
    if(positioning){stopGps();return}
    if(!navigator.geolocation){setError('GPS unavailable on this device');return}
    const socket=new WebSocket(api.replace(/^http/,'ws')+'/ws/telemetry/'+encodeURIComponent(tripId),['shramik.v1','bearer.'+session])
    telemetry.current={socket};setPositioning(true)
    socket.onopen=()=>{
      if(telemetry.current?.socket!==socket)return
      telemetry.current.watch=navigator.geolocation.watchPosition(({coords,timestamp})=>{
        if(socket.readyState===1 && coords.accuracy<=100)socket.send(JSON.stringify({lat:coords.latitude,lng:coords.longitude,accuracyMeters:coords.accuracy,at:new Date(timestamp).toISOString()}))
      },error=>{setError(error.message);stopGps()},{enableHighAccuracy:true,maximumAge:0,timeout:20000})
    }
    socket.onmessage=({data})=>{try{const event=JSON.parse(data);if(event.error)setError(event.error)}catch{}}
    socket.onclose=()=>{if(telemetry.current?.socket===socket)stopGps()}
    socket.onerror=()=>setError('Telemetry connection failed')
  }
  async function action(path:string, data:unknown={}) {
    setBusy(true);setError('');setNotice('')
    try {await request('/trips/'+tripId+'/'+path,session,data);await rosterRefresh(tripId);setNotice(path==='sos'?'SOS recorded.':'Trip updated.');navigator.vibrate?.(30)}
    catch(error){setError((error as Error).message)}
    finally{setBusy(false);setFinish(0)}
  }
  const protectedRiders=roster?.passengers.filter(person=>person.worker.gender==='FEMALE' && person.status==='BOARDED' && !person.safeDropAt)??[]
  const trip=roster?.trip.id===tripId ? roster.trip : undefined
  const mayFinish=online&&trip?.status==='IN_PROGRESS'&&(!trip.requiresSecurityEscort||Boolean(trip.escortVerifiedAt)&&protectedRiders.length===0)&&!scans.some(scan=>scan.tripId===tripId)&&!syncing
  return <><header><div className="row spread"><div><p className="eyebrow">Shramik Transit</p><h1>{t[0]}</h1></div><select aria-label="Language" value={language} onChange={event=>setLanguage(event.target.value as Language)}>{Object.entries(languages).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></div></header><main className="stack">
    <p role="status" className="status">{online?'Online':'Offline'} · {syncing?'Syncing…':scans.length+' saved scans'}{notice&&' · '+notice}</p>
    {error&&<p className="error" role="alert">{error}</p>}
    {!session ? <form className="panel stack" onSubmit={event=>{event.preventDefault();if(!subject(credentials.trim())){setError('Enter a driver access token');return}setSession(credentials.trim());setCredentials('');setError('')}}><h2>Driver sign-in</h2><label>Access token<input autoComplete="off" type="password" value={credentials} onChange={event=>setCredentials(event.target.value)}/></label><button className="primary">Connect</button><label>Demo driver ID<input value={demoId} onChange={event=>setDemoId(event.target.value)}/></label><button type="button" disabled={busy||!online} onClick={()=>{setBusy(true);setError('');void request<{token:string}>('/demo/session','',{role:'DRIVER',subjectId:demoId}).then(data=>setSession(data.token)).catch(error=>setError(error.message)).finally(()=>setBusy(false))}}>Open seeded demo</button></form> : <>
    <div className="row"><button onClick={()=>{setSession('');setTripId('');setRides([]);setRoster(undefined);setScans([]);setError('');setNotice('')}}>Disconnect</button><button onClick={()=>{if('speechSynthesis' in window){const voice=new SpeechSynthesisUtterance(t.slice(1).join('. '));voice.lang=speechLang[language];speechSynthesis.speak(voice)}else setNotice('Audio is unavailable on this device.')}}>{t[5]}</button></div>
    {rides.length>0&&<label>Assigned trip<select value={tripId} onChange={event=>{setRoster(undefined);setTripId(event.target.value)}}>{rides.map(ride=><option key={ride.id} value={ride.id}>{new Date(ride.scheduledDeparture).toLocaleString(language,{timeZone:'Asia/Kolkata'})} · {ride.status}</option>)}</select></label>}
    {trip&&roster&&<><section className="panel stack"><h2>{t[6]}</h2><p>{trip.requiresSecurityEscort ? trip.escortVerifiedAt?'Escort verified':'Awaiting dispatch verification. Confirm before boarding.' : 'Escort not required for this trip.'}</p><motion.button whileTap={reduce?undefined:{scale:.98}} className="primary" disabled={trip.status==='COMPLETED'||(trip.requiresSecurityEscort&&!trip.escortVerifiedAt)} onClick={()=>{setScanOpen(true);scanning.current?.showModal()}}>{t[1]}</motion.button><div className="row"><button disabled={!online||trip.status!=='IN_PROGRESS'} onClick={gps}>{positioning?'Stop GPS':'Share GPS'}</button><button className="danger" disabled={!online||busy||trip.status!=='IN_PROGRESS'} onClick={()=>void action('sos')}>{t[7]}</button></div></section>
    <section className="panel stack"><h2>Passenger roster</h2>{!roster.passengers.length&&<p>No passengers assigned.</p>}{roster.passengers.map(person=>{
      const waiting=optimistic.includes(person.workerId)||scans.some(scan=>'workerId'in scan&&scan.workerId===person.workerId&&scan.tripId===tripId&&!scan.error)
      return <div className="person row spread" key={person.id}><div className="row"><span className="avatar" aria-hidden="true">{person.worker.name.slice(0,1)}</span><div><strong>{person.worker.name}</strong><p className="muted">{person.pickupStop.name} · {waiting?'Queued':person.status}</p></div></div>{person.status==='SCHEDULED'&&!waiting&&<button disabled={trip.status==='COMPLETED'||(trip.requiresSecurityEscort&&!trip.escortVerifiedAt)} onClick={()=>void add({workerId:person.workerId})}>{t[2]}</button>}{person.status==='BOARDED'&&<button disabled={!online||busy} onClick={()=>void action('safe-drop',{workerId:person.workerId})}>{t[3]}</button>}</div>
    })}</section><section className="panel stack"><h2>{t[4]}</h2><label>Slide to arm completion<input className="slide" type="range" min={0} max={100} value={finish} disabled={!mayFinish} onChange={event=>setFinish(Number(event.target.value))}/></label><button className="primary" disabled={!mayFinish||finish<100||busy} onClick={()=>void action('complete')}>{t[4]}</button></section></>}
    {scans.length>0&&<section className="panel stack"><h2>Saved boarding events</h2><button disabled={!online||syncing} onClick={()=>void flush()}>Sync now</button>{scans.filter(scan=>scan.error).map(scan=><div className="row spread" key={scan.scanId}><span>{scan.error}</span><button onClick={()=>{void enqueue({...scan,error:undefined}).then(flush).catch(error=>setError(error.message))}}>Retry</button></div>)}</section>}
    </>}
    <dialog className="sheet" ref={scanning} onClose={()=>setScanOpen(false)}><div className="stack"><h2>{t[1]}</h2>{scanOpen&&<div id="scanner" className="scanner"/>}{error&&<p className="error">{error}</p>}<button onClick={()=>scanning.current?.close()}>Close</button></div></dialog>
  </main></>
}
createRoot(document.getElementById('root')!).render(<Driver/>)
if(import.meta.env.PROD && 'serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(error=>console.error(error))
