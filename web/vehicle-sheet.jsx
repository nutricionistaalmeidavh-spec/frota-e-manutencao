import React,{useEffect,useState} from 'react';
import {cellTone,isStateKey,moneySign} from './ui-semantics.mjs';
import {AnimatedMoney} from './ui-polish.jsx';
import {HelpTip,isHidden} from './ux.jsx';
const money=v=>(Number(v??0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const num=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:2});
const defs=[['summary','Resumo'],['preventive-plans','Revisões'],['work-orders','Manutenções'],['fuelings','Abastecimentos'],['documents','Documentos'],['equipment','Equipamentos'],['service-orders','Serviços'],['finance','Financeiro'],['tracking','Rastreamento']];
const fields={
 'preventive-plans':[['name','Plano'],['due.state','Situação']],
 'work-orders':[['title','Manutenção'],['status','Situação'],['totalCostMinor','Custo']],
 fuelings:[['occurredAt','Data'],['liters','Litros'],['totalMinor','Valor']],
 documents:[['type','Documento'],['expiresAt','Vencimento']],
 equipment:[['name','Equipamento'],['hourmeter','Horímetro'],['inspectionStatus','Inspeção']],
 'service-orders':[['description','Serviço'],['status','Situação'],['priceMinor','Valor']],
 finance:[['description','Lançamento'],['direction','Tipo'],['amountMinor','Valor']],
 tracking:[['state','Estado'],['position.speedKmh','km/h'],['position.fixTime','Último GPS']]
};
const value=(obj,key)=>key.split('.').reduce((o,k)=>o?.[k],obj);
const labels={upcoming:'A vencer',due:'Vencida',ok:'Em dia',moving:'Em movimento',stopped:'Parado',offline:'Sem sinal',missing:'Dispositivo ausente',unavailable:'Servidor indisponível',revoked:'Revogado',completed:'Concluído',authorized:'Autorizado','in-progress':'Em execução',expense:'Despesa',income:'Receita',draft:'Rascunho',open:'Aberto',cancelled:'Cancelado'};
function display(v,k){if(v==null)return '—';if(k.endsWith('Minor'))return money(v);if(/At$/.test(k))return new Date(v).toLocaleString('pt-BR');return labels[v]??(typeof v==='number'?num(v):String(v))}
export function MonthlyResults({data,navigate}){
 if(!data)return null;
 return <section className="vehicle-sheet"><div className="section-header"><div><h3>Resultado do mês por caminhão</h3><p>{data.period.split('-').reverse().join('/')} · Receita menos despesas por competência registrada.</p></div><button className="secondary" onClick={()=>navigate('analytics')}>Ver indicadores</button></div>
 {data.rows.length?<div className="table-scroll"><table><thead><tr><th>Caminhão</th><th>Receita</th><th>Despesas</th><th>Resultado</th></tr></thead><tbody>{data.rows.map(v=><tr key={v.assetId}><td>{v.plate} · {v.assetId}</td><td className="semantic-value" data-tone={cellTone('revenueMinor',v.revenueMinor)}>{moneySign('revenueMinor',v.revenueMinor)}{moneySign('revenueMinor',v.revenueMinor)?' ':''}{money(v.revenueMinor)}</td><td className="semantic-value" data-tone={cellTone('expenseMinor',v.expenseMinor)}>{moneySign('expenseMinor',v.expenseMinor)}{moneySign('expenseMinor',v.expenseMinor)?' ':''}{money(v.expenseMinor)}</td><td><strong className="semantic-value" data-tone={cellTone('marginMinor',v.marginMinor)}>{moneySign('marginMinor',v.marginMinor)}{moneySign('marginMinor',v.marginMinor)?' ':''}{money(v.marginMinor)}</strong></td></tr>)}</tbody></table></div>:<p>Nenhum veículo ativo.</p>}</section>
}
export function VehicleSheet({vehicle,backend,auth,meta,profile,navigate,refresh}){
 const [tab,setTab]=useState('summary'),[state,setState]=useState({loading:false,rows:[],error:''});
 const tabs=defs.filter(([id])=>id==='summary'||(!isHidden(profile,id)&&meta?.navigation?.some(n=>n.id===id)));
 useEffect(()=>{if(!tabs.some(([id])=>id===tab))setTab('summary')},[profile,meta,tab]);
 useEffect(()=>{let active=true;if(tab==='summary')return;setState({loading:true,rows:[],error:''});
  backend.load({screenId:tab,auth,context:tab==='finance'?{assetId:vehicle.assetId}:{}}).then(d=>{if(active)setState({loading:false,error:d.error??'',rows:(d.rows??[]).map(r=>({...r.payload,...(r.due?{due:r.due}:{})})).filter(p=>(p.assetId??p.vehicleAssetId??p.allocation?.id??p.metadata?.vehicleAssetId)===vehicle.assetId)})}).catch(()=>{if(active)setState({loading:false,rows:[],error:'Não foi possível carregar os registros.'})});return()=>{active=false};
 },[tab,vehicle.assetId,backend,auth,refresh]);
 return <section className="vehicle-sheet" aria-label="Ficha do veículo"><h3>Ficha do veículo · {vehicle.plate}</h3>
 <div className="vehicle-tabs" role="tablist" aria-label="Áreas da ficha">{tabs.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={tab===id} aria-controls="vehicle-tab-panel" className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}</button>)}</div>
 <div key={tab} role="tabpanel" id="vehicle-tab-panel">
 {tab==='summary'?<><div className="sheet-kpis"><div><span>Quilometragem</span><strong>{num(vehicle.odometer)} km</strong></div><div><span>Horímetro <HelpTip text="Horas de uso do motor ou equipamento. O GPS não altera o hodômetro registrado."/></span><strong>{num(vehicle.hourmeter)} h</strong></div><div><span>Modelo</span><strong>{vehicle.model??'—'}</strong></div><div><span>Ano</span><strong>{vehicle.year??'—'}</strong></div></div><button type="button" className="secondary" onClick={()=>navigate('readings')}>Registrar leitura</button></>:state.loading?<p role="status">Carregando…</p>:state.error?<p role="alert">{state.error}</p>:<>{state.rows.length?<div className="table-scroll"><table><thead><tr>{fields[tab]?.map(([k,l])=><th key={k}>{l}</th>)}</tr></thead><tbody>{state.rows.map((p,i)=><tr key={p.id??i}>{fields[tab]?.map(([k])=><td key={k}><span className={isStateKey(k)?'status-pill semantic-pill':'semantic-value'} data-tone={cellTone(k,value(p,k),p,tab)}>{moneySign(k,value(p,k),p,tab)}{moneySign(k,value(p,k),p,tab)?' ':''}{display(value(p,k),k)}</span></td>)}</tr>)}</tbody></table></div>:<p className="sheet-empty">Nenhum registro deste veículo.</p>}<button type="button" className="secondary" onClick={()=>navigate(tab)}>Abrir módulo</button></>}
 </div></section>
}
