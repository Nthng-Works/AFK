function number(value){if(typeof value==='number')return value;if(value&&typeof value==='object')return number(value.value??value.mapId??value.map_id??value.data);return null;}
export function retainMapFrames(previous,current,mapIds){const key=f=>[f.position?.x,f.position?.y,f.position?.z,f.normal?.x,f.normal?.y,f.normal?.z].join(':');const frames=new Map(previous.map(f=>[key(f),f]));for(const frame of current)frames.set(key(frame),frame);return [...frames.values()].filter(f=>mapIds.has(String(f.mapId))).slice(-256);}
export function mapIdFromItem(item,mapItemIds){if(!item||typeof item!=='object')return null;const itemId=item.itemId??item.blockId??item.type;if(!mapItemIds.includes(itemId))return null;const component=(item.components||[]).find(c=>c.type==='map_id'||c.type==='minecraft:map_id');const id=number(component?.data)??number(item.nbtData?.value?.map)??number(item.nbt?.value?.map)??number(item.itemDamage)??number(item.metadata);return id===null?null:String(id);}
export function collectMapFrames(bot,spawns){
 const ids=[bot.registry?.itemsByName?.filled_map?.id??bot.registry?.itemsByName?.map?.id].filter(Number.isInteger);const frames=[],legacy=/^1\.(8|9|10|11|12)$/.test(bot.registry?.version?.majorVersion||'');
 for(const entity of Object.values(bot.entities||{})){
  if(!/item.?frame/i.test(String(entity.name||entity.displayName||'').replace(/\s/g,''))||!entity.position)continue;
  const keys=bot.registry?.entitiesByName?.[entity.name]?.metadataKeys||[],metadata=entity.metadata||{},itemIndex=keys.indexOf('item');let mapId=null,slotIndex=itemIndex;
  if(itemIndex>=0)mapId=mapIdFromItem(metadata[itemIndex],ids);
  if(mapId===null)for(const [index,value]of Object.entries(metadata)){const candidate=mapIdFromItem(value,ids);if(candidate!==null){mapId=candidate;slotIndex=Number(index);break;}}
  if(mapId===null)continue;const spawn=spawns.get(entity.id)||{},directionIndex=keys.indexOf('direction'),rotationIndex=keys.indexOf('rotation');const direction=(directionIndex>=0?number(metadata[directionIndex]):null)??number(spawn.objectData);let normal;
  if(legacy)normal=[{x:0,y:0,z:1},{x:-1,y:0,z:0},{x:0,y:0,z:-1},{x:1,y:0,z:0}][direction];
  else normal=[{x:0,y:-1,z:0},{x:0,y:1,z:0},{x:0,y:0,z:-1},{x:0,y:0,z:1},{x:-1,y:0,z:0},{x:1,y:0,z:0}][direction];
  if(!normal){const yaw=Number(entity.yaw)||0;normal=Math.abs(Math.sin(yaw))>Math.abs(Math.cos(yaw))?{x:-Math.sign(Math.sin(yaw)),y:0,z:0}:{x:0,y:0,z:-Math.sign(Math.cos(yaw))};}
  const rotation=number(metadata[rotationIndex>=0?rotationIndex:slotIndex+1])||0;frames.push({entityId:entity.id,mapId,position:{x:entity.position.x,y:entity.position.y,z:entity.position.z},normal,rotation:((rotation%4)+4)%4*90});if(frames.length>=256)break;
 }
 return frames;
}
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
export function layoutMapWalls(frames){
 const planes=new Map();for(const f of frames){const n=f.normal,p=f.position;if(!n||!p||![p.x,p.y,p.z].every(Number.isFinite))continue;const up=n.y?{x:0,y:0,z:n.y>0?-1:1}:{x:0,y:1,z:0},right={x:up.y*n.z-up.z*n.y,y:up.z*n.x-up.x*n.z,z:up.x*n.y-up.y*n.x};const key=[n.x,n.y,n.z,Math.round(dot(p,n)*16)/16].join(':');const tile={...f,u:Math.round(dot(p,right)),v:-Math.round(dot(p,up))};if(!planes.has(key))planes.set(key,[]);planes.get(key).push(tile);}
 const walls=[];for(const [plane,list]of planes){const todo=new Set(list);while(todo.size){const first=todo.values().next().value,group=[first];todo.delete(first);for(let i=0;i<group.length;i++)for(const tile of [...todo])if(Math.abs(tile.u-group[i].u)+Math.abs(tile.v-group[i].v)<=1){group.push(tile);todo.delete(tile);}const minU=Math.min(...group.map(t=>t.u)),maxU=Math.max(...group.map(t=>t.u)),minV=Math.min(...group.map(t=>t.v)),maxV=Math.max(...group.map(t=>t.v));if(maxU-minU>31||maxV-minV>31)continue;walls.push({id:plane+':'+minU+':'+minV,columns:maxU-minU+1,rows:maxV-minV+1,tiles:group.map(t=>({...t,column:t.u-minU,row:t.v-minV}))});}}
 return walls;
}
