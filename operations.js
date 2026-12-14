'use strict';

const operationsRows = value => Object.values(value || {}).filter(Boolean);
const operationsEin = value => String(value ?? '').replace(/[^0-9]/g,'');
const operationsApproved = row => ['Approved','Final Approved'].includes(row?.status);
const operationsDay = 86400000;
const opsLocations = ['সাভার স্টক','হেড অফিস','বনানী','পূর্বাচল ব্যারাক','অন্যান্য'];
const opsDutyPlaces = ['সাভার স্টার্ক','হেড অফিস','বনানী','পূর্বাচল ব্যারাক','অন্যান্য'];
const opsCentralItems = ['সিগন্যাল লাইট','মেটাল ডিটেক্টর','কার চেকিং মিরর','টর্চ লাইট','লাঠি','হ্যান্ড মাইক','ছাতা','রেইন কোট','অন্যান্য'];
const opsWeekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const opsExtraTypes = ['সাধারণ অতিরিক্ত ডিউটি','অফডে ডিউটি (Off-day Duty)','গভমেন্ট হলিডে ডিউটি (Govt Holiday)'];
const handoverFields = {'বুট':'boot','ক্যাপ':'cap','বাঁশি':'whistle','লাইনার':'liner','শার্ট':'shirt','প্যান্ট':'pant','মোজা':'socks','ব্যাজ':'badge','শীতের পোশাক':'winter'};

function operationsDate(timestamp) {
  return new Date(timestamp + 6*3600000).toISOString().slice(0,10);
}
function operationsTime(timestamp) {
  return new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Dhaka',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(timestamp);
}
function operationsStock(legacy) {
  const central = Object.fromEntries(opsCentralItems.map(item=>[item,Object.fromEntries(opsLocations.map(place=>[place,0]))]));
  const guard = Object.create(null);
  function centralMove(item,place,delta) {
    if (!item || !place) return;
    if (!Object.hasOwn(central,item)) Object.defineProperty(central,item,{value:Object.create(null),enumerable:true});
    const locations=central[item];
    Object.defineProperty(locations,place,{value:(Object.hasOwn(locations,place)?locations[place]:0)+delta,enumerable:true,writable:true,configurable:true});
  }
  function guardMove(item,qty) {
    if (item) guard[item]=(guard[item]||0)+qty;
  }
  for (const row of operationsRows(legacy.stockLogs).filter(operationsApproved)) {
    if (row.action==='Add' || row.action==='Transfer') centralMove(row.item,row.toLoc,Number(row.qty)||0);
    if (row.action==='Transfer') centralMove(row.item,row.fromLoc,-(Number(row.qty)||0));
  }
  for (const row of operationsRows(legacy.clothingStockIn).filter(operationsApproved)) guardMove(row.customItemName||row.item,Number(row.qty)||0);
  for (const row of operationsRows(legacy.guardStockIssues).filter(operationsApproved)) guardMove(row.item||row.guardStockItem,-(Number(row.qty)||0));
  for (const row of operationsRows(legacy.uniformReturns).filter(operationsApproved)) guardMove(row.item,Number(row.qty)||0);
  for (const row of operationsRows(legacy.clothingDeposits).filter(operationsApproved)) {
    if (!row.separationReceipt || row.approvedBy || row.enteredBy==='Riaz Hosen') guardMove(row.item,Number(row.qty)||0);
  }
  for (const row of operationsRows(legacy.clothingHandovers).filter(row=>operationsApproved(row)&&row.returnedToStore===true)) {
    for (const [item,key] of Object.entries(handoverFields)) guardMove(item,Number(row[key])||0);
    guardMove(row.otherItemName||'অন্যান্য আইটেম',Number(row.other)||0);
  }
  for (const row of operationsRows(legacy.clothingDisposals).filter(operationsApproved)) {
    for (const item of operationsRows(row.items || [row])) guardMove(item.item,-(Number(item.qty)||0));
  }
  // Arrays preserve human-readable item names, including names invalid as RTDB keys.
  return {
    central:Object.entries(central).flatMap(([item,locations])=>Object.entries(locations).map(([location,qty])=>({item,location,qty}))),
    guard:Object.entries(guard).map(([item,qty])=>({item,qty:Math.max(0,qty)}))
  };
}

