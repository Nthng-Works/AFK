import mineflayer from 'mineflayer';
import {connectPinned} from './connection.mjs';
import {installGame} from './game.mjs';
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {encrypt,decrypt,resolveTarget} from './security.mjs';
const send=(type,data={})=>{if(process.connected)process.send({type,...data});};
let bot,game,finished=false,telemetryTimer,lastHealthAlert=0;
const finish=(reason,retry=false)=>{if(finished)return;finished=true;send('ended',{reason:String(reason).slice(0,500),retry});setTimeout(()=>process.exit(0),150).unref();};
process.on('message',async message=>{
 if(message.type==='control'){try{if(!game)throw Error('Minecraft is still connecting.');send('control-result',{requestId:message.requestId,value:await game.control(message.action,message.params)});if(message.action==='chat')send('log',{kind:'outgoing',text:String(message.params?.text||'').slice(0,1500)});}catch(e){send('control-result',{requestId:message.requestId,error:String(e.message).slice(0,300)});}return;}
 if(message.type==='stop'){finished=true;try{bot?.quit('Stopped from nthng works.');}catch{}setTimeout(()=>process.exit(0),100).unref();return;}
 if(message.type==='chat'){try{bot?.chat(message.text);}catch{send('log',{kind:'error',text:'Unable to send message.'});}return;}
 if(message.type==='snapshot'){const blocks=[];const position=bot?.entity?.position;if(position){const center=position.floored();for(let x=-8;x<=8;x++)for(let y=-8;y<=8;y++)for(let z=-8;z<=8;z++){const b=bot.blockAt(center.offset(x,y,z),false);if(b&&b.boundingBox==='block'&&!/air|water|lava/.test(b.name))blocks.push([x,y,z,b.name]);}send('snapshot',{requestId:message.requestId,value:{center:{x:center.x,y:center.y,z:center.z},blocks,dimension:bot.game?.dimension}});}else send('snapshot',{requestId:message.requestId,value:{blocks:[],center:null}});return;}
 if(message.type!=='start')return;
 try{
  const {session,cacheDir}=message;
  send('diagnostic',{text:'DNS / SRV: validating public server destination.'});
  const target=await resolveTarget(session.host,session.port,{allowLocalTest:process.env.AFK_TEST_LOCAL==='1'});
  send('diagnostic',{text:'DNS / SRV: public destination validated. Protocol '+(session.version||'automatic')+'.'});
  mkdirSync(cacheDir,{recursive:true,mode:0o700});
  if(['live','sisu','msal'].some(name=>existsSync(join(cacheDir,name+'.enc'))))send('diagnostic',{text:'Authentication: reusing saved encrypted Microsoft sign-in; refreshing tokens when needed.'});
  const cache=({cacheName})=>{
   if(!/^[a-z0-9]+$/.test(cacheName))throw Error('Invalid cache key');
   const path=join(cacheDir,cacheName+'.enc');let value;
   const getCached=async()=>{if(value===undefined){try{value=decrypt(readFileSync(path,'utf8'),process.env.TOKEN_KEY);}catch(e){if(e.code!=='ENOENT')throw Error('Unable to decrypt Microsoft credentials. Contact the administrator.');value={};}}return value;};
   const setCached=async data=>{value=data;writeFileSync(path+'.tmp',encrypt(data,process.env.TOKEN_KEY),{mode:0o600});renameSync(path+'.tmp',path);};
   return {getCached,setCached,reset:async()=>setCached({}),setCachedPartial:async data=>setCached({...await getCached(),...data})};
  };
  const options={host:session.host,fakeHost:session.host,port:session.port,username:session.account_id,auth:'microsoft',profilesFolder:cache,version:session.version||false,hideErrors:true,
   onMsaCode:code=>{send('diagnostic',{text:'Authentication: waiting for account-owner approval at Microsoft.'});send('auth',{code:code.user_code,url:'https://www.microsoft.com/link',expires:Date.now()+(Number(code.expires_in)||900)*1000});},
   connect(client){connectPinned(client,target,{onConnect:()=>send('diagnostic',{text:'TCP connected. Negotiating Minecraft protocol for '+session.host+'.'})});}
  };
  if(process.env.AFK_TEST_OFFLINE==='1')options.auth='offline';
  bot=mineflayer.createBot(options);
  game=installGame(bot);
  bot._client.on('session',value=>{const username=value.selectedProfile?.name;if(username)send('authenticated',{username});});
  bot.once('login',()=>send('login',{username:bot.username}));
  bot.on('spawn',()=>{send('online',{username:bot.username,version:bot.version});clearInterval(telemetryTimer);telemetryTimer=setInterval(()=>{if(!bot.entity)return;const p=bot.entity.position;send('telemetry',{value:{health:bot.health,food:bot.food,dimension:String(bot.game?.dimension||''),position:{x:Math.round(p.x*10)/10,y:Math.round(p.y*10)/10,z:Math.round(p.z*10)/10},ping:bot.players?.[bot.username]?.ping??null,version:bot.version}});},3000);telemetryTimer.unref();});
  bot.on('death',()=>send('death'));
  bot.on('health',()=>{if(bot.health>0&&bot.health<=6&&Date.now()-lastHealthAlert>60000){lastHealthAlert=Date.now();send('health-alert');}});
  bot.on('messagestr',text=>send('log',{kind:'chat',text:String(text).slice(0,1500)}));
  bot.on('kicked',reason=>finish('Kicked: '+(typeof reason==='string'?reason:JSON.stringify(reason)),false));
  bot.on('error',error=>finish(error.message,['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','EAI_AGAIN'].includes(error.code)));
  bot.on('end',reason=>finish('Disconnected: '+reason,reason==='socketClosed'||reason==='socketError'));
 }catch(e){finish(e.message,false);}
});
process.on('uncaughtException',e=>finish(e.message,false));
process.on('unhandledRejection',e=>finish(e?.message||'Connection failed',false));
process.on('disconnect',()=>process.exit(0));
