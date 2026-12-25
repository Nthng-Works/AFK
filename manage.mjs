import {openStore} from './lib/store.mjs';
import {passwordHash} from './lib/security.mjs';
const db=openStore(process.env.DATA_DIR||'data');
const [action,email]=process.argv.slice(2);
if(action==='promote'&&email){const r=db.prepare("UPDATE users SET role='admin' WHERE email=?").run(email.toLowerCase());console.log(r.changes?'Administrator access granted.':'No matching registered user.');if(!r.changes)process.exitCode=1;}
else if(action==='reset-password'&&email){const password=process.env.AFK_NEW_PASSWORD;if(!password||password.length<12)throw Error('Supply AFK_NEW_PASSWORD with at least 12 characters.');const user=db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase());if(!user)throw Error('User not found');db.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash(password),user.id);db.prepare('DELETE FROM logins WHERE user_id=?').run(user.id);console.log('Password updated; browser sessions revoked.');}
else{console.log('Register through the website, then: node manage.mjs promote your@email.com\nPassword reset: AFK_NEW_PASSWORD=... node manage.mjs reset-password your@email.com');process.exitCode=1;}
db.close();
