// Workday calculations. Home coordinates are private D1 configuration, never returned.
export const mergeRanges=(items)=>{const out=[];for(const r of items.filter(x=>x[1]>x[0]).sort((a,b)=>a[0]-b[0])){const last=out.at(-1);if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else out.push([...r]);}return out;};
export const intersect=(a,b)=>mergeRanges(a.flatMap(x=>b.map(y=>[Math.max(x[0],y[0]),Math.min(x[1],y[1])])));
export const subtract=(a,b)=>{let ranges=mergeRanges(a);for(const [s,e] of mergeRanges(b))ranges=ranges.flatMap(([x,y])=>e<=x||s>=y?[[x,y]]:[[x,Math.min(y,s)],[Math.max(x,e),y]].filter(r=>r[1]>r[0]));return ranges;};
const totalSec=(ranges)=>ranges.reduce((sum,[s,e])=>sum+(e-s)/1000,0);
export const HOME_SQL=`WITH dist AS (SELECT ts,accuracy,12742000*asin(min(1,sqrt(pow(sin(radians(lat-?1)/2),2)+cos(radians(lat))*cos(radians(?1))*pow(sin(radians(lon-?2)/2),2)))) AS m FROM positions WHERE ts>=?3 AND ts<?4 AND accuracy BETWEEN 0 AND 50), states AS (SELECT ts,CASE WHEN m+accuracy<=120 THEN 1 WHEN m-accuracy>=160 THEN 0 ELSE NULL END AS inside FROM dist), known AS (SELECT ts,inside,LEAD(ts) OVER(ORDER BY ts) AS next_ts,LEAD(inside) OVER(ORDER BY ts) AS next_inside FROM states WHERE inside IS NOT NULL), stable AS (SELECT ts,inside FROM known WHERE next_inside=inside AND next_ts-ts<=180000), transitions AS (SELECT ts,inside,LAG(inside) OVER(ORDER BY ts) AS prev_inside FROM stable) SELECT ts,inside,prev_inside FROM transitions WHERE prev_inside IS NULL OR prev_inside<>inside ORDER BY ts`;
// Intervals may span midnight. Start/finish must be real confirmed zone transitions.
// A second GPS sample within three minutes is required for either state.
export function homeShift(events,dayStart,dayEnd,now,lastPoint){
 const first=events.find(x=>x.inside===0&&x.prev_inside===1&&x.ts>=dayStart&&x.ts<dayEnd);
 if(!first)return {start:null,end:null,until:null,source:'unconfirmed'};
 const sameDay=events.filter(x=>x.ts>first.ts&&x.ts<dayEnd),last=sameDay.at(-1);
 let arrival=last?.inside===1?last:events.find(x=>x.inside===1&&x.prev_inside===0&&x.ts>=dayEnd&&x.ts>first.ts);
 if(arrival&&arrival.ts-first.ts>86400000)arrival=null;
 if(arrival)return {start:first.ts,end:arrival.ts,until:arrival.ts,source:'home'};
 const until=Math.max(first.ts,Math.min(lastPoint??first.ts,now,dayEnd));
 return {start:first.ts,end:null,until,source:now<dayEnd?'ongoing':'unconfirmed_return'};
}
const METRICS_SQL=`WITH raw AS (SELECT ts,lat,lon,accuracy,speed_kmh,LAG(ts) OVER w AS pt,LAG(lat) OVER w AS plat,LAG(lon) OVER w AS plon,LAG(accuracy) OVER w AS pa FROM positions WHERE ts>=?1 AND ts<?2 WINDOW w AS(ORDER BY ts)), pairs AS (SELECT *, (ts-pt)/1000.0 AS sec,12742000*asin(min(1,sqrt(pow(sin(radians(lat-plat)/2),2)+cos(radians(lat))*cos(radians(plat))*pow(sin(radians(lon-plon)/2),2)))) AS m FROM raw WHERE pt IS NOT NULL), classified AS (SELECT *,CASE WHEN sec<=0 OR sec>120 OR accuracy IS NULL OR pa IS NULL OR accuracy<0 OR pa<0 OR accuracy>50 OR pa>50 OR m/sec>45 THEN 'unknown' WHEN m>=max(12,0.75*max(accuracy,pa)) AND m/sec>=0.8 THEN 'moving' WHEN speed_kmh>=6 AND m>=8 AND m/sec>=0.5 THEN 'moving' ELSE 'stopped' END AS kind FROM pairs), windows AS (SELECT json_extract(value,'$[0]') AS k,json_extract(value,'$[1]') AS st,json_extract(value,'$[2]') AS en FROM json_each(?3)), overlap AS (SELECT k,kind,m,sec,(min(ts,en)-max(pt,st))/1000.0 AS overlap_sec FROM classified JOIN windows ON ts>st AND pt<en) SELECT k,count(CASE WHEN kind<>'unknown' THEN 1 END) AS good,coalesce(sum(CASE WHEN kind='moving' THEN m*overlap_sec/sec ELSE 0 END),0) AS metres,coalesce(sum(CASE WHEN kind='moving' THEN overlap_sec ELSE 0 END),0) AS moving,coalesce(sum(CASE WHEN kind='stopped' THEN overlap_sec ELSE 0 END),0) AS stopped FROM overlap GROUP BY k`;
export {METRICS_SQL};
const clockPattern=/^([01]\d|2[0-3]):[0-5]\d$/;
const timeValid=s=>typeof s==='string'&&clockPattern.test(s);
function toInterval(day,start,end,H){if(!timeValid(start)||!timeValid(end)||start===end)return null;try{const a=H.localTime(day,start),b=H.localTime(end<start?H.addDays(day,1):day,end);return b>a&&b-a<=25*3600000?[a,b]:null;}catch{return null;}}
export function breakdownRanges({dayStart,dayEnd,shift,tours,exclusions,now}){
 const calendar=[[dayStart,Math.max(dayStart,Math.min(now,dayEnd))]];
 const work=shift.start!==null&&shift.until!==null?subtract([[shift.start,shift.until]],exclusions):[];
 const intervals=tours.filter(t=>t.interval).map(t=>t.interval);
 const adapted=intersect(work,intervals);
 const regular=tours.some(t=>!t.interval)?[]:subtract(work,intervals);
 const overlapping=intervals.reduce((x,r)=>x+r[1]-r[0],0)>mergeRanges(intervals).reduce((x,r)=>x+r[1]-r[0],0);
 const perTour=tours.map(t=>({id:t.id,ranges:t.interval?subtract(intersect([t.interval],[[dayStart,now]]),exclusions):[]}));
 return {calendar,work,adapted,regular,perTour,overlapping,incomplete:tours.some(t=>!t.interval)};
}
function rowToStats(row,ranges){if(!ranges.length)return {km:null,span_min:null,moving_min:null,stopped_min:null,unknown_min:null};const span=totalSec(ranges),covered=(row?.moving??0)+(row?.stopped??0);return {km:row?.good>0?Math.round(row.metres/100)/10:null,span_min:Math.round(span/60),moving_min:row?.good>0?Math.round(row.moving/60):null,stopped_min:row?.good>0?Math.round(row.stopped/60):null,unknown_min:Math.max(0,Math.round((span-covered)/60))};}
async function oneDay(db,home,request,H,now){
 const day=request.day,dayStart=H.localTime(day),dayEnd=H.localTime(H.addDays(day,1));
 const adj=await db.prepare('SELECT id,mode,km,moving_min,stopped_min,note,updated_at,excluded_json,work_start,work_end FROM gps_adjustments WHERE day=? ORDER BY updated_at DESC,rowid DESC LIMIT 1').bind(day).first();
 const exclusions=(adj?JSON.parse(adj.excluded_json):[]).map(e=>toInterval(day,e[0],e[1],H)).filter(Boolean);
 const raw=await db.prepare('SELECT count(*) AS points,count(CASE WHEN accuracy BETWEEN 0 AND 50 THEN 1 END) AS precise_points,max(ts) AS last_point FROM positions WHERE ts>=? AND ts<?').bind(dayStart,Math.min(dayEnd,now)).first();
 let shift={start:null,end:null,until:null,source:'unconfirmed'};
 if(adj?.work_start&&adj?.work_end){const r=toInterval(day,adj.work_start,adj.work_end,H);if(r)shift={start:r[0],end:r[1]<=now?r[1]:null,until:Math.min(now,r[1]),source:'manual'};}
 else if(home){const r=await db.prepare(HOME_SQL).bind(home.lat,home.lon,dayStart-86400000,Math.min(dayEnd+86400000,now)).all();shift=homeShift(r.results,dayStart,dayEnd,now,raw.last_point);}
 const tours=request.tours.map(t=>({...t,interval:toInterval(t.day,t.start,t.end,H)})).filter(t=>t.day===day||(t.interval&&shift.start!==null&&t.interval[0]<shift.until&&t.interval[1]>shift.start));
 const ranges=breakdownRanges({dayStart,dayEnd,shift,tours,exclusions,now});
 const buckets=[['calendar',ranges.calendar],['work',ranges.work],['adapted',ranges.adapted],['regular',ranges.regular],...ranges.perTour.map((t,i)=>['tour'+i,t.ranges])];
 const windows=buckets.flatMap(([key,rr])=>rr.map(([s,e])=>[key,s,e]));
 let results=[];if(windows.length){const dates=windows.flatMap(r=>[r[1],r[2]]);const res=await db.prepare(METRICS_SQL).bind(Math.min(...dates)-120000,Math.max(...dates)+120000,JSON.stringify(windows)).all();results=res.results;}
 const output={};for(const [key,rr] of buckets)output[key]=rowToStats(results.find(x=>x.k===key),rr);
 const adjustment=adj?{id:adj.id,mode:adj.mode,km:adj.km,moving_min:adj.moving_min,stopped_min:adj.stopped_min,note:adj.note,updated_at:adj.updated_at,exclusions:JSON.parse(adj.excluded_json),work_start:adj.work_start,work_end:adj.work_end}:null;
 return {day,raw,shift,calendar:output.calendar,work:output.work,adapted:output.adapted,regular:output.regular,overlap:ranges.overlapping,incomplete:ranges.incomplete,tours:tours.map((t,i)=>({id:t.id,start:t.interval?.[0]??null,end:t.interval?.[1]??null,metrics:output['tour'+i]})),adjustment};
}
export function validatePeriod(body,H){if(!body||!Array.isArray(body.days)||body.days.length<1||body.days.length>7)throw Error('Sept jours maximum par requête.');const now=H.localDate();const seen=new Set();return body.days.map(r=>{if(!H.validDay(r.day)||r.day<'2026-12-29'||r.day>now||seen.has(r.day)||!Array.isArray(r.tours)||r.tours.length>40)throw Error('Journée invalide.');seen.add(r.day);const ids=new Set();return {day:r.day,tours:r.tours.map(t=>{if(typeof t.id!=='string'||!t.id||t.id.length>150||ids.has(t.id)||!H.validDay(t.day)||t.day<H.addDays(r.day,-1)||t.day>H.addDays(r.day,1))throw Error('Tournée invalide.');ids.add(t.id);return {id:t.id,day:t.day,start:timeValid(t.start)?t.start:null,end:timeValid(t.end)?t.end:null};})};});}
export function extend(original,H){return async function(req,env){const path=new URL(req.url).pathname;if(!['/v2/period','/v2/adjustment'].includes(path))return original(req,env);if(req.headers.get('Origin')!=='https://allaouaboucheneb04-lgtm.github.io')return H.response({error:'Origine non autorisée.'},403);if(req.method==='OPTIONS')return new Response(null,{status:204,headers:H.headers});if(req.method!=='POST')return H.response({error:'Méthode invalide.'},405);if(!await H.owner(req,env))return H.response({error:'Module non activé pour ce compte.'},403);let body;try{const raw=await req.text();if(raw.length>48000)throw Error('Requête trop longue.');body=JSON.parse(raw);}catch{return H.response({error:'Requête invalide.'},400);}
 try{if(path==='/v2/period'){let days;try{days=validatePeriod(body,H);}catch(e){return H.response({error:e.message},400);}const home=await env.DB.prepare('SELECT lat,lon FROM gps_home_config WHERE id=1').first();const out=[];for(const day of days)out.push(await oneDay(env.DB,home,day,H,Date.now()));return H.response({days:out,provisional:true});}
 let a;try{a=H.validate(body);if((body.work_start!==null||body.work_end!==null)&&!toInterval(a.day,body.work_start,body.work_end,H))throw Error('Début et fin du travail invalides.');if(body.work_start!==null&&H.localTime(a.day,body.work_start)>Date.now())throw Error('Début de travail dans le futur.');}catch(e){return H.response({error:e.message},400);}await env.DB.prepare('INSERT OR IGNORE INTO gps_adjustments(id,day,mode,km,moving_min,stopped_min,note,updated_at,excluded_json,work_start,work_end) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(a.id,a.day,a.mode,a.km,a.moving_min,a.stopped_min,a.note,Date.now(),JSON.stringify(a.exclusions),body.work_start,body.work_end).run();const saved=await env.DB.prepare('SELECT day,mode,km,moving_min,stopped_min,note,excluded_json,work_start,work_end FROM gps_adjustments WHERE id=?').bind(a.id).first();if(!saved||saved.day!==a.day||saved.mode!==a.mode||saved.km!==a.km||saved.moving_min!==a.moving_min||saved.stopped_min!==a.stopped_min||saved.note!==a.note||saved.excluded_json!==JSON.stringify(a.exclusions)||saved.work_start!==body.work_start||saved.work_end!==body.work_end)return H.response({error:'Conflit, réessayez.'},409);return H.response({saved:true});
 }catch{return H.response({error:'Le service GPS est temporairement indisponible.'},503);}};}
