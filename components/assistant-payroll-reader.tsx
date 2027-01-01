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
 </section>;
}
