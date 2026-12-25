import {randomUUID} from 'node:crypto';
import {mapBoards,boardPreview,similarPreview} from './map-visual.mjs';
const fail=message=>Object.assign(Error(message),{status:400});
export function createVerificationReports({db,manager}){
 const host=s=>s.host.toLowerCase();
 return {
  async save(s,userId,params){
   if(params.falsePositive===false){if(params.reportId)db.prepare('DELETE FROM verification_reports WHERE id=? AND user_id=? AND host=? AND port=?').run(String(params.reportId),userId,host(s),s.port);return null;}
   if(!params.layout)return null;
   const b=params.layout;if(!Number.isInteger(b.columns)||!Number.isInteger(b.rows)||b.columns<1||b.rows<1||b.columns*b.rows>256||!Array.isArray(b.tiles)||b.tiles.length>256)throw fail('Invalid map layout.');if(b.columns*b.rows>32||b.tiles.length!==b.columns*b.rows)return null;
   const cells=new Set();for(const t of b.tiles){if(typeof t.mapId!=='string'||!Number.isInteger(t.column)||!Number.isInteger(t.row)||t.column<0||t.column>=b.columns||t.row<0||t.row>=b.rows||![0,90,180,270].includes(t.rotation||0))throw fail('Invalid map layout.');cells.add(t.column+':'+t.row);}if(cells.size!==b.tiles.length)throw fail('Map positions must be unique.');
   const state=await manager.control(s.id,'state',{});const keys=new Set(params.keys);if(b.tiles.some(t=>!state.maps.some(m=>String(m.id)===t.mapId&&keys.has(m.key))))throw fail('Map content changed. Refresh and report the current image.');
   const preview=boardPreview(b,state.maps);if(!preview)throw fail('Wait for the complete map image before reporting.');
   const prior=db.prepare('SELECT * FROM verification_reports WHERE user_id=? AND host=? AND port=? AND columns=? AND rows=?').all(userId,host(s),s.port,b.columns,b.rows).find(r=>similarPreview(preview,r.preview));
   const id=prior?.id||randomUUID();db.prepare('INSERT INTO verification_reports(id,user_id,host,port,columns,rows,preview,created) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET created=excluded.created').run(id,userId,host(s),s.port,b.columns,b.rows,preview,Date.now());
   db.prepare('DELETE FROM verification_reports WHERE user_id=? AND id NOT IN (SELECT id FROM verification_reports WHERE user_id=? ORDER BY created DESC LIMIT 128)').run(userId,userId);return id;
  },
  restore(s,userId){db.prepare('DELETE FROM verification_reports WHERE user_id=? AND host=? AND port=?').run(userId,host(s),s.port);},
  matches(s,userId,state){const reports=db.prepare('SELECT id,columns,rows,preview FROM verification_reports WHERE user_id=? AND host=? AND port=? ORDER BY created DESC LIMIT 128').all(userId,host(s),s.port);if(!reports.length)return [];const out=[];
   for(const b of mapBoards(state)){const candidates=reports.filter(r=>r.columns===b.columns&&r.rows===b.rows);if(!candidates.length)continue;const preview=boardPreview(b,state.maps);if(!preview)continue;const match=candidates.find(r=>similarPreview(preview,r.preview));if(match)out.push({reportId:match.id,keys:b.tiles.map(t=>state.maps.find(m=>String(m.id)===t.mapId)?.key).filter(Boolean)});}
   return out;
  }
 };
}
