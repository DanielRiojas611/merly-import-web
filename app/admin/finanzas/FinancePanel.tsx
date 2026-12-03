
"use client";
import { useEffect,useState,useCallback,useRef } from "react";
import type { FormEvent } from "react";

type Month={month:string;sales:string;cost:string;expenses:string;profit:string};
type Document={id:string;kind:string;business_date:string;description:string;category:string;counterparty:string;channel:string;amount:string;cost:string;outstanding:string;due_date:string|null;reference:string};
type Movement={id:string;document_id:string|null;business_date:string;kind:string;amount:string;account:string;destination:string|null;reference:string};
type Data={monthly:Month[];daily:{day:string;receipts:string;payments:string;opening:string}[];expenses:{category:string;amount:string}[];documents:Document[];movements:Movement[];balances:{account:string;initial:string;closing:string}[];pending:{kind:string;amount:string}[]};
const accounts=["Efectivo","Banco","Yape","Plin","Otros"];
const categories=["Publicidad digital","Producción audiovisual","Marketing","Tecnología","Personal","Logística","Almacenamiento","Servicios básicos","Administrativos","Financieros","Empaquetado","Otros"];
const channels=["WhatsApp","Facebook","TikTok","Instagram","Web","Presencial","Otros"];
const money=(v:unknown)=>Number(v??0).toLocaleString("es-PE",{style:"currency",currency:"PEN"});
const kindLabel:Record<string,string>={sale:"Venta",expense:"Gasto",receipt:"Cobro",payment:"Pago",opening:"Saldo inicial",transfer:"Transferencia"};
export default function FinancePanel({today}:{today:string}){
 const [month,setMonth]=useState(today.slice(0,7)),[data,setData]=useState<Data|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[mode,setMode]=useState("sale"),[documentId,setDocumentId]=useState("");
 const key=useRef<string|null>(null),payload=useRef<string|null>(null),saving=useRef(false),requestSeq=useRef(0);
 const load=useCallback(async()=>{const seq=++requestSeq.current;setError("");setData(null);try{const r=await fetch("/api/admin/finanzas?month="+encodeURIComponent(month),{cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.error);if(seq===requestSeq.current)setData(j);}catch(e){if(seq===requestSeq.current)setError(e instanceof Error?e.message:"No se pudo consultar.");}},[month]);
 useEffect(()=>{void load();return()=>{requestSeq.current++;};},[load]);
 function changeMode(next:string){setMode(next);setDocumentId("");key.current=null;payload.current=null;setNotice("");}
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(saving.current)return;const form=e.currentTarget;const fields=Object.fromEntries(new FormData(form));
  const body={...fields,action:mode==="sale"||mode==="expense"?"document":mode,kind:mode};
  const signature=JSON.stringify(body);
  if(payload.current!==signature){key.current=crypto.randomUUID();payload.current=signature;}
  saving.current=true;setBusy(true);setNotice("");
  try{const r=await fetch("/api/admin/finanzas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,id:key.current})});const j=await r.json();if(!r.ok)throw new Error(j.error);setNotice("Registro guardado correctamente.");key.current=null;payload.current=null;form.reset();setDocumentId("");await load();}
  catch(e){setNotice(e instanceof Error?e.message:"Resultado incierto. Reintente sin cambiar los datos.");}
  finally{saving.current=false;setBusy(false);}
 }
 const current=data?.monthly.find(m=>m.month===month);
 const initial=data?.balances.reduce((s,x)=>s+Number(x.initial),0)??0;
 const closing=data?.balances.reduce((s,x)=>s+Number(x.closing),0)??0;
 const pendingDocs=data?.documents.filter(x=>Number(x.outstanding)>0)??[];
 return <div className="finance-wrap">
 <div className="finance-toolbar"><label>Periodo <input type="month" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label><button type="button" onClick={()=>void load()}>Actualizar</button></div>
 {error?<div role="alert" className="finance-alert">{error}</div>:!data?<p role="status">Cargando información financiera…</p>:<>
 <section className="finance-kpis">{[["Ventas",current?.sales],["Costo de mercadería",current?.cost],["Gastos",current?.expenses],["Resultado operativo",current?.profit],["Caja al cierre del mes",closing],["Por cobrar hoy",data.pending.find(x=>x.kind==="sale")?.amount],["Por pagar hoy",data.pending.find(x=>x.kind==="expense")?.amount]].map(([name,value])=><div className="finance-card" key={name}><span>{name}</span><strong>{money(value)}</strong></div>)}</section>
 <section className="finance-card"><h2>Registrar operación</h2><div className="finance-tabs">{["sale","expense","settlement","transfer","opening"].map(x=><button key={x} disabled={busy} type="button" aria-pressed={mode===x} onClick={()=>changeMode(x)}>{x==="settlement"?"Cobro / pago":kindLabel[x]}</button>)}</div>
 <form key={mode} onSubmit={submit} className="finance-form">
 <label>Fecha<input required name="date" type="date" defaultValue={today} max={today}/></label>
 {mode==="sale"||mode==="expense"?<>
 <label>Concepto / productos<input required maxLength={250} name="description"/></label>
 <label>{mode==="sale"?"Cliente":"Proveedor / beneficiario"}<input name="counterparty" maxLength={160}/></label>
 {mode==="sale"?<><label>Canal<select name="channel">{channels.map(x=><option key={x}>{x}</option>)}</select></label><label>Costo total de mercadería<input required name="cost" type="number" min="0" step=".01"/></label></>:<label>Categoría<select name="category">{categories.map(x=><option key={x}>{x}</option>)}</select></label>}
 <label>Vencimiento (opcional)<input type="date" name="dueDate"/></label>
 </>:mode==="settlement"?<><label>Documento pendiente del periodo<select required name="documentId" value={documentId} onChange={e=>setDocumentId(e.target.value)}><option value="">Seleccionar</option>{pendingDocs.map(x=><option key={x.id} value={x.id}>{kindLabel[x.kind]} · {x.description} · {money(x.outstanding)}</option>)}</select></label><label>Cuenta<select name="account">{accounts.map(x=><option key={x}>{x}</option>)}</select></label></>:<><label>Cuenta de origen<select name="account">{accounts.map(x=><option key={x}>{x}</option>)}</select></label>{mode==="transfer"&&<label>Cuenta de destino<select name="destination" defaultValue="Banco">{accounts.map(x=><option key={x}>{x}</option>)}</select></label>}</>}
 <label>Importe (S/)<input required name="amount" type="number" min=".01" step=".01"/></label>
 <label>Referencia / comprobante<input name="reference" maxLength={160}/></label>
 <button disabled={busy} type="submit">{busy?"Guardando…":"Guardar registro"}</button>
 </form><p className="finance-hint">Las ventas y gastos se registran primero. Use Cobro / pago para registrar el movimiento real de dinero. El saldo inicial se registra una sola vez por cuenta.</p>{notice&&<p role="status">{notice}</p>}</section>
 <section className="finance-card"><h2>Consolidado anual</h2><div className="finance-scroll"><table><thead><tr><th>Mes</th><th>Ventas</th><th>Costo</th><th>Gastos</th><th>Resultado</th></tr></thead><tbody>{data.monthly.map(x=><tr key={x.month}><td>{x.month}</td><td>{money(x.sales)}</td><td>{money(x.cost)}</td><td>{money(x.expenses)}</td><td>{money(x.profit)}</td></tr>)}</tbody></table></div></section>
 <section className="finance-card"><h2>Gastos por categoría</h2>{data.expenses.length?data.expenses.map(x=><p key={x.category}>{x.category}: <strong>{money(x.amount)}</strong></p>):<p>Sin gastos registrados.</p>}</section>
 <section className="finance-card"><h2>Flujo diario</h2><p>Saldo anterior al periodo: <strong>{money(initial)}</strong></p><div className="finance-scroll"><table><thead><tr><th>Día</th><th>Cobros</th><th>Pagos</th><th>Apertura</th><th>Flujo neto</th></tr></thead><tbody>{data.daily.map(x=><tr key={x.day}><td>{x.day}</td><td>{money(x.receipts)}</td><td>{money(x.payments)}</td><td>{money(x.opening)}</td><td>{money(Number(x.receipts)-Number(x.payments))}</td></tr>)}</tbody></table></div><h3>Saldos por cuenta</h3>{data.balances.map(x=><p key={x.account}>{x.account}: {money(x.closing)}</p>)}</section>
 <section className="finance-card"><h2>Ventas y gastos del periodo</h2><p>Últimos 100 registros. Pendiente refleja cobros y pagos registrados hasta hoy.</p><div className="finance-scroll"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Concepto</th><th>Cliente / proveedor</th><th>Importe</th><th>Pendiente</th><th>Vence</th></tr></thead><tbody>{data.documents.map(x=><tr key={x.id}><td>{x.business_date}</td><td>{kindLabel[x.kind]}</td><td>{x.description}</td><td>{x.counterparty}</td><td>{money(x.amount)}</td><td>{money(x.outstanding)}</td><td>{x.due_date??"—"}</td></tr>)}</tbody></table></div></section>
 <section className="finance-card"><h2>Movimientos de caja</h2><p>Últimos 100 movimientos del periodo.</p><div className="finance-scroll"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Cuenta</th><th>Destino</th><th>Importe</th><th>Referencia</th></tr></thead><tbody>{data.movements.map(x=><tr key={x.id}><td>{x.business_date}</td><td>{kindLabel[x.kind]}</td><td>{x.account}</td><td>{x.destination??"—"}</td><td>{money(x.amount)}</td><td>{x.reference}</td></tr>)}</tbody></table></div></section>
 </>}
 </div>;
}
