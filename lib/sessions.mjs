import {fork} from 'node:child_process';
import {join} from 'node:path';
import {resolveTarget} from './security.mjs';
export class SessionManager{
 constructor(db,{dataDir,tokenKey,max=8}){this.db=db;this.dataDir=dataDir;this.tokenKey=tokenKey;this.max=max;this.workers=new Map();this.auth=new Map();this.authProgress=new Map();this.retries=new Map();this.shuttingDown=false;this.telemetry=new Map();this.snapshots=new Map();this.requests=new Map();this.onEvent=()=>{};this.regions=null;this.pumping=false;}
 plans(){return JSON.parse(this.db.prepare("SELECT value FROM settings WHERE key='plans'").get().value);}
 slots(userId){const user=this.db.prepare('SELECT plan,slot_override,gift_slots,gift_until FROM users WHERE id=?').get(userId);return Math.max(1,user?.slot_override||this.plans().find(p=>p.id===user?.plan)?.slots||1)+(user?.gift_until>Date.now()?user.gift_slots:0);}
 setting(key,fallback){try{return JSON.parse(this.db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value)||fallback;}catch{return fallback;}}
 log(id,kind,text){this.db.prepare('INSERT INTO logs(session_id,kind,text,created) VALUES(?,?,?,?)').run(id,kind,String(text).replace(/\x1b\[[0-9;]*m/g,'').slice(0,2000),Date.now());this.db.prepare('DELETE FROM logs WHERE session_id=? AND id NOT IN (SELECT id FROM logs WHERE session_id=? ORDER BY id DESC LIMIT 2000)').run(id,id);}
 async start(id,userId,resume=false){
  const s=this.db.prepare('SELECT * FROM sessions WHERE id=? AND user_id=?').get(id,userId);if(!s)throw Error('Session not found.');
  const user=this.db.prepare('SELECT suspended,verified FROM users WHERE id=?').get(userId);if(user.suspended)throw Object.assign(Error('This workspace is suspended. Contact support.'),{status:403});
  if(this.setting('requireVerification',false)&&!user.verified)throw Object.assign(Error('Verify your email address before connecting.'),{status:403});
  const maintenance=this.setting('maintenance',{});if(maintenance.enabled)throw Object.assign(Error(maintenance.message||'The service is in maintenance mode.'),{status:503});
  if(this.setting('blockedHosts',[]).some(h=>s.host===h||s.host.endsWith('.'+h)))throw Object.assign(Error('Connections to this server are disabled by the operator.'),{status:403});
  if(this.workers.has(id))return;
  if(this.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=? AND desired=1 AND id<>?').get(userId,id).n>=this.slots(userId))throw Object.assign(Error('Your concurrent session limit is reached.'),{status:409});
  if(this.db.prepare('SELECT id FROM sessions WHERE account_id=? AND desired=1 AND id<>?').get(s.account_id,id))throw Object.assign(Error('This Minecraft account already has an active session.'),{status:409});
  const localCount=[...this.workers.values()].filter(h=>h.region==='primary').length;
  const remote=this.db.prepare('SELECT * FROM regions WHERE id=?').get(s.region);
  const remoteCount=[...this.workers.values()].filter(h=>h.region===s.region).length;
  if(s.region!=='primary'&&!remote)throw Object.assign(Error('Select a configured worker region.'),{status:400});
  if(s.region==='primary'?localCount>=this.max:!remote.heartbeat||remote.heartbeat<Date.now()-45000||remoteCount>=remote.capacity){this.db.prepare("UPDATE sessions SET desired=1,status='queued',last_error=NULL WHERE id=?").run(id);if(s.status!=='queued')this.log(id,'system','Queued: waiting for capacity in '+s.region+'.');return;}
  // Reserve the slot synchronously before DNS/authentication to prevent parallel request races.
  this.db.prepare("UPDATE sessions SET desired=1,status='connecting',last_error=NULL,online_since=NULL WHERE id=?").run(id);
  if(!resume)this.authProgress.delete(id);const handle={child:null,timer:null,region:s.region,attempts:resume?(this.retries.get(id)||0):0,stopped:false,logWindow:Date.now(),logCount:0};this.workers.set(id,handle);
  try{
   await resolveTarget(s.host,s.port);
   if(handle.stopped||this.shuttingDown)return;
   this.log(id,'system','Connecting to '+s.host+':'+s.port+'.');
   const child=s.region==='primary'?fork(new URL('./worker.mjs',import.meta.url),[],{execArgv:['--max-old-space-size=320'],env:{PATH:process.env.PATH,TOKEN_KEY:this.tokenKey,NODE_ENV:'production'},stdio:['ignore','ignore','ignore','ipc']}):this.regions.spawn(s.region,id,s);handle.child=child;
   let ended=false;
   const end=(reason,retry=false)=>{if(ended)return;ended=true;clearTimeout(handle.timer);this.auth.delete(id);this.telemetry.delete(id);if(handle.stopped)return;this.log(id,retry?'system':'error',reason);this.onEvent(s,'disconnect',String(reason).startsWith('Kicked:')?'Server kick: manual attention required.':'Connection interrupted. Check session logs.');
    if(retry&&s.reconnect&&handle.attempts<5&&!this.shuttingDown){handle.attempts++;this.retries.set(id,handle.attempts);const wait=Math.min(120,10*2**(handle.attempts-1));this.db.prepare("UPDATE sessions SET status='reconnecting',online_since=NULL,last_error=? WHERE id=?").run(reason,id);this.log(id,'system','Network reconnect in '+wait+' seconds.');handle.timer=setTimeout(()=>{if(handle.stopped)return;this.workers.delete(id);this.start(id,userId,true).catch(e=>{this.db.prepare("UPDATE sessions SET desired=0,status='error',last_error=? WHERE id=?").run(e.message,id);});},wait*1000);}
    else{this.workers.delete(id);this.retries.delete(id);this.db.prepare("UPDATE sessions SET desired=0,status='error',online_since=NULL,last_error=? WHERE id=?").run(reason,id);}
   };
   handle.timer=setTimeout(()=>{end('Sign-in or connection did not finish. Start again to retry.',false);child.kill();},20*60*1000);
   child.on('message',m=>{if(handle.stopped||ended)return;
    if(m.type==='auth'){this.authProgress.set(id,{phase:'waiting'});this.auth.set(id,{code:String(m.code),url:'https://www.microsoft.com/link',expires:m.expires});this.db.prepare("UPDATE sessions SET status='authenticating' WHERE id=?").run(id);this.log(id,'system','Microsoft sign-in required. Use the sign-in button on this session.');}
    if(m.type==='authenticated'){this.auth.delete(id);this.authProgress.set(id,{phase:'complete',username:m.username});this.db.prepare('UPDATE accounts SET username=? WHERE id=?').run(m.username,s.account_id);this.db.prepare("UPDATE sessions SET status='connecting' WHERE id=?").run(id);this.log(id,'system','Microsoft sign-in completed as '+m.username+'. Joining the Minecraft server.');}
    if(m.type==='login'){this.auth.delete(id);this.db.prepare('UPDATE accounts SET username=? WHERE id=?').run(m.username,s.account_id);this.log(id,'system','Authenticated as '+m.username+'.');}
    if(m.type==='online'){clearTimeout(handle.timer);this.retries.delete(id);handle.attempts=0;this.db.prepare("UPDATE sessions SET status='online',online_since=?,last_error=NULL WHERE id=?").run(Date.now(),id);this.log(id,'system','Connected. Minecraft '+m.version+'. No session time limit.');this.onEvent(s,'online','Minecraft session connected.');let delay=0;for(const command of JSON.parse(s.join_commands||'[]').slice(0,5)){delay+=Math.min(30000,Math.max(1000,command.delay||1000));const t=setTimeout(()=>{if(!handle.stopped&&child.connected)child.send({type:'chat',text:command.text});},delay);t.unref();}}
    if(m.type==='telemetry')this.telemetry.set(id,{...m.value,updated:Date.now()});
    if(m.type==='health-alert'||m.type==='death'){this.log(id,'system',m.type==='death'?'Player died.':'Player health is low.');this.onEvent(s,m.type,m.type==='death'?'Your Minecraft player died.':'Your Minecraft player has low health.');}
    if(m.type==='snapshot'){const request=this.snapshots.get(m.requestId);if(request){clearTimeout(request.timer);this.snapshots.delete(m.requestId);request.resolve(m.value);}}
    if(m.type==='control-result'){const request=this.requests.get(m.requestId);if(request){clearTimeout(request.timer);this.requests.delete(m.requestId);if(m.error)request.reject(Object.assign(Error(m.error),{status:409}));else request.resolve(m.value);}}
    if(m.type==='diagnostic')this.log(id,'diagnostic',m.text);
    if(m.type==='log'){if(Date.now()-handle.logWindow>1000){handle.logWindow=Date.now();handle.logCount=0;}if(handle.logCount++<15)this.log(id,m.kind,m.text);}
    if(m.type==='ended')end(m.reason,m.retry);
   });child.on('error',()=>end('Minecraft worker could not start.',false));child.on('exit',()=>end('Minecraft worker exited unexpectedly.',false));child.send({type:'start',session:s,cacheDir:join(this.dataDir,'accounts',s.account_id)});
  }catch(e){this.workers.delete(id);this.db.prepare("UPDATE sessions SET desired=0,status='error',last_error=? WHERE id=?").run(e.message,id);this.log(id,'error',e.message);throw Object.assign(e,{status:400});}
 }
 snapshot(id){const child=this.workers.get(id)?.child;if(!child?.connected)throw Object.assign(Error('Session is not connected.'),{status:409});return new Promise((resolve,reject)=>{const requestId=String(Date.now())+Math.random();const timer=setTimeout(()=>{this.snapshots.delete(requestId);reject(Object.assign(Error('World snapshot timed out. Is the player in a loaded chunk?'),{status:504}));},12000);this.snapshots.set(requestId,{resolve,reject,timer});child.send({type:'snapshot',requestId});});}
 control(id,action,params={}){const child=this.workers.get(id)?.child;if(!child?.connected)throw Object.assign(Error('Session is not connected.'),{status:409});return new Promise((resolve,reject)=>{const requestId=String(Date.now())+Math.random();const timer=setTimeout(()=>{this.requests.delete(requestId);reject(Object.assign(Error('Game action timed out.'),{status:504}));},20000);this.requests.set(requestId,{resolve,reject,timer});child.send({type:'control',requestId,action,params});});}
 async pump(){if(this.pumping||this.shuttingDown||this.setting('maintenance',{}).enabled)return;this.pumping=true;try{for(const s of this.db.prepare("SELECT id,user_id FROM sessions WHERE desired=1 AND status='queued' ORDER BY created").all()){await this.start(s.id,s.user_id).catch(e=>{this.db.prepare("UPDATE sessions SET desired=0,status='error',last_error=? WHERE id=?").run(e.message,s.id);});}}finally{this.pumping=false;}}
 stop(id,persist=true){const handle=this.workers.get(id);if(handle){handle.stopped=true;clearTimeout(handle.timer);if(handle.child){if(handle.child.connected)handle.child.send({type:'stop'});const timer=setTimeout(()=>handle.child.kill('SIGKILL'),3000);timer.unref();}this.workers.delete(id);}this.auth.delete(id);this.retries.delete(id);this.db.prepare(`UPDATE sessions SET status='stopped',online_since=NULL${persist?',desired=0':''} WHERE id=?`).run(id);}
 enforce(userId){const sessions=this.db.prepare('SELECT id FROM sessions WHERE user_id=? AND desired=1 ORDER BY created').all(userId);for(const s of sessions.slice(this.slots(userId))){this.stop(s.id);this.log(s.id,'system','Stopped because the workspace session limit changed.');}}
 async resume(){const old=this.db.prepare('SELECT id,user_id FROM sessions WHERE desired=1 ORDER BY created').all();this.db.prepare("UPDATE sessions SET status='stopped',desired=0,online_since=NULL").run();for(const s of old){await this.start(s.id,s.user_id).catch(()=>{});}}
 shutdown(){this.shuttingDown=true;for(const id of this.workers.keys()){const s=this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id);if(s)this.onEvent(s,'maintenance','Service deployment: this session will reconnect after the worker restart.');this.stop(id,false);}}
}
