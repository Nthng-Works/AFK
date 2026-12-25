import mineflayer from 'mineflayer';
import net from 'node:net';
import {readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {encrypt,decrypt,resolveTarget} from './security.mjs';
const send=(type,data={})=>{if(process.connected)process.send({type,...data});};
let bot,finished=false;
const finish=(reason,retry=false)=>{if(finished)return;finished=true;send('ended',{reason:String(reason).slice(0,500),retry});setTimeout(()=>process.exit(0),150).unref();};
process.on('message',async message=>{
 if(message.type==='stop'){finished=true;try{bot?.quit('Stopped from nthng works.');}catch{}setTimeout(()=>process.exit(0),100).unref();return;}
 if(message.type==='chat'){try{bot?.chat(message.text);}catch{send('log',{kind:'error',text:'Unable to send message.'});}return;}
 if(message.type!=='start')return;
 try{
  const {session,cacheDir}=message;
  const target=await resolveTarget(session.host,session.port,{allowLocalTest:process.env.AFK_TEST_LOCAL==='1'});
  mkdirSync(cacheDir,{recursive:true,mode:0o700});
  const cache=({cacheName})=>{
   if(!/^[a-z0-9]+$/.test(cacheName))throw Error('Invalid cache key');
   const path=join(cacheDir,cacheName+'.enc');let value;
   const getCached=async()=>{if(value===undefined){try{value=decrypt(readFileSync(path,'utf8'),process.env.TOKEN_KEY);}catch(e){if(e.code!=='ENOENT')throw Error('Unable to decrypt Microsoft credentials. Contact the administrator.');value={};}}return value;};
   const setCached=async data=>{value=data;writeFileSync(path+'.tmp',encrypt(data,process.env.TOKEN_KEY),{mode:0o600});renameSync(path+'.tmp',path);};
   return {getCached,setCached,reset:async()=>setCached({}),setCachedPartial:async data=>setCached({...await getCached(),...data})};
  };
  const options={host:session.host,port:session.port,username:session.account_id,auth:'microsoft',profilesFolder:cache,version:session.version||false,hideErrors:true,
   onMsaCode:code=>send('auth',{code:code.user_code,url:'https://www.microsoft.com/link',expires:Date.now()+(Number(code.expires_in)||900)*1000}),
   connect(client){const socket=net.createConnection({host:target.address,port:target.port,family:target.family});socket.setTimeout(30000,()=>socket.destroy(Error('Connection timed out')));socket.once('connect',()=>{socket.setTimeout(0);client.emit('connect');});client.setSocket(socket);}
  };
  if(process.env.AFK_TEST_OFFLINE==='1')options.auth='offline';
  bot=mineflayer.createBot(options);
  bot.once('login',()=>send('login',{username:bot.username}));
  bot.on('spawn',()=>send('online',{username:bot.username,version:bot.version}));
  bot.on('messagestr',text=>send('log',{kind:'chat',text:String(text).slice(0,1500)}));
  bot.on('kicked',reason=>finish('Kicked: '+(typeof reason==='string'?reason:JSON.stringify(reason)),false));
  bot.on('error',error=>finish(error.message,['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','EAI_AGAIN'].includes(error.code)));
  bot.on('end',reason=>finish('Disconnected: '+reason,reason==='socketClosed'||reason==='socketError'));
 }catch(e){finish(e.message,false);}
});
process.on('uncaughtException',e=>finish(e.message,false));
process.on('unhandledRejection',e=>finish(e?.message||'Connection failed',false));
process.on('disconnect',()=>process.exit(0));
