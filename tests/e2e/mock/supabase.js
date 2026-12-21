// Faux Supabase en mémoire pour les tests automatiques (aucune vraie donnée).
// Il range les clés JSON comme PostgreSQL (jsonb) pour reproduire le vrai comportement.
const G = global.__db || (global.__db = { tables:{ class_sessions:[], attendance:[], client_logs:[], tasks:[], task_updates:[], issues:[], issue_comments:[], profiles:[
  {id:'u1',email:'dir@x.cm',name:'Kene Directeur',role:'Directeur',active:true},
  {id:'u3',email:'pro@x.cm',name:'Paul Promoteur',role:'Promoteur',active:true},
  {id:'u4',email:'peda@x.cm',name:'Sco Limitee',role:'Scolarité',active:true,teachers_access:'pedagogic'},
  {id:'u5',email:'full@x.cm',name:'Sco Complete',role:'Scolarité',active:true,teachers_access:'full'},
  {id:'u2',email:'sco@x.cm',name:'Fabiola Scolarite',role:'Scolarité',active:true}],
  app_state:[{id:1,version:0,document:{incomes:[{id:'ENT-1',label:'Init',category:'Frais de formation',date:'2026-12-01',mode:'Espèces',amount:1000}],expenses:[],planned:[],teachers:[{id:'FOR-1',name:'Formateur Un',course:'Module A',due:50000,paid:10000,modules:[{id:'MOD-1',name:'Module A',hours:20,amount:60000}]}],requests:[],audit:[],schooling:{specialties:[{id:'SPE-1',name:'Spécialité test',schoolFee:300000,examFee:30000,defenseFee:25000,durationMonths:12,initialMinimum:100000,monthlyMinimum:50000},{id:'SPE-2',name:'Vendeur en pharmacie',department:'Paramédical',schoolFee:300000,durationMonths:12,initialMinimum:100000,monthlyMinimum:50000},{id:'SPE-3',name:'Auxiliaire de vie',department:'Paramédical',schoolFee:300000,durationMonths:12,initialMinimum:100000,monthlyMinimum:50000},{id:'SPE-4',name:'Soudure',schoolFee:300000,durationMonths:12,initialMinimum:100000,monthlyMinimum:50000}],learners:[{id:'APP-1',name:'APPRENANT Un',lastName:'APPRENANT',firstName:'Un',specialtyId:'SPE-1',enrollmentDate:'2026-10-01',status:'active',phone:'600000001'},{id:'APP-2',name:'APPRENANT Deux',lastName:'APPRENANT',firstName:'Deux',specialtyId:'SPE-1',enrollmentDate:'2026-10-01',status:'active',guardianName:'M. Parent',guardianPhone:'677 00 00 02'}],payments:[{id:'PAY-1',learnerId:'APP-1',kind:'tuition',amount:150000,date:'2026-10-02',mode:'Espèces'}]},trainingModules:[{id:'MOD-1',name:'Module A',hours:20,amount:60000,teacherId:'FOR-1',specialtyId:'',periodStart:'2026-12-01',periodEnd:'2026-12-31'}],permanentStaff:[],forecasts:[]}}]},
  tokens:{}, refresh:{}, TTL: Number(process.env.TOKEN_TTL||3600)*1000 });
function jsonbOrder(v){if(Array.isArray(v))return v.map(jsonbOrder);if(v&&typeof v==='object'){const o={};Object.keys(v).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||(a<b?-1:a>b?1:0)).forEach(k=>o[k]=jsonbOrder(v[k]));return o}return v}
const pw={'dir@x.cm':'u1','sco@x.cm':'u2','pro@x.cm':'u3','peda@x.cm':'u4','full@x.cm':'u5'};
function issue(uid){const t='at-'+Math.random().toString(36).slice(2),r='rt-'+Math.random().toString(36).slice(2);G.tokens[t]={uid,exp:Date.now()+G.TTL};G.refresh[r]=uid;return {access_token:t,refresh_token:r};}
function q(table){let rows=()=>G.tables[table];const f=[];let op='select',payload=null,ret=false,rng=null;
 const b={select(){if(op!=='select')ret=true;return b},eq(k,v){f.push(r=>r[k]===v);return b},gte(k,v){f.push(r=>r[k]>=v);return b},range(a,c){rng=[a,c];return b},order(){return b},
  insert(p){op='insert';payload=p;return b},update(p){op='update';payload=p;return b},upsert(p){op='upsert';payload=p;return b},delete(){op='delete';return b},lt(k,v){f.push(r=>r[k]<v);return b},
  async maybeSingle(){const r=await run();return {data:r.data[0]||null,error:null}},async single(){const r=await run();return r.data[0]?{data:r.data[0],error:null}:{data:null,error:{message:'none'}}},
  then(res,rej){return run().then(res,rej)}};
 async function run(){await new Promise(r=>setTimeout(r,5));const match=rows().filter(r=>f.every(fn=>fn(r)));
  if(op==='select'){const m=rng?match.slice(rng[0],rng[1]+1):match;return {data:JSON.parse(JSON.stringify(m)),error:null}}
  if(op==='update'){match.forEach(r=>{Object.assign(r,JSON.parse(JSON.stringify(payload)));if(r.document)r.document=jsonbOrder(r.document)});return {data:ret?JSON.parse(JSON.stringify(match)):null,error:null}}
  if(op==='insert'){const list=(Array.isArray(payload)?payload:[payload]).map(x=>{const now=new Date().toISOString();const y=Object.assign({id:require('crypto').randomUUID(),created_at:now},table==='tasks'||table==='issues'?{updated_at:now}:{},JSON.parse(JSON.stringify(x)));rows().push(y);return y});return {data:list,error:null}}
  if(false){return {data:[payload],error:null}}
  if(op==='delete'){G.tables[table]=rows().filter(r=>!f.every(fn=>fn(r)));return {data:null,error:null}}
  if(op==='upsert'){const ex=rows().find(r=>r.id===payload.id);if(ex)Object.assign(ex,JSON.parse(JSON.stringify(payload)));else rows().push(payload);return {data:null,error:null}}}
 return b;}
exports.createClient=()=>({from:q,auth:{
 async getUser(t){const s=G.tokens[t];if(!s||s.exp<Date.now())return {data:{user:null},error:{message:'expired'}};return {data:{user:{id:s.uid}},error:null}},
 async signInWithPassword({email,password}){const uid=pw[email];if(!uid||password!=='motdepasse')return {data:{},error:{message:'bad'}};return {data:{user:{id:uid},session:issue(uid)},error:null}},
 async refreshSession({refresh_token}){const uid=G.refresh[refresh_token];if(!uid)return {data:{},error:{message:'bad'}};delete G.refresh[refresh_token];return {data:{user:{id:uid},session:issue(uid)},error:null}},
 admin:{}}});
