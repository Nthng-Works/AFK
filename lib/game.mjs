import {createSceneCapture,capturePose} from './game-scene.mjs';
// Server-supplied map pixels are displayed for the account owner. No OCR or
// automatic verification answering is performed.
import {createVerificationState} from './verification-state.mjs';
import {createHash} from 'node:crypto';
import {collectMapFrames,retainMapFrames} from './map-layout.mjs';
export {MAP_BASE,mapRGB} from './map-colors.mjs';
export function mergeMap(maps,packet){const id=String(packet.itemDamage??packet.mapId??packet.id??0),columns=Number(packet.columns)||0,rows=Number(packet.rows)||0,x=Number(packet.x)||0,y=Number(packet.y)||0;if(columns<1||rows<1||columns>128||rows>128||x<0||y<0||x+columns>128||y+rows>128)return;const data=packet.data;if(!data||data.length<columns*rows)return;let map=maps.get(id);if(!map)map={id,pixels:new Uint8Array(128*128),updated:0};for(let row=0;row<rows;row++)for(let col=0;col<columns;col++)map.pixels[(y+row)*128+x+col]=data[row*columns+col];map.updated=Date.now();maps.delete(id);maps.set(id,map);while(maps.size>32)maps.delete(maps.keys().next().value);}
function plain(value){if(value==null)return '';if(typeof value==='string'){try{return plain(JSON.parse(value));}catch{return value.replace(/§[0-9a-fk-or]/gi,'');}}if(Array.isArray(value))return value.map(plain).join('');return String(value.text||value.translate||'')+plain(value.extra);}
export function installGame(bot){const maps=new Map(),prompts=[],spawns=new Map();let movementTimer,busy=false,lastFrames=[],inventoryEpoch=0;const verification=createVerificationState(),sceneCapture=createSceneCapture(bot);const mapKey=m=>'map:'+m.id+':'+createHash('sha256').update(m.pixels).digest('hex');
 const prompt=text=>{const value=plain(text).slice(0,1200);if(value&&!prompts.some(p=>p.text===value&&Date.now()-p.at<5000)){prompts.unshift({text:value,at:Date.now(),key:'prompt:'+createHash('sha256').update(value).digest('hex')});prompts.splice(20);}};
 bot._client.on('spawn_entity',packet=>{spawns.set(packet.entityId,{objectData:packet.objectData});if(spawns.size>2048)spawns.delete(spawns.keys().next().value);});bot.on('entityGone',entity=>spawns.delete(entity.id));bot._client.on('map',packet=>mergeMap(maps,packet));bot.on('messagestr',text=>{verification.message(plain(text));if(/captcha|verif|human|robot|challenge|click|enter.{0,30}code|type.{0,30}code/i.test(text))prompt(text);});bot.on('title',text=>{verification.message(plain(text));prompt(text);});bot.on('windowOpen',window=>prompt('Inventory / '+plain(window.title)));
 const item=i=>i?{slot:i.slot,type:i.type,name:i.name,label:plain(i.customName)||i.displayName||i.name,count:i.count,metadata:i.metadata,damage:i.durabilityUsed||0,maxDamage:i.maxDurability||0,enchanted:!!i.enchants?.length,lore:(Array.isArray(i.customLore)?i.customLore:[]).map(plain).slice(0,12)}:null;
 bot.on('windowOpen',()=>inventoryEpoch++);bot.on('windowClose',()=>inventoryEpoch++);
 const view=w=>({id:w.id,type:w.type,title:plain(w.title)||'Player inventory',inventoryStart:w.inventoryStart,inventoryEnd:w.inventoryEnd,cursor:item(w.selectedItem),slots:w.slots.map((i,slot)=>i?{...item(i),slot}:null)});
 function inventory(){
  const w=bot.currentWindow||bot.inventory;if(!w||!bot.entity)throw Error('Minecraft is still loading.');
  const raw=i=>i?{nbt:i.nbt,components:i.components}:null;
  const window=view(w),revision=createHash('sha256').update(JSON.stringify({epoch:inventoryEpoch,window,items:w.slots.map(raw),cursor:raw(w.selectedItem)},(_key,value)=>typeof value==='bigint'?value.toString():value)).digest('hex');
  return {at:Date.now(),version:bot.version,hotbar:bot.quickBarSlot,window,revision};
 }
 function target(p){if(!bot.entity)throw Error('Player is not ready yet.');const x=Number(p.x),y=Number(p.y),z=Number(p.z);if(![x,y,z].every(Number.isFinite))throw Error('Invalid block position.');const pos=bot.entity.position.clone().set(Math.floor(x),Math.floor(y),Math.floor(z));if(bot.entity.position.distanceTo(pos)>5)throw Error('That block is out of reach. Walk closer.');const block=bot.blockAt(pos);if(!block)throw Error('That block is not loaded.');return block;}
 function state(){const p=bot.entity?.position,w=bot.currentWindow||bot.inventory;if(!w||!p)throw Error('Minecraft is still loading. Try again shortly.');let nearby=[];try{nearby=bot.findBlocks({matching:b=>/chest|barrel|hopper|furnace|crafting_table|shulker_box|dispenser|dropper|brewing_stand|enchanting_table|anvil|lectern/.test(b.name),maxDistance:4.5,count:12}).map(pos=>({x:pos.x,y:pos.y,z:pos.z,name:bot.blockAt(pos)?.name}));}catch{}const block=bot.blockAtCursor?.(5);const frames=collectMapFrames(bot,spawns);lastFrames=retainMapFrames(lastFrames,frames,new Set(maps.keys()));return {at:Date.now(),version:bot.version,eyeHeight:bot.entity.eyeHeight||1.62,window:view(w),inventory:view(bot.inventory),hotbar:bot.quickBarSlot,held:item(bot.heldItem),position:{x:p.x,y:p.y,z:p.z},yaw:bot.entity.yaw,pitch:bot.entity.pitch,health:bot.health,food:bot.food,nearby,target:block?{x:block.position.x,y:block.position.y,z:block.position.z,name:block.name}:null,maps:[...maps.values()].map(m=>({id:m.id,pixels:Buffer.from(m.pixels).toString('base64'),updated:m.updated,key:mapKey(m)})),frames:lastFrames,framesCached:lastFrames.length>frames.length,verification:verification.snapshot([...maps.values()].map(mapKey)),prompts};}
 async function control(action,p={}){
  if(action==='pose')return capturePose(bot);if(action==='scene')return sceneCapture(p.revision);if(action==='state')return state();if(!bot.entity||!bot.inventory)throw Error('Minecraft is still loading.');
  if(action==='inventory')return inventory();
  if(p.inventoryRevision!==undefined){const current=inventory();if(current.window.id!==p.windowId||current.revision!==p.inventoryRevision)throw Error('Inventory changed on the server. Refresh and try again.');}
  if(action==='mirror'){
   if(!Array.isArray(p.keys)||p.keys.some(k=>!['forward','back','left','right','jump','sprint','sneak'].includes(k))||!Number.isFinite(p.yaw)||!Number.isFinite(p.pitch)||Math.abs(p.yaw)>Math.PI*4||Math.abs(p.pitch)>Math.PI/2||!Number.isInteger(p.slot)||p.slot<0||p.slot>8)throw Error('Invalid mirror input.');
   clearTimeout(movementTimer);bot.clearControlStates();
   for(const key of p.keys)bot.setControlState(key,true);
   movementTimer=setTimeout(()=>{bot.clearControlStates();bot.stopDigging();},650);
   if(bot.quickBarSlot!==p.slot)bot.setQuickBarSlot(p.slot);
   if(p.attackHeld!==true)bot.stopDigging();
   await bot.look(p.yaw,p.pitch,true);return {ok:true};
  }
  if(action==='move'){clearTimeout(movementTimer);bot.clearControlStates();for(const key of ['forward','back','left','right','jump','sprint','sneak'])if(p.keys?.includes(key))bot.setControlState(key,true);movementTimer=setTimeout(()=>bot.clearControlStates(),Math.max(50,Math.min(700,Number(p.duration)||600)));return {ok:true};}
  if(action==='stop'){clearTimeout(movementTimer);bot.clearControlStates();bot.stopDigging();return {ok:true};}
  if(action==='look'){const yaw=Number(p.yaw),pitch=Number(p.pitch);if(!Number.isFinite(yaw)||!Number.isFinite(pitch)||Math.abs(yaw)>Math.PI*4||Math.abs(pitch)>Math.PI/2)throw Error('Invalid look direction.');await bot.look(yaw,pitch,true);return {ok:true};}
  if(action==='turn'){const yaw=Number(p.yaw),pitch=Number(p.pitch);if(!Number.isFinite(yaw)||!Number.isFinite(pitch)||Math.abs(yaw)>Math.PI||Math.abs(pitch)>Math.PI/2)throw Error('Invalid turn.');const nextYaw=bot.entity.yaw+yaw,nextPitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,bot.entity.pitch+pitch));await bot.look(Math.atan2(Math.sin(nextYaw),Math.cos(nextYaw)),nextPitch,true);return {ok:true};}
  if(action==='hotbar'){const slot=Number(p.slot);if(!Number.isInteger(slot)||slot<0||slot>8)throw Error('Choose a hotbar slot from 1 to 9.');bot.setQuickBarSlot(slot);return {ok:true};}
  if(action==='primary'){
   const entity=bot.entityAtCursor?.(4.5);
   if(entity&&bot.entity.position.distanceTo(entity.position)<=5){bot.attack(entity);return {ok:true};}
   const block=bot.blockAtCursor?.(4.5);
   if(!block||!bot.canDigBlock(block))throw Error('No reachable block or entity under this account\'s crosshair.');
   // Digging is cancellable by the next mirror frame or Stop. It must not hold
   // the IPC response open and prevent incoming movement frames.
   if(!bot.targetDigBlock)bot.dig(block).catch(()=>{});
   return {ok:true};
  }
  if(busy)throw Error('Wait for the previous inventory or world action to finish.');busy=true;
  try{
   const w=bot.currentWindow||bot.inventory,slot=Number(p.slot),validSlot=s=>Number.isInteger(s)&&s>=0&&s<w.slots.length;
   if(action==='secondary'){
    const entity=bot.entityAtCursor?.(4.5),block=bot.blockAtCursor?.(4.5);
    if(entity&&bot.entity.position.distanceTo(entity.position)<=5)await bot.activateEntity(entity);
    else if(block&&/chest|barrel|hopper|furnace|crafting_table|shulker_box|dispenser|dropper|brewing_stand|enchanting_table|anvil|lectern|door|button|lever|trapdoor|fence_gate/.test(block.name)&&!bot.controlState.sneak)await bot.activateBlock(block);
    else if(block&&bot.heldItem&&bot.registry.blocksByName[bot.heldItem.name]){
     const yaw=bot.entity.yaw,pitch=bot.entity.pitch;
     const eye=bot.entity.position.offset(0,bot.entity.eyeHeight||1.62,0);
     const direction=bot.entity.position.clone().set(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));
     const hit=bot.world.raycast(eye,direction,4.5);
     const faces=[[0,-1,0],[0,1,0],[0,0,-1],[0,0,1],[-1,0,0],[1,0,0]],face=faces[hit?.face];
     if(!hit||!face)throw Error('No reachable block face under this account\'s crosshair.');
     await bot.placeBlock(block,bot.entity.position.clone().set(...face));
    }else{bot.activateItem();setTimeout(()=>bot.deactivateItem(),500).unref();}
   }
   else if(action==='drop-held'){if(!bot.heldItem)throw Error('This account is not holding an item.');await bot.toss(bot.heldItem.type,bot.heldItem.metadata,1);}
   else if(action==='click'){if(!validSlot(slot))throw Error('Invalid slot.');await bot.clickWindow(slot,p.right?1:0,p.shift?1:0);}
   else if(action==='move-item'){const to=Number(p.to);if(!validSlot(slot)||!validSlot(to))throw Error('Choose valid source and destination slots.');if(p.inventoryRevision!==undefined&&w.selectedItem)throw Error('Place the cursor stack before dragging another item.');await bot.moveSlotItem(slot,to);}
   else if(action==='drop'){if(!validSlot(slot)||!w.slots[slot])throw Error('Select an item first.');await bot.clickWindow(slot,p.stack?1:0,4);}
   else if(action==='drop-cursor'){await bot.clickWindow(-999,p.one?1:0,0);}
   else if(action==='close-window'){if(bot.currentWindow)bot.closeWindow(bot.currentWindow);}
   else if(action==='open-block'){await bot.activateBlock(target(p));}
   else if(action==='use-item'){bot.activateItem(!!p.offhand);setTimeout(()=>bot.deactivateItem(),Math.min(3000,Math.max(150,Number(p.duration)||500))).unref();}
   else if(action==='dig'){const timer=setTimeout(()=>bot.stopDigging(),15000);try{await bot.dig(target(p));}finally{clearTimeout(timer);}}
   else if(action==='place'){const face=bot.entity.position.clone().set(Number(p.faceX)||0,Number(p.faceY)||1,Number(p.faceZ)||0);if(face.norm()!==1)throw Error('Choose one block face.');await bot.placeBlock(target(p),face);}
   else if(action==='interact-entity'||action==='attack'){const entity=bot.entities[Number(p.entityId)]||bot.entityAtCursor?.(4.5);if(!entity||bot.entity.position.distanceTo(entity.position)>5)throw Error('Look at a nearby entity first.');if(action==='attack')bot.attack(entity);else await bot.activateEntity(entity);}
   else if(action==='chat'){const text=String(p.text||'');if(!text||text.length>256||/[\r\n\x00]/.test(text))throw Error('Enter one message or command.');if(p.verification===true)verification.submit([...maps.values()].map(mapKey));bot.chat(text);}
   else if(action==='clear-prompts')prompts.splice(0);
   else throw Error('Unsupported game action.');
   return {ok:true};
  }finally{busy=false;}
 }
 bot.on('end',()=>{clearTimeout(movementTimer);bot.clearControlStates?.();});return {control,maps};
}
