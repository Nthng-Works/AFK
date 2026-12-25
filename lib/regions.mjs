import {EventEmitter} from 'node:events';
import {token,digest} from './security.mjs';
export class Regions{
 constructor(db){this.db=db;this.children=new Map();this.jobs=new Map();}
 create(id,name,capacity){const key=token();this.db.prepare('INSERT INTO regions(id,name,token_hash,capacity) VALUES(?,?,?,?)').run(id,name,digest(key),capacity);return key;}
 authorize(key){return this.db.prepare('SELECT * FROM regions WHERE token_hash=?').get(digest(key||''));}
 spawn(region,id,session){const r=this.db.prepare('SELECT * FROM regions WHERE id=?').get(region);if(!r||!r.heartbeat||r.heartbeat<Date.now()-45000)throw Error('Selected worker region is offline.');if([...this.children.values()].filter(c=>c.region===region).length>=r.capacity)throw Error('Selected region is at capacity.');const child=new EventEmitter();child.region=region;child.connected=true;child.exitCode=null;child.send=m=>this.push(region,{id,...m,...(m.type==='start'?{session}:{})});child.kill=()=>{this.push(region,{id,type:'stop'});this.children.delete(id);child.connected=false;child.exitCode=0;child.emit('exit',0);};this.children.set(id,child);return child;}
 push(region,message){const list=this.jobs.get(region)||[];list.push(message);this.jobs.set(region,list.slice(-100));}
 poll(region,events){this.db.prepare('UPDATE regions SET heartbeat=?,last_error=NULL WHERE id=?').run(Date.now(),region.id);for(const event of events.slice(0,200)){const child=this.children.get(event.id);if(!child||child.region!==region.id)continue;if(event.type==='exit'){child.connected=false;child.exitCode=0;child.emit('exit',0);this.children.delete(event.id);}else if(event.message&&typeof event.message==='object')child.emit('message',event.message);}const jobs=this.jobs.get(region.id)||[];this.jobs.set(region.id,[]);return jobs;}
 sweep(){for(const [id,child]of this.children){const region=this.db.prepare('SELECT heartbeat FROM regions WHERE id=?').get(child.region);if(!region||region.heartbeat<Date.now()-60000){child.emit('message',{type:'ended',reason:'Regional worker heartbeat lost.',retry:true});child.connected=false;this.children.delete(id);}}}
}
