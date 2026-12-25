import {describeEntity} from './entity-appearance.mjs';
// Version-independent view of geometry/entities already received by Mineflayer.
export function captureScene(bot){
 const position=bot.entity?.position;if(!position||!bot.blockAt)throw Error('Waiting for loaded world data.');const center=position.floored(),radius=16,vertical=8,blocks=[],cache=new Map();let loaded=0,unknown=0,truncated=false;
 const get=(x,y,z)=>{const key=x+':'+y+':'+z;if(!cache.has(key)){try{cache.set(key,bot.blockAt(center.offset(x,y,z),false));}catch{cache.set(key,null);}}return cache.get(key);};
 const full=b=>b?.shapes?.length===1&&b.shapes[0].every((v,i)=>v===(i<3?0:1))&&!/glass|water|lava|leaves|ice/.test(b.name);
 for(let y=-vertical;y<=vertical;y++)for(let x=-radius;x<=radius;x++)for(let z=-radius;z<=radius;z++){
  const b=get(x,y,z);if(!b){unknown++;continue;}loaded++;if(!b.name||/^(?:air|cave_air|void_air)$/.test(b.name))continue;const liquid=/^(?:flowing_)?(?:water|lava)$/.test(b.name);let shapes=b.shapes?.filter(s=>Array.isArray(s)&&s.length===6&&s.every(Number.isFinite)).slice(0,8)||[];
  if(!shapes.length){if(liquid)shapes=[[0,0,0,1,.88,1]];else if(/flower|sapling|grass|torch|crop|wheat|mushroom/.test(b.name))shapes=[[.3,0,.3,.7,.7,.7]];else continue;}
  if(full(b)&&[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].every(([dx,dy,dz])=>full(get(x+dx,y+dy,z+dz))))continue;
  let properties={};try{const p=b.getProperties?.()||{};for(const k of ['axis','facing'])if(typeof p[k]==='string')properties[k]=p[k];}catch{}
  blocks.push({x:center.x+x,y:center.y+y,z:center.z+z,name:b.name,shapes,liquid,properties});
 }
 const entities=Object.values(bot.entities||{}).filter(e=>e.id!==bot.entity.id&&e.position&&position.distanceTo(e.position)<=32).slice(0,128).map(e=>describeEntity(bot,e));
 if(blocks.length>4096){truncated=true;const distance=b=>(b.x-position.x)**2+(b.y-position.y)**2+(b.z-position.z)**2;blocks.sort((a,b)=>distance(a)-distance(b));blocks.length=4096;}
 return {at:Date.now(),version:bot.version,dimension:String(bot.game?.dimension||''),position:{x:position.x,y:position.y,z:position.z},eyeHeight:bot.entity.eyeHeight||1.62,yaw:bot.entity.yaw||0,pitch:bot.entity.pitch||0,radius,vertical,blocks,entities,loaded,unknown,truncated};
}
export function capturePose(bot){const p=bot.entity?.position;if(!p)throw Error('Waiting for player position.');return {at:Date.now(),version:bot.version,dimension:String(bot.game?.dimension||''),position:{x:p.x,y:p.y,z:p.z},eyeHeight:bot.entity.eyeHeight||1.62,yaw:bot.entity.yaw||0,pitch:bot.entity.pitch||0,entities:Object.values(bot.entities||{}).filter(e=>e.id!==bot.entity.id&&e.position&&p.distanceTo(e.position)<=32).slice(0,128).map(e=>describeEntity(bot,e))};}
export function createSceneCapture(bot,{now=Date.now}={}){let cache,geometryKey='',center='',dirty=true,revision=0,last=0;for(const event of ['blockUpdate','chunkColumnLoad','chunkColumnUnload','respawn'])bot.on(event,()=>dirty=true);return knownRevision=>{const p=bot.entity?.position;if(!p)throw Error('Waiting for player position.');const key=[Math.floor(p.x),Math.floor(p.y),Math.floor(p.z),bot.game?.dimension].join(':');if(!cache||dirty||key!==center||now()-last>3000){const next=captureScene(bot),nextKey=JSON.stringify([next.dimension,next.blocks,next.loaded,next.unknown,next.truncated]);if(nextKey!==geometryKey){revision++;geometryKey=nextKey;}cache={...next,revision};center=key;dirty=false;last=now();}const pose=capturePose(bot);return knownRevision===revision?{...pose,radius:cache.radius,vertical:cache.vertical,loaded:cache.loaded,unknown:cache.unknown,truncated:cache.truncated,revision,unchanged:true}:{...cache,...pose};};}
