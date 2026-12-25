import { randomBytes, scryptSync, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
export const token=()=>randomBytes(32).toString('hex');
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function passwordHash(password){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(password,salt,64).toString('hex');}
export function passwordValid(password,hash){try{const [salt,want]=hash.split(':');return timingSafeEqual(Buffer.from(want,'hex'),scryptSync(password,salt,64));}catch{return false;}}
export function encrypt(value,key){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);return Buffer.concat([iv,cipher.update(JSON.stringify(value)),cipher.final(),cipher.getAuthTag()]).toString('base64');}
export function decrypt(value,key){const b=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),b.subarray(0,12));cipher.setAuthTag(b.subarray(-16));return JSON.parse(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString());}
export function isPublicIP(address){try{const ip=ipaddr.process(address);return ip.range()==='unicast';}catch{return false;}}
export async function resolveTarget(host,port,{lookup=dns.lookup,resolveSrv=dns.resolveSrv,allowLocalTest=false}={}){
  if(typeof host!=='string'||host.length>253||!(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)||net.isIP(host)))throw Error('Enter a valid server hostname or IP address.');
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Port must be between 1 and 65535.');
  let target=host,targetPort=port;
  if(!net.isIP(host)&&port===25565){try{const records=await resolveSrv('_minecraft._tcp.'+host);if(records.length){const record=records.sort((a,b)=>a.priority-b.priority)[0];target=record.name;targetPort=record.port;}}catch(e){if(!['ENODATA','ENOTFOUND','ESERVFAIL','ETIMEOUT','EAI_AGAIN','ECONNREFUSED'].includes(e.code))throw e;}}
  const addresses=net.isIP(target)?[{address:target,family:net.isIP(target)}]:await lookup(target,{all:true});
  if(!addresses.length||addresses.some(a=>!isPublicIP(a.address)&&!(allowLocalTest&&a.address==='127.0.0.1')))throw Error('Only public Minecraft servers can be connected. Private, local and reserved addresses are blocked.');
  if(!Number.isInteger(targetPort)||targetPort<1||targetPort>65535)throw Error('Invalid server SRV port.');
  return {address:addresses[0].address,family:addresses[0].family,port:targetPort};
}
