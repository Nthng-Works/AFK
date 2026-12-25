const fail=(message,status=400)=>Object.assign(Error(message),{status});
const objectId=value=>typeof value==='string'?value:value?.id;
const ended=sub=>['canceled','incomplete_expired'].includes(sub.status);
function safeURL(value,hosts){try{const u=new URL(value);return u.protocol==='https:'&&hosts.includes(u.hostname)?u.href:null;}catch{return null;}}
export function priceView(price){return {amount:price.unit_amount,currency:price.currency,interval:price.recurring?.interval||null,intervalCount:price.recurring?.interval_count||1,active:price.active};}
export function subscriptionView(sub){const item=sub.items.data[0];return {status:sub.status,cancelAtPeriodEnd:sub.cancel_at_period_end,cancelAt:sub.cancel_at||null,periodEnd:item?.current_period_end||sub.current_period_end||null,trialEnd:sub.trial_end||null,quantity:item?.quantity||1,price:item?.price?priceView(item.price):null,canCancel:!ended(sub)&&!sub.cancel_at_period_end&&!sub.cancel_at,canResume:['active','trialing'].includes(sub.status)&&!!sub.cancel_at_period_end&&!sub.schedule};}
export function createBilling({getStripe,json,body,limit,origin,manager,audit}){
 let cachedCatalog=null;
 async function catalog(){const {stripe,prices,billingReady}=getStripe();const key=JSON.stringify(prices);if(!billingReady)return {enabled:false,prices:{}};
  if(cachedCatalog?.stripe===stripe&&cachedCatalog.key===key&&cachedCatalog.until>Date.now())return cachedCatalog.value;
  const entries=await Promise.all(Object.entries(prices).filter(([,id])=>id).map(async([name,id])=>[name,priceView(await stripe.prices.retrieve(id))]));
  const value={enabled:true,prices:Object.fromEntries(entries)};cachedCatalog={stripe,key,value,until:Date.now()+300000};return value;
 }
 async function ownedSubscription(stripe,u){if(!u.subscription||!u.customer)throw fail('No subscription is linked to your account.',409);const sub=await stripe.subscriptions.retrieve(u.subscription,{expand:['default_payment_method']});if(objectId(sub.customer)!==u.customer||sub.metadata?.afkUserId!==u.id)throw fail('Your billing account needs support. Contact support@nthngworks.dev.',409);return sub;}
 return async function handle(req,res,path,method,u){
  if(!['/api/billing/summary','/api/billing/catalog','/api/billing/portal','/api/billing/cancel','/api/billing/resume'].includes(path))return false;
  const {stripe,prices,billingReady}=getStripe();
  try{
   if(path==='/api/billing/catalog'&&method==='GET'){limit('billing-catalog:'+u.id,30,60000);const c=await catalog();json(res,{...c,annual:!!(prices.plusAnnual&&prices.proAnnual),custom:!!prices.slot,gifts:!!prices.gift});return true;}
   if(path==='/api/billing/summary'&&method==='GET'){
    limit('billing-summary:'+u.id,20,60000);
    const base={enabled:billingReady,hasCustomer:!!u.customer,plan:u.plan,effectiveSlots:manager.slots(u.id),subscription:null,invoices:[],paymentMethod:null,billingEmail:null};
    if(!stripe||!u.customer){json(res,base);return true;}
    const [customer,sub]=await Promise.all([stripe.customers.retrieve(u.customer,{expand:['invoice_settings.default_payment_method']}),u.subscription?ownedSubscription(stripe,u):null]);
    if(customer.deleted)throw fail('Your billing account needs support. Contact support@nthngworks.dev.',409);
    const pm=sub?.default_payment_method||customer.invoice_settings?.default_payment_method;
    const paymentMethod=pm&&typeof pm==='object'?{type:pm.type,brand:pm.card?.brand||null,last4:pm.card?.last4||pm.sepa_debit?.last4||null,expMonth:pm.card?.exp_month||null,expYear:pm.card?.exp_year||null}:null;
    // Invoice failure must not hide subscription cancellation controls.
    let invoices=[],invoiceError=false;
    try{const rows=await stripe.invoices.list({customer:u.customer,limit:12});invoices=rows.data.filter(i=>i.status!=='draft').map(i=>({number:i.number||i.id,status:i.status,created:i.created,amount:i.status==='paid'?i.amount_paid:i.amount_due,currency:i.currency,url:safeURL(i.hosted_invoice_url,['invoice.stripe.com']),pdf:safeURL(i.invoice_pdf,['pay.stripe.com','invoice.stripe.com'])}));}catch{invoiceError=true;}
    json(res,{...base,testMode:customer.livemode===false,billingEmail:customer.email||null,paymentMethod,subscription:sub?subscriptionView(sub):null,invoices,invoiceError});return true;
   }
   if(method!=='POST')throw fail('Method not allowed.',405);
   limit('billing-action:'+u.id,12,60000);
   if(!stripe||!u.customer)throw fail('You have no linked billing account yet. Choose a paid plan to get started.',409);
   const data=await body(req);
   if(path==='/api/billing/portal'){
    const action=data.action||'overview';if(!['overview','payment','details','change'].includes(action))throw fail('Unknown billing action.');
    let flow_data;
    if(action==='payment')flow_data={type:'payment_method_update'};
    if(action==='details')flow_data={type:'customer_update'};
    if(action==='change'){const sub=await ownedSubscription(stripe,u);if(ended(sub))throw fail('This subscription has ended. Choose a new plan.',409);flow_data={type:'subscription_update',subscription_update:{subscription:sub.id}};}
    if(flow_data)flow_data.after_completion={type:'redirect',redirect:{return_url:origin+'/#billing=returned'}};
    const portal=await stripe.billingPortal.sessions.create({customer:u.customer,return_url:origin+'/#billing=returned',...(flow_data?{flow_data}:{})});
    const url=safeURL(portal.url,['billing.stripe.com']);if(!url)throw fail('Unable to open the billing portal. Contact support@nthngworks.dev.',503);json(res,{url});return true;
   }
   if(data.confirm!==true)throw fail('Confirm this subscription change first.');
   const sub=await ownedSubscription(stripe,u);
   if(ended(sub))throw fail('This subscription has already ended.',409);
   const resume=path.endsWith('/resume');
   if(resume&&!subscriptionView(sub).canResume)throw fail('This subscription cannot be renewed here. Open billing management or contact support.',409);
   if(!resume&&sub.schedule)throw fail('This subscription has a scheduled plan change. Open billing management or contact support to cancel.',409);
   const changed=(!resume&&(sub.cancel_at_period_end||sub.cancel_at))?sub:await stripe.subscriptions.update(sub.id,{cancel_at_period_end:!resume});
   audit(u.id,resume?'billing.renewal-restored':'billing.renewal-cancelled',sub.id);
   json(res,{ok:true,subscription:subscriptionView(changed)});return true;
  }catch(e){if(e.status)throw e;throw fail('Stripe could not complete this request. Try again, or contact support@nthngworks.dev. No change is confirmed until billing status updates.',503);}
 };
}
