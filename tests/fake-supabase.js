window.supabase={createClient(){
  const user={id:'u1',email:'t@t'};
  function q(table){
    const st={table,op:'select',filters:[],rows:null,single:false};
    const b={
      select(){ if(st.op==='select') st.op='select'; st.ret=true; return b; },
      eq(k,v){ st.filters.push([k,v]); return b; },
      maybeSingle(){ st.single=true; return b; },
      update(r){ st.op='update'; st.rows=r; return b; },
      insert(r){ st.op='insert'; st.rows=r; return b; },
      upsert(r){ st.op='upsert'; st.rows=r; return b; },
      then(res,rej){ return window.__db(JSON.parse(JSON.stringify(st))).then(res,rej); }
    };
    return b;
  }
  return {auth:{getSession:async()=>({data:{session:{user}},error:null}),onAuthStateChange(){},signInWithPassword:async()=>({})},from:q};
}};
