'use strict';

const $ = id => document.getElementById(id);
const root = 'securityAccessV2';
let session;
let chosen;
let busy = false;

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const database = firebase.database();

async function access(path, method = 'GET', value) {
  const ref = database.ref(root + '/' + path);
  if (method === 'PUT') return ref.set(value);
  return (await ref.get()).val();
}

async function transactCurrent(ref, update) {
  let listener;
  let timeout;
  try {
    await new Promise((resolve, reject) => {
      listener = () => resolve();
      timeout = setTimeout(() => reject(Error('Firebase সংযোগ পাওয়া যায়নি।')), 15000);
      ref.on('value', listener, reject);
    });
    clearTimeout(timeout);
    return await ref.transaction(update, undefined, false);
  } finally {
    clearTimeout(timeout);
    if (listener) ref.off('value', listener);
  }
}

async function run(task, button) {
  if (busy) return;
  busy = true;
  if (button) button.disabled = true;
  $('status').textContent = '';
  try {
    $('status').textContent = await task() || '';
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    busy = false;
    if (button) button.disabled = false;
  }
}

function bindForm(id, task) {
  $(id).addEventListener('submit', event => {
    event.preventDefault();
    void run(task, event.submitter);
  });
}

async function openAccount(user, identifier) {
  let account;
  try {
    if (user.uid === firebaseAdminUid) account = {ein:'0009',role:'admin',active:true};
    else {
      account = await access('accounts/'+user.uid);
      if (account?.active !== true || user.email !== `ein-${account.ein}@security-management-183de.example` || (identifier && account.ein !== identifier) || !['employee','supervisor'].includes(account.role)) {
        throw Error('EIN যাচাই হয়নি।');
      }
    }
  } catch (error) {
    await auth.signOut();
    throw error;
  }
  const ein = account.ein;
  session = account;
  $('setup').hidden = account.role !== 'admin';
  $('subject').value = ein;
  $('subject').readOnly = account.role === 'employee';
  $('login').hidden = true;
  $('work').hidden = false;
  updateForm();
  window.dispatchEvent(new Event('security-session-start'));
  return 'লগইন সফল হয়েছে।';
}

bindForm('login', async () => {
  const identifier = $('ein').value.trim();
  const email = identifier === '0009' ? 'riazshakti@gmail.com' :
    identifier.includes('@') ? identifier : 'ein-'+identifier+'@security-management-183de.example';
  const password = $('password').value;
  $('password').value = '';
  await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
  const {user} = await auth.signInWithEmailAndPassword(email,password);
  return openAccount(user, identifier);
});

const stopInitialAuth = auth.onAuthStateChanged(user => {
  stopInitialAuth();
  if (!user) return;
  void run(async () => {
    await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
    return openAccount(user);
  });
});
$('logout').onclick = () => auth.signOut().finally(() => location.assign('./index.html'));

function selectedScope() {
  const type = $('type').value;
  const ein = $('subject').value.trim();
  if (!['demand','leave','deposit'].includes(type) || !/^[0-9]{1,20}$/.test(ein)) throw Error('আবেদনকারীর সঠিক EIN দিন।');
  return {type, ein, path:'workflows/'+type+'/'+ein};
}

function updateForm() {
  const isDeposit = $('type').value === 'deposit';
  const isLeave = $('type').value === 'leave';
  $('datedFields').hidden = isDeposit;
  $('itemFields').hidden = !isDeposit;
  $('end').hidden = $('endLabel').hidden = $('leaveType').hidden = $('leaveTypeLabel').hidden = !isLeave;
  $('request').hidden = session.role === 'admin' || $('subject').value.trim() !== session.ein;
  $('reviewPanel').hidden = $('decisionPanel').hidden = true;
  chosen = undefined;
  $('records').replaceChildren();
}
$('type').onchange = $('subject').oninput = updateForm;

function addButton(parent, text, click) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.onclick = click;
  parent.append(' ',button);
}

async function refresh() {
  const scope = selectedScope();
  const records = await access(scope.path) || {};
  const entries = Object.entries(records).map(([id,row]) => {
    const li = document.createElement('li');
    const label = row.request.details || row.request.item;
    const reviews = Object.keys(row.reviews || {}).length;
    li.textContent = label + ' · সুপারিশ: '+reviews;
    if (row.decision) {
      const date = new Intl.DateTimeFormat('bn-BD',{timeZone:'Asia/Dhaka',dateStyle:'medium'}).format(row.decision.at);
      li.append(' · '+row.decision.status+' · '+date);
    } else if (session.role === 'supervisor' && session.ein !== scope.ein && !row.reviews?.[session.ein]) {
      addButton(li,'সুপারিশ করুন',()=>{
        chosen = {type:scope.type,ein:scope.ein,id,path:scope.path+'/'+id};
        $('review').reset();
        $('evidenceFields').hidden = scope.type !== 'deposit';
        $('reviewPanel').hidden = false;
      });
    } else if (session.role === 'admin') {
      addButton(li,'অনুমোদন করুন',()=>{
        chosen = {type:scope.type,ein:scope.ein,id,path:scope.path+'/'+id};
        $('decision').reset();
        $('decisionPanel').hidden = false;
      });
    }
    return li;
  });
  $('records').replaceChildren(...entries);
}
$('load').onclick = event => run(refresh,event.currentTarget);

