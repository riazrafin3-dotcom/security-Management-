'use strict';

let selectedOperation;
let operationsUid = '';
const targetDay = () => operationsDate(Date.now());
function setOptions(id, values) {
  $(id).replaceChildren(...values.map(value=>new Option(value,value)));
}
setOptions('opsPlace',opsDutyPlaces);
setOptions('opsExtraType',opsExtraTypes);
setOptions('opsItem',opsCentralItems);
setOptions('opsDestination',opsLocations);
setOptions('opsSource',opsLocations);
setOptions('opsWeekday',opsWeekdays);
function operationsClothingRow() {
  const row=document.createElement('p');
  const item=document.createElement('input');
  item.placeholder='আইটেম';
  item.setAttribute('aria-label','আইটেমের নাম');
  item.maxLength=120;
  item.required=true;
  const qty=document.createElement('input');
  qty.type='number';
  qty.min=1;
  qty.step=1;
  qty.value=1;
  qty.required=true;
  qty.setAttribute('aria-label','আইটেমের পরিমাণ');
  row.append(item,qty);
  if($('opsClothingItems').children.length)addButton(row,'আইটেম বাদ দিন',()=>row.remove());
  $('opsClothingItems').append(row);
}
function resetClothingFields(){
  const type=$('opsClothingType').value;
  const disposal=type==='disposal';
  $('opsClothingItems').replaceChildren();
  operationsClothingRow();
  $('opsMoreItems').hidden=type==='guardIssue';
  $('opsClothingEinLabel').hidden=$('opsClothingEin').hidden=disposal;
  $('opsClothingEin').required=!disposal;
  $('opsDisposalEvidence').hidden=!disposal;
  $('opsDisposalReason').required=$('opsDisposalPhoto').required=disposal;
}
$('opsClothingType').onchange=resetClothingFields;
$('opsMoreItems').onclick=operationsClothingRow;
resetClothingFields();
$('opsDutyType').onchange = () => {
  const extra=$('opsDutyType').value==='Extra';
  $('opsExtraFields').hidden=!extra;
  $('opsExtraFrom').required=$('opsExtraTo').required=extra;
};
$('opsPlace').onchange = () => {
  const custom=$('opsPlace').value==='অন্যান্য';
  $('opsDescription').hidden=$('opsDescriptionLabel').hidden=!custom;
  $('opsDescription').required=custom;
};
$('opsAction').onchange = () => {
  const transfer=$('opsAction').value==='Transfer';
  $('opsTransferFields').hidden=!transfer;
  $('opsSender').required=$('opsReceiver').required=transfer;
};

window.addEventListener('security-session-start', () => {
  operationsUid=auth.currentUser?.uid || '';
  $('operations').hidden=false;
  $('opsSupervisor').hidden=session.role!=='supervisor';
  $('opsAdmin').hidden=session.role!=='admin';
  $('opsEmployee').hidden=session.role!=='employee';
  $('opsDate').min=$('opsDate').value=targetDay();
  if(session.role==='supervisor'){
    void opsAccess('views/backdate/'+session.ein).then(enabled=>{
      if(enabled===true)$('opsDate').removeAttribute('min');
    }).catch(error=>status(error.message));
  }
  void refreshOperations().catch(error=>status(error.message));
});

const opsAccess = (path,method,value) => access('operations/'+path,method,value);
const opsItem = text => {
  const li=document.createElement('li');
  li.textContent=text;
  return li;
};
function renderStaffTable(id, columns, rows) {
  let container = $(id);
  if (container.tagName === 'UL') {
    const wrapper = document.createElement('div');
    wrapper.id = id;
    wrapper.hidden = container.hidden;
    wrapper.style.overflowX = 'auto';
    container.replaceWith(wrapper);
    container = wrapper;
  }
  const table = document.createElement('table');
  table.style.cssText = 'width:100%;border-collapse:collapse;text-align:left';
  const heading = table.createTHead().insertRow();
  for (const label of columns) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.style.cssText = 'padding:8px;background:#e2edff;border:1px solid #b7c6e2';
    cell.textContent = label;
    heading.append(cell);
  }
  const body = table.createTBody();
  for (const [index, values] of rows.entries()) {
    const row = body.insertRow();
    for (const value of [new Intl.NumberFormat('bn-BD').format(index + 1), ...values]) {
      const cell = row.insertCell();
      cell.style.cssText = 'padding:8px;border:1px solid #b7c6e2';
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value == null || value === '' ? '—' : String(value);
    }
  }
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = columns.length;
    cell.textContent = 'কোনো তথ্য পাওয়া যায়নি।';
    cell.style.padding = '8px';
  }
  container.replaceChildren(table);
}
let publishedRecords;
$('opsChartDate').value = operationsDate(Date.now() + 86400000);
$('opsChartDate').onchange = renderPublishedChart;
$('opsChartSearch').oninput = renderPublishedChart;

