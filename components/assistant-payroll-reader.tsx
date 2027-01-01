"use client";
import {useEffect,useState,useRef} from "react";
import {doc,getDocFromServer,runTransaction,serverTimestamp,type Firestore} from "firebase/firestore";
import {parsePayrollText,readPayrollPdf,auditPayrollTotal,type PayStatement} from "@/lib/payroll-document";
import {comparePayrollReport,type PayrollReport} from "@/lib/assistant-payroll";
const money=(n:number)=>new Intl.NumberFormat('fr-CA',{style:'currency',currency:'CAD'}).format(n);
const billPattern=/^BILL\d{1,20}$/;
export default function AssistantPayrollReader({db,driver,viewer}:{db:Firestore;driver:string;viewer:string}) {
 const [bill,setBill]=useState('');const [file,setFile]=useState<File|null>(null);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 const [importedBills,setImportedBills]=useState<{from:string;through:string;ids:string[]}|null>(null);
 const [analysis,setAnalysis]=useState<{statement:PayStatement;report:PayrollReport}|null>(null);const generation=useRef(0);
 const clear=()=>{generation.current++;setAnalysis(null);setFile(null);setBill('');setMessage('');setImportedBills(null);};
 useEffect(()=>{const onVisibility=()=>{if(document.visibilityState!=='visible')clear();};document.addEventListener('visibilitychange',onVisibility);return ()=>{generation.current++;document.removeEventListener('visibilitychange',onVisibility);};},[]);
 const reportRef=()=>doc(db,'drivers',driver,'assistantPayroll','report');
 async function checkAccess() {
  const g=++generation.current;setBusy(true);setMessage('');setAnalysis(null);setImportedBills(null);
  try {const snapshot=await getDocFromServer(reportRef());const data=snapshot.data();if(!data||data.viewerUid!==viewer||data.version!==1||!Array.isArray(data.bills)||!data.bills.every((id:unknown)=>typeof id==='string'&&billPattern.test(id)))throw new Error('invalid');if(g===generation.current){setMessage(data.complete?`Accès paie confirmé · courses du ${data.from} au ${data.through}.`:'Accès paie confirmé, mais couverture incomplète.');setImportedBills({from:data.from,through:data.through,ids:[...new Set<string>(data.bills)].sort()});}}
  catch {if(g===generation.current)setMessage('Accès paie non activé ou rapport non actualisé.');}finally{setBusy(false);}
 }
 async function analyze() {
  if(!file||!billPattern.test(bill)||busy)return;
  const g=++generation.current;setBusy(true);setAnalysis(null);setMessage('');
  try {
   if(file.size>20*1024*1024)throw new Error('PDF trop volumineux.');
   const snapshot=await getDocFromServer(reportRef());const data=snapshot.data();
   if(!data||data.viewerUid!==viewer||data.version!==1)throw new Error('Accès à la vérification non activé ou rapport obsolète.');
   const text=await readPayrollPdf(file);if(text.length>120000)throw new Error('Fiche trop longue.');
   const statement=parsePayrollText(text,`${bill}.pdf`);
   if(statement.id!==bill)throw new Error('Le numéro BILL du PDF ne correspond pas au courriel.');
   if(!comparePayrollReport(data as PayrollReport,statement) && !(data.complete===true && statement.periodEnd && statement.periodEnd<data.from))throw new Error('Les dates de cette fiche ne sont pas couvertes par le rapport.');
   if(g===generation.current)setAnalysis({statement,report:data as PayrollReport});
  }catch(err){if(g===generation.current)setMessage(err instanceof Error?err.message:'Lecture impossible.');}finally{setBusy(false);}
 }
 async function submit(){
  if(!analysis||busy)return;const g=generation.current;setBusy(true);setMessage('');
  try {
   const statement=analysis.statement;
   const result=await runTransaction(db,async tx=>{
    const latest=await tx.get(reportRef());const data=latest.data();
    if(!data||data.viewerUid!==viewer||data.version!==1||(!comparePayrollReport(data as PayrollReport,statement)&&!(data.complete===true&&statement.periodEnd&&statement.periodEnd<data.from)))throw new Error('Rapport non disponible ou dates hors périmètre.');
    const ref=doc(db,'drivers',driver,'assistantPayrollInbox',statement.id);const exists=await tx.get(ref);
    if(exists.exists())return {status:exists.data().status,report:data as PayrollReport};
    if((data.bills as string[]).includes(statement.id))return {status:'duplicate',report:data as PayrollReport};
    if(g!==generation.current)throw new Error('Analyse interrompue.');
    tx.set(ref,{viewerUid:viewer,status:'pending',rawText:statement.rawText,createdAt:serverTimestamp()});
    return {status:'pending',report:data as PayrollReport};
   });
   if(g===generation.current){setAnalysis({statement,report:result.report});setMessage(result.status==='pending'?'Fiche déposée en ligne. Import définitif à la prochaine synchronisation du compte chauffeur.':result.status==='imported'?'Fiche déjà importée.':result.status==='duplicate'?'Fiche déjà présente : aucun doublon créé.':'Fiche déjà déposée; traitement à vérifier.');}
  }catch(err){if(g===generation.current)setMessage(err instanceof Error?err.message:'Dépôt impossible.');}finally{setBusy(false);}
 }
 const result=analysis&&comparePayrollReport(analysis.report,analysis.statement);
 const audit=analysis&&auditPayrollTotal(analysis.statement.rawText);
 return <section style={{marginTop:30,border:'1px solid #b9d7d5',borderRadius:12,padding:16}}><h2>Vérification des paies Téo</h2><p>Permission distincte du rapport financier. Comparaison et dépôt de fiches, aucune écriture directe dans les courses.</p>
 <button type="button" disabled={busy} onClick={checkAccess}>Tester l’accès aux paies</button>
 <label>Référence BILL du courriel<input value={bill} disabled={busy} onChange={e=>{setBill(e.target.value.trim().toUpperCase());setAnalysis(null);setMessage('');}} placeholder="BILL…" /></label>
 <label>Fiche PDF Téo<input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setAnalysis(null);setMessage('');}} /></label>
 <button type="button" onClick={analyze} disabled={busy||!file||!billPattern.test(bill)}>Analyser et vérifier la fiche</button>
 <button type="button" disabled={busy||!billPattern.test(bill)} onClick={async()=>{const g=++generation.current;setBusy(true);setMessage('');try{const snap=await getDocFromServer(doc(db,'drivers',driver,'assistantPayrollInbox',bill));if(g===generation.current)setMessage(!snap.exists()?'Aucun dépôt assistant pour cette référence.':snap.data().status==='imported'?'Fiche importée dans Vérifier Paie.':snap.data().status==='duplicate'?'Fiche déjà présente dans Vérifier Paie : aucun doublon créé.':snap.data().status==='pending'?'Fiche en attente de synchronisation du chauffeur.':'Fiche non importée : vérification requise.');}catch{if(g===generation.current)setMessage('Statut du dépôt inaccessible.');}finally{setBusy(false);}}}>Vérifier le statut du dépôt</button>
 {message&&<p role="status">{message}</p>}
 {importedBills&&<details open><summary>Fiches BILL déjà enregistrées : {importedBills.ids.length}</summary><p>Périmètre du rapport : {importedBills.from} au {importedBills.through}. Les références ne prouvent pas la réception bancaire.</p><ul aria-label="Références des fiches enregistrées">{importedBills.ids.map(id=><li key={id}>{id}</li>)}</ul></details>}
 {analysis&&audit&&<div><h3>{analysis.statement.id}</h3><p>Période {analysis.statement.periodStart} au {analysis.statement.periodEnd}. Total imprimé : {audit.declared===null?'non lisible':money(audit.declared/100)}. Paiements indiqués : {money(analysis.statement.paidAmount)} (non confirmés en banque).</p>
 <p>Contrôle arithmétique : {audit.status==='ok'?'conforme':audit.status==='difference'?'écart détecté':'incomplet'}.</p>
 {result?<><p>Lignes conformes {result.rows.filter(x=>x.status==='ok').length}/{result.rows.length}; écarts {result.rows.filter(x=>x.status==='different').length}; absentes de l’app {result.rows.filter(x=>x.status==='missing-app').length}; non retrouvées sur cette fiche {result.missingPay.length} (peuvent être payées ultérieurement).</p>
 <ul>{result.rows.filter(x=>x.status!=='ok').map((x,i)=><li key={i}>{x.row.date} · {x.row.key} · fiche {money(x.row.amount+x.row.tip)} · {x.course?'app '+money(x.course.amount+x.course.tip):'absente de l’app'}</li>)}{result.missingPay.map((c,i)=><li key={'m'+i}>{c.date} · {c.hob||c.teoId||c.couponNumber||'course carte'} · {money(c.amount+c.tip)} non retrouvée sur cette fiche</li>)}</ul></>:<p>Fiche antérieure au rapport de 90 jours. Comparaison des courses non disponible côté lecteur; la fiche sera vérifiée dans « Vérifier Paie » lors de l’import par le compte chauffeur, avec contrôle anti-doublon.</p>}
 <p>Le téléchargement d’un avis ne confirme pas un dépôt bancaire. Les écarts ne modifient pas les montants de tes courses.</p><button type="button" disabled={busy} onClick={submit}>Déposer la fiche pour import</button></div>}
 <BatchPayrollReader db={db} driver={driver} viewer={viewer}/>
 </section>;
}

