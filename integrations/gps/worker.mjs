import {extend} from "./workday.mjs";
// Separate read/adjustment Worker. Bind DB to gps-travail-2027 and set OWNER_UID.
// No ingestion secret or coordinate data is sent to the browser.
const PROJECT='taxi-budget-7b812';
const API_KEY='AIzaSyBn-OVxiAD5_8ohPKN4CuwqK1tZUIGktwg'; // Firebase public web project key
const ORIGIN='https://allaouaboucheneb04-lgtm.github.io';
const zone='America/Toronto';
const isoDate=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const zoned=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function localDate(ms=Date.now()) {const p=Object.fromEntries(isoDate.formatToParts(ms).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;}
export function validDay(day){return typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day) && !isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;}
export function addDays(day,n){return new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);}
export function localTime(day,time='00:00'){
  const want=Date.parse(`${day}T${time}:00Z`);let t=want;
  for(let i=0;i<4;i++){const p=Object.fromEntries(zoned.formatToParts(t).map(x=>[x.type,x.value]));const shown=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);if(shown===want)return t;t+=want-shown;}
  // Nonexistent DST hour. Reject rather than silently change requested exclusion.
  throw new Error('Heure locale inexistante');
}
async function owner(req,env){
 const auth=req.headers.get('Authorization')||''; const token=auth.startsWith('Bearer ')?auth.slice(7):'';
 if(!env.OWNER_UID||token.length>8192||token.split('.').length!==3)return false;
 try{
   const p=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
   if(p.aud!==PROJECT||p.iss!==`https://securetoken.google.com/${PROJECT}`||p.sub!==env.OWNER_UID||!Number.isFinite(p.exp)||p.exp<=Date.now()/1000)return false;
   // Google validates the presented Firebase token; decoded claims alone never authorize.
   const response=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
   if(!response.ok)return false; const data=await response.json();
   return data.users?.length===1&&data.users[0].localId===env.OWNER_UID&&data.users[0].disabled!==true;
 }catch{return false;}
}
const HEADERS={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type','Cache-Control':'no-store','Vary':'Origin','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:HEADERS});
export const CALC_SQL=`WITH raw AS (
 SELECT ts,lat,lon,accuracy,speed_kmh,LAG(ts) OVER w AS prev_ts,LAG(lat) OVER w AS prev_lat,LAG(lon) OVER w AS prev_lon,LAG(accuracy) OVER w AS prev_acc
 FROM positions WHERE ts>=?1 AND ts<?2 WINDOW w AS (ORDER BY ts)
), pairs AS (
 SELECT *, (ts-prev_ts)/1000.0 AS sec, 12742000*asin(min(1,sqrt(pow(sin(radians(lat-prev_lat)/2),2)+cos(radians(lat))*cos(radians(prev_lat))*pow(sin(radians(lon-prev_lon)/2),2)))) AS metres
 FROM raw WHERE prev_ts IS NOT NULL AND NOT EXISTS(SELECT 1 FROM json_each(?3) e WHERE prev_ts<json_extract(e.value,'$[1]') AND ts>json_extract(e.value,'$[0]'))
), classified AS (
 SELECT *, CASE WHEN sec<=0 OR sec>120 OR accuracy IS NULL OR prev_acc IS NULL OR accuracy<0 OR prev_acc<0 OR accuracy>50 OR prev_acc>50 OR metres/sec>45 THEN 'unknown'
 WHEN metres>=max(12,0.75*max(accuracy,prev_acc)) AND metres/sec>=0.8 THEN 'moving'
 WHEN speed_kmh>=6 AND metres>=8 AND metres/sec>=0.5 THEN 'moving'
 ELSE 'stopped' END AS kind FROM pairs
), bounds AS (SELECT min(prev_ts) AS first_motion,max(ts) AS last_motion FROM classified WHERE kind='moving'),
 totals AS (SELECT count(*) AS segment_count,coalesce(sum(CASE WHEN kind='moving' THEN metres ELSE 0 END),0) AS metres,
 coalesce(sum(CASE WHEN kind='moving' THEN sec ELSE 0 END),0) AS moving_sec,
 coalesce(sum(CASE WHEN kind='stopped' THEN sec ELSE 0 END),0) AS stopped_sec,
 coalesce(sum(CASE WHEN kind='unknown' THEN sec ELSE 0 END),0) AS unknown_sec
 FROM classified,bounds WHERE prev_ts>=first_motion AND ts<=last_motion)
SELECT (SELECT count(*) FROM raw) AS points,(SELECT max(ts) FROM raw) AS last_point,(SELECT count(*) FROM raw WHERE accuracy BETWEEN 0 AND 50) AS precise_points,(SELECT count(*) FROM classified WHERE kind<>'unknown') AS valid_pairs,bounds.*,totals.* FROM totals,bounds`;
export function validate(input,now=localDate()){
 if(!input || !validDay(input.day)||input.day<'2026-12-29'||input.day>now)throw new Error('Date invalide.');
 if(!['auto','work','personal'].includes(input.mode))throw new Error('Type de journée invalide.');
 const num=(v,limit,int=false)=>{if(v===null)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>limit||(int&&!Number.isInteger(v)))throw new Error('Valeur invalide.');return v;};
 const km=num(input.km,2000),moving_min=num(input.moving_min,1500,true),stopped_min=num(input.stopped_min,1500,true);
 if((moving_min??0)+(stopped_min??0)>1500)throw new Error('Les durées dépassent une journée.');
 if(typeof input.note!=='string'||input.note.trim().length>300)throw new Error('Note trop longue.');
 if(!Array.isArray(input.exclusions)||input.exclusions.length>6)throw new Error('Six exclusions au maximum.');
 const exclusions=input.exclusions.map(e=>{if(!Array.isArray(e)||e.length!==2||!e.every(t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||e[0]>=e[1])throw new Error('Plage horaire invalide.');if(localTime(input.day,e[0])>=localTime(input.day,e[1]))throw new Error('Plage horaire invalide.');return e;}).sort((a,b)=>a[0].localeCompare(b[0]));
 for(let i=1;i<exclusions.length;i++)if(exclusions[i][0]<exclusions[i-1][1])throw new Error('Les exclusions ne doivent pas se chevaucher.');
 if(typeof input.id!=='string'||!/^[0-9a-f-]{36}$/i.test(input.id))throw new Error('Identifiant invalide.');
 return {id:input.id,day:input.day,mode:input.mode,km,moving_min,stopped_min,note:input.note.trim(),exclusions};
}
async function calculate(db,day){
 const adj=await db.prepare('SELECT id,mode,km,moving_min,stopped_min,note,updated_at,excluded_json FROM gps_adjustments WHERE day=? ORDER BY updated_at DESC,rowid DESC LIMIT 1').bind(day).first();
 const exclusions=adj?JSON.parse(adj.excluded_json):[];const ranges=exclusions.map(e=>e.map(t=>localTime(day,t)));
 const a=localTime(day),b=localTime(addDays(day,1));const raw=await db.prepare(CALC_SQL).bind(a,b,'[]').first();
 const filtered=ranges.length?await db.prepare(CALC_SQL).bind(a,b,JSON.stringify(ranges)).first():raw;
 const safe=(r)=>({points:r.points,precise_points:r.precise_points,last_point:r.last_point,first_motion:r.first_motion,last_motion:r.last_motion,km:r.valid_pairs>0?Math.round(r.metres/100)/10:null,moving_min:r.first_motion!==null?Math.round(r.moving_sec/60):null,stopped_min:r.first_motion!==null?Math.round(r.stopped_sec/60):null,unknown_min:r.first_motion!==null?Math.round(r.unknown_sec/60):null});
 return {day,raw:safe(raw),gps:safe(filtered),adjustment:adj?{id:adj.id,mode:adj.mode,km:adj.km,moving_min:adj.moving_min,stopped_min:adj.stopped_min,note:adj.note,updated_at:adj.updated_at,exclusions}:null};
}
const legacy={async fetch(req,env){
 const url=new URL(req.url);if(url.pathname==='/health')return response({ok:true});
 if(url.pathname!=='/summary'&&url.pathname!=='/adjustment')return response({error:'Introuvable.'},404);
 if(req.headers.get('Origin')!==ORIGIN)return response({error:'Origine non autorisée.'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:HEADERS});
 if(!await owner(req,env))return response({error:'Module non activé pour ce compte.'},403);
 try{
  if(req.method==='GET'&&url.pathname==='/summary'){
    const start=url.searchParams.get('start'),end=url.searchParams.get('end');
    if(!validDay(start)||!validDay(end)||start<'2026-12-29'||end>localDate()||end<start||Date.parse(end)-Date.parse(start)>6*86400000)return response({error:'Période invalide (sept jours maximum).'},400);
    const days=[];for(let day=start;day<=end;day=addDays(day,1))days.push(await calculate(env.DB,day));return response({days,provisional:true});
  }
  if(req.method==='POST'&&url.pathname==='/adjustment'){
    let a;try{const body=await req.text();if(body.length>8000)throw new Error('Requête trop longue.');a=validate(JSON.parse(body));}catch(e){return response({error:e instanceof Error?e.message:'Ajustement invalide.'},400);}
    await env.DB.prepare('INSERT OR IGNORE INTO gps_adjustments(id,day,mode,km,moving_min,stopped_min,note,updated_at,excluded_json) VALUES(?,?,?,?,?,?,?,?,?)').bind(a.id,a.day,a.mode,a.km,a.moving_min,a.stopped_min,a.note,Date.now(),JSON.stringify(a.exclusions)).run();
    const saved=await env.DB.prepare('SELECT day,mode,km,moving_min,stopped_min,note,excluded_json FROM gps_adjustments WHERE id=?').bind(a.id).first();
    if(!saved||saved.day!==a.day||saved.mode!==a.mode||saved.km!==a.km||saved.moving_min!==a.moving_min||saved.stopped_min!==a.stopped_min||saved.note!==a.note||saved.excluded_json!==JSON.stringify(a.exclusions))return response({error:'Conflit, réessayez.'},409);
    return response({saved:true,day:await calculate(env.DB,a.day)});
  }
  return response({error:'Méthode invalide.'},405);
 }catch{return response({error:'Le service GPS est temporairement indisponible.'},503);}
}};

export default {fetch:extend(legacy.fetch,{owner,response,headers:HEADERS,localDate,validDay,localTime,addDays,validate})};