function renderPublishedChart() {
  const date = $('opsChartDate').value;
  const search = $('opsChartSearch').value.replace(/[^0-9]/g, '');
  const ready = publishedRecords?.ready === true;
  const records = Object.fromEntries(['duties','offdays','leaves'].map(key=>[key,operationsRows(publishedRecords?.[key])]));
  const {duties,offdays,leaves,weekday}=selectPublishedChart(records,date,search,()=>false);
  $('opsChartOffdayStatus').textContent = ready ? '' : 'প্রকাশিত চার্টের তথ্য এখনো সমন্বয় হয়নি।';
  $('opsChartOffdays').hidden = !ready;
  $('opsChart').hidden = !ready;
  renderStaffTable('opsChart', ['সিরিয়াল নং','কর্মী ও আইডি','শিফট ও ধরন','ডিউটির স্থান / বিবরণ','সময় ও অবস্থা'],
    duties.map(row=>[
      [row.name,row.empId].filter(Boolean).join(' · '),
      [row.shift && row.shift+' Shift',row.type==='Extra' ? row.subType||'অতিরিক্ত ডিউটি' : 'জেনারেল ডিউটি',
        row.isOffdayDuty ? 'অফডে ডিউটি' : ''].filter(Boolean).join(' · '),
      [row.place,row.note,row.earlyLeave].filter(Boolean).join(' · '),
      [[row.start,row.end].filter(Boolean).join(' → '),
        row.status==='ChartApproved' ? 'Chart Approved (ফাইনাল বাকি)' : 'ফাইনাল অনুমোদিত'].filter(Boolean).join(' · ')
    ]));
  renderStaffTable('opsChartOffdays', ['সিরিয়াল নং','কর্মী ও আইডি','ধরন','বার ও বিবরণ'], [
    ...offdays.map(row=>[[row.name,row.empId].filter(Boolean).join(' · '),'সাপ্তাহিক অফডে',weekday]),
    ...leaves.map(row=>[[row.name,row.empId].filter(Boolean).join(' · '),'অনুমোদিত ছুটি',[weekday,row.type].filter(Boolean).join(' · ')])
  ]);
}

