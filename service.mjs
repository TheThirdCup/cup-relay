import { randomBytes } from 'node:crypto';
import { newKey, repository } from './store.mjs';
import { normalizeHandoffRepo } from './gh.mjs';

const ref = 'cup-relay/handoff-v1';
const defaultDevice = process.platform==='darwin'?'Mac':process.platform==='win32'?'Windows':'DSH';
const defaults = { device: defaultDevice, author: defaultDevice, repo:'', readMinutes: 0, timeZone:'system' };
const own = (o,k) => Object.hasOwn(o,k);
const slug = /^[a-z0-9][a-z0-9-]{0,39}$/;
const repoName = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/;
export function projectId(value) {
  guard(typeof value==='string' && value.length<=250,'请输入 GitHub 项目地址或 owner/repo。');
  const result = value.trim().replace(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/i,'').replace(/\/$/,'').replace(/\.git$/i,'').toLowerCase();
  guard(repoName.test(result) && !/\/(?:\.|\.\.)$/.test(result),'请输入 GitHub 项目地址或 owner/repo。');
  return result;
}
const savedProject = p => typeof p==='string' && (slug.test(p) || (repoName.test(p)&&projectId(p)===p));
const idPattern = /^[0-9a-f]{32}$/;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
const unsafe = /\b(?:github_pat_|gh[pousr]_|sk-[A-Za-z0-9_-]{12}|Bearer\s+[A-Za-z0-9]|AKIA[A-Z0-9]{12})|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:密码|密钥|password|api[_ -]?key|access[_ -]?token)\s*[:=：]/i;
const guard = (ok, msg) => { if (!ok) throw new Error(msg); };
const plain = x => x && typeof x === 'object' && !Array.isArray(x);
const agentSend = Symbol('agentSend');
function timeZone(value) {
  try {
    if(typeof value==='string' && /^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(value)) {
      return value==='system'?value:new Intl.DateTimeFormat('en',{timeZone:value}).resolvedOptions().timeZone;
    }
  } catch { /* invalid IANA time zone */ }
  throw Error('请选择有效的时区。');
}
function localStamp(date, zone) {
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'longOffset'});
  const parts=Object.fromEntries(fmt.formatToParts(new Date(date)).map(({type,value})=>[type,value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} ${parts.timeZoneName.replace(/^GMT/,'UTC')}`;
}
function text(x, label, n, required = false) {
  guard(typeof x === 'string', `${label}必须是文字。`);
  const value = x.trim();
  guard((!required || value.length > 0) && value.length <= n && !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value) && !unsafe.test(value), `${label}为空、过长或含疑似凭据。`);
  return value;
}
function record(x) {
  guard(plain(x) && typeof x.id === 'string' && idPattern.test(x.id) && savedProject(x.project) && typeof x.date === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.date) && Number.isFinite(Date.parse(x.date)), '交接记录格式不正确。');
  if(own(x,'body')) {
    guard(x.project==='note','交接记录格式不正确。');
    const out={id:x.id,project:'note',author:text(x.author,'署名',80,true),device:text(x.device,'设备名',60,true),date:x.date,body:text(x.body,'交接正文',10000,true)};
    if(own(x,'timeZone')) {
      out.timeZone=timeZone(x.timeZone);
      guard(out.timeZone!=='system','交接记录格式不正确。');
      out.localTime=localStamp(x.date,out.timeZone);
    }
    return out;
  }
  const out = {id:x.id, project:x.project, author:text(x.author,'署名',80,true), device:text(x.device,'设备名',60,true), date:x.date,
    done:text(x.done,'已完成',4000), remaining:text(x.remaining,'未完成',4000), next:text(x.next,'接手第一步',3000,true),
    branch:text(x.branch,'分支',160), commit:text(x.commit,'提交',64)};
  guard(!out.commit || /^[0-9a-f]{7,64}$/i.test(out.commit), '提交号须为十六进制 Git 提交号，未推送请写在未完成中。');
  return out;
}
function settings(x, before) {
  const every = n => {
    guard(Number.isInteger(n) && (n === 0 || (n >= 5 && n <= 1440)), '定时分钟数必须为 0（关闭）或 5 至 1440。');
    return n;
  };
  const rawRepo=x.repo??before.repo;
  guard(typeof rawRepo==='string'&&rawRepo.length<=250,'请输入存放交接的 GitHub 私有仓库。');
  const value=rawRepo.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'');
  let repo='';
  if(value)try {repo=normalizeHandoffRepo(value);}catch {throw Error('请输入存放交接的 GitHub 私有仓库。');}
  return {device:before.device||defaultDevice,author:text(x.author??before.author,'署名',80,true),repo,readMinutes:every(x.readMinutes??before.readMinutes),timeZone:timeZone(x.timeZone??before.timeZone)};
}
const safeError = code => ({LIST_LIMIT:'交接历史达到本版读取上限，请检查仓库。',ID_CONFLICT:'交接编号冲突，未覆盖。',ACCESS_OR_LIMIT:'GitHub 授权失败或请求受限。',REPO_REFUSED:'目标仓库校验失败；未发送交接。',GH_NOT_FOUND:'找不到官方 GitHub CLI，请安装后登录 GitHub。',GH_UNSUPPORTED:'当前 gh 不是受支持的官方 GitHub CLI。',GH_NOT_AUTHENTICATED:'请先在本机用官方 GitHub CLI 登录。'})[code] || 'GitHub 操作未完成，请检查网络、授权和共享密钥；草稿未丢弃。';

export function createHandoff(credentials, opts = {}) {
  const now = opts.now || Date.now;
  const open = opts.repository || repository;
  const controller = new AbortController();
  let queue = Promise.resolve(), cached = [], unreadable = 0, checked = null, error = '', githubReady = false, clock, nextRead = 0, ticking = false, outline='unknown';
  let seenIds=null, hasNew=false;
  async function load() {
    const r = await credentials.readRecord(ref);
    if(r?.kind !== 'grant') return {settings:{...defaults},key:'',token:'',drafts:[],published:[]};
    const previous=r.payload.settings||{};
    return {...r.payload,settings:settings({}, {...defaults,...previous,device:previous.device||defaultDevice})};
  }
  async function save(value) { await credentials.modifyRecord(ref, async () => ({kind:'grant',payload:value})); }
  const configured = s => !!(s.key&&s.settings.repo);
  function status(s) {
    return {configured:configured(s),keySaved:!!s.key,githubReady,settings:s.settings,checked,error,unreadable,outline,hasNew};
  }
  function history(s) {
    return {records:cached,unreadable};
  }
  function schedule(s, startup = false) {
    nextRead = s.settings.readMinutes ? now() + (startup ? 1 : 60000*s.settings.readMinutes) : 0;
  }
  async function connect(s, onUnreadable, signal=controller.signal) {
    guard(configured(s),'请先设置共享交接密钥。');
    return open({repo:s.settings.repo,key:s.key,signal,fetchImpl:opts.fetchImpl,onUnreadable});
  }
  async function readOutline(repo) {
    const result=await repo.readOutline();
    outline=result.found?'present':'missing';
    return result;
  }
  async function withOutline(s,method,args,signal=controller.signal) {
    guard(configured(s),'请先设置共享交接密钥。');
    const payload=method==='publishOutline'?{
      body:text(args.body,'总纲正文',10000,true),author:s.settings.author,date:new Date(now()).toISOString(),
    }:null;
    if(payload){
      guard(args.revision===null||(typeof args.revision==='string'&&/^[0-9a-f]{40}$/.test(args.revision)),'请先读取要编辑的总纲版本。');
      guard(!payload.body.includes(s.key)&&!(s.token&&payload.body.includes(s.token)),'总纲不能包含本机密钥或令牌。');
    }
    try {
      const repo=await connect(s,undefined,signal);
      if(!payload)return await readOutline(repo);
      const result=await repo.writeOutline(payload,args.revision);
      outline='present';return result;
    }catch(e){
      signal.throwIfAborted();
      if(e.code==='OUTLINE_CONFLICT'){outline='unknown';throw Error('总纲已被更新，请加载最新版本再合并。');}
      throw Error('无法读取或保存协作总纲，请检查网络、权限和共享密钥。');
    }
  }
  async function check(s, signal=controller.signal) {
    let skipped = 0;
    const unavailableIds=[];
    const repo = await connect(s,({id})=>{skipped++;unavailableIds.push(id);},signal);
    const read = await repo.list();
    signal.throwIfAborted();
    const seen = new Set();
    const fresh = [];
    for (const x of read) {
      try { const r=record(x); if (!seen.has(r.id)) {seen.add(r.id);fresh.push(r);} } catch { skipped++; }
    }
    if(repo.readOutline)try {await readOutline(repo);}catch {signal.throwIfAborted();}
    cached = fresh.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date) || a.id.localeCompare(b.id));
    seenIds=new Set([...read.map(x=>x?.id),...unavailableIds]);hasNew=false;
    unreadable = skipped; checked = new Date(now()).toISOString(); error = ''; githubReady=true;
    return history(s);
  }
  async function checkLatest(s) {
    const repo=await connect(s);
    const result=await repo.catalog();
    const entries=result.entries.slice().sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||a.id.localeCompare(b.id));
    const previous=new Map(cached.map(x=>[x.id,x]));
    let skipped=result.unreadable;
    for(const entry of entries.slice(0,3)) {
      const raw=await repo.get(entry.id);
      try {
        const item=record(raw);
        guard(item.id===entry.id&&item.author===entry.author&&item.date===entry.date,'CATALOG_CHANGED');
        previous.set(item.id,item);
      } catch {skipped++;previous.delete(entry.id);}
    }
    controller.signal.throwIfAborted();
    cached=entries.flatMap(entry=>previous.has(entry.id)?[previous.get(entry.id)]:[]);
    // Establish an initial baseline without treating unloaded old history as new.
    if(seenIds===null && skipped===0)seenIds=new Set(entries.map(x=>x.id));
    unreadable=skipped;checked=new Date(now()).toISOString();error='';githubReady=true;
    return history(s);
  }
  const same = (a,b) => ['project','author','device','body','done','remaining','next','branch','commit'].every(k=>a?.[k]===b[k]);
  async function operation(method, args = {}) {
    controller.signal.throwIfAborted();
    guard(plain(args),'请求格式不正确。');
    let s = await load();
    switch(method) {
      case 'newKey': {
        guard(!s.key,'本机已有共享密钥，不会覆盖。');
        const key=newKey(); await save({...s,key}); return {key};
      }
      case 'revealKey': {
        guard(args.confirmed===true && Object.keys(args).length===1,'请先确认显示共享密钥。');
        guard(typeof s.key==='string' && keyPattern.test(s.key) && Buffer.from(s.key,'base64url').toString('base64url')===s.key,'请先设置共享交接密钥。');
        return {key:s.key};
      }
      case 'status': return status(s);
      case 'history': return history(s);
      case 'probeHistory': {
        if(!configured(s))return status(s);
        const repo=await connect(s);
        const ids=await repo.handoffIds();
        if(seenIds===null)seenIds=new Set(ids);
        hasNew=ids.some(id=>!seenIds.has(id));
        return status(s);
      }
      case 'openHistory':
        if(!configured(s)||cached.length||checked)return history(s);
        try {return await checkLatest(s);}catch(e){githubReady=false;error=safeError(e.code||e.message);throw Error(error.replace('草稿未丢弃。',''));}
      case 'readOutline': return withOutline(s,method,args);
      case 'publishOutline': return withOutline(s,method,args);
      case 'saveSettings': {
        const setup = settings(args,s.settings);
        const key = own(args,'key') ? args.key : s.key;
        guard(typeof key==='string' && (key==='' || (keyPattern.test(key)&&Buffer.from(key,'base64url').toString('base64url')===key)),'交接密钥格式不对；请使用续杯生成的密钥。');
        const shifted = key!==s.key||setup.repo!==s.settings.repo;
        s = {...s,settings:setup,key,published:shifted?[]:s.published,outgoing:shifted?null:(s.outgoing??null)};
        await save(s); if(shifted) {cached=[];seenIds=null;hasNew=false;unreadable=0;checked=null;githubReady=false;outline='unknown';} error=''; schedule(s); return status(s);
      }
      case agentSend: {
        guard(configured(s),'请先设置共享交接密钥。');
        const zone=s.settings.timeZone==='system'?new Intl.DateTimeFormat().resolvedOptions().timeZone:s.settings.timeZone;
        const candidate = record({body:args.body,project:'note',author:s.settings.author,id:randomBytes(16).toString('hex'),date:new Date(now()).toISOString(),device:s.settings.device,timeZone:zone});
        guard(!Object.values(candidate).some(value=>value.includes(s.key)||(s.token && value.includes(s.token))),'交接正文不能包含本机密钥或令牌。');
        const previous=s.published.find(x=>x.project==='note');
        if(same(previous,candidate)) return {state:'already-published',id:previous.id,date:previous.date};
        const item=same(s.outgoing,candidate)?s.outgoing:candidate;
        try {
          args.signal?.throwIfAborted();
          const repo=await connect(s,undefined,args.signal);
          // Persist the ID before PUT so an explicit retry can verify an uncertain commit.
          await save({...s,outgoing:item});
          await repo.put(item.id,item);
          seenIds?.add(item.id);
          await save({...s,outgoing:null,published:[...s.published.filter(x=>x.project!=='note'),item]});
          cached=[item,...cached.filter(x=>x.id!==item.id)]; githubReady=true; error='';
          return {state:'published',id:item.id,date:item.date};
        } catch(e) {
          githubReady=false;error=safeError(e.code||e.message).replace('草稿未丢弃。','未能确认发送，请用相同正文重试。');
          throw Error(error);
        }
      }
      case 'checkAuth': {
        if(!configured(s)){githubReady=false;error='请先设置共享交接密钥。';return status(s);}
        try {await connect(s);githubReady=true;error='';}
        catch(e){githubReady=false;error=safeError(e.code||e.message);}
        return status(s);
      }
      case 'check':
        guard(configured(s),'请先设置共享交接密钥。');
        try {return await check(s);} catch(e){githubReady=false;error=safeError(e.code||e.message);throw new Error(error);}
      default: throw new Error('未知交接操作。');
    }
  }
  function serial(fn) { const result=queue.then(fn);queue=result.catch(()=>{});return result; }
  function dispatch(method,args) {return serial(()=>operation(method,args));}
  function sendFromAgent(body,signal) {
    const bound=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    return serial(()=>{bound.throwIfAborted();return operation(agentSend,{body,signal:bound});});
  }
  function readFromAgent(author,signal,mode='latest') {
    const bound=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    return serial(async()=>{
      bound.throwIfAborted();
      const name=author===undefined?undefined:text(author,'署名',80,true);
      const s=await load();
      guard(configured(s),'请先设置共享交接密钥。');
      const zone=s.settings.timeZone==='system'?new Intl.DateTimeFormat().resolvedOptions().timeZone:s.settings.timeZone;
      try {
        const repo=await connect(s,undefined,bound);
        const {entries,unreadable:skipped}=await repo.catalog();
        const matches=entries.filter(x=>name===undefined||x.author===name).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||a.id.localeCompare(b.id));
        if(mode==='recent')return {found:matches.length>0,unreadable:skipped,entries:matches.slice(0,8).map(({author,date,id})=>({author,date:localStamp(date,zone),id}))};
        const selected=matches[0];
        if(!selected)return {found:false,unreadable:skipped};
        let outlineData;
        try {const x=await readOutline(repo);if(x.found)outlineData={body:x.body,author:x.author};}catch {bound.throwIfAborted();outlineData={unavailable:true};}
        const raw=await repo.get(selected.id);
        if(!raw)throw Error('CATALOG_CHANGED');
        const item=record(raw);
        guard(item.id===selected.id&&item.author===selected.author&&item.date===selected.date,'CATALOG_CHANGED');
        const body=item.body??[['已完成',item.done],['未完成',item.remaining],['下一步',item.next],['项目',item.project],['分支',item.branch],['提交',item.commit]].filter(([,value])=>value).map(([label,value])=>`${label}：${value}`).join('\n');
        return {found:true,unreadable:skipped,author:item.author,device:item.device,date:localStamp(item.date,zone),id:item.id,body,...(outlineData?{outline:outlineData}:{})};
      }catch(e){bound.throwIfAborted();githubReady=false;error=safeError(e.code||e.message);throw Error(error.replace('草稿未丢弃。',''));}
    });
  }
  function outlineFromAgent(method,args,signal) {
    const bound=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    return serial(async()=>{bound.throwIfAborted();return withOutline(await load(),method,args,bound);});
  }
  async function tick() {
    if(ticking || controller.signal.aborted) return;
    ticking=true;
    try { await serial(async()=>{
      controller.signal.throwIfAborted();
      const s=await load(); if(!configured(s)) return;
      if(nextRead && nextRead<=now()) {
        nextRead=now()+60000*s.settings.readMinutes;
        try {await checkLatest(s);}catch(e){githubReady=false;error=safeError(e.code||e.message);}
      }
    }); }finally {ticking=false;}
  }
  async function boot() {
    await serial(async()=>{schedule(await load(),true);if(!controller.signal.aborted && !clock){clock=setInterval(()=>{void tick().catch(()=>{});},15000);clock.unref?.();}});
  }
  function dispose() {controller.abort();clearInterval(clock);}
  return {dispatch,sendFromAgent,readFromAgent,outlineFromAgent,boot,tick,dispose};
}
