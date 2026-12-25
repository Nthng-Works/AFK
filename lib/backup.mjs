import {backup} from 'node:sqlite';
import {mkdir,cp,rm,writeFile,readFile} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {join} from 'node:path';
import {createCipheriv,randomBytes} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {S3Client,PutObjectCommand} from '@aws-sdk/client-s3';
const exec=promisify(execFile);
export async function makeBackup(db,dataDir,config){
 if(!config?.bucket||!config.accessKey||!config.secretKey||!config.encryptionKey)throw Error('Configure an S3-compatible bucket, access keys, and a separate encryption key first.');
 if(!/^[a-f0-9]{64}$/i.test(config.encryptionKey))throw Error('Backup encryption key must be 64 hexadecimal characters.');
 if(config.endpoint&&!config.endpoint.startsWith('https://'))throw Error('Backup endpoint must use HTTPS.');
 const name='afk-'+new Date().toISOString().replace(/[:.]/g,'-'),base=join(dataDir,'backups'),stage=join(base,name),archive=join(base,name+'.tar.gz'),encrypted=join(base,name+'.enc');await mkdir(stage,{recursive:true,mode:0o700});
 try{
  await backup(db,join(stage,'afk.sqlite'));await cp(join(dataDir,'token-key'),join(stage,'token-key'));await cp(join(dataDir,'accounts'),join(stage,'accounts'),{recursive:true}).catch(e=>{if(e.code!=='ENOENT')throw e;});
  await writeFile(join(stage,'RESTORE.txt'),'Decrypt this AES-256-GCM backup using the separately stored backup encryption key. Header: AFK1 + 12-byte IV; 16-byte authentication tag at end. Extract tar.gz, stop the app, restore afk.sqlite/accounts/token-key into the data directory, chown to UID 1000, and restart. Backups contain sensitive data. Test restoration on an isolated host.');
  await exec('tar',['-czf',archive,'-C',stage,'.']);const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(config.encryptionKey,'hex'),iv);await writeFile(encrypted,Buffer.concat([Buffer.from('AFK1'),iv]),{mode:0o600});await pipeline(createReadStream(archive),cipher,createWriteStream(encrypted,{flags:'a',mode:0o600}));const {appendFile,stat}=await import('node:fs/promises');await appendFile(encrypted,cipher.getAuthTag());const size=(await stat(encrypted)).size;
  const client=new S3Client({region:config.region||'auto',...(config.endpoint?{endpoint:config.endpoint}:{}),forcePathStyle:config.pathStyle==='true',credentials:{accessKeyId:config.accessKey,secretAccessKey:config.secretKey}});const key=(config.prefix||'nthng-afk/')+name+'.enc';await client.send(new PutObjectCommand({Bucket:config.bucket,Key:key,Body:createReadStream(encrypted),ContentLength:size,ContentType:'application/octet-stream'}));return {created:Date.now(),object:key,bucket:config.bucket,bytes:size,encrypted:true};
 }finally{await rm(stage,{recursive:true,force:true});await rm(archive,{force:true});await rm(encrypted,{force:true});}
}
