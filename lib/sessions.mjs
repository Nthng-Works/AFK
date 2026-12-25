import {fork} from 'node:child_process';
import {join} from 'node:path';
import {resolveTarget} from './security.mjs';
export class SessionManager{
 constructor(db,{dataDir,tokenKey,max=8}){this.db=db;this.dataDir=dataDir;this.tokenKey=tokenKey;this.max=max;this.workers=new Map();this.auth=new Map();this.retries=new Map();this.shuttingDown=false;}
 plans(){return JSON.parse(this.db.prepare("SELECT value FROM settings WHERE key='plans'").get().value);}
 slots(userId){const user=this.db.prepare('SELECT plan FROM users WHERE id=?').get(userId);return this.plans().find(p=>p.id===user?.plan)?.slots||1;}
 log(id,kind,text){this.db.prepare('INSERT INTO logs(session_id,kind,text,created) VALUES(?,?,?,?)').run(id,kind,String(text).replace(/\x1b\[[0-9;]*m/g,'').slice(0,2000),Date.now());this.db.prepare('DELETE FROM logs WHERE session_id=? AND id NOT IN (SELECT id FROM logs WHERE session_id=? ORDER BY id DESC LIMIT 200)').run(id,id);}
 async start(id,userId,resume=false){
  const s=this.db.prepare('SELECT * FROM sessions WHERE id=? AND user_id=?').get(id,userId);if(!s)throw Error('Session not found.');
  if(this.workers.has(id))return;
  if(this.db.prepare('SELECT count(*) n FROM sessions WHERE user_id=? AND desired=1 AND id<>?').get(userId,id).n>=this.slots(userId))throw Object.assign(Error('Your concurrent session limit is reached.'),{status:409});
  if(this.workers.size>=this.max)throw Object.assign(Error('The host is at capacity. Try again shortly.'),{status:503});
  if(this.db.prepare('SELECT id FROM sessions WHERE account_id=? AND desired=1 AND id<>?').get(s.account_id,id))throw Object.assign(Error('This Minecraft account already has an active session.'),{status:409});
  // Reserve the slot synchronously before DNS/authentication to prevent parallel request races.
  this.db.prepare("UPDATE sessions SET desired=1,status='connecting',last_error=NULL,online_since=NULL WHERE id=?").run(id);
  const handle={child:null,timer:null,attempts:resume?(this.retries.get(id)||0):0,stopped:false};this.workers.set(id,handle);
  try{
   await resolveTarget(s.host,s.port);
   if(handle.stopped||this.shuttingDown)return;
   this.log(id,'system','Connecting to '+s.host+':'+s.port+'.');
   const child=fork(new URL('./worker.mjs',import.meta.url),[],{execArgv:['--max-old-space-size=320'],env:{PATH:process.env.PATH,TOKEN_KEY:this.tokenKey,NODE_ENV:'production'},stdio:['ignore','ignore','ignore','ipc']});handle.child=child;
   let ended=false;
   const end=(reason,retry=false)=>{if(ended)return;ended=true;clearTimeout(handle.timer);this.auth.delete(id);if(handle.stopped)return;this.log(id,retry?'system':'error',reason);
    if(retry&&s.reconnect&&handle.attempts<5&&!this.shuttingDown){handle.attempts++;this.retries.set(id,handle.attempts);const wait=Math.min(120,10*2**(handle.attempts-1));this.db.prepare("UPDATE sessions SET status='reconnecting',online_since=NULL,last_error=? WHERE id=?").run(reason,id);this.log(id,'system','Network reconnect in '+wait+' seconds.');handle.timer=setTimeout(()=>{if(handle.stopped)return;this.workers.delete(id);this.start(id,userId,true).catch(e=>{this.db.prepare("UPDATE sessions SET desired=0,status='error',last_error=? WHERE id=?").run(e.message,id);});},wait*1000);}
    else{this.workers.delete(id);this.retries.delete(id);this.db.prepare("UPDATE sessions SET desired=0,status='error',online_since=NULL,last_error=? WHERE id=?").run(reason,id);}
   };
   handle.timer=setTimeout(()=>{end('Sign-in or connection did not finish. Start again to retry.',false);child.kill();},20*60*1000);
   child.on('message',m=>{if(handle.stopped||ended)return;
    if(m.type==='auth'){this.auth.set(id,{code:String(m.code),url:'https://www.microsoft.com/link',expires:m.expires});this.db.prepare("UPDATE sessions SET status='authenticating' WHERE id=?").run(id);this.log(id,'system','Microsoft sign-in required. Use the sign-in button on this session.');}
    if(m.type==='login'){this.auth.delete(id);this.db.prepare('UPDATE accounts SET username=? WHERE id=?').run(m.username,s.account_id);this.log(id,'system','Authenticated as '+m.username+'.');}
    if(m.type==='online'){clearTimeout(handle.timer);this.retries.delete(id);handle.attempts=0;this.db.prepare("UPDATE sessions SET status='online',online_since=?,last_error=NULL WHERE id=?").run(Date.now(),id);this.log(id,'system','Connected. Minecraft '+m.version+'. No session time limit.');}
    if(m.type==='log')this.log(id,m.kind,m.text);
    if(m.type==='ended')end(m.reason,m.retry);
   });child.on('error',()=>end('Minecraft worker could not start.',false));child.on('exit',()=>end('Minecraft worker exited unexpectedly.',false));child.send({type:'start',session:s,cacheDir:join(this.dataDir,'accounts',s.account_id)});
  }catch(e){this.workers.delete(id);this.db.prepare("UPDATE sessions SET desired=0,status='error',last_error=? WHERE id=?").run(e.message,id);this.log(id,'error',e.message);throw Object.assign(e,{status:400});}
 }
 stop(id,persist=true){const handle=this.workers.get(id);if(handle){handle.stopped=true;clearTimeout(handle.timer);if(handle.child){if(handle.child.connected)handle.child.send({type:'stop'});const timer=setTimeout(()=>handle.child.kill('SIGKILL'),3000);timer.unref();}this.workers.delete(id);}this.auth.delete(id);this.retries.delete(id);this.db.prepare(`UPDATE sessions SET status='stopped',online_since=NULL${persist?',desired=0':''} WHERE id=?`).run(id);}
 enforce(userId){const sessions=this.db.prepare('SELECT id FROM sessions WHERE user_id=? AND desired=1 ORDER BY created').all(userId);for(const s of sessions.slice(this.slots(userId))){this.stop(s.id);this.log(s.id,'system','Stopped because the workspace session limit changed.');}}
 async resume(){const old=this.db.prepare('SELECT id,user_id FROM sessions WHERE desired=1 ORDER BY created').all();this.db.prepare("UPDATE sessions SET status='stopped',desired=0,online_since=NULL").run();for(const s of old){await this.start(s.id,s.user_id).catch(()=>{});}}
 shutdown(){this.shuttingDown=true;for(const id of this.workers.keys())this.stop(id,false);}
}
