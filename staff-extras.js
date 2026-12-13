'use strict';

const profileSchema = [
  ['joined','যোগদানের তারিখ','date'],
  ['alternate','বিকল্প মোবাইল নম্বর','tel'],
  ['alternateName','বিকল্প নম্বরের ব্যক্তির নাম'],
  ['alternateRelation','বিকল্প নম্বরের ব্যক্তির পরিচয় / সম্পর্ক'],
  ['em1phone','জরুরি যোগাযোগ নম্বর ১','tel'],
  ['em1Name','জরুরি যোগাযোগ ১ — নাম'],
  ['em1Relation','জরুরি যোগাযোগ ১ — সম্পর্ক'],
  ['em2phone','জরুরি যোগাযোগ নম্বর ২','tel'],
  ['em2Name','জরুরি যোগাযোগ ২ — নাম'],
  ['em2Relation','জরুরি যোগাযোগ ২ — সম্পর্ক']
];
for (const [key,text,type] of profileSchema) {
  const label=document.createElement('label');
  const input=document.createElement('input');
  input.id='profile-'+key;
  input.type=type||'text';
  input.required=true;
  input.maxLength=120;
  label.htmlFor=input.id;
  label.textContent=text;
  $('profileFields').append(label,input);
}
function profilePath(ein,key) { return 'shakti_erp_db/personalProfiles/'+ein+(key?'/'+key:''); }
const profileValue=async (ein,key)=>(await database.ref(profilePath(ein,key)).get()).val();

async function refreshProfile(){
  if(!session || session.role==='admin')return;
  const statusCode=await profileValue(session.ein,'status');
  const labels={Pending:'Admin অনুমোদনের অপেক্ষায়',Approved:'অনুমোদিত',Rejected:'প্রত্যাখ্যাত'};
  $('profileStatus').textContent=labels[statusCode]||'ব্যক্তিগত তথ্য জমা দিন।';
  if(statusCode==='Rejected'){
    const reason=await profileValue(session.ein,'reason');
    if(reason)$('profileStatus').textContent+=' · '+reason;
  }
  $('profileForm').hidden=Boolean(statusCode && statusCode!=='Rejected');
  if(!$('profileForm').hidden && statusCode==='Rejected'){
    await Promise.all(profileSchema.map(async ([key])=>{$('profile-'+key).value=await profileValue(session.ein,key)||'';}));
  }
  $('profile-joined').max=targetDay();
}
$('profileRefresh').onclick=event=>run(refreshProfile,event.currentTarget);

bindForm('profileForm',async()=>{
  if(!session||session.role==='admin')return;
  const values=Object.fromEntries(profileSchema.map(([key])=>[key,$('profile-'+key).value.trim()]));
  if(Object.values(values).some(value=>!value)||values.joined>targetDay()||!$('profileUniform').checked)throw Error('সব তথ্য ও ছবির যাচাই পূরণ করুন।');
  const photo=await fileData($('profilePhoto').files[0]);
  await database.ref(profilePath(session.ein)).set({...values,photo,status:'Pending',submitted:new Date().toISOString()});
  $('profileForm').reset();
  await refreshProfile();
  return 'ব্যক্তিগত তথ্য Admin-এর কাছে জমা হয়েছে।';
});

bindForm('emergencyForm',async()=>{
  if(!session||session.role!=='supervisor')return;
  const ein=$('emergencyEin').value.trim();
  $('emergencyRows').replaceChildren();
  if(!/^\d{1,20}$/.test(ein))throw Error('সঠিক EIN লিখুন।');
  if(await profileValue(ein,'status')!=='Approved')throw Error('অনুমোদিত জরুরি যোগাযোগ পাওয়া যায়নি।');
  const contacts=await Promise.all(profileSchema.slice(1).map(async ([key,label])=>[label,await profileValue(ein,key)]));
  $('emergencyRows').replaceChildren(...contacts.filter(([,value])=>value).map(([label,value])=>opsItem(label+' · '+value)));
});

