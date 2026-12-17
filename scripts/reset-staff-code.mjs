// Run only in the authorized project owner's Cloud Shell. No stored passwords or keys.
import {execFileSync} from 'node:child_process';
import {randomInt} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
const project='security-management-183de';
const ein=process.argv[2]||'';
if(!/^\d{1,20}$/.test(ein)||ein==='0009'){console.error('Enter a valid staff EIN.');process.exit(1);}
const token=execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8'}).trim();
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
const base='https://identitytoolkit.googleapis.com/v1/projects/'+project;
async function request(url,body){
 const response=await fetch(url,{method:body?'POST':'GET',headers:body?{...headers,'x-goog-user-project':project}:headers,...(body?{body:JSON.stringify(body)}:{})});
 if(!response.ok){let reason='';try{const data=await response.json();reason=data.error?.details?.find(d=>d.reason)?.reason||data.error?.status||'';}catch{}throw Error((body?'Authentication':'Realtime Database')+' API request failed: HTTP '+response.status+(reason?' ('+reason+')':'')+'. Check project access and IAM permissions.');}
 return response.json();
}
try{
 const accounts=await request('https://security-management-183de-default-rtdb.firebaseio.com/securityAccessV2/accounts.json');
 const matches=Object.entries(accounts||{}).filter(([,row])=>String(row.ein)===ein&&row.active===true&&['employee','supervisor'].includes(row.role));
 if(matches.length!==1)throw Error('No unique active staff registry mapping. Approve/provision the EIN in the app first.');
 const uid=matches[0][0];
 const info=await request(base+'/accounts:lookup',{localId:[uid]});
 const user=info.users?.[0];
 if(!user||user.localId!==uid||user.email!=='ein-'+ein+'@'+project+'.example'||user.disabled)throw Error('Active Firebase account does not match the EIN.');
 const cli=createInterface({input:process.stdin,output:process.stdout});
 const confirm=await cli.question('Reset the password for EIN '+ein+'? Type the EIN again to confirm: ');cli.close();
 if(confirm.trim()!==ein)throw Error('Cancelled; no changes made.');
 const password=String(randomInt(100000, 1000000));
 await request(base+'/accounts:update',{localId:uid,password});
 console.log('Temporary login code for EIN '+ein+': '+password);
 console.log('Share privately with the employee; change on first login.');
}catch(error){console.error(error.message);process.exitCode=1;}
