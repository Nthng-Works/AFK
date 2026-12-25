import {createGroupControl} from './lib/group-control.mjs';
import {createModBridge} from './lib/mod-bridge.mjs';
import {createVisualAssets} from './lib/visual-assets.mjs';
import http from 'node:http';
import {createBilling} from './lib/billing.mjs';
import {readFile,mkdir,rm} from 'node:fs/promises';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import Stripe from 'stripe';
import {openStore} from './lib/store.mjs';
import {SessionManager} from './lib/sessions.mjs';
import {createFeatures} from './lib/features.mjs';
import {token,digest,passwordHash,passwordValid} from './lib/security.mjs';
const dataDir=resolve(process.env.DATA_DIR||'data');await mkdir(dataDir,{recursive:true,mode:0o700});
const keyPath=join(dataDir,'token-key');if(!existsSync(keyPath))writeFileSync(keyPath,token(),{mode:0o600});const tokenKey=readFileSync(keyPath,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(tokenKey))throw Error('Invalid encryption key.');
const db=openStore(dataDir),manager=new SessionManager(db,{dataDir,tokenKey,max:Number(process.env.MAX_WORKERS)||8});
const origin=process.env.PUBLIC_ORIGIN||'http://localhost:4175',secure=origin.startsWith('https:'),port=Number(process.env.PORT)||4175;
let stripe,prices={},billingReady=false,stripeWebhookSecret;
let features;
let billing;
function reloadIntegrations(){const c=features?.secrets().stripe||{};const key=process.env.STRIPE_SECRET_KEY||c.secretKey;stripe=key?new Stripe(key,{timeout:10000,maxNetworkRetries:1}):null;prices={plus:process.env.STRIPE_PRICE_PLUS||c.pricePlus,pro:process.env.STRIPE_PRICE_PRO||c.pricePro,plusAnnual:process.env.STRIPE_PRICE_PLUS_ANNUAL||c.pricePlusAnnual,proAnnual:process.env.STRIPE_PRICE_PRO_ANNUAL||c.priceProAnnual,slot:process.env.STRIPE_PRICE_SLOT||c.priceSlot,gift:process.env.STRIPE_PRICE_GIFT||c.priceGift};stripeWebhookSecret=process.env.STRIPE_WEBHOOK_SECRET||c.webhookSecret;billingReady=!!(stripe&&stripeWebhookSecret&&prices.plus&&prices.pro);}
const rates=new Map();
function limit(key,max,windowMs){const now=Date.now();let r=rates.get(key);if(!r||r.until<=now){r={count:0,until:now+windowMs};rates.set(key,r);}if(++r.count>max)throw Object.assign(Error('Too many requests. Try again later.'),{status:429});}
setInterval(()=>{const now=Date.now();for(const [k,v]of rates)if(v.until<now)rates.delete(k);db.prepare('DELETE FROM logins WHERE expires<?').run(now);},60000).unref();
const fail=(message,status=400)=>Object.assign(Error(message),{status});
async function body(req,raw=false){let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>(req.url.startsWith('/api/agents/poll')?1048576:65536))throw fail('Request is too large.',413);parts.push(chunk);}const buffer=Buffer.concat(parts);if(raw)return buffer;try{return JSON.parse(buffer.toString()||'{}');}catch{throw fail('Invalid JSON.');}}
function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
const websiteSessionDays=90;
function setSessionCookie(res,value){res.setHeader('Set-Cookie',`afk_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${websiteSessionDays*86400}${secure?'; Secure':''}`);}
function login(req,res){
 const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('afk_session='))?.slice(12);if(!cookie||!/^[a-f0-9]{64}$/.test(cookie))return null;
 const u=db.prepare('SELECT u.*,l.csrf,l.token AS login_token,l.expires AS login_expires FROM logins l JOIN users u ON u.id=l.user_id WHERE l.token=? AND l.expires>?').get(digest(cookie),Date.now());
 if(u&&!u.suspended&&u.login_expires<Date.now()+(websiteSessionDays-1)*86400000){db.prepare('UPDATE logins SET expires=? WHERE token=?').run(Date.now()+websiteSessionDays*86400000,u.login_token);setSessionCookie(res,cookie);}
 return u;
}
function loginCookie(res,userId){const value=token();db.prepare('INSERT INTO logins VALUES (?,?,?,?)').run(digest(value),userId,token(),Date.now()+websiteSessionDays*86400000);setSessionCookie(res,value);}
function safeUser(u){return {id:u.id,email:u.email,role:u.role,plan:u.plan};}
function userSession(id,userId){const s=db.prepare('SELECT * FROM sessions WHERE id=? AND user_id=?').get(id,userId);if(!s)throw fail('Session not found.',404);return s;}
function requireAdmin(u){if(u.role!=='admin')throw fail('Administrator access required.',403);}
function text(value,min,max,label){if(typeof value!=='string'||value.trim().length<min||value.length>max)throw fail('Invalid '+label+'.');return value.trim();}
async function syncSubscription(subscriptionId){const subscription=await stripe.subscriptions.retrieve(subscriptionId);const userId=subscription.metadata.afkUserId;if(!userId)return;const item=subscription.items.data[0],active=['active','trialing'].includes(subscription.status),price=item?.price.id;const matched=Object.keys(prices).find(p=>prices[p]===price)||'free';const plan=active?(matched.startsWith('plus')?'plus':matched.startsWith('pro')?'pro':'free'):'free';db.prepare('UPDATE users SET plan=?,customer=?,subscription=?,slot_override=? WHERE id=?').run(plan,String(subscription.customer),subscription.id,active&&matched==='slot'?Math.min(32,Math.max(1,item.quantity||1)):null,userId);manager.enforce(userId);}
features=createFeatures({db,manager,tokenKey,dataDir,origin,json,body,limit,loginCookie,reloadIntegrations,getStripe:()=>({stripe,prices,billingReady})});reloadIntegrations();
billing=createBilling({getStripe:()=>({stripe,prices,billingReady}),json,body,limit,origin,manager,audit:(...args)=>features.audit(...args)});
const visualAssets=createVisualAssets({dataDir,limit});
const groupControl=createGroupControl({db,manager,body,json,limit});
const modBridge=createModBridge({db,manager,body,json,limit,origin});
const app=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 try{
  const url=new URL(req.url,origin),path=url.pathname,method=req.method;const clientIP=process.env.TRUST_PROXY==='1'?String(req.headers['x-afk-client-ip']||req.socket.remoteAddress):req.socket.remoteAddress;
  if(path==='/healthz')return json(res,{ok:true,service:'nthng-afk',commit:process.env.APP_COMMIT||'local'});
  if(await modBridge.external(req,res,path,method,clientIP))return;
  if(method==='POST'&&['/api/discord/interactions','/api/agents/poll'].includes(path)){await features.handleExternal(req,res,path);return;}
  if(path==='/api/billing/webhook'&&method==='POST'){
   if(!billingReady)throw fail('Billing is not configured.',503);let event;try{event=stripe.webhooks.constructEvent(await body(req,true),req.headers['stripe-signature'],stripeWebhookSecret);}catch{throw fail('Invalid webhook signature.');}
   if(!db.prepare('SELECT id FROM billing_events WHERE id=?').get(event.id)){if(event.type.startsWith('customer.subscription.'))await syncSubscription(event.data.object.id);if(event.type==='checkout.session.completed'&&event.data.object.subscription)await syncSubscription(event.data.object.subscription);if(event.type==='checkout.session.completed'&&event.data.object.payment_status==='paid'&&event.data.object.metadata?.afkGiftOwner)features.createGift(event.data.object.metadata.afkGiftOwner,Math.min(32,Number(event.data.object.metadata.slots)||3),30,event.data.object.id);db.prepare('INSERT OR IGNORE INTO billing_events VALUES(?,?)').run(event.id,Date.now());}return json(res,{received:true});
  }
  if(path.startsWith('/api/')){
   limit('api:'+clientIP,600,60000);
   if(method!=='GET'&&req.headers.origin!==origin)throw fail('Request origin is not allowed.',403);
   if(await features.handlePublic(req,res,path,method))return;
   if(['/api/auth/register','/api/auth/login'].includes(path)&&method==='POST'){
    limit('auth:'+clientIP,15,15*60000);const b=await body(req);const email=text(b.email,3,254,'email').toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw fail('Enter a valid email address.');if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)throw fail('Use a password of 12–128 characters.');
    let user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if(path.endsWith('register')){if(process.env.PUBLIC_REGISTRATION==='false')throw fail('Registration is currently closed.',403);if(user)throw fail('Unable to create account with that email.');if(db.prepare('SELECT count(*) n FROM users').get().n>=1000)throw fail('Registration is currently at capacity.',503);const id=randomUUID();db.prepare('INSERT INTO users(id,email,password,created) VALUES(?,?,?,?)').run(id,email,passwordHash(b.password),Date.now());user=db.prepare('SELECT * FROM users WHERE id=?').get(id);}else if(!user||!passwordValid(b.password,user.password))throw fail('Email or password is incorrect.',401);
    if(user.suspended)throw fail('This workspace is suspended. Contact support.',403);if(path.endsWith('login')&&user.mfa_secret)return json(res,{mfaRequired:true,challenge:features.challenge(user.id,'mfa',{})});db.prepare('UPDATE users SET last_login=? WHERE id=?').run(Date.now(),user.id);loginCookie(res,user.id);return json(res,{ok:true});
   }
   const u=login(req,res);if(!u)throw fail('Sign in to your workspace.',401);
   if(u.suspended)throw fail('This workspace is suspended.',403);
   if(method!=='GET'&&req.headers['x-csrf-token']!==u.csrf)throw fail('Refresh this page before trying again.',403);
   if(await modBridge.authenticated(req,res,path,method,u))return;
   if(await visualAssets(req,res,path,method,u))return;
   if(await groupControl(req,res,path,method,u))return;
   if(await billing(req,res,path,method,u))return;
   if(await features.authenticated(req,res,path,method,u))return;
   if(path==='/api/state'&&method==='GET'){
    const sessions=features.publicSessions(u.id).map(s=>({...s,auth:manager.auth.get(s.id)||null,authProgress:manager.authProgress.get(s.id)||null}));
    return json(res,{user:safeUser(u),csrf:u.csrf,plans:manager.plans(),billingReady,sessions,...features.ownState(u),accounts:db.prepare('SELECT id,label,username FROM accounts WHERE user_id=? ORDER BY created').all(u.id),activity:db.prepare('SELECT l.text,l.created AS time FROM logs l JOIN sessions s ON s.id=l.session_id WHERE s.user_id=? AND l.kind<>? ORDER BY l.id DESC LIMIT 10').all(u.id,'chat')});
   }
   if(path==='/api/auth/logout'&&method==='POST'){db.prepare('DELETE FROM logins WHERE token=?').run(u.login_token);res.setHeader('Set-Cookie',`afk_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure?'; Secure':''}`);return json(res,{ok:true});}
   if(path==='/api/auth/password'&&method==='POST'){const b=await body(req);if(!passwordValid(String(b.currentPassword||''),u.password))throw fail('Current password is incorrect.');if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)throw fail('Use a password of 12–128 characters.');db.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash(b.password),u.id);db.prepare('DELETE FROM logins WHERE user_id=? AND token<>?').run(u.id,u.login_token);db.prepare('DELETE FROM mod_devices WHERE user_id=?').run(u.id);return json(res,{ok:true});}
   if(path==='/api/accounts'&&method==='POST'){const b=await body(req);if(db.prepare('SELECT count(*) n FROM accounts WHERE user_id=?').get(u.id).n>=20)throw fail('Maximum 20 linked account profiles.');const id=randomUUID();db.prepare('INSERT INTO accounts(id,user_id,label,created) VALUES(?,?,?,?)').run(id,u.id,text(b.label,1,40,'account label'),Date.now());return json(res,{id},201);}
   const accountRoute=path.match(/^\/api\/accounts\/([a-f0-9-]+)$/);
   if(accountRoute&&method==='DELETE'){if(!db.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').get(accountRoute[1],u.id))throw fail('Account not found.',404);await features.removeAccount(accountRoute[1]);return json(res,{ok:true});}
   if(path==='/api/sessions'&&method==='POST'){
    limit('create:'+u.id,20,60000);if(db.prepare('SELECT count(*) n FROM sessions WHERE user_id=?').get(u.id).n>=30)throw fail('Delete an unused session before creating another (30 saved sessions maximum).');
    const b=await body(req);const name=text(b.name,1,40,'session name'),host=text(b.host,1,253,'server address'),version=String(b.version||'');if(!Number.isInteger(b.port)||b.port<1||b.port>65535)throw fail('Invalid server port.');if(version&&!/^[0-9]+\.[0-9]+(?:\.[0-9]+)?$/.test(version))throw fail('Invalid Minecraft version.');if(b.permission!==true)throw fail('Confirm permission to connect to the target server.');if(!db.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').get(b.accountId,u.id))throw fail('Choose an account profile first.');const id=randomUUID();db.prepare('INSERT INTO sessions(id,user_id,account_id,name,host,port,version,reconnect,created) VALUES(?,?,?,?,?,?,?,?,?)').run(id,u.id,b.accountId,name,host,Number(b.port),version,b.reconnect===false?0:1,Date.now());manager.log(id,'system','Session created.');return json(res,{id},201);
   }
   const sessionRoute=path.match(/^\/api\/sessions\/([a-f0-9-]+)(?:\/(start|stop|logs|chat))?$/);
   if(sessionRoute){const [,id,action]=sessionRoute;const s=userSession(id,u.id);
    if(action==='logs'&&method==='GET')return json(res,{logs:db.prepare('SELECT kind,text,created FROM logs WHERE session_id=? ORDER BY id DESC LIMIT 200').all(id).reverse()});
    if(action==='start'&&method==='POST'){limit('start:'+u.id,12,60000);await manager.start(id,u.id);return json(res,{ok:true});}
    if(action==='stop'&&method==='POST'){manager.stop(id);manager.log(id,'system','Stopped by user.');return json(res,{ok:true});}
    if(action==='chat'&&method==='POST'){limit('chat:'+id,6,10000);const b=await body(req);const value=text(b.text,1,256,'message');if(/[\r\n\x00]/.test(value))throw fail('Send one message at a time.');const worker=manager.workers.get(id)?.child;if(s.status!=='online'||!worker?.connected)throw fail('Session is not online.');worker.send({type:'chat',text:value});manager.log(id,'outgoing',value);return json(res,{ok:true});}
    if(!action&&method==='DELETE'){manager.stop(id);db.prepare('DELETE FROM sessions WHERE id=?').run(id);return json(res,{ok:true});}
   }
   if(path==='/api/billing/checkout'&&method==='POST'){if(!billingReady)throw fail('Paid checkout is not configured yet. Contact nthng works.',503);if(u.subscription){const sub=await stripe.subscriptions.retrieve(u.subscription);if(!['canceled','incomplete_expired'].includes(sub.status))throw fail('Manage your existing subscription using the billing portal.');}const b=await body(req);if(!prices[b.plan])throw fail('Invalid plan.');const session=await stripe.checkout.sessions.create({mode:'subscription',line_items:[{price:prices[b.plan],quantity:1}],...(u.customer?{customer:u.customer}:{customer_email:u.email}),client_reference_id:u.id,subscription_data:{metadata:{afkUserId:u.id}},success_url:origin+'/?billing=success',cancel_url:origin+'/?billing=cancel',allow_promotion_codes:true});return json(res,{url:session.url});}
   if(path==='/api/billing/portal'&&method==='POST'){if(!billingReady||!u.customer)throw fail('No billing account is linked.');const session=await stripe.billingPortal.sessions.create({customer:u.customer,return_url:origin});return json(res,{url:session.url});}
   if(path==='/api/admin'&&method==='GET'){requireAdmin(u);return json(res,{users:db.prepare('SELECT id,email,role,plan,created FROM users ORDER BY created DESC').all(),workers:manager.workers.size,capacity:manager.max,billingReady,commit:process.env.APP_COMMIT||'local'});}
   if(path==='/api/admin/plans'&&method==='POST'){requireAdmin(u);const b=await body(req);if(!Array.isArray(b.plans)||b.plans.length!==3)throw fail('Provide all three plans.');const plans=['free','plus','pro'].map(id=>{const p=b.plans.find(p=>p.id===id);if(!p||!Number.isInteger(p.slots)||p.slots<1||p.slots>32||!Number.isFinite(p.price)||p.price<0||p.price>999)throw fail('Invalid price or session limit.');return {id,name:id[0].toUpperCase()+id.slice(1),slots:p.slots,price:id==='free'?0:p.price};});db.prepare("UPDATE settings SET value=? WHERE key='plans'").run(JSON.stringify(plans));for(const user of db.prepare('SELECT id FROM users').all())manager.enforce(user.id);return json(res,{ok:true});}
   if(path==='/api/admin/grant'&&method==='POST'){requireAdmin(u);const b=await body(req);if(!['free','plus','pro'].includes(b.plan))throw fail('Invalid plan.');const target=db.prepare('SELECT id,subscription FROM users WHERE id=?').get(b.userId);if(!target)throw fail('User not found.',404);if(target.subscription)throw fail('Manage this subscription through Stripe.');db.prepare('UPDATE users SET plan=? WHERE id=?').run(b.plan,target.id);manager.enforce(target.id);return json(res,{ok:true});}
   throw fail('API endpoint not found.',404);
  }
  if(!['GET','HEAD'].includes(method))throw fail('Method not allowed.',405);
  const routes={'/mod-link':'mod-link.html','/mod-link/':'mod-link.html','/entity-models-license.txt':'entity-models-license.txt','/terms':'terms.html','/terms/':'terms.html','/privacy':'privacy.html','/privacy/':'privacy.html','/legal.css':'legal.css','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/icon.svg':'icon.svg','/features.css':'features.css','/':'index.html','/styles.css':'styles.css','/live.css':'live.css','/app.js':'app.js','/wordmark.svg':'wordmark.svg'};const file=routes[path]||(/^\/assets\/[A-Za-z0-9_.-]+\.js$/.test(path)?path.slice(1):null);if(!file)throw fail('Not found.',404);const types={txt:'text/plain; charset=utf-8',html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',webmanifest:'application/manifest+json'};let content=await readFile(new URL('./public/'+file,import.meta.url));if(file==='index.html'){const revision=encodeURIComponent(process.env.APP_COMMIT||'local-v2');content=Buffer.from(content.toString().replace(/(src|href)="\/(app\.js|styles\.css|live\.css|features\.css|assets\/enhancements\.js|manifest\.webmanifest|icon\.svg)"/g,(_,attribute,asset)=>`${attribute}="/${asset}?v=${revision}"`));}res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-cache'});res.end(method==='HEAD'?undefined:content);
 }catch(e){if(!res.headersSent)json(res,{error:e.status?e.message:'The request could not be completed.'},e.status||500);else res.end();if(!e.status)console.error('Request failed:',e.code||e.name);}
});
app.requestTimeout=30000;app.headersTimeout=15000;
app.listen(port,process.env.HOST||'127.0.0.1',()=>{console.log('nthng afk listening on '+port);manager.resume().catch(()=>console.error('Unable to resume saved sessions.'));});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{manager.shutdown();app.close(()=>{db.close();process.exit(0);});setTimeout(()=>process.exit(0),5000).unref();});