let noticeTimer;
let noticeExpiryTimer;
function closeStaffNotice(){
  clearInterval(noticeTimer);
  clearInterval(noticeExpiryTimer);
  const video=$('staffNoticeVideo');
  video.pause();
  video.removeAttribute('src');
  if($('staffNotice').open)$('staffNotice').close();
}
const noticeValue=async key=>(await database.ref('shakti_security_notice_v1/'+key).get()).val();
function dhakaNoticeTime(timestamp=Date.now()){
  return new Date(timestamp+21600000).toISOString().slice(0,16);
}
function staffNoticeInShift(config,now){
  const time=now.slice(11,16);
  const valid=value=>typeof value==='string'&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
  return [['morningFrom','morningTo','07:00','09:00'],['eveningFrom','eveningTo','19:00','21:00']].some(([start,end,fallbackStart,fallbackEnd])=>{
    const from=valid(config[start])?config[start]:fallbackStart,to=valid(config[end])?config[end]:fallbackEnd;
    return time>=from&&time<to;
  });
}
function staffNoticeIsCurrent(config,now){
  const normalize=(value,end)=>typeof value==='string'&&value.length===10?value+(end?'T23:59':'T00:00'):value;
  return config.active===true&&now>=normalize(config.from,false)&&now<=normalize(config.to,true)&&
    ((config.type!=='video'&&config.text)||staffNoticeInShift(config,now));
}
async function startStaffNotice(){
  if(!session || session.role==='admin')return;
  const keys=['active','type','from','to','text','seconds','morningFrom','morningTo','eveningFrom','eveningTo'];
  const config=Object.fromEntries(await Promise.all(keys.map(async key=>[key,await noticeValue(key)])));
  if(!staffNoticeIsCurrent(config,dhakaNoticeTime()))return;
  const hasText=config.type!=='video'&&Boolean(String(config.text||'').trim());
  const hasVideo=['video','combined'].includes(config.type)&&staffNoticeInShift(config,dhakaNoticeTime());
  let videoMode=false;
  const video=$('staffNoticeVideo'), dialog=$('staffNotice'), done=$('staffNoticeDone'), play=$('staffNoticePlay');
  let source='';
  if(hasVideo){
    source=await noticeValue('video');
    if(typeof source!=='string'||!/^data:video\/(mp4|webm);base64,/.test(source))source='';
  }
  if(!staffNoticeIsCurrent(config,dhakaNoticeTime())||(!hasText&&!source))return;
  closeStaffNotice();
  const message=$('staffNoticeText');
  message.textContent=hasText?config.text:'';
  message.hidden=!hasText;
  video.hidden=play.hidden=true;
  done.disabled=true;
  dialog.showModal();
  let furthest=0;
  const startVideo=()=>{
    if(!source||!staffNoticeIsCurrent(config,dhakaNoticeTime())||!staffNoticeInShift(config,dhakaNoticeTime())){closeStaffNotice();return;}
    clearInterval(noticeTimer);
    videoMode=true;
    video.hidden=play.hidden=false;
    done.disabled=true;
    done.textContent='বার্তা দেখেছি';
    done.onclick=()=>{if(!done.disabled)closeStaffNotice();};
    video.src=source;
    video.playbackRate=1;
    video.onratechange=()=>{if(video.playbackRate!==1)video.playbackRate=1;};
    play.onclick=()=>video.paused?video.play().catch(()=>$('staffNoticeState').textContent='ভিডিও চালানো যাচ্ছে না।'):video.pause();
    video.ontimeupdate=()=>{if(!video.seeking&&video.currentTime<=furthest+1)furthest=Math.max(furthest,video.currentTime);};
    video.onseeking=()=>{if(video.currentTime>furthest+0.3)video.currentTime=furthest;};
    video.onended=()=>{if(furthest>=video.duration-1){done.disabled=false;$('staffNoticeState').textContent='ভিডিও সম্পন্ন।';}};
    video.onerror=()=>$('staffNoticeState').textContent='ভিডিও লোড হয়নি।';
    $('staffNoticeState').textContent='ভিডিওটি সম্পূর্ণ দেখুন।';
  };
  if(!hasText){
    startVideo();
  } else {
    done.textContent=source?'বার্তা দেখেছি — ভিডিও চালান':'বার্তা দেখেছি';
    done.onclick=()=>{
      if(done.disabled)return;
      if(source){startVideo();if(videoMode)play.click();}
      else closeStaffNotice();
    };
    let remaining = Math.min(3600,Math.max(0,Math.floor(Number(config.seconds)||0)));
    const update=()=>{
      done.disabled=remaining>0;
      $('staffNoticeState').textContent=remaining>0?'অপেক্ষা করুন: '+remaining+' সেকেন্ড':'বার্তা দেখেছি চাপুন।';
    };
    update();
    noticeTimer=setInterval(()=>{if(remaining>0&&!document.hidden)remaining--;update();},1000);
  }
  noticeExpiryTimer=setInterval(()=>{if(!staffNoticeIsCurrent(config,dhakaNoticeTime())||(videoMode&&!staffNoticeInShift(config,dhakaNoticeTime())))closeStaffNotice();},15000);
}
$('staffNotice').addEventListener('cancel',event=>event.preventDefault());
document.addEventListener('visibilitychange',()=>{if(document.hidden&&$('staffNotice').open)$('staffNoticeVideo').pause();});

