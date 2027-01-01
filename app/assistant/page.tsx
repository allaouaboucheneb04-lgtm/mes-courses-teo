"use client";
import { useEffect, useRef, useState } from 'react';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import AssistantChargingReader from '@/components/assistant-charging-reader';
import AssistantPayrollReader from '@/components/assistant-payroll-reader';
import { firebaseConfig } from '../firebase';
import { validViewerUid, type AssistantFinanceReport } from '@/lib/assistant-finance';

const name = 'finance-viewer';
const viewerApp = () => getApps().some(app => app.name === name) ? getApp(name) : initializeApp(firebaseConfig, name);
const currency = (amount:number) => new Intl.NumberFormat('fr-CA',{style:'currency',currency:'CAD'}).format(amount);

export default function AssistantPage() {
  const [viewer,setViewer]=useState<User|null>(null);
  const [driver,setDriver]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [readerEmail,setReaderEmail]=useState('');
  const [readerPassword,setReaderPassword]=useState('');
  const [report,setReport]=useState<AssistantFinanceReport|null>(null);
  const readGeneration=useRef(0);
  useEffect(()=>{
    setDriver(new URLSearchParams(window.location.search).get('driver') || '');
    const auth=getAuth(viewerApp());
    return onAuthStateChanged(auth,user=>{readGeneration.current++;setViewer(user);setReport(null);});
  },[]);
  useEffect(()=>{
    const clear=()=>{ if(document.visibilityState!=="visible"){readGeneration.current++;setReport(null);} };
    document.addEventListener("visibilitychange",clear);
    return ()=>document.removeEventListener("visibilitychange",clear);
  },[]);
  async function createReader(){
    setBusy(true);setMessage('');
    try { const result=await signInAnonymously(getAuth(viewerApp()));setViewer(result.user); }
    catch {setMessage('La connexion anonyme n’est pas disponible. Utilisez un compte lecteur distinct créé par le propriétaire, sans modifier la configuration Firebase.');}
    finally {setBusy(false);}
  }
  async function signInReader(event: React.FormEvent) {
    event.preventDefault();setBusy(true);setMessage('');
    try {const result=await signInWithEmailAndPassword(getAuth(viewerApp()),readerEmail,readerPassword);setViewer(result.user);setReaderPassword('');}
    catch {setMessage('Connexion au compte lecteur impossible. Vérifiez vos informations.');setReaderPassword('');}
    finally {setBusy(false);}
  }
  async function load(){
    if(!viewer || !validViewerUid(driver) || driver===viewer.uid)return;
    const generation=++readGeneration.current;
    setBusy(true);setReport(null);setMessage('');
    try {
      // Server-only read: never display potentially stale or revoked cached figures.
      const snapshot=await getDocFromServer(doc(getFirestore(viewerApp()),'drivers',driver,'assistantFinance','report'));
      if(!snapshot.exists())throw new Error('missing report');
      const data=snapshot.data();
      if(data.viewerUid!==viewer.uid || data.version!==1 || !Array.isArray(data.weeks))throw new Error('invalid report');
      if (generation===readGeneration.current) setReport({version:data.version,through:data.through,weeks:data.weeks});
    } catch {if(generation===readGeneration.current)setMessage('Accès refusé ou rapport non actualisé. Demandez au propriétaire de vérifier le code, les réglages et la synchronisation. Aucun rapport en cache n’est affiché.');}
    finally {setBusy(false);}
  }
  return <main style={{maxWidth:960,margin:'0 auto',padding:24,color:'#163b3c',background:'#fff',minHeight:'100vh'}}>
    <h1>Rapport financier 2027</h1><p>Lecteur dédié · Lecture seule · Totaux hebdomadaires</p>
    {!viewer ? <>
      <button disabled={busy} onClick={createReader}>Créer mon lecteur privé (si autorisé)</button>
      <form onSubmit={signInReader}><p>Ou connecter un compte lecteur distinct (jamais le compte principal du chauffeur).</p>
        <label>Courriel du lecteur<input type="email" value={readerEmail} onChange={e=>setReaderEmail(e.target.value)} autoComplete="username" required /></label>
        <label>Mot de passe du lecteur<input type="password" value={readerPassword} onChange={e=>setReaderPassword(e.target.value)} autoComplete="current-password" required /></label>
        <button disabled={busy} type="submit">Connecter le lecteur</button>
      </form>
    </> : <>
      <p>Code du lecteur à transmettre au propriétaire dans les paramètres :</p>
      <p><code style={{wordBreak:'break-all'}}>{viewer.uid}</code></p>
      <label>Identifiant du compte propriétaire<input style={{display:'block',width:'100%',maxWidth:480}} value={driver} onChange={e=>{readGeneration.current++;setDriver(e.target.value);setReport(null);}} spellCheck={false} autoComplete="off" /></label>
      {driver === viewer.uid && <p role="alert">Le lecteur doit être un compte différent de celui du propriétaire.</p>}
      <button disabled={busy || !validViewerUid(driver) || driver===viewer.uid} onClick={load}>Lire / actualiser le rapport</button>
      <button type="button" disabled={busy} onClick={()=>void signOut(getAuth(viewerApp()))}>Déconnecter le lecteur</button>
    </>}
    {viewer && validViewerUid(driver) && driver!==viewer.uid && <AssistantPayrollReader key={viewer.uid+driver} db={getFirestore(viewerApp())} driver={driver} viewer={viewer.uid}/>}
    {viewer && validViewerUid(driver) && driver!==viewer.uid && <AssistantChargingReader key={viewer.uid+driver+"charging"} db={getFirestore(viewerApp())} driver={driver} viewer={viewer.uid}/>}
    {message && <p role="status">{message}</p>}
    {report && <section><h2>Rapport au {report.through}</h2><p>Montants inscrits dans Mes Courses Téo à partir du 4 janvier 2027, selon ses paramètres actuels (première semaine partielle). Les semaines sans course enregistrée ne prouvent pas une absence de revenus. Net d'exploitation avant financement et assurance enregistrés.</p>
      {report.weeks.length===0?<p>Aucune semaine couverte pour le moment.</p>:<div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse',width:'100%'}}><thead><tr>{['Début','Fin','Jours','Courses','Brut','Frais service','Perceptions','Aéroport','Compagnie','Autres dépenses (incl. recharge)','Dont recharge','Financement/location','Assurance','Net exploitation','Net après dépenses'].map(x=><th key={x} style={{padding:8,textAlign:'left',borderBottom:'1px solid #ccc'}}>{x}</th>)}</tr></thead><tbody>{report.weeks.map(w=><tr key={w.start}>{[w.start,w.end,w.daysWorked,w.courseCount,currency(w.gross),currency(w.serviceFees),currency(w.perceptions),currency(w.airportLevies),currency(w.companyFee),currency(w.otherExpenses),typeof w.chargingExpenses==='number'?currency(w.chargingExpenses):'—',currency(w.vehicleFinancing),currency(w.vehicleInsurance),currency(w.operatingNet),currency(w.netAfterAllRecordedExpenses)].map((x,i)=><td key={i} style={{padding:8,borderBottom:'1px solid #ddd',whiteSpace:'nowrap'}}>{x}</td>)}</tr>)}</tbody></table></div>}
    </section>}
  </main>;
}
