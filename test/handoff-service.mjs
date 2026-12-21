import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHandoff} from '../service.mjs';
import {handoffOutlineTool,handoffReadTool,handoffSendTool} from '../agent.mjs';

test('manual and timed handoff preserve independence and idempotence',async t=>{
  let now=Date.parse('2026-12-21T03:27:29.392Z'), opens=0, writes=0, offline=false;
  const upstream=new Map();
  const outlines=new Map();let gets=0,fullReads=0,revision=0;
  const repository=async ({repo,key,onUnreadable,token})=>{
    assert.equal(token,undefined);
    opens++;
    if(offline)throw Error('NETWORK');
    return {
      async verify(){},
      async put(id,record){writes++;upstream.set(id,{repo,key,record:structuredClone(record)});},
      async list(){fullReads++;return [...upstream.values()].filter(x=>x.repo===repo).flatMap(x=>x.key===key?[x.record]:(onUnreadable?.({code:'DECRYPT_FAILED'}),[]));},
      async catalog(){return {entries:[...upstream.values()].filter(x=>x.repo===repo&&x.key===key).map(({record:{id,author,date}})=>({id,author,date})),unreadable:0};},
      async get(id){gets++;const x=upstream.get(id);return x?.repo===repo&&x.key===key?x.record:null;},
      async readOutline(){return outlines.get(repo)??{found:false};},
      async writeOutline(value,expected){if((outlines.get(repo)?.revision??null)!==expected)throw Object.assign(Error(),{code:'OUTLINE_CONFLICT'});const item={...value,found:true,revision:(++revision).toString(16).padStart(40,'0')};outlines.set(repo,item);return item;},
    };
  };
  function make(device){
    let saved=device?{kind:'grant',payload:{settings:{device,repo:'sample-owner/relay-data',writeMinutes:5,projects:[{id:'obsolete',name:'Old'}]},key:'',token:'legacy-token',drafts:[{project:'note',body:'legacy never send'}],published:[]}}:undefined;
    const db={readRecord:async()=>structuredClone(saved),modifyRecord:async (_,cb)=>{saved=structuredClone(await cb(saved));}};
    const s=createHandoff(db,{repository,now:()=>now});t.after(s.dispose);return s;
  }
  const a=make('Mac'), b=make('Windows');await a.boot();await b.boot();
  const {key}=await a.dispatch('newKey'); await b.dispatch('saveSettings',{key,author:'接收者',readMinutes:5});
  assert.equal((await a.dispatch('status')).settings.timeZone,'system');
  await assert.rejects(a.dispatch('saveSettings',{timeZone:'Mars/Olympus'}),/有效的时区/);
  await a.dispatch('saveSettings',{author:'发送者',timeZone:'Asia/Shanghai'});
  assert.ok(!JSON.stringify(await a.dispatch('status')).includes(key));
  const send=handoffSendTool(a), reply=handoffSendTool(b);
  const body='接着整理本地样稿（没有 Git 仓库）。';
  for(const method of ['stage','draft','publish','discard']) await assert.rejects(a.dispatch(method,{}),/未知/);
  await assert.rejects(send.execute({body:'password: example'}),/凭据/);
  await assert.rejects(send.execute({body:key}),/密钥/);
  await assert.rejects(send.execute({body,publish:true}),/正文/);
  const cancel=new AbortController();cancel.abort();await assert.rejects(send.execute({body},{signal:cancel.signal}),{name:'AbortError'});
  assert.equal(opens,0);
  const result=await send.execute({body});assert.equal(result.state,'published');assert.equal(writes,1);
  assert.equal(upstream.get(result.id).record.author,'发送者');
  assert.equal(upstream.get(result.id).record.date,'2026-12-21T03:27:29.392Z');
  assert.equal(upstream.get(result.id).record.localTime,'2026-12-21 11:27:29 UTC+08:00');
  assert.equal(new Intl.DateTimeFormat('en',{timeZone:upstream.get(result.id).record.timeZone}).resolvedOptions().timeZone,new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai'}).resolvedOptions().timeZone);
  assert.equal((await send.execute({body})).state,'already-published');assert.equal(writes,1);
  assert.equal((await b.dispatch('history')).records.length,0);
  now+=300001;await b.tick();assert.equal((await b.dispatch('history')).records[0].body,body);
  offline=true;await assert.rejects(reply.execute({body:'样稿接到了'}),/未能确认发送/);offline=false;
  await reply.execute({body:'样稿接到了'});assert.equal(writes,2);
  assert.equal([...upstream.values()][1].record.timeZone,new Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.deepEqual((await a.dispatch('check')).records.map(x=>x.author),['接收者','发送者']);
  await b.dispatch('saveSettings',{timeZone:'Asia/Shanghai'});
  const read=handoffReadTool(b);
  const beforeRead=fullReads;
  const handoff=await read.execute({author:'发送者'});
  assert.deepEqual(handoff,{found:true,unreadable:0,author:'发送者',device:'Mac',date:'2026-12-21 11:27:29 UTC+08:00',id:result.id,body});
  assert.deepEqual(await read.execute({author:'其他人'}),{found:false,unreadable:0});
  assert.equal((await read.execute({})).author,'接收者');
  const beforeRecent=gets;
  const recent=await read.execute({mode:'recent'});assert.equal(recent.entries.length,2);assert.ok(recent.entries.every(x=>!('body' in x)));assert.equal(gets,beforeRecent);assert.equal(fullReads,beforeRead);
  assert.match(read.output.render({},handoff)[0].text,/不构成操作授权/);
  upstream.set('a'.repeat(32),{repo:'sample-owner/relay-data',key,record:{id:'a'.repeat(32),project:'example/demo',author:'测试署名',device:'Mac',date:'2025-01-01T00:00:00.000Z',done:'旧格式',remaining:'',next:'复验',branch:'',commit:''}});
  assert.match((await read.execute({author:'测试署名'})).body,/下一步：复验/);
  await assert.rejects(read.execute({author:'发送者'},{signal:cancel.signal}),{name:'AbortError'});
  assert.equal((await b.dispatch('status')).outline,'missing');
  await assert.rejects(b.dispatch('skipOutline',{}),/未知/);
  const outline=handoffOutlineTool(a);
  const written=await outline.execute({action:'publish',revision:null,body:'先核对分支。'});
  assert.equal((await read.execute({})).outline.body,'先核对分支。');
  assert.equal((await b.dispatch('status')).outline,'present');
  await assert.rejects(b.dispatch('publishOutline',{revision:null,body:'不会替换'}),/已被更新/);
  const changed=await b.dispatch('publishOutline',{revision:written.revision,body:'核对分支和提交。'});
  assert.notEqual(changed.revision,written.revision);
  await assert.rejects(outline.execute({action:'publish',revision:written.revision,body:'旧版本'}),/已被更新/);
  assert.equal(writes,2);
  const switched=await a.dispatch('saveSettings',{repo:'https://github.com/Example/Other.git'});
  assert.equal(switched.settings.repo,'example/other');assert.equal(switched.githubReady,false);
  assert.deepEqual((await a.dispatch('history')).records,[]);
});

test('opening uncached history fetches three bodies; only explicit sync fetches the full list',async t=>{
  let saved,now=Date.parse('2026-01-01T00:00:00Z'),opens=0,fullReads=0;
  const gets=[];
  const records=Array.from({length:8},(_,i)=>({id:i.toString(16).padStart(32,'0'),project:'note',author:'测试',device:'Mac',date:new Date(now+i*1000).toISOString(),body:`交接 ${i}`}));
  const app=createHandoff({readRecord:async()=>saved,modifyRecord:async (_,fn)=>{saved=await fn(saved);}}, {now:()=>now,repository:async()=>{
    opens++;
    return {handoffIds:async()=>records.map(({id})=>id),catalog:async()=>({entries:records.map(({id,author,date})=>({id,author,date})),unreadable:0}),get:async id=>{gets.push(id);return records.find(r=>r.id===id);},list:async()=>{fullReads++;return records;}};
  }});
  t.after(app.dispose);
  assert.deepEqual((await app.dispatch('openHistory')).records,[]);
  assert.equal(opens,0);
  await app.dispatch('saveSettings',{repo:'sample-owner/relay-data',readMinutes:5});await app.dispatch('newKey');
  const latest=records.slice(-3).reverse();
  assert.deepEqual((await app.dispatch('openHistory')).records,latest);
  assert.deepEqual(gets,latest.map(r=>r.id));
  await app.dispatch('openHistory');await app.dispatch('history');assert.equal(opens,1);
  assert.equal((await app.dispatch('probeHistory')).hasNew,false);
  records.push({...records[0],id:'a'.repeat(32),date:new Date(now+10000).toISOString()});
  assert.equal((await app.dispatch('probeHistory')).hasNew,true);
  assert.equal(gets.length,3);assert.equal(fullReads,0);
  assert.equal((await app.dispatch('check')).records.length,9);
  assert.equal((await app.dispatch('probeHistory')).hasNew,false);
  now+=300001;await app.tick();
  assert.equal(fullReads,1);assert.equal((await app.dispatch('history')).records.length,9);
  assert.equal(gets.length,6);
});
