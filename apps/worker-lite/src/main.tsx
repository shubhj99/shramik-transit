import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import QRCode from 'qrcode'
import {languages,request,type Language} from './api'
import './style.css'

type Pass = {token:string;expiresAt:string;tripId:string;pickup:string;pickupNames:Record<string,string>;driver:{name:string;photoUrl:string|null}|null;registration:string;departure:string;pickupEta:string;confirmed:boolean;status:string}
const words = {
  en:['Your ride','Boarding pass','Pickup landmark','Driver','WhatsApp simulator','Confirm ride','Cancel ride','Location and ETA','No upcoming ride','Time to pickup'],
  hi:['आपकी सवारी','बोर्डिंग पास','पिकअप स्थान','चालक','व्हाट्सऐप सिम्युलेटर','यात्रा की पुष्टि','यात्रा रद्द करें','स्थान और समय','कोई आगामी यात्रा नहीं','पिकअप का समय'],
  mr:['तुमचा प्रवास','बोर्डिंग पास','पिकअप ठिकाण','चालक','व्हॉट्सॲप सिम्युलेटर','प्रवास निश्चित करा','प्रवास रद्द करा','स्थान आणि वेळ','आगामी प्रवास नाही','पिकअपची वेळ'],
  ta:['உங்கள் பயணம்','போர்டிங் பாஸ்','ஏறும் இடம்','ஓட்டுநர்','வாட்ஸ்அப் சிமுலேட்டர்','பயணத்தை உறுதிசெய்','பயணத்தை ரத்துசெய்','இடமும் நேரமும்','வரவிருக்கும் பயணம் இல்லை','புறப்படும் நேரம்'],
}

function Worker() {
  const [language,setLanguage]=useState<Language>('en')
  const [access,setAccess]=useState('')
  const [worker,setWorker]=useState('worker-001')
  const [session,setSession]=useState('')
  const [pass,setPass]=useState<Pass|null>()
  const [now,setNow]=useState(Date.now())
  const [qr,setQr]=useState<{token:string;url:string}>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [next,setNext]=useState(0)
  const [responses,setResponses]=useState<Array<{id:string;message:string;reply:string}>>([])
  const bot=useRef<HTMLDialogElement>(null)
  const t=words[language]
  useEffect(()=>{document.documentElement.lang=language},[language])
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[])
  useEffect(()=>{
    if(!session)return
    const controller=new AbortController()
    let timer:ReturnType<typeof setTimeout>|undefined
    const refresh=async()=>{
      try {
        const response=await request<{pass:Pass|null;language:Language}>('/worker/pass',session,undefined,controller.signal)
        if(controller.signal.aborted)return
        setPass(response.pass);setError('')
        timer=setTimeout(refresh,response.pass?Math.max(500,Date.parse(response.pass.expiresAt)-Date.now()+120):15000)
      }catch(error){
        if(controller.signal.aborted)return
        setError((error as Error).message);timer=setTimeout(refresh,6000)
      }
    }
    void refresh()
    return()=>{controller.abort();clearTimeout(timer)}
  },[session,next])
  useEffect(()=>{
    if(!pass)return
    let current=true
    const token=pass.token
    void QRCode.toDataURL(token,{margin:2,scale:5,errorCorrectionLevel:'M'}).then(url=>{if(current)setQr({token,url})}).catch(()=>{if(current)setError('Boarding QR could not be rendered')})
    return()=>{current=false}
  },[pass])
  async function simulate(message:string) {
    setBusy(true);setError('')
    try {
      const result=await request<{reply:string}>('/worker/whatsapp',session,{message,language})
      setResponses(current=>[...current.slice(-9),{id:crypto.randomUUID(),message,reply:result.reply}]);setNext(value=>value+1)
    }catch(error){setError((error as Error).message)}finally{setBusy(false)}
  }
  const seconds=pass?Math.max(0,Math.ceil((Date.parse(pass.expiresAt)-now)/1000)):0
  const eta=pass?Math.max(0,Math.ceil((Date.parse(pass.pickupEta)-now)/60000)):0
  return <><header><div className="row spread"><div><p className="eyebrow">Shramik Transit</p><h1>{t[0]}</h1></div><select aria-label="Language" value={language} onChange={event=>setLanguage(event.target.value as Language)}>{Object.entries(languages).map(([key,value])=><option value={key} key={key}>{value}</option>)}</select></div></header><main className="stack">
    {error&&<p role="alert" className="error">{error}</p>}
    {!session?<form className="panel stack" onSubmit={event=>{event.preventDefault();if(access.trim()){setSession(access.trim());setAccess('');setError('')}}}><h2>{t[1]}</h2><label>Access token<input type="password" autoComplete="off" value={access} onChange={event=>setAccess(event.target.value)}/></label><button className="primary">Connect</button><label>Demo worker ID<input value={worker} onChange={event=>setWorker(event.target.value)}/></label><button type="button" disabled={busy} onClick={()=>{setBusy(true);setError('');void request<{token:string}>('/demo/session','',{role:'WORKER',subjectId:worker}).then(value=>setSession(value.token)).catch(error=>setError(error.message)).finally(()=>setBusy(false))}}>Open seeded demo</button></form>:<>
    <section className="panel stack" aria-busy={pass===undefined}>
    {pass===undefined?<h2>Loading your ride…</h2>:pass===null?<h2>{t[8]}</h2>:<>
    <div className="row spread"><div><p className="overline">{t[2]}</p><h2>{pass.pickupNames[language] ?? pass.pickup}</h2><p className="muted">{new Date(pass.departure).toLocaleTimeString(language,{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})} IST</p></div><div className="ring" style={{'--remaining':Math.min(1,eta/30)} as React.CSSProperties} aria-label={t[9]+': '+eta+' minutes'}><span>{eta}m</span></div></div>
    <div className="row spread"><div className="row">{pass.driver?.photoUrl ? <img className="avatar" width="54" height="54" src={pass.driver.photoUrl} alt=""/>:<span className="avatar" aria-hidden="true">{pass.driver?.name.slice(0,1)??'D'}</span>}<div><p>{t[3]}</p><strong>{pass.driver?.name ?? 'Awaiting assignment'}</strong></div></div><span className="plate mono">{pass.registration}</span></div>
    <div><h2>{t[1]}</h2><p className="muted">Show this code to the driver when boarding.</p>{seconds>0&&qr?.token===pass.token?<img width="264" height="264" className="qr" src={qr.url} alt="Rotating boarding QR code"/>:<div className="qr" aria-live="polite">Refreshing boarding pass…</div>}<p className="status">Refreshes in {seconds}s{pass.confirmed?' · Ride confirmed':''}</p></div></>}
    </section><div className="row"><button className="primary" onClick={()=>bot.current?.showModal()}>{t[4]}</button><button onClick={()=>{setSession('');setPass(undefined);setQr(undefined);setError('');setResponses([])}}>Disconnect</button></div></>}
    <dialog className="sheet" ref={bot}><div className="stack"><div className="row spread"><h2>{t[4]}</h2><button onClick={()=>bot.current?.close()}>Close</button></div>
    <div className="stack" aria-live="polite">{responses.map(item=><p className="status" key={item.id}><strong>{item.message}</strong> · {item.reply}</p>)}</div>{error&&<p role="alert" className="error">{error}</p>}
    <div className="row">{['1','2','3'].map((message,i)=><button className={i===0?'primary':''} disabled={busy} key={message} onClick={()=>void simulate(message)}>{message} · {t[i+5]}</button>)}</div></div></dialog>
  </main></>
}
createRoot(document.getElementById('root')!).render(<Worker/>)