function operationsAssignments(legacy, separatedOnly=false) {
  const assignments = {};
  const departed=new Set(operationsRows(legacy.separated).map(row=>operationsEin(row.empId)));
  const allowedSupervisor = ein => !departed.has(ein) && !legacy.deletedEins?.[ein]?.deleted
    && !operationsRows(legacy.allowedEins).some(row=>operationsEin(row.ein)===ein && row.approved===false);
  for (const flow of operationsRows(legacy.workerFlows)) {
    const emp = operationsEin(flow.empEin);
    if (!emp || (separatedOnly ? !departed.has(emp) : !allowedSupervisor(emp)) || flow.status && flow.status!=='Approved') continue;
    const supervisors = flow.supervisors
      ? operationsRows(flow.supervisors).map(row=>operationsEin(row.ein))
      : String(flow.supEin||'').split(',').map(operationsEin);
    for (const id of supervisors) if (id && allowedSupervisor(id)) (assignments[id] ||= {})[emp]=true;
  }
  return assignments;
}

function operationsDutyWindow(row) {
  const start = Date.parse(row.date+'T00:00:00+06:00');
  if (!Number.isFinite(start)) return null;
  const saysNight = row.shift === 'Night' || (!row.shift &&
    (/^(?:0?[6-9]|1[01]):\d\d.*PM/i.test(row.start || '') || /^(?:1[89]|2[0-3]|0[0-5]):\d\d$/.test(row.start || '')));
  return {start, inBefore:start+operationsDay, outBefore:start+(saysNight?2:1)*operationsDay};
}

function operationsEmployeeBalances(legacy, accounts) {
  const result={};
  for(const account of operationsRows(accounts).filter(row=>row.active===true)){
    const ein=operationsEin(account.ein);
    if(!ein || operationsRows(legacy.separated).some(row=>operationsEin(row.empId)===ein) || legacy.deletedEins?.[ein]?.deleted)continue;
    const profile=legacy.personalProfiles?.[ein];
    const joined=(!profile?.status||profile.status==='Approved')&&/^\d{4}-\d{2}-\d{2}$/.test(profile?.joined||'') ? profile.joined : '';
    const person=operationsRows(legacy.allowedEins).find(row=>operationsEin(row.ein)===ein);
    result[ein]={name:person?.name||account.name||'',joined,leaveYears:{},items:[]};
  }
  for(const row of operationsRows(legacy.leaves)){
    const holder=result[operationsEin(row.empId)];
    if(!holder || row.status!=='Approved'||!['C/L','S/L','LWP'].includes(row.type))continue;
    const from=Date.parse(row.from+'T00:00:00Z'),to=Date.parse(row.to+'T00:00:00Z');
    if(!Number.isFinite(from)||!Number.isFinite(to)||from>to)continue;
    const first=new Date(from).getUTCFullYear(),last=new Date(to).getUTCFullYear();
    for(let year=first;year<=last;year++){
      const count=(Math.min(to,Date.UTC(year,11,31))-Math.max(from,Date.UTC(year,0,1)))/operationsDay+1;
      const used=holder.leaveYears[year] ||= {casual:0,sick:0,unpaid:0};
      used[{'C/L':'casual','S/L':'sick','LWP':'unpaid'}[row.type]]+=count;
    }
  }
  const totals=new Map();
  function move(ein,item,qty){
    if(!result[ein] || !item || !qty)return;
    if(!totals.has(ein))totals.set(ein,new Map());
    const list=totals.get(ein);
    list.set(item,(list.get(item)||0)+qty);
  }
  for(const row of operationsRows(legacy.uniforms).filter(operationsApproved)){
    const ein=operationsEin(row.empId);
    for(const [item,key] of Object.entries(handoverFields))move(ein,item,Number(row[key])||0);
    move(ein,row.otherItemName||row.guardStockItem||'অন্যান্য আইটেম',Number(row.other)||0);
  }
  for(const row of operationsRows(legacy.clothingDeposits).filter(operationsApproved)){
    if(!row.separationReceipt||row.approvedBy||row.enteredBy==='Riaz Hosen')move(operationsEin(row.empEin),row.item,-(Number(row.qty)||0));
  }
  for(const [ein,items] of totals)result[ein].items=[...items].map(([item,qty])=>({item,qty:Math.max(0,qty)}));
  return result;
}