async function refreshOperations() {
  const chartQuery = opsAccess('views/publishedCharts/'+session.ein).catch(error => {
    if (String(error.code).toLowerCase() === 'permission_denied') return null;
    throw error;
  });
  const queries=[chartQuery,opsAccess('views/stock/guard'),
    session.role==='employee' ? Promise.resolve(null) : opsAccess('views/stock/central')];
  if (session.role==='admin') queries.push(opsAccess('requests'));
  else if (session.role==='supervisor') queries.push(opsAccess('requests/'+operationsUid));
  else queries.push(opsAccess('views/duties/'+session.ein),opsAccess('punches/'+session.ein),opsAccess('views/offdays/'+session.ein),opsAccess('views/personal/'+session.ein));
  const [chart,guardStock,centralStock,scoped,punches,offdays,personal]=await Promise.all(queries);
  publishedRecords = chart;
  renderPublishedChart();
  $('opsBalances').replaceChildren(...[...operationsRows(guardStock),...operationsRows(centralStock)].map(row=>
    opsItem(row.item+(row.location?' · '+row.location:'')+' · '+row.qty)));
  if (session.role==='employee') {
    $('opsRequests').replaceChildren();
    if(personal){
      const year=Number(targetDay().slice(0,4));
      const balance=operationsLeaveDisplay(personal,year);
      $('opsLeaveBalance').textContent=year+' · নৈমিত্তিক: '+balance.casual+' দিন · অসুস্থ: '+balance.sick+' দিন · বিনা বেতনে ব্যবহৃত: '+balance.unpaid+' দিন';
      $('opsPersonalUniforms').replaceChildren(...operationsRows(personal.items).map(row=>opsItem(row.item+' · '+row.qty)));
    } else {
      $('opsLeaveBalance').textContent='তথ্য সমন্বয় হলে ব্যালেন্স দেখা যাবে।';
      $('opsPersonalUniforms').replaceChildren();
    }
    $('opsOffdays').replaceChildren(...operationsRows(offdays).map(row=>opsItem(row.weekday)));
    const punchRows = Object.entries(scoped||{}).map(([id,row])=>{
      const recorded=punches?.[id];
      const hasIn=Boolean(row.checkInTime||recorded?.in);
      const hasOut=Boolean(row.checkOutTime||recorded?.out);
      const now=Date.now();
      const actions = document.createElement('div');
      if(!row.final && now>=row.start){
        if(!hasIn&&now<row.inBefore)addButton(actions,'উপস্থিতি দিন',()=>submitOperationsPunch(id,'in'));
        if(hasIn&&!hasOut&&now<row.outBefore)addButton(actions,'ডিউটি শেষ',()=>submitOperationsPunch(id,'out'));
      }
      return [row.date,row.place,hasIn?'উপস্থিত':'হাজিরা বাকি',hasOut?'ডিউটি শেষ':'আউট বাকি',actions];
    });
    renderStaffTable('opsPunches', ['ক্রম','তারিখ','পোস্ট','হাজিরা','ডিউটি শেষ','কাজ'], punchRows);
    return;
  }
  const groups=session.role==='admin'?Object.entries(scoped||{}):[[operationsUid,scoped||{}]];
  $('opsRequests').replaceChildren(...groups.flatMap(([uid,rows])=>Object.entries(rows||{}).filter(([,row])=>row.request).map(([id,row])=>{
    const r=row.request;
    const summary=r.type==='duty'?[r.date,r.ein,r.dutyType,r.shift,r.place,r.description,r.relief ? 'বদলী: '+r.relief.ein : '']:
      r.type==='offday'?['অফডে',r.ein,r.weekday]:
      r.items?[r.type,r.ein,...operationsRows(r.items).map(item=>item.item+' × '+item.qty),r.location]:
      [r.type,r.ein,r.item,r.qty,r.action,r.fromLoc,r.toLoc,r.location];
    const li=opsItem(summary.filter(Boolean).join(' · ')+' · '+(row.decision?'অনুমোদিত':'অপেক্ষমাণ'));
    if(session.role==='admin'&&!row.decision)addButton(li,'অপারেশন অনুমোদন করুন',()=>{
      selectedOperation={uid,id};
      $('opsDecision').reset();
      $('opsDecision').hidden=false;
    });
    return li;
  })));
}

function submitOperationsPunch(id,type) {
  return run(async()=>{
    if(session.role!=='employee')return;
    await opsAccess('punches/'+session.ein+'/'+id+'/'+type,'PUT',firebase.database.ServerValue.TIMESTAMP);
    await refreshOperations();
    return type==='in'?'উপস্থিতি সংরক্ষিত হয়েছে।':'ডিউটি শেষের সময় সংরক্ষিত হয়েছে।';
  });
}
$('opsRefresh').onclick = event => run(refreshOperations,event.currentTarget);

