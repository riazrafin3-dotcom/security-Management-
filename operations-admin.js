'use strict';

let operationalListeners = [];
let operationalTimeout;
let operationalRunning = false;
let operationalQueued = false;

function watchOperationalChanges(user) {
  for (const [ref,listener] of operationalListeners) ref.off('value',listener);
  operationalListeners = [];
  clearTimeout(operationalTimeout);
  operationalQueued = false;
  if (user?.uid !== PILOT_ADMIN_UID || !currentSessionUser.loggedIn) return;
  let signature;
  let accountIndex;
  let legacySnapshot;
  function checkProjection() {
    if(!legacySnapshot)return;
    const projected=syncOperationsState({shakti_erp_db:legacySnapshot,securityAccessV2:{accounts:accountIndex}}).securityAccessV2.operations.views;
    const next=JSON.stringify(projected);
    if(next===signature)return;
    signature=next;
    queueOperationalSync();
  }
  const legacyListener=snapshot=>{
    legacySnapshot=snapshot.val();
    checkProjection();
  };
  const accountsRef=pilotDatabase.ref('securityAccessV2/accounts');
  const accountsListener=snapshot=>{accountIndex=snapshot.val();checkProjection();};
  const punchRef=pilotDatabase.ref('securityAccessV2/operations/punches');
  const punchListener=()=>queueOperationalSync();
  for (const pair of [[dbRef,legacyListener],[punchRef,punchListener],[accountsRef,accountsListener]]) {
    const [ref,listener]=pair;
    ref.on('value',listener);
    operationalListeners.push(pair);
  }
}

function queueOperationalSync() {
  if (adminAuth.currentUser?.uid !== PILOT_ADMIN_UID || !currentSessionUser.loggedIn) return;
  operationalQueued=true;
  clearTimeout(operationalTimeout);
  operationalTimeout=setTimeout(syncOperationsFromAdmin,600);
}

function operationalComparison(tree) {
  return JSON.stringify(tree,(_key,value)=>{
    if(Array.isArray(value) && value.length===0)return undefined;
    if(value && typeof value==='object'&&!Array.isArray(value)){
      const keys=Object.keys(value).sort();
      if(!keys.length)return undefined;
      return Object.fromEntries(keys.map(key=>[key,value[key]]));
    }
    return value;
  });
}

async function syncOperationsFromAdmin() {
  if(operationalRunning||!operationalQueued||!currentSessionUser.loggedIn||adminAuth.currentUser?.uid!==PILOT_ADMIN_UID)return;
  operationalRunning=true;
  operationalQueued=false;
  const root=pilotDatabase.ref();
  let listener;
  let timeout;
  try {
    await new Promise((resolve,reject)=>{
      listener=()=>resolve();
      timeout=setTimeout(()=>reject(Error('Firebase operations connection timeout')),12000);
      root.on('value',listener,reject);
    });
    clearTimeout(timeout);
    if(!currentSessionUser.loggedIn||adminAuth.currentUser?.uid!==PILOT_ADMIN_UID)return;
    await root.transaction(current=>{
      if(!current?.shakti_erp_db)return;
      const before=operationalComparison([current.shakti_erp_db.duties,current.securityAccessV2?.operations?.views]);
      const next=syncOperationsState(current);
      const after=operationalComparison([next.shakti_erp_db.duties,next.securityAccessV2.operations.views]);
      return before===after?undefined:next;
    },undefined,false);
  } catch(error) {
    console.error('Operation synchronization failed:',error.code||error.message);
  } finally {
    clearTimeout(timeout);
    if(listener)root.off('value',listener);
    operationalRunning=false;
    if(operationalQueued)queueOperationalSync();
  }
}