function operationsLeaveDisplay(own,year){
  const yearJoined=Number((own.joined||'').slice(0,4));
  const month=Number((own.joined||'').slice(5,7));
  const allocated=yearJoined&&month&&year===yearJoined?Math.round(1000*(13-month)/12)/100:year<yearJoined?0:10;
  const used=own.leaveYears?.[year]||{};
  const remaining=value=>Math.max(0,Math.round((allocated-(Number(value)||0))*100)/100);
  return {casual:remaining(used.casual),sick:remaining(used.sick),unpaid:Number(used.unpaid)||0};
}

function syncOperationsState(data) {
  const legacy = data?.shakti_erp_db;
  if (!legacy) throw Error('পুরনো ডেটাবেস পাওয়া যায়নি।');
  const access = data.securityAccessV2 ||= {};
  const operations = access.operations ||= {};
  const duties = {}, publicDuties = {};
  for (const row of operationsRows(legacy.duties)) {
    const ein=operationsEin(row.empId), id=String(row.id ?? '');
    if (!ein || !/^\d+$/.test(id) || !['ChartApproved','Approved'].includes(row.status)) continue;
    const window = operationsDutyWindow(row);
    if (!window) continue;
    const punches=operations.punches?.[ein]?.[id] || {};
    for (const type of ['in','out']) {
      const key=type==='in'?'checkIn':'checkOut', stamped=punches[type];
      const cutoff=type==='in'?window.inBefore:window.outBefore;
      if (row[key+'Time'] || row.attendanceFinalApproved===true ||
          !Number.isFinite(stamped) || stamped<window.start || stamped>=cutoff ||
          (type==='out' && (!row.checkInTime || (Number.isFinite(punches.in) && stamped<punches.in)))) continue;
      row[key+'Time']=operationsTime(stamped);
      row[key+'Date']=operationsDate(stamped);
      row.firebasePunches={...row.firebasePunches,[type]:stamped};
    }
    const dutyInfo={ein,date:row.date,place:row.place||'',shift:row.shift||'Day',name:row.name||ein};
    publicDuties[id]=dutyInfo;
    if (operationsRows(legacy.separated).some(value=>operationsEin(value.empId)===ein) || legacy.deletedEins?.[ein]?.deleted ||
        operationsRows(legacy.allowedEins).some(value=>operationsEin(value.ein)===ein && value.approved===false)) continue;
    (duties[ein] ||= {})[id]={...dutyInfo,...window,final:row.attendanceFinalApproved===true,
      checkInTime:row.checkInTime||'',checkOutTime:row.checkOutTime||''};
  }
  const offdays={};
  for(const row of operationsRows(legacy.offdays).filter(operationsApproved)){
    const ein=operationsEin(row.empId), id=String(row.id ?? '');
    if(ein && /^\d+$/.test(id)) (offdays[ein] ||= {})[id]={weekday:row.englishDay};
  }
  const assignments = operationsAssignments(legacy);
  const supervisorDuties = {};
  for (const account of operationsRows(access.accounts)) {
    if (account.role !== 'supervisor' || account.active !== true) continue;
    const ein = operationsEin(account.ein);
    if (!ein) continue;
    supervisorDuties[ein] = Object.fromEntries(Object.entries(publicDuties).filter(([,row])=>
      row.ein === ein || assignments[ein]?.[row.ein] === true));
  }
  const publishedCharts = {};
  const activeAccounts = operationsRows(access.accounts).filter(account=>account.active===true);
  const excluded = new Set(operationsRows(legacy.separated).map(row=>operationsEin(row.empId)));
  const approved = new Map(operationsRows(legacy.allowedEins).map(row=>[operationsEin(row.ein),row]));
  const blocked = ein=>excluded.has(ein) || legacy.deletedEins?.[ein]?.deleted ||
    Boolean(legacy.suspendedEins?.[ein]) || approved.get(ein)?.approved === false;
  for (const account of activeAccounts) {
    if (!['employee','supervisor'].includes(account.role)) continue;
    const ein = operationsEin(account.ein);
    if (!ein || blocked(ein)) continue;
    const allowed = subject=>Boolean(subject && !blocked(subject) &&
      (subject===ein || (account.role==='supervisor' && assignments[ein]?.[subject]===true)));
    const rows = collection=>operationsRows(legacy[collection]).filter(row=>allowed(operationsEin(row.empId)));
    const identity = row=>({empId:operationsEin(row.empId), name:row.name||approved.get(operationsEin(row.empId))?.name||''});
    publishedCharts[ein]={
      ready:true,
      duties:rows('duties').filter(row=>['ChartApproved','Approved'].includes(row.status)).map(row=>({
        ...identity(row),date:row.date||'',shift:row.shift||'',type:row.type||'',subType:row.subType||'',
        start:row.start||'',end:row.end||'',place:row.place||'',status:row.status,
        note:row.note||'',earlyLeave:row.earlyLeave||'',isOffdayDuty:row.isOffdayDuty===true
      })),
      offdays:rows('offdays').filter(row=>row.status==='Approved').map(row=>({
        ...identity(row), englishDay:row.englishDay||'',status:row.status
      })),
      leaves:rows('leaves').filter(row=>row.status==='Approved').map(row=>({
        ...identity(row), from:row.from||'',to:row.to||'',type:row.type||'',status:row.status
      }))
    };
  }
  operations.views={publishedCharts,duties,publicDuties,supervisorDuties,offdays,personal:operationsEmployeeBalances(legacy,access.accounts),stock:operationsStock(legacy),assignments,separationAssignments:operationsAssignments(legacy,true),
    backdate:Object.fromEntries(Object.entries(legacy.backdatePermissions||{}).filter(([ein,row])=>
      row?.active===true && operationsRows(legacy.allowedEins).some(permit=>operationsEin(permit.ein)===ein && permit.approved!==false) &&
      !operationsRows(legacy.separated).some(person=>operationsEin(person.empId)===ein)).map(([ein])=>[ein,true]))};
  return data;
}

