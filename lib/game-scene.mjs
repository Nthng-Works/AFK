// Version-independent view of geometry/entities already received by Mineflayer.
export function captureScene(bot){
 const position=bot.entity?.position;if(!position||!bot.blockAt)throw Error('Waiting for loaded world data.');const center=position.floored(),radius=16,vertical=8,blocks=[],cache=new Map();let loaded=0,unknown=0,truncated=false;
 const get=(x,y,z)=>{const key=x+':'+y+':'+z;if(!cache.has(key)){try{cache.set(key,bot.blockAt(center.offset(x,y,z),false));}catch{cache.set(key,null);}}return cache.get(key);};
 const full=b=>b?.shapes?.length===1&&b.shapes[0].every((v,i)=>v===(i<3?0:1))&&!/glass|water|lava|leaves|ice/.test(b.name);
 for(let y=-vertical;y<=vertical;y++)for(let x=-radius;x<=radius;x++)for(let z=-radius;z<=radius;z++){
  const b=get(x,y,z);if(!b){unknown++;continue;}loaded++;if(!b.name||/^(?:air|cave_air|void_air)$/.test(b.name))continue;const liquid=/^(?:flowing_)?(?:water|lava)$/.test(b.name);let shapes=b.shapes?.filter(s=>Array.isArray(s)&&s.length===6&&s.every(Number.isFinite)).slice(0,8)||[];
  if(!shapes.length){if(liquid)shapes=[[0,0,0,1,.88,1]];else if(/flower|sapling|grass|torch|crop|wheat|mushroom/.test(b.name))shapes=[[.3,0,.3,.7,.7,.7]];else continue;}
  if(full(b)&&[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].every(([dx,dy,dz])=>full(get(x+dx,y+dy,z+dz))))continue;
  blocks.push({x:center.x+x,y:center.y+y,z:center.z+z,name:b.name,shapes,liquid});
 }
 const entities=Object.values(bot.entities||{}).filter(e=>e.id!==bot.entity.id&&e.position&&position.distanceTo(e.position)<=32).slice(0,128).map(e=>({id:e.id,name:String(e.username||e.displayName||e.name||e.type||'Entity').slice(0,60),type:e.type,x:e.position.x,y:e.position.y,z:e.position.z,width:Math.max(.15,Math.min(4,Number(e.width)||.6)),height:Math.max(.15,Math.min(6,Number(e.height)||1.8)),yaw:e.yaw||0}));
 if(blocks.length>4096){truncated=true;const distance=b=>(b.x-position.x)**2+(b.y-position.y)**2+(b.z-position.z)**2;blocks.sort((a,b)=>distance(a)-distance(b));blocks.length=4096;}
 return {at:Date.now(),version:bot.version,dimension:String(bot.game?.dimension||''),position:{x:position.x,y:position.y,z:position.z},eyeHeight:bot.entity.eyeHeight||1.62,yaw:bot.entity.yaw||0,pitch:bot.entity.pitch||0,radius,vertical,blocks,entities,loaded,unknown,truncated};
}
