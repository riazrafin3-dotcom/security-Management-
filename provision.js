'use strict';

const clearProvisionSecret = () => {
  $('initialPassword').value = '';
  $('provisionSecret').hidden = true;
};
$('clearInitialPassword').onclick = clearProvisionSecret;
window.addEventListener('pagehide',clearProvisionSecret);

function newInitialPassword() {
  const range = 900000;
  const limit = Math.floor(2 ** 32 / range) * range;
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return String(100000 + sample[0] % range);
}

bindForm('provisionAccount',async()=>{
  if(session?.role!=='admin'||auth.currentUser?.uid!==firebaseAdminUid)return;
  clearProvisionSecret();
  const ein=$('provisionEin').value.trim();
  if(!/^\d{1,20}$/.test(ein))throw Error('সঠিক EIN দিন।');
  const legacy=(await database.ref('shakti_erp_db').get()).val();
  const current=operationsRows(legacy?.allowedEins).find(row=>operationsEin(row.ein)===ein&&row.approved!==false);
  if(!current||operationsRows(legacy?.separated).some(row=>operationsEin(row.empId)===ein)||legacy?.deletedEins?.[ein]?.deleted){
    throw Error('EIN অনুমোদিত সক্রিয় কর্মীর তালিকায় পাওয়া যায়নি।');
  }
  if(operationsRows(await access('accounts')).some(row=>row.ein===ein))throw Error('এই EIN-এর Firebase লগইন আগেই যুক্ত আছে।');

  const onboardingApp=firebase.initializeApp(firebaseConfig,'staffProvision');
  let created;
  const password=newInitialPassword();
  try {
    const onboardingAuth=onboardingApp.auth();
    await onboardingAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
    const credential=await onboardingAuth.createUserWithEmailAndPassword('ein-'+ein+'@security-management-183de.example',password);
    created=credential.user.uid;
    const rootRef=database.ref();
    const result=await transactCurrent(rootRef,data=>{
      const existing=data?.shakti_erp_db;
      const approved=operationsRows(existing?.allowedEins).find(row=>operationsEin(row.ein)===ein&&row.approved!==false);
      if(!approved||existing.deletedEins?.[ein]?.deleted||operationsRows(existing.separated).some(row=>operationsEin(row.empId)===ein))return;
      const access=data.securityAccessV2 ||= {};
      const accounts=access.accounts ||= {};
      if(operationsRows(accounts).some(row=>row.ein===ein))return;
      accounts[created]={ein,name:approved.name||ein,role:approved.role==='supervisor'?'supervisor':'employee',active:true};
      return syncOperationsState(data);
    });
    if(!result.committed)throw Error('EIN যুক্ত হয়নি। পর্যালোচনা করে পুনরায় চেষ্টা করুন।');
    clearProvisionSecret();
    $('initialPassword').value=password;
    $('provisionSecret').hidden=false;
    return 'EIN লগইন তৈরি হয়েছে। প্রাথমিক পাসওয়ার্ডটি এখন সংরক্ষণ করুন।';
  } catch(error) {
    if(created){
      // A failed acknowledgement can be ambiguous. Leave the new identity disabled
      // unless the registry transaction actually committed; use the UID to reconcile.
      throw Error('অ্যাকাউন্ট তৈরি হয়েছে, তবে EIN সংযোগ যাচাই করতে হবে। Firebase UID: '+created);
    }
    if(error.code==='auth/email-already-in-use'){
      throw Error('এই EIN-এর লগইন Firebase-এ আগে আছে। তার UID দিয়ে অ্যাকাউন্ট সংযোগ করুন।');
    }
    throw error;
  } finally {
    await onboardingApp.delete();
  }
});
