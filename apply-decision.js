'use strict';

function firebaseRequestPolicy(data,type,ein,id,status,note,options) {
  const records = value => Object.values(value || {}).filter(Boolean);
  const access = data?.securityAccessV2;
  const entry = access?.workflows?.[type]?.[ein]?.[id];
  const route = access?.routes?.[type]?.[ein];
  if (!entry?.request || !route?.first || entry.decision) throw Error('আবেদনটি পাওয়া যায়নি বা এর সিদ্ধান্ত আগেই হয়েছে।');
  if (!entry.reviews?.[route.first] || (type !== 'deposit' && route.second && !entry.reviews?.[route.second])) {
    throw Error('নির্ধারিত সব সুপারিশ বাকি আছে।');
  }
  const legacy = data.shakti_erp_db;
  if (!legacy) throw Error('পুরনো ডেটাবেস পাওয়া যায়নি।');
  const request = entry.request;
  const actor = 'Admin';
  const worker = records(access.accounts).find(row=>row.ein===ein);
  const name = worker?.name || ein;
  const recommendations = Object.entries(entry.reviews).map(([reviewer,row]) => ({
    ein:reviewer, name:records(access.accounts).find(value=>value.ein===reviewer)?.name || reviewer,
    comment:row.comment, date:options.date
  }));
  const recommendedBy = recommendations.map(row=>row.name).join(', ');
  const reviewComment = recommendations.map(row=>row.comment).join(' | ');
  const newId = collection => {
    const used = new Set(records(legacy[collection]).map(row=>String(row.id)));
    let value = options.localId;
    while (used.has(String(value))) value += 1;
    return value;
  };
  const current = {};
  const toDay = value => Date.parse(value + 'T00:00:00Z');
  const portion = (row,year) => {
    const start=Math.max(toDay(row.from),toDay(year+'-01-01'));
    const end=Math.min(toDay(row.to),toDay(year+'-12-31'));
    return start<=end ? (end-start)/86400000+1 : 0;
  };
  if (status === 'Approved') {
    if (type === 'demand') {
      current.demands = {id:newId('demands'),date:request.date,requesterEin:ein,requesterName:name,
        requesterRole:worker?.role || 'employee',details:request.details,supRecommended:true,
        supRecommendedBy:recommendedBy,supComment:reviewComment,status:'Approved',approvedAt:options.date,
        adminActionNote:note,supervisorRecommendations:recommendations,assignedSupervisorEins:recommendations.map(row=>row.ein)};
    } else if (type === 'leave') {
      const {date:from,endDate:to,leaveType} = request;
      const days=(toDay(to)-toDay(from))/86400000+1;
      if (!Number.isInteger(days) || days<1) throw Error('ছুটির তারিখ ঠিক নেই।');
      const profile = legacy.personalProfiles?.[ein];
      const joined = profile?.status === 'Approved' ? profile.joined : '';
      if (joined && from < joined) throw Error('যোগদানের আগে ছুটি অনুমোদন করা যাবে না।');
      for(let year=Number(from.slice(0,4)); year<=Number(to.slice(0,4)); year+=1) {
        if (leaveType==='LWP') break;
        const joiningYear=Number(String(joined || '').slice(0,4));
        const entitlement=joined && year===joiningYear
          ? Math.round(1000*(13-Number(joined.slice(5,7)))/12)/100 : 10;
        const used=records(legacy.leaves).filter(row=>String(row.empId)===ein&&row.type===leaveType&&row.status==='Approved')
          .reduce((sum,row)=>sum+portion(row,year),0);
        if (used+portion({from,to},year)>entitlement) throw Error(year+' সালের ছুটির বরাদ্দ ছাড়িয়েছে।');
      }
      current.leaves={id:newId('leaves'),empId:ein,name,type:leaveType,from,to,days,reason:request.details,
        enteredBy:actor,status:'Approved',approvedAt:options.date,recommendation:'Recommended',recommendedBy,
        comment:reviewComment,supervisorRecommendations:recommendations,assignedSupervisorEins:recommendations.map(row=>row.ein)};
    } else if (type === 'deposit') {
      const key={'বুট':'boot','ক্যাপ':'cap','বাঁশি':'whistle','লাইনার':'liner','শার্ট':'shirt','প্যান্ট':'pant','মোজা':'socks','ব্যাজ':'badge','শীতের পোশাক':'winter'}[request.item];
      const evidence=entry.reviews[route.first];
      const issued=records(legacy.uniforms).filter(row=>String(row.empId)===ein&&row.status==='Approved')
        .reduce((sum,row)=>sum+Number(key ? row[key]||0 : row.otherItemName===request.item?row.other||0:0),0);
      const returned=records(legacy.clothingDeposits).filter(row=>String(row.empEin)===ein&&row.item===request.item&&['Approved','Final Approved'].includes(row.status))
        .reduce((sum,row)=>sum+Number(row.qty||0),0);
      if (!Number.isInteger(request.qty)||request.qty<1||request.qty>Math.max(0,issued-returned)) throw Error('ইস্যু ব্যালেন্সের চেয়ে বেশি পোশাক জমা দেওয়া যাবে না।');
      if (!evidence.photo || !evidence.location || !evidence.condition) throw Error('ছবি, অবস্থান ও ব্যবহারযোগ্যতা যাচাই করুন।');
      current.clothingDeposits={id:newId('clothingDeposits'),empEin:ein,empName:name,date:options.date,
        status:'Approved',approvedAt:options.date,approvedBy:actor,item:request.item,qty:request.qty,
        currentLocation:evidence.location,itemCondition:evidence.condition,photo:evidence.photo,details:evidence.comment,
        reason:'পোশাক জমা',enteredByEin:route.first,recommendations,assignedSupervisorEins:[route.first]};
    } else throw Error('আবেদনের ধরন চেনা যায়নি।');
  }
  for (const [collection,row] of Object.entries(current)) {
    legacy[collection] = [{...row,firebaseRequestId:id},...records(legacy[collection])];
  }
  entry.decision={status,note,at:options.timestamp};
  return data;
}
