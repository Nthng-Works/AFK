import {randomBytes,createHash} from 'node:crypto';
import {inventoryGroups} from './inventory-layout.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const keys=new Set(['forward','back','left','right','jump','sneak','sprint']);
const deviceLifetime=180*86400000;

// Dedicated, revocable controller credentials. Never accepts a website session
// or Microsoft token as a controller credential, and never grants admin access.
export function createModBridge({db,manager,body,json,limit,origin}){
 db.exec(`CREATE TABLE IF NOT EXISTS mod_devices (
  id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  poll_hash TEXT NOT NULL, code_hash TEXT NOT NULL, token_hash TEXT UNIQUE,
  created INTEGER NOT NULL, expires INTEGER NOT NULL, last_seen INTEGER);
  CREATE INDEX IF NOT EXISTS mod_devices_code ON mod_devices(code_hash);`);
 const busy=new Set();
 const timer=setInterval(()=>db.prepare('DELETE FROM mod_devices WHERE expires<?').run(Date.now()),60000);timer.unref();
 function owned(ids,u){
  if(!Array.isArray(ids)||ids.length<1||ids.length>30||ids.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)))throw fail('Select between 1 and 30 accounts.');
  return [...new Set(ids)].map(id=>{const s=db.prepare('SELECT id,name,status FROM sessions WHERE id=? AND user_id=?').get(id,u.id);if(!s)throw fail('Selected account is unavailable.',404);return s;});
 }
 async function external(req,res,path,method,ip){
  if(!path.startsWith('/api/mod/'))return false;
  if(req.headers.origin&&req.headers.origin!==origin)throw fail('Request origin is not allowed.',403);
  limit('mod-ip:'+ip,600,60000);
  if(path==='/api/mod/device'&&method==='POST'){
   limit('mod-link:'+ip,10,600000);await body(req);
   const id=randomBytes(16).toString('hex'),poll=randomBytes(32).toString('hex'),code=randomBytes(6).toString('hex').toUpperCase(),expires=Date.now()+600000;
   db.prepare('INSERT INTO mod_devices(id,poll_hash,code_hash,created,expires) VALUES(?,?,?,?,?)').run(id,hash(poll),hash(code),Date.now(),expires);
   json(res,{id,poll,code,expires,url:origin+'/mod-link?code='+code});return true;
  }
  if(path==='/api/mod/poll'&&method==='POST'){
   limit('mod-poll:'+ip,40,60000);const b=await body(req);
   const d=typeof b.poll==='string'&&typeof b.id==='string'?db.prepare('SELECT * FROM mod_devices WHERE id=? AND poll_hash=? AND expires>?').get(b.id,hash(b.poll),Date.now()):null;
   if(!d)throw fail('Link expired. Request a new link in Minecraft.',401);
   if(!d.user_id){json(res,{pending:true});return true;}
   if(d.token_hash)throw fail('Link already used. Request a new link.',409);
   const token=randomBytes(32).toString('hex');
   db.prepare('UPDATE mod_devices SET token_hash=?,expires=? WHERE id=?').run(hash(token),Date.now()+deviceLifetime,d.id);
   json(res,{token,expires:Date.now()+deviceLifetime});return true;
  }
  const token=String(req.headers.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const d=token?db.prepare('SELECT d.id,d.user_id,u.suspended,u.email FROM mod_devices d JOIN users u ON u.id=d.user_id WHERE d.token_hash=? AND d.expires>?').get(hash(token),Date.now()):null;
  if(!d||d.suspended)throw fail('Link your Minecraft controller again.',401);
  limit('mod-device:'+d.id,420,60000);db.prepare('UPDATE mod_devices SET last_seen=?,expires=MAX(expires,?) WHERE id=?').run(Date.now(),Date.now()+deviceLifetime,d.id);
  const u={id:d.user_id};
  if(path==='/api/mod/accounts'&&method==='GET'){
   json(res,{workspace:{id:u.id,email:d.email},sessions:db.prepare('SELECT s.id,s.name,s.host,s.port,s.status,a.username FROM sessions s LEFT JOIN accounts a ON a.id=s.account_id WHERE s.user_id=? ORDER BY s.created').all(u.id)});return true;
  }
  if(path==='/api/mod/unlink'&&method==='POST'){db.prepare('DELETE FROM mod_devices WHERE id=?').run(d.id);json(res,{ok:true});return true;}
  if(path==='/api/mod/chat'&&['GET','POST'].includes(method)){
   limit('mod-chat:'+d.id,180,60000);
   const query=new URL(req.url,origin).searchParams,b=method==='POST'?await body(req):{},s=owned([method==='GET'?query.get('id'):b.id],u)[0];
   if(method==='POST'){
    limit('control-chat:'+u.id,6,10000);
    if(s.status!=='online')throw fail('This account is offline.',409);
    if(typeof b.text!=='string'||!b.text.trim()||b.text.length>256||/[\r\n\x00]/.test(b.text))throw fail('Enter one message or command, up to 256 characters.');
    await manager.control(s.id,'chat',{text:b.text});json(res,{ok:true});return true;
   }
   const after=Number(query.get('after')||0);if(!Number.isSafeInteger(after)||after<0)throw fail('Invalid chat cursor.');
   const messages=after?db.prepare("SELECT id,kind,text,created FROM logs WHERE session_id=? AND id>? AND kind IN ('chat','outgoing') ORDER BY id LIMIT 100").all(s.id,after):db.prepare("SELECT id,kind,text,created FROM logs WHERE session_id=? AND kind IN ('chat','outgoing') ORDER BY id DESC LIMIT 150").all(s.id).reverse();
   json(res,{account:{id:s.id,name:s.name,status:s.status},messages,cursor:messages.at(-1)?.id||after,more:after>0&&messages.length===100});return true;
  }
  if(path==='/api/mod/inventory'&&method==='POST'){
   const b=await body(req),s=owned([b.id],u)[0],action=b.action||'inventory';
   if(s.status!=='online')throw fail('This account is offline.',409);
   if(!['inventory','click','move-item','drop','drop-cursor','close-window'].includes(action))throw fail('Unsupported inventory action.');
   limit('mod-inventory:'+d.id,180,60000);
   const lock='inventory:'+s.id;
   if(busy.has(lock))throw fail('An inventory action is still running. Refresh before trying again.',409);
   const p={};
   if(action!=='inventory'){
    if(!Number.isInteger(b.windowId)||typeof b.revision!=='string'||!/^[a-f0-9]{64}$/.test(b.revision))throw fail('Refresh this inventory before editing it.',409);
    p.windowId=b.windowId;p.inventoryRevision=b.revision;
    if(['click','move-item','drop'].includes(action)){
     if(!Number.isInteger(b.params?.slot)||b.params.slot<0||b.params.slot>255)throw fail('Invalid inventory slot.');p.slot=b.params.slot;
    }
    if(action==='move-item'){
     if(!Number.isInteger(b.params?.to)||b.params.to<0||b.params.to>255)throw fail('Invalid destination slot.');p.to=b.params.to;
    }
    if(action==='click'){p.right=b.params?.right===true;p.shift=b.params?.shift===true;}
    if(action==='drop')p.stack=b.params?.stack===true;
    if(action==='drop-cursor')p.one=b.params?.one===true;
   }
   busy.add(lock);
   try{
    if(action!=='inventory')await manager.control(s.id,action,p);
    const snapshot=await manager.control(s.id,'inventory');
    json(res,{...snapshot,groups:inventoryGroups(snapshot.window),account:{id:s.id,name:s.name}});return true;
   }finally{busy.delete(lock);}
  }
  if(path!=='/api/mod/control'||method!=='POST')throw fail('Controller endpoint not found.',404);
  const b=await body(req),sessions=owned(b.ids,u),action=b.action;
  if(!['mirror','stop','chat','primary','secondary','drop-held','start','disconnect'].includes(action))throw fail('Unsupported controller action.');
  let p=b.params||{};
  if(action==='mirror'){
   if(!Array.isArray(p.keys)||p.keys.some(k=>!keys.has(k))||!Number.isFinite(p.yaw)||!Number.isFinite(p.pitch)||Math.abs(p.yaw)>Math.PI*4||Math.abs(p.pitch)>Math.PI/2||!Number.isInteger(p.slot)||p.slot<0||p.slot>8)throw fail('Invalid controller input.');
   p={keys:[...new Set(p.keys)],yaw:p.yaw,pitch:p.pitch,slot:p.slot,attackHeld:p.attackHeld===true};
  }
  if(action==='chat'){
   limit('control-chat:'+u.id,6,10000);
   if(typeof p.text!=='string'||!p.text.trim()||p.text.length>256||/[\r\n\x00]/.test(p.text))throw fail('Enter one message or command, up to 256 characters.');p={text:p.text};
  }
  if(['primary','secondary','drop-held'].includes(action))limit('mod-interact:'+d.id,120,60000);
  if(action==='start')limit('start:'+u.id,12,60000);
  const results=await Promise.all(sessions.map(async s=>{
   const lock=d.id+':'+s.id;
   if(busy.has(lock)&&action!=='stop')return {id:s.id,ok:false,error:'Previous action is still running.'};
   if(!['start','disconnect'].includes(action)&&s.status!=='online')return {id:s.id,ok:false,error:'Account is offline.'};
   if(action!=='stop')busy.add(lock);
   try{
    if(action==='start')await manager.start(s.id,u.id);
    else if(action==='disconnect')manager.stop(s.id);
    else if(action==='mirror')await manager.control(s.id,'mirror',p);
    else await manager.control(s.id,action,action==='chat'?p:{});
    return {id:s.id,ok:true};
   }catch(e){return {id:s.id,ok:false,error:String(e.message||'Action failed.').slice(0,200)};}
   finally{if(action!=='stop')busy.delete(lock);}
  }));
  json(res,{results});return true;
 }
 async function authenticated(req,res,path,method,u){
  if(path==='/api/mod-devices'&&method==='GET'){json(res,{devices:db.prepare('SELECT id,created,expires,last_seen FROM mod_devices WHERE user_id=? AND token_hash IS NOT NULL AND expires>?').all(u.id,Date.now())});return true;}
  if(path==='/api/mod-devices/approve'&&method==='POST'){
   limit('mod-approve:'+u.id,15,600000);const b=await body(req),code=String(b.code||'').toUpperCase();
   if(!/^[A-F0-9]{12}$/.test(code))throw fail('Enter the 12-character code shown in Minecraft.');
   const d=db.prepare('SELECT id FROM mod_devices WHERE code_hash=? AND user_id IS NULL AND expires>?').get(hash(code),Date.now());
   if(!d)throw fail('Link expired or already used. Request a new link in Minecraft.');
   if(db.prepare('SELECT count(*) n FROM mod_devices WHERE user_id=? AND expires>?').get(u.id,Date.now()).n>=10)throw fail('Remove an old controller before linking another.');
   db.prepare('UPDATE mod_devices SET user_id=? WHERE id=? AND user_id IS NULL').run(u.id,d.id);json(res,{ok:true});return true;
  }
  if(path==='/api/mod-devices/revoke'&&method==='POST'){
   const b=await body(req);db.prepare('DELETE FROM mod_devices WHERE id=? AND user_id=?').run(String(b.id||''),u.id);json(res,{ok:true});return true;
  }
  return false;
 }
 return {external,authenticated};
}