let separationStream;
let separationStarting=false;
function stopSeparationCamera(){
  separationStream?.getTracks().forEach(track=>track.stop());
  separationStream=undefined;
  $('sepVideo').srcObject=null;
}
async function openSeparationCamera(){
  if(session?.role!=='supervisor'||separationStarting)return;
  separationStarting=true;
  $('sepCamera').disabled=true;
  stopSeparationCamera();
  try {
    if(!navigator.mediaDevices?.getUserMedia)throw Error('ক্যামেরার জন্য HTTPS লিংক ব্যবহার করুন।');
    try {
      separationStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    } catch(error){
      if(!['OverconstrainedError','NotFoundError','TypeError'].includes(error.name))throw error;
      separationStream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
    }
    $('sepVideo').srcObject=separationStream;
    await $('sepVideo').play();
    $('sepCameraStatus').textContent='প্রতি আইটামের ছবি তুলুন। বুট হলে জোড়া হিসেবে পরিমাণ দিন।';
  } catch(error){
    stopSeparationCamera();
    $('sepCameraStatus').textContent=error.name==='NotAllowedError'?'ক্যামেরার অনুমতি Allow করে আবার চেষ্টা করুন।':error.message;
  } finally {
    separationStarting=false;
    $('sepCamera').disabled=false;
  }
}
$('sepCamera').onclick=openSeparationCamera;
$('sepStop').onclick=stopSeparationCamera;
window.addEventListener('pagehide',stopSeparationCamera);

function addSeparationItem(){
  const row=document.createElement('div');
  const name=document.createElement('input'), qty=document.createElement('input'), preview=document.createElement('img');
  name.required=true; name.maxLength=120; name.placeholder='আইটেমের নাম'; name.setAttribute('aria-label','বিদায়ী আইটেম');
  qty.type='number';qty.min=1;qty.step=1;qty.value=1;qty.required=true;qty.setAttribute('aria-label','বিদায়ী আইটেমের পরিমাণ');
  preview.width=120;preview.hidden=true;preview.alt='লাইভ ছবি';
  const clear=()=>{delete row.dataset.photo;preview.removeAttribute('src');preview.hidden=true;};
  name.oninput=qty.oninput=clear;
  row.append(name,qty,preview);
  addButton(row,'এই আইটামের ছবি তুলুন',()=>{
    const video=$('sepVideo');
    if(!separationStream?.active||video.readyState<2||!video.videoWidth){
      $('sepCameraStatus').textContent='ক্যামেরার ছবি দেখা গেলে আবার ছবি তুলুন।';
      return;
    }
    const canvas=document.createElement('canvas');
    canvas.width=Math.min(800,video.videoWidth);
    canvas.height=Math.max(1,Math.round(canvas.width*video.videoHeight/video.videoWidth));
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    row.dataset.photo=canvas.toDataURL('image/jpeg',0.65);
    preview.src=row.dataset.photo;
    preview.hidden=false;
  });
  addButton(row,'বাদ দিন',()=>row.remove());
  $('sepItems').append(row);
}
$('sepAdd').onclick=addSeparationItem;

bindForm('opsSeparation',async()=>{
  if(session?.role!=='supervisor')return;
  const items=[...$('sepItems').children].map(row=>{
    const [name,quantity]=row.querySelectorAll('input');
    return {item:name.value.trim(),qty:Number(quantity.value),photo:row.dataset.photo||''};
  });
  operationsClothingItems(items);
  if(items.some(row=>!row.photo))throw Error('প্রতিটি আইটেমের লাইভ ছবি তুলুন।');
  const result=await submitOperationsRequest({type:'separationReceipt',ein:$('sepEin').value.trim(),
    location:$('sepLocation').value.trim(),condition:$('sepCondition').value,items});
  stopSeparationCamera();
  $('opsSeparation').reset();
  $('sepItems').replaceChildren();
  addSeparationItem();
  return result;
});

window.addEventListener('security-session-start',()=>{
  if(session.role==='admin')return;
  $('profileSection').hidden=false;
  const supervisor=session.role==='supervisor';
  $('emergencyLookup').hidden=!supervisor;
  $('opsSeparation').hidden=!supervisor;
  if(supervisor&&!$('sepItems').children.length)addSeparationItem();
  void refreshProfile().catch(()=>{$('profileStatus').textContent='ব্যক্তিগত তথ্য লোড করা যায়নি।';});
  void startStaffNotice().catch(()=>{});
});
