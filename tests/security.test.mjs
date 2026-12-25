import test from 'node:test';
import assert from 'node:assert/strict';
import {isPublicIP,resolveTarget,encrypt,decrypt,token,passwordHash,passwordValid} from '../lib/security.mjs';
test('only globally routable targets are allowed, including mapped IPv6',async()=>{
 for(const ip of ['127.0.0.1','10.0.0.1','172.17.0.2','192.168.1.1','169.254.169.254','0.0.0.0','::1','::ffff:127.0.0.1','fc00::1','fe80::1','100.64.0.1','224.0.0.1'])assert.equal(isPublicIP(ip),false,ip);
 assert.equal(isPublicIP('1.1.1.1'),true);
 const noSrv=async()=>[];
 await assert.rejects(resolveTarget('example.com',25565,{resolveSrv:noSrv,lookup:async()=>[{address:'1.1.1.1',family:4},{address:'10.0.0.1',family:4}]}),/public/);
 await assert.rejects(resolveTarget('example.com',25565,{resolveSrv:async()=>[{name:'private.example',port:25565,priority:0}],lookup:async()=>[{address:'127.0.0.1',family:4}]}),/public/);
 assert.deepEqual(await resolveTarget('example.com',25565,{resolveSrv:noSrv,lookup:async()=>[{address:'1.1.1.1',family:4}]}),{address:'1.1.1.1',family:4,port:25565});
});
test('credential storage encrypts and rejects changed ciphertext',()=>{const key=token(),value={refresh_token:'example-only'};const blob=encrypt(value,key);assert.ok(!blob.includes('example-only'));assert.deepEqual(decrypt(blob,key),value);assert.throws(()=>decrypt(blob,token()));});
test('password verification',()=>{const hash=passwordHash('example-password');assert.equal(passwordValid('example-password',hash),true);assert.equal(passwordValid('another-password',hash),false);});
