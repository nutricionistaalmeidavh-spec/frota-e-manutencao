import React,{useState,useEffect} from 'react'
import {ports,starterProfile} from '../src/hardware.js'

export function FleetWatch({rows,filter,setFilter,select}){
 const alarms=rows.filter(r=>r.payload.alert)
 const [recent,setRecent]=useState([])
 useEffect(()=>{
  const current=rows.filter(r=>r.payload.alert).map(({payload:p})=>({
    key:[p.deviceId,p.alert,p.position.fixTime].join('|'),plate:p.plate,
    at:p.position.fixTime,alert:p.alert,deviceId:p.deviceId
  }))
  if(!current.length)return
  setRecent(previous=>{
   const fresh=current.filter(x=>!previous.some(y=>x.key===y.key||
    (x.deviceId===y.deviceId&&x.alert===y.alert&&Math.abs(Date.parse(x.at)-Date.parse(y.at))<60000)))
   return fresh.length?[...fresh,...previous].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,50):previous
  })
 },[rows])
 return <div className="tracking-settings">
  <div className="section-header"><h3>Central de monitoramento</h3>
   <label>Exibir no mapa e na lista
    <select value={filter} onChange={e=>setFilter(e.target.value)}>
     <option value="">Todos ({rows.length})</option>
     <option value="alarm">Com alerta ({alarms.length})</option>
     <option value="guard">Sob vigilância</option>
     <option value="physical">Rastreadores físicos</option>
     <option value="offline">Sem comunicação</option>
    </select>
   </label>
  </div>
  <div aria-live="polite">{alarms.map(({payload:p})=>
   <button className="watch-warning" key={p.assetId} onClick={()=>select(p.assetId)}>
    <strong>{p.plate}</strong> · {p.alert} · {new Date(p.position.fixTime).toLocaleTimeString('pt-BR')}
   </button>)}</div>
  {recent.length>0&&<details><summary>Histórico desta sessão ({recent.length})</summary>
   {recent.map(x=><p key={x.key}>{new Date(x.at).toLocaleString('pt-BR')} · {x.plate} · {x.alert}</p>)}
  </details>}
  <p>Alertas da última posição válida enquanto esta tela estiver aberta. Sem comunicação, a vigilância não detecta eventos.</p>
 </div>
}
export function matchWatch({payload:p},filter){
 switch(filter){
  case 'alarm':return !!p.alert
  case 'guard':return p.active&&!!p.guardedAt
  case 'physical':return p.active&&!!p.hardware
  case 'offline':return p.active&&!p.live
  default:return true
 }
}
export function Hardware({asset,linked:p,control,call,run,busy,setNotice}){
 const [protocol,setProtocol]=useState('gt06')
 const [log,setLog]=useState(null)
 const [step,setStep]=useState(1)
 if(!p?.active)return <details className="tracking-settings">
  <summary>Configurar rastreador físico</summary>
  <h3>Etapa {step} de 2 · {step===1?'Conexão':'Identificação'}</h3>
  {step===1?<div>
   <div className="tracking-fields"><label>Protocolo do equipamento<select value={protocol} onChange={e=>setProtocol(e.target.value)}>
    <option value="gt06">GT06</option><option value="teltonika">Teltonika</option>
   </select></label><strong>TCP · porta {ports[protocol]}</strong></div>
   <p>Confira o protocolo no manual. No Windows, ative as portas locais em Configuração do rastreamento. O celular continua disponível.</p>
   <p>Use um encaminhador TCP de rede privada até 127.0.0.1:{ports[protocol]}. Configure o aparelho para enviar o IMEI ao endereço acessível dessa rede. A URL HTTPS do celular não serve para TCP.</p>
   <button className="primary" onClick={()=>setStep(2)}>Identificar aparelho</button>
  </div>:<form onSubmit={e=>{
   e.preventDefault()
   const form=e.currentTarget
   const hardware={protocol,...Object.fromEntries(new FormData(form))}
   run(async()=>{
    await call('link',{assetId:asset,hardware})
    form.reset()
    setNotice('Rastreador cadastrado. Aguarde a primeira posição e confira o protocolo e a placa.')
   })
  }}>
   <p>{protocol.toUpperCase()} · TCP {ports[protocol]} · somente equipamentos que transmitem o IMEI completo.</p>
   <div className="tracking-fields">
    <label>Fabricante<input name="manufacturer" required maxLength={60}/></label>
    <label>Modelo<input name="model" required maxLength={60}/></label>
    <label>IMEI<input name="imei" required autoComplete="off" inputMode="numeric" pattern="[0-9]{15}" maxLength={15}/></label>
    <button type="button" className="secondary" onClick={()=>setStep(1)}>Voltar</button>
    <button className="primary" disabled={busy}>Vincular rastreador</button>
   </div>
  </form>}
 </details>
 const ids={assetId:asset,deviceId:p.deviceId}
 const refreshLog=async()=>setLog(await call('starterLog',ids))
 const canRequest=p.live&&p.position?.ignition===false&&p.position.motion===false&&p.position.speedKmh===0
 return <div className="tracking-settings">
  <div className="tracking-actions">
   <strong>{p.hardware? p.hardware.manufacturer+' '+p.hardware.model+' · '+p.hardware.protocol+' · IMEI …'+p.hardware.ending:'Celular'} · ID {p.deviceId}</strong>
   <button className="secondary" disabled={busy} onClick={()=>run(()=>call('guard',{...ids,enabled:!p.guardedAt}))}>
    {p.guardedAt?'Desativar vigilância':'Vigiar veículo estacionado'}
   </button>
  </div>
  {p.guardedAt&&<p>Vigilância ativa · alertas de movimento e ignição no painel.</p>}
  {starterProfile(p)&&control&&<details>
   <summary>Controle de partida e auditoria</summary>
   <p>Requer laudo local de instalação exclusiva na partida, confirmação do Windows e veículo estacionado. Confira o resultado no veículo.</p>
   {!canRequest&&<p>É preciso receber velocidade zero, ignição desligada e ausência de movimento.</p>}
   <form className="tracking-fields" onSubmit={e=>{
    e.preventDefault()
    const form=e.currentTarget,values=Object.fromEntries(new FormData(form))
    form.reset()
    if(!confirm((values.mode==='inhibit'?'Impedir':'Liberar')+' a próxima partida de '+p.plate+'?'))return
    run(async()=>{
     try{const r=await call('starter',{...ids,...values});setNotice(r.result)}
     finally{await refreshLog()}
    })
   }}>
    <label>Operação<select name="mode" required defaultValue=""><option value="">Escolha</option><option value="inhibit">Impedir próxima partida</option><option value="release">Liberar próxima partida</option></select></label>
    <label>Repita a placa {p.plate}<input required name="plate" autoComplete="off"/></label>
    <label>Senha do administrador<input required type="password" name="password" autoComplete="off"/></label>
    <button className="primary" disabled={busy||!canRequest}>Confirmar operação</button>
   </form>
   <button className="secondary" disabled={busy} onClick={()=>run(refreshLog,{reload:false})}>Consultar auditoria</button>
   {log?.length===0&&<p>Sem solicitações.</p>}
   {log?.map(entry=><p key={entry.id}>{new Date(entry.at).toLocaleString('pt-BR')} · {entry.actor} · {entry.action==='inhibit'?'Bloqueio':entry.action==='release'?'Liberação':'Inválida'} · {entry.result}</p>)}
  </details>}
 </div>
}
