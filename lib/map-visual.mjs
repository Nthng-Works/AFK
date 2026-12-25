import {mapRGB} from './map-colors.mjs';
import {layoutMapWalls} from './map-layout.mjs';
const decode=m=>{const s=atob(m.pixels);return s.length===16384?Uint8Array.from(s,c=>c.charCodeAt(0)):null;};
const rgb=i=>{const c=mapRGB(i);return c[3]?c.slice(0,3):[244,238,220];};
const cache=new Map();
function edges(map){const p=decode(map);if(!p)return null;const out={};for(const side of ['left','right','top','bottom']){const values=[];for(let i=0;i<128;i++){const x=side==='left'?0:side==='right'?127:i,y=side==='top'?0:side==='bottom'?127:i;values.push(...rgb(p[y*128+x]));}out[side]=values;}return out;}
function variation(edge){let total=0;for(let i=3;i<edge.length;i++)total+=Math.abs(edge[i]-edge[i-3]);return total/(edge.length-3);}
function distance(a,b){let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);return sum/a.length;}
// Only distinctive, mutually unique edge matches are joined. Blank borders do
// not carry enough information to determine an image's tile order.
export function inferMapBoards(maps){
 const key=maps.map(m=>m.id+':'+m.key).sort().join('|');if(cache.has(key))return cache.get(key);
 const images=maps.slice(0,32).map(m=>({id:String(m.id),edges:edges(m)})).filter(m=>m.edges),links=[];
 const best=(a,side,opposite)=>{if(variation(a.edges[side])<3)return null;const options=images.filter(b=>b!==a&&variation(b.edges[opposite])>=3).map(b=>({id:b.id,score:distance(a.edges[side],b.edges[opposite])})).sort((a,b)=>a.score-b.score);return options[0]&&options[0].score<9&&(!options[1]||options[1].score-options[0].score>5)?options[0].id:null;};
 for(const a of images)for(const [side,opposite,dx,dy]of [['right','left',1,0],['bottom','top',0,1]]){const id=best(a,side,opposite),b=images.find(b=>b.id===id);if(b&&best(b,opposite,side)===a.id)links.push({a:a.id,b:b.id,dx,dy});}
 const unseen=new Set(images.map(m=>m.id)),boards=[];
 while(unseen.size){const first=unseen.values().next().value,positions=new Map([[first,{x:0,y:0}]]),queue=[first];let conflict=false;unseen.delete(first);
  for(let i=0;i<queue.length;i++)for(const link of links){const forward=link.a===queue[i],reverse=link.b===queue[i];if(!forward&&!reverse)continue;const id=forward?link.b:link.a,p=positions.get(queue[i]),next={x:p.x+(forward?link.dx:-link.dx),y:p.y+(forward?link.dy:-link.dy)};if(positions.has(id)){const old=positions.get(id);if(old.x!==next.x||old.y!==next.y)conflict=true;continue;}if([...positions.values()].some(p=>p.x===next.x&&p.y===next.y)){conflict=true;continue;}positions.set(id,next);queue.push(id);unseen.delete(id);}
  if(conflict||positions.size<2)continue;const xs=[...positions.values()].map(p=>p.x),ys=[...positions.values()].map(p=>p.y),minX=Math.min(...xs),minY=Math.min(...ys),columns=Math.max(...xs)-minX+1,rows=Math.max(...ys)-minY+1;if(columns*rows!==positions.size)continue;
  boards.push({id:'suggested:'+first,columns,rows,inferred:true,tiles:[...positions].map(([mapId,p])=>({mapId,column:p.x-minX,row:p.y-minY,rotation:0}))});
 }
 cache.set(key,boards);if(cache.size>32)cache.delete(cache.keys().next().value);return boards;
}
export function mapBoards(state){const maps=new Map(state.maps.map(m=>[String(m.id),m]));const boards=layoutMapWalls(state.frames||[]).filter(w=>w.tiles.some(t=>maps.has(t.mapId))&&w.rows*w.columns<=256).sort((a,b)=>b.tiles.length-a.tiles.length);const framed=new Set(boards.flatMap(b=>b.tiles.map(t=>t.mapId)));const loose=state.maps.filter(m=>!framed.has(String(m.id)));const suggested=inferMapBoards(loose);boards.push(...suggested);const joined=new Set(suggested.flatMap(b=>b.tiles.map(t=>t.mapId)));for(const m of loose)if(!joined.has(String(m.id)))boards.push({id:'loose:'+m.id,columns:1,rows:1,tiles:[{mapId:String(m.id),column:0,row:0,rotation:0}],loose:true});return boards;}
// A 32x32 RGB preview of the entire joined board, independent of map IDs.
export function boardPreview(board,maps){if(board.tiles.length!==board.columns*board.rows)return null;const byId=new Map(maps.map(m=>[String(m.id),decode(m)])),byCell=new Map(board.tiles.map(t=>[t.column+':'+t.row,t]));if(board.tiles.some(t=>!byId.get(t.mapId)))return null;const out=[];
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){const gx=(x+.5)*board.columns*4,gy=(y+.5)*board.rows*4,t=byCell.get(Math.floor(gx/128)+':'+Math.floor(gy/128));if(!t)return null;let tx=Math.floor(gx%128),ty=Math.floor(gy%128);const rotation=((t.rotation||0)%360+360)%360;if(rotation===90)[tx,ty]=[ty,127-tx];else if(rotation===180)[tx,ty]=[127-tx,127-ty];else if(rotation===270)[tx,ty]=[127-ty,tx];out.push(...rgb(byId.get(t.mapId)[ty*128+tx]));}
 return Uint8Array.from(out);
}
export function similarPreview(a,b){if(a.length!==3072||b.length!==a.length)return false;let total=0,changed=0;for(let i=0;i<a.length;i+=3){const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));total+=d;if(d>16)changed++;}return total/1024<=2&&changed<=10;}
