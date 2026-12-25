// Run on a separate worker host. HTTPS to the coordinator is mandatory outside localhost.
import {fork} from 'node:child_process';
import {mkdirSync,existsSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {token} from './lib/security.mjs';
const origin=process.env.AFK_COORDINATOR,key=process.env.AFK_REGION_KEY,dir=resolve(process.env.DATA_DIR||'agent-data');
if(!origin?.startsWith('https://')||!key)throw Error('Set AFK_COORDINATOR=https://afk.nthngworks.dev and AFK_REGION_KEY.');
mkdirSync(dir,{recursive:true,mode:0o700});const keyfile=join(dir,'token-key');if(!existsSync(keyfile))writeFileSync(keyfile,token(),{mode:0o600});const tokenKey=readFileSync(keyfile,'utf8').trim();
const workers=new Map(),events=[];let lastContact=Date.now(),stopping=false;
const enqueue=(id,type,message)=>{if(events.length<500)events.push({id,type,message});};
async function poll(){if(stopping)return;try{const batch=events.splice(0,150);const response=await fetch(origin+'/api/agents/poll',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({events:batch}),signal:AbortSignal.timeout(15000)});if(!response.ok){events.unshift(...batch);throw Error('Coordinator rejected request: '+response.status);}const {jobs}=await response.json();lastContact=Date.now();for(const job of jobs){let child=workers.get(job.id);if(job.type==='forget'){if(/^[a-f0-9-]{36}$/.test(job.accountId)){for(const [sessionId,worker]of workers)if(worker.accountId===job.accountId){worker.kill();workers.delete(sessionId);}setTimeout(()=>rmSync(join(dir,'accounts',job.accountId),{recursive:true,force:true}),2000).unref();}continue;}if(job.type==='start'){if(child)continue;if(workers.size>=(Number(process.env.MAX_WORKERS)||8))continue;child=fork(new URL('./lib/worker.mjs',import.meta.url),[],{execArgv:['--max-old-space-size=320'],env:{PATH:process.env.PATH,TOKEN_KEY:tokenKey,NODE_ENV:'production'},stdio:['ignore','ignore','ignore','ipc']});child.accountId=job.session.account_id;workers.set(job.id,child);child.on('message',message=>enqueue(job.id,'message',message));child.on('exit',()=>{workers.delete(job.id);enqueue(job.id,'exit');});child.send({...job,cacheDir:join(dir,'accounts',job.session.account_id)});}else if(child?.connected)child.send(job);}}
catch(e){console.error(e.message);if(Date.now()-lastContact>90000){for(const c of workers.values())c.kill();workers.clear();}}
finally{if(!stopping)setTimeout(poll,1500);}}
poll();
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;for(const c of workers.values())c.kill();setTimeout(()=>process.exit(0),1000);});
