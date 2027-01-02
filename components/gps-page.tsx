"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
const API="https://gps-bilan-2027.allaouaboucheneb04.workers.dev";
type Gps={points:number;precise_points:number;last_point:number|null;first_motion:number|null;last_motion:number|null;km:number|null;moving_min:number|null;stopped_min:number|null;unknown_min:number|null};
type Mode="auto"|"work"|"personal";
type Adjustment={id:string;mode:Mode;km:number|null;moving_min:number|null;stopped_min:number|null;note:string;updated_at:number;exclusions:[string,string][]};
type Day={day:string;raw:Gps;gps:Gps;adjustment:Adjustment|null};
const offset=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
const tuesday=(d:string)=>offset(d,-((new Date(d).getUTCDay()+5)%7));
const dateText=(d:string)=>new Date(d+"T12:00:00Z").toLocaleDateString("fr-CA",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
const time=(t:number|null)=>t===null?"—":new Date(t).toLocaleTimeString("fr-CA",{hour:"2-digit",minute:"2-digit",timeZone:"America/Toronto"});
const duration=(v:number|null)=>v===null?"—":`${Math.floor(v/60)} h ${String(v%60).padStart(2,"0")}`;
const kmText=(v:number|null)=>v===null?"—":`${v.toLocaleString("fr-CA",{maximumFractionDigits:1})} km`;
const toField=(v:number|null|undefined)=>v==null?"":String(v);
const selectedValues=(d:Day)=>({km:d.adjustment?.km??d.gps.km,moving_min:d.adjustment?.moving_min??d.gps.moving_min,stopped_min:d.adjustment?.stopped_min??d.gps.stopped_min});
const workDay=(d:Day,courses:Set<string>)=>d.adjustment?.mode==="work"||(d.adjustment?.mode!=="personal"&&courses.has(d.day));
function total(values:(number|null)[]){const valid=values.filter((v):v is number=>v!==null);return valid.length?valid.reduce((a,b)=>a+b,0):null;}
export default function GpsPage({user,today,courseDates,onBack}:{user:User;today:string;courseDates:string[];onBack:()=>void}){
 const [anchor,setAnchor]=useState(today),[days,setDays]=useState<Day[]>([]),[selected,setSelected]=useState(today),[busy,setBusy]=useState(true),[error,setError]=useState(""),[refresh,setRefresh]=useState(0),[edit,setEdit]=useState(false),[saving,setSaving]=useState(false),[notice,setNotice]=useState("");
 const [mode,setMode]=useState<Mode>("auto"),[km,setKm]=useState(""),[moving,setMoving]=useState(""),[stopped,setStopped]=useState(""),[note,setNote]=useState(""),[exclusions,setExclusions]=useState<[string,string][]>([]);
 const start=tuesday(anchor),end=offset(start,6)>today?today:offset(start,6);
 const courseSet=useMemo(()=>new Set(courseDates),[courseDates]);
 async function request(path:string,init:RequestInit={}){
  const token=await user.getIdToken();const res=await fetch(API+path,{...init,cache:"no-store",headers:{Authorization:`Bearer ${token}`,...(init.body?{"Content-Type":"application/json"}:{}),...init.headers}});let body;try{body=await res.json();}catch{throw new Error("Le service GPS est indisponible.");}if(!res.ok)throw new Error(body.error??"Le service GPS est indisponible.");return body;
 }
 useEffect(()=>{let active=true;setBusy(true);setError("");setDays([]);setEdit(false);setNotice("");request(`/summary?start=${start}&end=${end}`).then(data=>{if(active)setDays(data.days);}).catch(e=>{if(active)setError(e.message||"Impossible de récupérer le GPS.");}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[user.uid,start,end,refresh]);
 const day=days.find(d=>d.day===selected),professional=days.filter(d=>workDay(d,courseSet)),amounts=professional.map(selectedValues),weeklyKm=total(amounts.map(v=>v.km)),weeklyMoving=total(amounts.map(v=>v.moving_min)),weeklyStopped=total(amounts.map(v=>v.stopped_min));
 const weeklyHours=weeklyMoving===null||weeklyStopped===null?null:weeklyMoving+weeklyStopped;
 function moveWeek(n:number){const d=offset(anchor,n*7);if(d>today){setAnchor(today);setSelected(today);}else if(d>="2026-12-29"){setAnchor(d);setSelected(d);}setEdit(false);}
 function open(d:Day){setSelected(d.day);const a=d.adjustment;setMode(a?.mode??"auto");setKm(toField(a?.km));setMoving(toField(a?.moving_min));setStopped(toField(a?.stopped_min));setNote(a?.note??"");setExclusions(a?.exclusions.map(e=>[...e] as [string,string])??[]);setEdit(true);setNotice("");}
 async function save(e:FormEvent){e.preventDefault();if(!day||saving)return;setSaving(true);setNotice("");try{
   const numeric=(s:string)=>s.trim()===""?null:Number(s.replace(",","."));
   const body={id:crypto.randomUUID(),day:day.day,mode,km:numeric(km),moving_min:numeric(moving),stopped_min:numeric(stopped),note,exclusions};
   for(const value of [body.km,body.moving_min,body.stopped_min])if(value!==null&&(!Number.isFinite(value)||value<0))throw Error("Corrige les valeurs numériques.");
   const result=await request("/adjustment",{method:"POST",body:JSON.stringify(body)});
   setDays(current=>current.map(d=>d.day===day.day?result.day:d));setEdit(false);setNotice("Ajustement enregistré. Les données GPS originales sont conservées.");
 }catch(err){setNotice(err instanceof Error?err.message:"L’ajustement n’a pas été enregistré.");}finally{setSaving(false);}}
 const v=day?selectedValues(day):null;
 return <section className="gps-section" aria-label="Heures et kilomètres">
  <header className="gps-header"><div><span>TABLEAU DE BORD · GPS</span><h2>Heures et kilomètres</h2><p>Suivi de l’iPhone et ajustements professionnels</p></div><button type="button" onClick={onBack}>← Retour</button></header>
  <div className="gps-info">Suivi en validation. Les distances sont estimées et le GPS ne garantit pas que tu travailles. Seules les journées avec courses Téo ou déclarées travaillées entrent dans les totaux. Les interruptions ne sont pas considérées comme du stationnement.</div>
  <div className="gps-period"><button type="button" onClick={()=>moveWeek(-1)} aria-label="Semaine précédente">‹</button><div><strong>{dateText(start)} au {dateText(end)}</strong><label>Choisir une date <input type="date" min="2026-12-29" max={today} value={anchor} onChange={e=>{if(e.target.value&&e.target.value<=today){setAnchor(e.target.value);setSelected(e.target.value);setEdit(false);}}}/></label></div><button type="button" disabled={offset(start,7)>today} onClick={()=>moveWeek(1)} aria-label="Semaine suivante">›</button><button type="button" aria-label="Actualiser le GPS" onClick={()=>setRefresh(n=>n+1)} disabled={busy}>↻</button></div>
  {busy?<p role="status" className="gps-message">Récupération des données GPS…</p>:error?<p role="alert" className="gps-message">{error}</p>:<>
   <div className="gps-kpis"><div><small>KM professionnels*</small><strong>{kmText(weeklyKm)}</strong></div><div><small>Temps observé*</small><strong>{duration(weeklyHours)}</strong></div><div><small>En mouvement*</small><strong>{duration(weeklyMoving)}</strong></div><div><small>À l’arrêt*</small><strong>{duration(weeklyStopped)}</strong></div></div>
   <p className="gps-foot">* Totaux estimés des journées de travail identifiées ; données absentes ignorées (pas de faux zéro). Le temps observé est différent du temps payé.</p>
   <div className="gps-days" role="group" aria-label="Journées de la semaine">{days.map(d=><button type="button" aria-pressed={selected===d.day} className={selected===d.day?"gps-current":""} key={d.day} onClick={()=>{setSelected(d.day);setEdit(false);setNotice("");}}><b>{dateText(d.day)}</b><small>{workDay(d,courseSet)?"Travail":d.adjustment?.mode==="personal"?"Personnel":"Non classée"}</small><span>{d.gps.points?kmText(selectedValues(d).km):"Aucun point"}</span></button>)}</div>
   {day&&v&&<article className="gps-detail"><div className="gps-detail-title"><div><h3>{dateText(day.day)}</h3><p>{day.raw.points} points reçus · {day.raw.precise_points} précis · dernier {time(day.raw.last_point)}</p></div><button type="button" onClick={()=>open(day)} disabled={saving}>Ajuster</button></div>
    <dl><div><dt>Premier / dernier mouvement observé</dt><dd>{time(day.gps.first_motion)} / {time(day.gps.last_motion)}</dd></div><div><dt>Distance</dt><dd>{kmText(v.km)}</dd></div><div><dt>En mouvement</dt><dd>{duration(v.moving_min)}</dd></div><div><dt>À l’arrêt entre déplacements</dt><dd>{duration(v.stopped_min)}</dd></div><div><dt>Temps GPS manquant / imprécis</dt><dd>{duration(day.gps.unknown_min)}</dd></div></dl>
    {day.adjustment&&<p className="gps-adjusted">Ajusté · GPS brut : {kmText(day.raw.km)} · {duration(day.raw.moving_min)} en mouvement · {duration(day.raw.stopped_min)} à l’arrêt. {day.adjustment.note}</p>}
    {edit&&<form className="gps-form" onSubmit={save}><h4>Ajustement manuel</h4><label>Cette journée<select value={mode} onChange={e=>setMode(e.target.value as Mode)}><option value="auto">Automatique (courses Téo)</option><option value="work">Journée travaillée</option><option value="personal">Journée personnelle (exclue)</option></select></label>
     <p>Exclure un trajet personnel : indique les heures de début et de fin, heure de Montréal. Les segments concernés seront retirés des estimations.</p>
     {exclusions.map((e,i)=><div className="gps-exclusion" key={i}><label>Début<input type="time" value={e[0]} required onChange={x=>setExclusions(old=>old.map((r,j)=>i===j?[x.target.value,r[1]]:r))}/></label><label>Fin<input type="time" value={e[1]} required onChange={x=>setExclusions(old=>old.map((r,j)=>i===j?[r[0],x.target.value]:r))}/></label><button type="button" aria-label={`Retirer la plage ${i+1}`} onClick={()=>setExclusions(old=>old.filter((_,j)=>j!==i))}>×</button></div>)}
     <button type="button" disabled={exclusions.length>=6} onClick={()=>setExclusions(old=>[...old,["",""]])}>+ Trajet personnel</button>
     <p>Ou indique les totaux corrigés après exclusions. Laisse vide pour garder l’estimation GPS.</p><div className="gps-inputs"><label>Distance (km)<input type="number" inputMode="decimal" min="0" max="2000" step="0.1" placeholder="Auto" value={km} onChange={e=>setKm(e.target.value)}/></label><label>Mouvement (minutes)<input type="number" inputMode="numeric" min="0" max="1500" step="1" placeholder="Auto" value={moving} onChange={e=>setMoving(e.target.value)}/></label><label>Arrêt (minutes)<input type="number" inputMode="numeric" min="0" max="1500" step="1" placeholder="Auto" value={stopped} onChange={e=>setStopped(e.target.value)}/></label></div><label>Note (facultatif)<textarea maxLength={300} rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="Ex. rendez-vous personnel"/></label><div className="gps-actions"><button type="button" disabled={saving} onClick={()=>{setMode("auto");setKm("");setMoving("");setStopped("");setNote("");setExclusions([]);}}>Réinitialiser au GPS</button><button type="button" disabled={saving} onClick={()=>setEdit(false)}>Annuler</button><button type="submit" disabled={saving}>{saving?"Enregistrement…":"Enregistrer"}</button></div></form>}
    {notice&&<p role="status" className="gps-message">{notice}</p>}
   </article>}
  </>}
 </section>;
}