function BatchPayrollReader({db,driver,viewer}:{db:Firestore;driver:string;viewer:string}) {
 const [files,setFiles]=useState<File[]>([]);const [statements,setStatements]=useState<PayStatement[]>([]);const [errors,setErrors]=useState<string[]>([]);const [statuses,setStatuses]=useState<Record<string,string>>({});const [busy,setBusy]=useState(false);const generation=useRef(0);
 useEffect(()=>{const clear=()=>{if(document.visibilityState!=='visible'){generation.current++;setFiles([]);setStatements([]);setErrors([]);setStatuses({});}};document.addEventListener('visibilitychange',clear);return()=>{generation.current++;document.removeEventListener('visibilitychange',clear);};},[]);
 const ref=()=>doc(db,'drivers',driver,'assistantPayroll','report');
 const permitted=(data:PayrollReport,statement:PayStatement)=>!!comparePayrollReport(data,statement)||(data.complete===true&&!!statement.periodEnd&&statement.periodEnd<data.from);
 async function analyzeBatch(){
  if(busy||!files.length)return;const g=++generation.current;setBusy(true);setStatements([]);setErrors([]);setStatuses({});
  const accepted:PayStatement[]=[], rejected:string[]=[];const seen=new Set<string>();
  try {
   const snapshot=await getDocFromServer(ref());const data=snapshot.data();if(!data||data.viewerUid!==viewer||data.version!==1)throw new Error('Accès paie non activé ou rapport obsolète.');
   if(files.length>20||files.reduce((n,f)=>n+f.size,0)>50*1024*1024)throw new Error('Limite : 20 PDF et 50 Mo par lot.');
   for(const file of files){
    if(g!==generation.current)return;
    try {
     if(file.size>20*1024*1024)throw new Error('PDF trop volumineux.');
     const text=await readPayrollPdf(file);if(text.length>120000)throw new Error('Fiche trop longue.');
     const statement=parsePayrollText(text,file.name);
     if(!billPattern.test(statement.id)||file.name.match(/BILL\d+/i)?.[0].toUpperCase()!==statement.id)throw new Error('Référence BILL du nom de fichier incompatible.');
     if(!permitted(data as PayrollReport,statement))throw new Error('Date non couverte.');
     if(seen.has(statement.id))throw new Error('Doublon dans le lot.');
     seen.add(statement.id);accepted.push(statement);
    }catch(err){rejected.push(file.name+' : '+(err instanceof Error?err.message:'Lecture impossible.'));}
   }
   if(g===generation.current){setStatements(accepted);setErrors(rejected);}
  }catch(err){if(g===generation.current)setErrors([err instanceof Error?err.message:'Accès impossible.']);}
  finally{setBusy(false);}
 }
 async function submitBatch(){
  if(busy||!statements.length)return;const g=generation.current;setBusy(true);
  try{
   for(const statement of statements){
    if(g!==generation.current)return;
    try{
     const status=await runTransaction(db,async tx=>{
      const latest=await tx.get(ref());const data=latest.data();
      if(!data||data.viewerUid!==viewer||data.version!==1||!permitted(data as PayrollReport,statement))throw new Error('Rapport non disponible.');
      const billRef=doc(db,'drivers',driver,'assistantPayrollInbox',statement.id);const existing=await tx.get(billRef);
      if(existing.exists())return String(existing.data().status);
      if((data.bills as string[]).includes(statement.id))return 'duplicate';
      if(g!==generation.current)throw new Error('Dépôt interrompu.');
      tx.set(billRef,{viewerUid:viewer,status:'pending',rawText:statement.rawText,createdAt:serverTimestamp()});return 'pending';
     });
     const label=status==='pending'?'Déposée · import à la prochaine synchronisation':status==='imported'?'Déjà importée':status==='duplicate'?'Déjà présente · aucun doublon':('À vérifier : '+status);
     if(g===generation.current)setStatuses(prev=>({...prev,[statement.id]:label}));
    }catch(err){if(g===generation.current)setStatuses(prev=>({...prev,[statement.id]:'Dépôt non confirmé : '+(err instanceof Error?err.message:'erreur')}));}
   }
  }finally{setBusy(false);}
 }
 return <details style={{marginTop:20,borderTop:'1px solid #b9d7d5',paddingTop:12}}><summary><b>Importer plusieurs fiches PDF</b></summary>
 <p>Un fichier PDF par numéro BILL. Après analyse, comparez les références et montants avant de déposer les fiches. Les fiches anciennes sont comparées aux courses dans le compte chauffeur lors de la synchronisation; aucun détail historique supplémentaire n’est exposé au lecteur.</p>
 <label>Fiches PDF du lot<input type="file" multiple accept="application/pdf,.pdf" disabled={busy} onChange={e=>{setFiles(Array.from(e.target.files||[]));setStatements([]);setErrors([]);setStatuses({});}}/></label>
 <button type="button" disabled={busy||!files.length} onClick={analyzeBatch}>Analyser les fiches du lot ({files.length})</button>
 {errors.length>0&&<ul aria-label="Erreurs du lot">{errors.map((err,i)=><li key={i}>{err}</li>)}</ul>}
 {statements.length>0&&<><h3>Fiches reconnues : {statements.length}</h3><ul aria-label="Fiches reconnues du lot">{statements.map(st=>{const audit=auditPayrollTotal(st.rawText);return <li key={st.id}>{st.id} · {audit.declared===null?'total non lisible':money(audit.declared/100)} · {st.periodStart} au {st.periodEnd} · calcul {audit.status==='ok'?'conforme':audit.status==='difference'?'écart détecté':'incomplet'} · {statuses[st.id]||'à déposer'}</li>;})}</ul>
 <button type="button" disabled={busy} onClick={submitBatch}>Déposer les {statements.length} fiches reconnues</button></>}
 </details>;
}
