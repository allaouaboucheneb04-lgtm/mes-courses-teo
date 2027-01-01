// Run against a local Firestore emulator only; never use live accounts or data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, Timestamp, serverTimestamp, writeBatch } from 'firebase/firestore';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Local emulator required');
const {hostname,port}=new URL(`http://${process.env.FIRESTORE_EMULATOR_HOST}`);
const rules=readFileSync(process.env.TEO_RULES_FILE || new URL('../firestore.rules',import.meta.url),'utf8');
const env=await initializeTestEnvironment({projectId:'demo-teo-assistant',firestore:{rules,host:hostname,port:Number(port)}});
const driver='driver-alice', viewer='viewer-assistant', other='driver-bob';
const path=(u)=>`drivers/${u}/assistantFinance/report`;
const state=(u)=>`drivers/${u}/data/app`;
try {
  const a=env.authenticatedContext(driver).firestore();
  const v=env.authenticatedContext(viewer).firestore();
  const b=env.authenticatedContext(other).firestore();
  const anon=env.unauthenticatedContext().firestore();
  const publish=async (uid,reader,db)=>{
    const batch=writeBatch(db);
    batch.set(doc(db,state(uid)),{settings:{assistantViewerUid:reader},updatedAt:serverTimestamp(),courses:[{id:'secret'}]});
    batch.set(doc(db,path(uid)),{viewerUid:reader,sourceUpdatedAt:serverTimestamp(),version:1,weeks:[{gross:100}]});
    await assertSucceeds(batch.commit());
  };
  await publish(driver,viewer,a);
  await publish(other,'another-viewer',b);
  const result=await assertSucceeds(getDoc(doc(v,path(driver))));
  assert.equal(result.data().weeks[0].gross,100);
  await assertFails(getDoc(doc(v,state(driver))));
  await assertFails(getDoc(doc(v,path(other))));
  await assertFails(getDoc(doc(b,path(driver))));
  await assertFails(getDoc(doc(anon,path(driver))));
  await assertFails(getDocs(collection(v,`drivers/${driver}/assistantFinance`)));
  await assertFails(setDoc(doc(v,path(driver)),{viewerUid:viewer}));
  await assertFails(setDoc(doc(v,state(driver)),{courses:[]}));
  // Source-only updates and revocation both fail closed, including old PWA versions.
  await assertSucceeds(setDoc(doc(a,state(driver)),{settings:{assistantViewerUid:viewer},updatedAt:Timestamp.fromMillis(1),courses:[{id:'changed'}]}));
  await assertFails(getDoc(doc(v,path(driver))));
  await publish(driver,viewer,a);
  await assertSucceeds(getDoc(doc(v,path(driver))));
  await assertSucceeds(setDoc(doc(a,state(driver)),{settings:{assistantViewerUid:null},updatedAt:serverTimestamp()}));
  await assertFails(getDoc(doc(v,path(driver))));
  // Normal other-driver access is retained.
  assert.equal((await assertSucceeds(getDoc(doc(b,state(other))))).exists(),true);
  console.log('PASS: exact report get, no raw data/cross-account/list/write, stale deny, revocation, owner unchanged');
} finally {await env.cleanup();}
