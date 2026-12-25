import {readFile,writeFile} from 'node:fs/promises';
import {createDecipheriv} from 'node:crypto';
const [input,output]=process.argv.slice(2),key=process.env.AFK_BACKUP_KEY;
if(!input||!output||!/^[a-f0-9]{64}$/i.test(key||''))throw Error('Set AFK_BACKUP_KEY, then node scripts/restore-backup.mjs encrypted.enc restored.tar.gz');
const blob=await readFile(input);if(blob.subarray(0,4).toString()!=='AFK1')throw Error('Unknown backup format.');const cipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),blob.subarray(4,16));cipher.setAuthTag(blob.subarray(-16));await writeFile(output,Buffer.concat([cipher.update(blob.subarray(16,-16)),cipher.final()]),{mode:0o600,flag:'wx'});console.log('Verified and decrypted backup. Restore only with the application stopped.');