function operationsRecordId(rows, proposed) {
  const ids=new Set(operationsRows(rows).map(value=>String(value.id)));
  while(ids.has(String(proposed))) proposed++;
  return proposed;
}
function operationsClothingItems(values) {
  const items=operationsRows(values);
  if(!items.length || new Set(items.map(row=>row.item)).size!==items.length ||
      items.some(row=>!row.item?.trim()||!Number.isInteger(row.qty)||row.qty<1)) {
    throw Error('প্রতিটি আইটেম একবার বেছে সঠিক পরিমাণ দিন।');
  }
  return items;
}
function operationsEvidence(value) {
  if(!value.location?.trim()||!['usable','unusable'].includes(value.condition)) {
    throw Error('অবস্থান ও ব্যবহারযোগ্যতা লিখুন।');
  }
  return {currentLocation:value.location.trim(),itemCondition:value.condition};
}

function approveOperationsRequest(data, uid, id, options) {
  const legacy=data?.shakti_erp_db;
  const access=data?.securityAccessV2;
  const operations=access?.operations;
  const entry=operations?.requests?.[uid]?.[id];
  const account=access?.accounts?.[uid];
  if (!legacy || !entry?.request || entry.decision || account?.role!=='supervisor' || account.active!==true) {
    throw Error('অপেক্ষমাণ আবেদন বা সক্রিয় সুপারভাইজার পাওয়া যায়নি।');
  }
  const request=entry.request;
  const actor=operationsEin(account.ein);
  const dateNote=options.date;
  let collection, row, linkedUniform, receiptRows;
  const assignments=operationsAssignments(legacy)[actor] || {};
  const activeWorker = ein => operationsRows(access.accounts).find(value=>value.ein===ein && value.active===true &&
    !operationsRows(legacy.separated).some(leaver=>operationsEin(leaver.empId)===ein) && !legacy.deletedEins?.[ein]?.deleted &&
    !operationsRows(legacy.allowedEins).some(permit=>operationsEin(permit.ein)===ein&&permit.approved===false));
  const allowedWorker = ein => (actor===ein || assignments[ein]) && activeWorker(ein);
  const workerName = (ein,worker) => worker?.name || ein;
  if (request.type==='duty') {
    const emp=operationsEin(request.ein);
    const target=allowedWorker(emp);
    if(!emp||!target)throw Error('কর্মী সক্রিয় নেই বা এই সুপারভাইজারের Worker Flow-তে নেই।');
    const date=Date.parse(request.date+'T00:00:00Z');
    if (!Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==request.date) throw Error('ডিউটির তারিখ যাচাই করুন।');
    const backdated=request.date<dateNote;
    if (backdated && (!legacy.backdatePermissions?.[actor]?.active || !request.dutyNote?.trim() ||
        !operationsRows(legacy.allowedEins).some(value=>operationsEin(value.ein)===actor&&value.approved!==false) ||
        operationsRows(legacy.separated).some(value=>operationsEin(value.empId)===actor) || legacy.deletedEins?.[actor]?.deleted)) {
      throw Error('ব্যাকডেট এন্ট্রির অনুমতি ও কারণ যাচাই করুন।');
    }
    const extra=request.dutyType==='Extra';
    if (extra && (!opsExtraTypes.includes(request.subType) || !request.dutyNote?.trim() ||
        ![request.start,request.end].every(value=>/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value||'')) || request.start===request.end)) {
      throw Error('অতিরিক্ত ডিউটির ধরন, সময় ও কারণ যাচাই করুন।');
    }
    if (!opsDutyPlaces.includes(request.place) || (request.place==='অন্যান্য'&&!request.description?.trim()) ||
        !['Day','Night'].includes(request.shift)) throw Error('ডিউটির স্থান ও শিফট যাচাই করুন।');
    const weekday=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long'}).format(date);
    if (!extra && (operationsRows(legacy.govtHolidays).some(value=>operationsApproved(value)&&value.date<=request.date&&(value.endDate||value.date)>=request.date) ||
        operationsRows(legacy.leaves).some(value=>operationsApproved(value)&&operationsEin(value.empId)===emp&&value.from<=request.date&&value.to>=request.date) ||
        operationsRows(legacy.offdays).some(value=>operationsApproved(value)&&operationsEin(value.empId)===emp&&value.englishDay===weekday))) {
      throw Error('সরকারি ছুটি, অনুমোদিত ছুটি বা অফডেতে জেনারেল ডিউটি দেওয়া যাবে না।');
    }
    const matching=operationsRows(legacy.duties).filter(value=>operationsEin(value.empId)===emp&&value.date===request.date&&value.status!=='Rejected');
    if (matching.some(value=>extra ? value.type==='Extra'&&value.start===request.start&&value.end===request.end&&value.shift===request.shift : value.type==='General')) {
      throw Error('ওই তারিখে কর্মীর জেনারেল ডিউটি ইতোমধ্যে আছে।');
    }
    const night=request.shift==='Night';
    collection='duties';
    row={type:extra?'Extra':'General',empId:emp,name:target.name||emp,date:request.date,dayName:weekday,
      place:request.place==='অন্যান্য'?'অন্যান্য — '+request.description.trim():request.place,shift:request.shift,
      start:extra?request.start:night?'19:30':'07:30',end:extra?request.end:night?'07:30':'19:30',status:'ChartApproved',
      attendanceFinalApproved:false,checkInTime:'',checkOutTime:'',note:[request.dutyNote,options.note].filter(Boolean).join(' | '),
      enteredBy:account.name||actor,enteredByEin:actor,...(backdated?{backdated:true}:{}),...(extra?{subType:request.subType}:{})};
    const relief=request.relief;
    if(relief){
      const reliefEin=operationsEin(relief.ein);
      const reliefWorker=reliefEin && assignments[reliefEin] && activeWorker(reliefEin);
      const timePattern=/^([01][0-9]|2[0-3]):[0-5][0-9]$/;
      if(extra||!reliefWorker||reliefEin===emp||!(relief.early||relief.start)||!(relief.end||relief.proof?.trim())||
         [relief.early,relief.start,relief.end].some(value=>value&&!timePattern.test(value))) {
        throw Error('বদলী কর্মীর Worker Flow, সময় বা প্রমাণ যাচাই করুন।');
      }
      Object.assign(row,{earlyLeaveTime:relief.early||'',reliefEmpId:reliefEin,reliefName:workerName(reliefEin,reliefWorker),
        reliefStartTime:relief.start||'',reliefEndTime:relief.end||'',reliefProof:relief.proof||''});
    }
  } else if (request.type==='stock') {
    const {action,item,qty,fromLoc,toLoc,sender,receiver}=request;
    if (!['Add','Transfer'].includes(action)||!opsCentralItems.includes(item)||!opsLocations.includes(toLoc)||!Number.isInteger(qty)||qty<1) {
      throw Error('স্টক আইটেম, অবস্থান বা পরিমাণ ঠিক নেই।');
    }
    if (action==='Transfer') {
      if (!opsLocations.includes(fromLoc)||fromLoc===toLoc||!sender?.trim()||!receiver?.trim()) throw Error('স্থানান্তরের তথ্য ঠিক নেই।');
      const balance=operationsStock(legacy).central.find(value=>value.item===item&&value.location===fromLoc)?.qty||0;
      if (qty>balance) throw Error('উৎসের স্টকে পর্যাপ্ত আইটেম নেই।');
    }
    collection='stockLogs';
    row={action,item,qty,toLoc,status:'Approved',enteredBy:account.name||actor,approvedAt:dateNote,adminActionNote:options.note,
      ...(action==='Transfer'?{fromLoc,sender,receiver}:{})};
  } else if (request.type==='guardStock') {
    const {item,qty,location,condition}=request;
    if(!item?.trim()||!location?.trim()||!['usable','unusable'].includes(condition)||!Number.isInteger(qty)||qty<1) {
      throw Error('গার্ড স্টকের আইটেম, পরিমাণ, অবস্থান ও ব্যবহারযোগ্যতা যাচাই করুন।');
    }
    collection='clothingStockIn';
    row={item,qty,date:dateNote,currentLocation:location,itemCondition:condition,note:options.note,
      enteredBy:account.name||actor,enteredByEin:actor,status:'Approved',approvedAt:dateNote,approvedBy:'Admin'};
  } else if (request.type==='offday') {
    const ein=operationsEin(request.ein), worker=allowedWorker(ein);
    if(!worker||!opsWeekdays.includes(request.weekday))throw Error('কর্মীর Worker Flow ও অফডের বার যাচাই করুন।');
    if(operationsRows(legacy.offdays).some(value=>operationsEin(value.empId)===ein&&value.englishDay===request.weekday&&value.status!=='Rejected')){
      throw Error('এই কর্মীর এই বারে অফডে আগেই আছে।');
    }
    collection='offdays';
    row={empId:ein,name:workerName(ein,worker),englishDay:request.weekday,enteredBy:account.name||actor,status:'Approved',approvedAt:dateNote};
  } else if (request.type==='guardIssue') {
    const ein=operationsEin(request.ein), worker=allowedWorker(ein);
    if(!worker || !request.item?.trim() || !Number.isInteger(request.qty)||request.qty<1||!request.details?.trim()){
      throw Error('ইস্যুর কর্মী, আইটেম, পরিমাণ ও বিবরণ যাচাই করুন।');
    }
    const meta=operationsEvidence(request);
    const available=operationsStock(legacy).guard.find(item=>item.item===request.item)?.qty||0;
    if(request.qty>available)throw Error('গার্ড স্টকে পর্যাপ্ত পরিমাণ নেই।');
    const name=workerName(ein,worker), key=Object.hasOwn(handoverFields,request.item)?handoverFields[request.item]:'';
    const uniformId=operationsRecordId(legacy.uniforms,options.localId);
    collection='guardStockIssues';
    row={...meta,empId:ein,empName:name,item:request.item,qty:request.qty,details:request.details,dateAdded:dateNote,
      dateIssued:dateNote,status:'Approved',approvedAt:dateNote,linkedUniformId:uniformId,enteredBy:account.name||actor};
    linkedUniform={...meta,id:uniformId,firebaseRequestId:id,name,empId:ein,date:dateNote,
      ...(key?{[key]:request.qty}:{other:request.qty,otherItemName:request.item,otherDesc:request.item+': '+request.qty}),
      guardStockItem:request.item,issueDetails:request.details,fromGuardStock:true,enteredBy:account.name||actor,status:'Approved'};
  } else if (request.type==='handover') {
    const ein=operationsEin(request.ein), items=operationsClothingItems(request.items);
    const leaver=operationsRows(legacy.separated).find(value=>operationsEin(value.empId)===ein);
    if(!leaver || !request.details?.trim())throw Error('বিদায়ী কর্মী ও বুঝে নেওয়ার মন্তব্য যাচাই করুন।');
    const meta=operationsEvidence(request);
    const other=items.filter(item=>!Object.hasOwn(handoverFields,item.item));
    if(other.length>1)throw Error('অন্যান্য আইটেম আলাদা হ্যান্ডওভার এন্ট্রিতে দিন।');
    collection='clothingHandovers';
    row={...meta,date:dateNote,empId:ein,empName:leaver.name||ein,receiverName:account.name||actor,receiverEin:actor,
      ackNote:request.details,returnedToStore:false,enteredBy:account.name||actor,status:'Approved',approvedAt:dateNote,
      ...Object.fromEntries(items.filter(item=>Object.hasOwn(handoverFields,item.item)).map(item=>[handoverFields[item.item],item.qty])),
      ...(other.length?{other:other[0].qty,otherDesc:other[0].item,otherItemName:other[0].item}:{})};
  } else if (request.type==='separationReceipt') {
    const ein=operationsEin(request.ein), items=operationsClothingItems(request.items);
    const leaver=operationsRows(legacy.separated).find(value=>operationsEin(value.empId)===ein);
    const assigned=operationsAssignments(legacy,true)[actor]?.[ein];
    if(!leaver||!assigned)throw Error('বিদায়ী কর্মীর Worker Flow যাচাই করুন।');
    const metadata=operationsEvidence(request);
    const existing=operationsRows(legacy.clothingDeposits);
    if(items.some(item=>existing.some(record=>record.separationReceipt&&record.status!=='Rejected'&&
      operationsEin(record.empEin)===ein&&record.item===item.item)))throw Error('কোনো আইটেম ইতোমধ্যে বিদায়ী রসিদে গ্রহণ করা হয়েছে।');
    if(items.some(item=> !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(item.photo||'')||item.photo.length>1500000)) {
      throw Error('প্রতিটি আইটেমের লাইভ ক্যামেরার ছবি দিন।');
    }
    collection='clothingDeposits';
    receiptRows=items.map((item, index)=>({...metadata,id:'SEP-'+id+'-'+index,receiptId:'SEP-'+id,separationReceipt:true,
      empEin:ein,empName:leaver.name||ein,designation:leaver.designation||'',item:item.item,qty:item.qty,photo:item.photo,
      date:dateNote,approvedAt:dateNote,approvedBy:'Admin',enteredBy:account.name||actor,enteredByEin:actor,
      reason:'বিদায়ী কর্মীর পোশাক / আইডি কার্ড গ্রহণ',details:'লাইভ ক্যামেরায় প্রমাণসহ গ্রহণ',status:'Approved',firebaseRequestId:id}));
  } else if (request.type==='disposal') {
    const items=operationsClothingItems(request.items), meta=operationsEvidence(request);
    if(!request.reason?.trim()||!request.details?.trim()||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(request.photo||'')||
        request.photo.length>1500000)throw Error('নষ্ট করার কারণ, বিবরণ ও ছবি দিতে হবে।');
    const available=operationsStock(legacy).guard;
    if(items.some(item=>item.qty>(available.find(row=>row.item===item.item)?.qty||0)))throw Error('গার্ড স্টকে পর্যাপ্ত পরিমাণ নেই।');
    collection='clothingDisposals';
    row={...meta,date:dateNote,items,item:items.map(value=>value.item).join(', '),qty:items.reduce((sum,item)=>sum+item.qty,0),
      reason:request.reason,details:request.details,photo:request.photo,enteredBy:account.name||actor,enteredByEin:actor,
      status:'Approved',approvedBy:'Admin',approvedAt:dateNote,adminAction:options.note};
  } else throw Error('আবেদনের ধরন ঠিক নেই।');
  const previous=operationsRows(legacy[collection]);
  const legacyId=operationsRecordId(previous,options.localId);
  legacy[collection]=[...(receiptRows||[{...row,id:legacyId,firebaseRequestId:id}]),...previous];
  if(linkedUniform) legacy.uniforms=[linkedUniform,...operationsRows(legacy.uniforms)];
  entry.decision={status:'Approved',note:options.note,at:options.timestamp};
  return syncOperationsState(data);
}
