"use client";
import { useState } from "react";
import { doc, getDocFromServer, runTransaction, serverTimestamp, type Firestore } from "firebase/firestore";
import { chargingReceipt, validChargingId } from "@/lib/assistant-charging";
const messages:Record<string,string>={pending:"Reçu déposé, en attente de synchronisation du chauffeur.",imported:"Recharge importée dans Dépenses.",duplicate:"Recharge déjà enregistrée : aucun doublon.",review:"Dépense manuelle similaire : import suspendu pour éviter un doublon.",invalid:"Reçu rejeté : vérifier ses données."};
const cents=(s:string)=>/^\d+(?:[.,]\d{1,2})?$/.test(s.trim())?Math.round(Number(s.trim().replace(",","."))*100):NaN;
export default function AssistantChargingReader({db,driver,viewer}:{db:Firestore;driver:string;viewer:string}){
  const [id,setId]=useState(""),[date,setDate]=useState(""),[endDate,setEndDate]=useState(""),[amount,setAmount]=useState(""),[energy,setEnergy]=useState("");
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const receiptId=id.trim().toUpperCase();
  const receipt=chargingReceipt(receiptId,{date,endDate,amountCents:cents(amount),energyHundredths:cents(energy)});
  const ref=(key:string)=>doc(db,"drivers",driver,"assistantChargingInbox",key);
  const lookup=async()=>{
    setBusy(true);setMessage("");
    try {
      const snap=await getDocFromServer(ref(validChargingId(receiptId)?receiptId:"CE-01-2000001-0"));
      setMessage(snap.exists()?(messages[snap.data().status]||"Statut inconnu."):"Accès recharge autorisé. Aucun reçu à cette référence.");
    }catch{setMessage("Accès recharge refusé. Le chauffeur doit autoriser l’import dans ses réglages.");}
    finally{setBusy(false);}
  };
  const deposit=async()=>{
    if(!receipt||busy)return;
    setBusy(true);setMessage("");
    try {
      const status=await runTransaction(db,async trans=>{
        const target=ref(receiptId), snap=await trans.get(target);
        if(snap.exists())return String(snap.data().status);
        trans.set(target,{viewerUid:viewer,status:"pending",...receipt,createdAt:serverTimestamp()});
        return "pending";
      });
      setMessage(messages[status]||"Statut inconnu.");
    }catch{setMessage("Impossible de déposer le reçu : vérifiez l’autorisation et la connexion.");}
    finally{setBusy(false);}
  };
  const fieldStyle={display:"block",width:"100%",maxWidth:460,marginBottom:8};
  return <section style={{marginTop:24,padding:16,border:"1px solid #ccd9d8",borderRadius:12}}>
    <h2>Recharges Circuit électrique</h2>
    <p>Déposer uniquement les confirmations de session, taxes incluses. Les ajouts de fonds ne sont pas des dépenses de recharge.</p>
    <button type="button" disabled={busy} onClick={()=>void lookup()}>Tester l’accès aux recharges</button>
    <label>Référence de session CE-01<input style={fieldStyle} value={id} onChange={e=>{setId(e.target.value);setMessage("");}} disabled={busy} autoComplete="off" placeholder="CE-01-2027001-1234"/></label>
    <label>Date de début<input style={fieldStyle} type="date" value={date} onChange={e=>{setDate(e.target.value);setMessage("");}} disabled={busy}/></label>
    <label>Date de fin<input style={fieldStyle} type="date" value={endDate} onChange={e=>{setEndDate(e.target.value);setMessage("");}} disabled={busy}/></label>
    <label>Total de la session taxes incluses ($ CAD)<input style={fieldStyle} inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setMessage("");}} disabled={busy}/></label>
    <label>Énergie consommée (kWh)<input style={fieldStyle} inputMode="decimal" value={energy} onChange={e=>{setEnergy(e.target.value);setMessage("");}} disabled={busy}/></label>
    <button type="button" disabled={busy||!receipt} onClick={()=>void deposit()}>Déposer la recharge</button>
    <button type="button" disabled={busy||!validChargingId(receiptId)} onClick={()=>void lookup()}>Vérifier le statut de la recharge</button>
    {message&&<p role="status">{message}</p>}
  </section>;
}