bindForm('request', async () => {
  const scope = selectedScope();
  let value;
  if (scope.type === 'deposit') value = {item:$('item').value.trim(),qty:Number($('qty').value)};
  else {
    value = {details:$('details').value.trim(),date:$('date').value};
    if (scope.type === 'leave') { value.endDate = $('end').value; value.leaveType = $('leaveType').value; }
  }
  await access(scope.path+'/'+crypto.randomUUID()+'/request','PUT',value);
  await refresh();
  return 'আবেদন জমা হয়েছে।';
});

function fileData(file) {
  if (!file || !['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 1000000) throw Error('১ এমবির মধ্যে PNG, JPEG বা WebP ছবি দিন।');
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

bindForm('review', async () => {
  if (!chosen || session.role !== 'supervisor') return;
  const {type,path} = chosen;
  const value = {comment:$('comment').value.trim(),at:{'.sv':'timestamp'}};
  if (type === 'deposit') {
    value.photo = await fileData($('photo').files[0]);
    value.location = $('location').value.trim();
    value.condition = $('condition').value;
  }
  await access(path+'/reviews/'+session.ein,'PUT',value);
  $('reviewPanel').hidden = true;
  await refresh();
  return 'সুপারিশ সংরক্ষিত হয়েছে।';
});

bindForm('decision', async () => {
  if (!chosen || session.role !== 'admin') return;
    const {type,ein,id} = chosen;
  const note = $('note').value.trim();
  if (!note) throw Error('অনুমোদনের মন্তব্য লিখুন।');
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const date = ['year','month','day'].map(key=>parts.find(part=>part.type===key).value).join('-');
  const options = {date,localId:Date.now(),timestamp:firebase.database.ServerValue.TIMESTAMP};
  const rootRef = database.ref();
  let failure;
  const result = await transactCurrent(rootRef, current => {
    try {
      if (!current) return;
      failure = undefined;
      return firebaseRequestPolicy(current,type,ein,id,'Approved',note,options);
    } catch (error) {
      failure = error;
      return;
    }
  });
  if (!result.committed) throw failure || Error('অনুমোদন সংরক্ষণ হয়নি।');
  $('decisionPanel').hidden = true;
  await refresh();
  return 'অনুমোদন সংরক্ষিত হয়েছে।';
});

bindForm('accountSetup', async () => {
  if (session?.role !== 'admin' || auth.currentUser?.uid !== firebaseAdminUid) return;
  const uid = $('accountUid').value.trim();
  const ein = $('accountEin').value.trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(uid) || uid===firebaseAdminUid) throw Error('Firebase কর্মীর UID যাচাই করুন।');
  const account = {ein,name:$('accountName').value.trim(),role:$('accountRole').value,active:$('accountActive').checked};
  let failure;
  const ref = database.ref(root+'/accounts');
  const result = await transactCurrent(ref, current => {
    current = current || {};
    if ((current[uid] && current[uid].ein !== ein) ||
        Object.entries(current).some(([key,row])=>key!==uid&&row.ein===ein)) {
      failure = true;
      return;
    }
    return {...current,[uid]:account};
  });
  if (!result.committed) throw Error(failure?'EIN অথবা UID অন্য অ্যাকাউন্টে যুক্ত আছে।':'সংরক্ষণ করা যায়নি।');
  return 'Firebase অ্যাকাউন্টের EIN ও ভূমিকা সংরক্ষণ হয়েছে।';
});

bindForm('routeSetup', async () => {
  if (session?.role !== 'admin' || auth.currentUser?.uid !== firebaseAdminUid) return;
  const ein=$('routeEin').value.trim(), type=$('routeType').value;
  const first=$('reviewer1').value.trim(), second=$('reviewer2').value.trim();
  if (first===ein || second===ein || first===second || (type==='deposit'&&second)) {
    throw Error('আবেদনকারী থেকে ভিন্ন সুপারিশকারী দিন। পোশাক জমায় একজন গ্রহণকারী দিন।');
  }
  const accounts=Object.values(await access('accounts') || {});
  if (!accounts.some(account=>account.ein===ein&&account.active) ||
      ![first,second].filter(Boolean).every(id=>accounts.some(account=>account.ein===id&&account.active&&account.role==='supervisor'))) {
    throw Error('সক্রিয় আবেদনকারী ও সুপারভাইজারের EIN ব্যবহার করুন।');
  }
  const ref=database.ref(root);
  const result=await transactCurrent(ref, current => {
    if(!current || Object.values(current.workflows?.[type]?.[ein] || {}).some(row=>row.request&&!row.decision)) return;
    current.routes ||= {};
    current.routes[type] ||= {};
    current.routes[type][ein]=second?{first,second}:{first};
    return current;
  });
  if (!result.committed) throw Error('অপেক্ষমাণ আবেদন নিষ্পত্তির আগে সুপারিশকারী বদলানো যাবে না।');
  return 'সুপারিশকারী সংরক্ষণ হয়েছে।';
});