async function submitOperationsRequest(request) {
  if(session.role!=='supervisor')return;
  await opsAccess('requests/'+operationsUid+'/'+crypto.randomUUID()+'/request','PUT',request);
  await refreshOperations();
  return 'Admin অনুমোদনের জন্য পাঠানো হয়েছে।';
}
bindForm('opsDuty', ()=>{
  const place=$('opsPlace').value;
  const request={type:'duty',ein:$('opsEin').value.trim(),date:$('opsDate').value,shift:$('opsShift').value,place};
  const note=$('opsDutyNote').value.trim(), extra=$('opsDutyType').value==='Extra';
  request.dutyType=extra?'Extra':'General';
  if(note)request.dutyNote=note;
  if((extra||request.date<targetDay())&&!note)throw Error('অতিরিক্ত বা ব্যাকডেট ডিউটির কারণ দিন।');
  if(extra){
    request.subType=$('opsExtraType').value;
    request.start=$('opsExtraFrom').value;
    request.end=$('opsExtraTo').value;
    if(!request.start||!request.end||request.start===request.end)throw Error('ডিউটির সঠিক শুরু ও শেষ সময় দিন।');
  }
  if(place==='অন্যান্য'){
    const description=$('opsDescription').value.trim();
    if(!description)throw Error('অন্যান্য পোস্টের বিবরণ দিন।');
    request.description=description;
  }
  const relief={ein:$('opsReliefEin').value.trim(),early:$('opsReliefEarly').value,start:$('opsReliefStart').value,end:$('opsReliefEnd').value,proof:$('opsReliefProof').value.trim()};
  if(Object.values(relief).some(Boolean)){
    if(extra||!relief.ein||!(relief.early||relief.start)||!(relief.end||relief.proof)){
      throw Error('জেনারেল ডিউটির জন্য বদলী EIN, সময় ও প্রমাণ লিখুন।');
    }
    request.relief=Object.fromEntries(Object.entries(relief).filter(([,value])=>Boolean(value)));
  }
  return submitOperationsRequest(request);
});
bindForm('opsStock', ()=>{
  const action=$('opsAction').value;
  const request={type:'stock',action,item:$('opsItem').value,toLoc:$('opsDestination').value,qty:Number($('opsQty').value)};
  if(action==='Transfer'){
    request.fromLoc=$('opsSource').value;
    request.sender=$('opsSender').value.trim();
    request.receiver=$('opsReceiver').value.trim();
    if(request.fromLoc===request.toLoc||!request.sender||!request.receiver)throw Error('উৎস, গন্তব্য, প্রেরক ও গ্রহীতা যাচাই করুন।');
  }
  return submitOperationsRequest(request);
});
bindForm('opsGuardStock',()=>{
  const request={type:'guardStock',item:$('opsGuardItem').value.trim(),qty:Number($('opsGuardQty').value),
    location:$('opsGuardLocation').value.trim(),condition:$('opsGuardCondition').value};
  if(!request.item||!request.location)throw Error('আইটেম ও অবস্থান লিখুন।');
  return submitOperationsRequest(request);
});
bindForm('opsOffday',()=>{
  return submitOperationsRequest({type:'offday',ein:$('opsOffdayEin').value.trim(),weekday:$('opsWeekday').value});
});
bindForm('opsClothing',async()=>{
  const type=$('opsClothingType').value;
  const items=[...$('opsClothingItems').children].map(row=>{
    const [name,quantity]=row.querySelectorAll('input');
    return {item:name.value.trim(),qty:Number(quantity.value)};
  });
  operationsClothingItems(items);
  const request={type,details:$('opsClothingDetails').value.trim(),location:$('opsClothingLocation').value.trim(),
    condition:$('opsClothingCondition').value};
  if(type!=='disposal')request.ein=$('opsClothingEin').value.trim();
  if(type==='guardIssue')Object.assign(request,items[0]);
  else request.items=items;
  if(type==='disposal'){
    request.reason=$('opsDisposalReason').value.trim();
    request.photo=await fileData($('opsDisposalPhoto').files[0]);
  }
  return submitOperationsRequest(request);
});
function applyOperationsTransaction(update) {
  return (async()=>{
    if(auth.currentUser?.uid!==firebaseAdminUid)throw Error('Admin অনুমতি প্রয়োজন।');
    let failure;
    const result=await transactCurrent(database.ref(),current=>{
      try {
        if(!current)return;
        failure=undefined;
        return update(current);
      } catch(error) {
        failure=error;
        return;
      }
    });
    if(!result.committed)throw failure||Error('ডেটা সমন্বয় করা যায়নি।');
  })();
}
$('opsSync').onclick = event => run(async()=>{
  await applyOperationsTransaction(syncOperationsState);
  await refreshOperations();
  return 'মূল অ্যাপের ডিউটি, হাজিরা ও স্টক সমন্বয় হয়েছে।';
},event.currentTarget);
bindForm('opsDecision',async()=>{
  if(!selectedOperation||session.role!=='admin')return;
  const note=$('opsNote').value.trim();
  if(!note)throw Error('অনুমোদনের মন্তব্য লিখুন।');
  const options={note,date:targetDay(),localId:Date.now(),timestamp:firebase.database.ServerValue.TIMESTAMP};
  await applyOperationsTransaction(data=>approveOperationsRequest(data,selectedOperation.uid,selectedOperation.id,options));
  $('opsDecision').hidden=true;
  selectedOperation=undefined;
  await refreshOperations();
  return 'অপারেশন অনুমোদন হয়েছে।';
});
