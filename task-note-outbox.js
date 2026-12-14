// Durable, account-scoped task notes. IndexedDB read/write transactions serialize claims across tabs.
export function createTaskNoteOutbox({database=globalThis.indexedDB,now=()=>Date.now()}={}) {
  if(!database)throw new Error('This browser cannot safely store queued notes.');
  const opened=new Promise((resolve,reject)=>{
    const request=database.open('codlyio-task-note-outbox',1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('notes',{keyPath:'id'});};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const same=(item,scope)=>item.actor===scope.actor && item.project===scope.project && item.workspace===scope.workspace;
  const transact=async(mode,operation)=>{
    const db=await opened;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('notes',mode),store=tx.objectStore('notes');
      let value;
      tx.oncomplete=()=>resolve(value);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error||new Error('Queued note storage failed.'));
      operation(store,tx,result=>{value=result;});
    });
  };
  const readAll=()=>transact('readonly',(store,_tx,done)=>{
    const req=store.getAll();req.onsuccess=()=>done(req.result);
  });
  async function list(scope){return (await readAll()).filter(item=>same(item,scope)).sort((a,b)=>a.createdAt-b.createdAt);}
  async function queue(item){
    if(item.spread!==false || !item.actor || !item.project || !item.workspace || !item.run || !item.task || !item.employee ||
       typeof item.text!=='string' || !item.text.trim() || item.text.length>1600 || typeof item.id!=='string')throw new Error('Only one-employee task notes can be queued.');
    const scope={actor:item.actor,project:item.project,workspace:item.workspace};
    return transact('readwrite',(store,tx,done)=>{
      const req=store.getAll();req.onsuccess=()=>{
        if(req.result.filter(row=>same(row,scope)).length>=200){tx.abort();return;}
        const row={id:item.id,actor:item.actor,project:item.project,workspace:item.workspace,run:item.run,task:item.task,
          employee:item.employee,text:item.text.trim(),spread:false,status:'pending',createdAt:now(),attempts:0,nextAttemptAt:0,leaseUntil:0};
        store.add(row);done(row);
      };
    });
  }
  async function claim(scope){
    return transact('readwrite',(store,_tx,done)=>{
      const req=store.getAll();req.onsuccess=()=>{
        const rows=req.result.filter(row=>same(row,scope)).sort((a,b)=>a.createdAt-b.createdAt);
        const seen=new Set();
        for(const row of rows){
          if(seen.has(row.run))continue;
          seen.add(row.run);
          if(row.status==='conflict' || row.status==='failed')continue;
          if(row.status==='sending' && row.leaseUntil>now())continue;
          if(row.status!=='pending' && row.status!=='sending' || row.nextAttemptAt>now())continue;
          row.status='sending';row.leaseUntil=now()+45_000;
          store.put(row);done(row);return;
        }
        done(null);
      };
    });
  }
  async function update(id,scope,change){
    return transact('readwrite',(store,_tx,done)=>{
      const req=store.get(id);req.onsuccess=()=>{
        const row=req.result;
        if(!row || !same(row,scope)){done(false);return;}
        const next=change(row);
        if(next===null)store.delete(id);else if(next)store.put(next);
        done(Boolean(next!==undefined));
      };
    });
  }
  const delivered=(id,scope)=>update(id,scope,row=>row.status==='sending'?null:undefined);
  const retry=(id,scope)=>update(id,scope,row=>{
    if(row.status!=='sending')return undefined;
    row.status='pending';row.attempts++;
    row.nextAttemptAt=now()+Math.min(30_000,1000*2**Math.min(row.attempts,5));row.leaseUntil=0;return row;
  });
  const conflict=(id,scope,details)=>update(id,scope,row=>{
    if(row.status!=='sending')return undefined;
    row.status='conflict';row.confirmation=details.confirmation;row.previous=details.previous;row.leaseUntil=0;return row;
  });
  const fail=(id,scope,message)=>update(id,scope,row=>{
    if(row.status!=='sending')return undefined;
    row.status='failed';row.failure=message;row.leaseUntil=0;return row;
  });
  const confirm=(id,scope)=>update(id,scope,row=>{
    if(row.status!=='conflict')return undefined;
    row.status='pending';row.nextAttemptAt=0;return row;
  });
  const cancel=(id,scope)=>update(id,scope,row=>['pending','conflict','failed'].includes(row.status)?null:undefined);
  return {list,queue,claim,delivered,retry,conflict,fail,confirm,cancel};
}
