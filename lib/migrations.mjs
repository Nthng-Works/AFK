export function migrate(db){
 const add=(table,name,definition)=>{if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===name)){db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);return true;}return false;};
 for(const [name,def]of Object.entries({suspended:'INTEGER NOT NULL DEFAULT 0',verified:'INTEGER NOT NULL DEFAULT 0',last_login:'INTEGER',slot_override:'INTEGER',gift_slots:'INTEGER NOT NULL DEFAULT 0',gift_until:'INTEGER',mfa_secret:'TEXT',recovery_codes:"TEXT NOT NULL DEFAULT '[]'",preferences:"TEXT NOT NULL DEFAULT '{}'",discord_id:'TEXT',notify_secret:'TEXT'}))add('users',name,def);
 for(const [name,def]of Object.entries({folder:"TEXT NOT NULL DEFAULT ''",profile_id:'TEXT',tags:"TEXT NOT NULL DEFAULT ''",pinned:'INTEGER NOT NULL DEFAULT 0',notes:"TEXT NOT NULL DEFAULT ''",favorites:"TEXT NOT NULL DEFAULT '[]'",join_commands:"TEXT NOT NULL DEFAULT '[]'",region:"TEXT NOT NULL DEFAULT 'primary'",team_id:'TEXT'}))add('sessions',name,def);
 if(add('sessions','resume_online','INTEGER NOT NULL DEFAULT 0'))db.exec("UPDATE sessions SET resume_online=CASE WHEN status='online' THEN 1 ELSE 0 END");
 db.exec(`
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT,target TEXT,action TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS recovery(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,user_id TEXT,kind TEXT NOT NULL,value TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,public_key BLOB NOT NULL,counter INTEGER NOT NULL,transports TEXT NOT NULL,label TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS server_profiles(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,host TEXT NOT NULL,port INTEGER NOT NULL,version TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',rules TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS schedules(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,action TEXT NOT NULL,at INTEGER NOT NULL,repeat_days INTEGER NOT NULL DEFAULT 0,enabled INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS members(team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL,accepted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(team_id,user_id));
 CREATE TABLE IF NOT EXISTS gifts(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,code_hash TEXT NOT NULL UNIQUE,code_secret TEXT NOT NULL,slots INTEGER NOT NULL,days INTEGER NOT NULL,redeemed_by TEXT REFERENCES users(id),created INTEGER NOT NULL,source TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS referrals(code TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,used_by TEXT REFERENCES users(id),created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS ideas(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE SET NULL,title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'proposed',created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS votes(idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(idea_id,user_id));
 CREATE TABLE IF NOT EXISTS releases(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,experimental INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS directory(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,host TEXT NOT NULL,port INTEGER NOT NULL,rules TEXT NOT NULL,verified INTEGER NOT NULL DEFAULT 0,listed INTEGER NOT NULL DEFAULT 0,challenge TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE SET NULL,host TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS verification_reports(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,host TEXT NOT NULL,port INTEGER NOT NULL,columns INTEGER NOT NULL,rows INTEGER NOT NULL,preview BLOB NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS verification_reports_scope ON verification_reports(user_id,host,port);
 CREATE TABLE IF NOT EXISTS verification_flags(session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,key TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(session_id,user_id,key));
 CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS regions(id TEXT PRIMARY KEY,name TEXT NOT NULL,token_hash TEXT,capacity INTEGER NOT NULL DEFAULT 0,heartbeat INTEGER,last_error TEXT);
 INSERT OR IGNORE INTO regions(id,name,capacity) VALUES('primary','Primary · VPS',8);
 `);
 add('gifts','redeemed_at','INTEGER');add('referrals','used_at','INTEGER');
 db.exec('UPDATE gifts SET redeemed_at=created WHERE redeemed_by IS NOT NULL AND redeemed_at IS NULL; UPDATE referrals SET used_at=created WHERE used_by IS NOT NULL AND used_at IS NULL;');
 const defaults={maintenance:{enabled:false,message:''},blockedHosts:[],referral:{slots:1,days:7},retentionDays:7,requireVerification:false};
 for(const [key,value]of Object.entries(defaults))db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run(key,JSON.stringify(value));
 db.prepare("INSERT OR IGNORE INTO releases VALUES(?,?,?,?,?)").run('initial','AFK is online','Unlimited session time, Minecraft Java workers, encrypted Microsoft credentials, and server-enforced session plans.',0,Date.now());
}
