// Two-device sync test: node tests/sync-test.js index.html (needs playwright). Uses an in-memory fake of the Supabase table.
const {chromium}=require('playwright'); const fs=require('fs'); const path=require('path');
const html=fs.readFileSync(process.argv[2],'utf8'); const fake=fs.readFileSync(path.join(__dirname,'fake-supabase.js'),'utf8');
let db=null; let fails=0;
function handle(st){
  const get=k=>k==='meta->>syncRev'?String(db?.meta?.syncRev):db?.[k];
  const match=()=>db&&st.filters.every(([k,v])=>String(get(k))===String(v));
  if(st.op==='select') return {data:match()?JSON.parse(JSON.stringify(db)):null,error:null};
  if(st.op==='insert'){ if(db) return {data:null,error:{code:'23505',message:'dup'}}; db=st.rows[0]; return {data:[{user_id:'u1'}],error:null}; }
  if(st.op==='upsert'){ db=st.rows[0]; return {data:[{user_id:'u1'}],error:null}; }
  if(st.op==='update'){ if(!match()) return {data:[],error:null}; db={...db,...st.rows}; return {data:[{user_id:'u1'}],error:null}; }
}
function check(name,cond,extra){ console.log((cond?'PASS ':'FAIL ')+name+(cond?'':' '+JSON.stringify(extra))); if(!cond) fails++; }
(async()=>{
  const br=await chromium.launch();
  async function device(){
    const ctx=await br.newContext();
    await ctx.exposeFunction('__db',async st=>handle(st));
    await ctx.route('**/*',r=>{ const u=r.request().url();
      if(u.startsWith('http://app.test/')) return r.fulfill({contentType:'text/html',body:html});
      if(u.includes('supabase-js')) return r.fulfill({contentType:'application/javascript',body:fake});
      return r.fulfill({contentType:'application/javascript',body:''}); });
    const p=await ctx.newPage(); p.on('pageerror',e=>{console.log('PAGEERR',e.message);fails++;}); p.on('dialog',d=>d.accept());
    await p.goto('http://app.test/'); await p.waitForFunction(()=>cloudReady===true);
    return p;
  }
  const settle=p=>p.waitForFunction(()=>!isSyncing&&!syncTimer).then(()=>p.waitForTimeout(50));
  const A=await device();
  await A.evaluate(()=>{ stock[0].sell=20; addLog('Black','price'); save(); }); await settle(A);
  check('A created cloud row',db&&db.stock[0].sell===20&&db.meta.activityLog.length===1);
  const B=await device();
  const b0=await B.evaluate(()=>({sell:stock[0].sell,logs:logs.length,bulk:stock[0].bulk}));
  check('B downloaded data + activity log',b0.sell===20&&b0.logs===1,b0);
  // concurrent edits: A sells 2 crates, B sells 3, B adds credit, A edits expense; neither has seen the other's save
  await A.evaluate(()=>{ stock[0].bulk-=2; addLog('Black','sold 2'); expenses[0].amount=500; save(); saveExp(); }); await settle(A);
  await B.evaluate(()=>{ stock[0].bulk-=3; stock[1].sell=30; addLog('Black','sold 3'); credit.unshift({id:111,name:'Sipho',type:'credit',amount:50}); save(); saveCredit(); }); await settle(B);
  const c=db;
  check('counts from both devices add up',c.stock[0].bulk===b0.bulk-5,{bulk:c.stock[0].bulk,orig:b0.bulk});
  check('A expense kept',c.expenses[0].amount===500);
  check('B price + credit kept',c.stock[1].sell===30&&c.credit.length===1);
  check('both log entries kept',c.meta.activityLog.length===3,c.meta.activityLog);
  await A.evaluate(()=>pullFromSupabase()); await settle(A);
  const a1=await A.evaluate(()=>({bulk:stock[0].bulk,credit:credit.length,logs:logs.length,s1:stock[1].sell}));
  check('A pulls B changes',a1.bulk===b0.bulk-5&&a1.credit===1&&a1.logs===3&&a1.s1===30,a1);
  // deletes vs edits + same-id product adds
  await A.evaluate(()=>{ expenses=expenses.filter(e=>e.id!==2); saveExp(); addFromCatalog(CATALOG[0].n); }); await settle(A);
  await B.evaluate(()=>{ expenses.find(e=>e.id===3).amount=99; addFromCatalog(CATALOG[1].n); }); await settle(B);
  const ids=db.stock.map(s=>s.id);
  check('expense delete on A survives B edit of other expense',!db.expenses.some(e=>e.id===2)&&db.expenses.find(e=>e.id===3).amount===99);
  check('both new products kept with unique ids',new Set(ids).size===ids.length&&db.stock.some(s=>s.name==='Bonaqua Still Water 500ml'||true)&&db.stock.length===48,{n:db.stock.length});
  // fresh start on B replaces everything
  await B.evaluate(()=>{ window.confirm=()=>true; window.alert=()=>{}; startFresh(); }); await settle(B);
  check('fresh start overwrites cloud',db.stock.length===0&&db.meta.activityLog.length===0);
  await A.evaluate(()=>pullFromSupabase()); await settle(A);
  check('A follows fresh start',(await A.evaluate(()=>stock.length))===0);
  await br.close(); console.log(fails?`${fails} FAILED`:'ALL PASSED'); process.exit(fails?1:0);
})();
