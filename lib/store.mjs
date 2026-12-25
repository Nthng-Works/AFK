import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import {migrate} from './migrations.mjs';
export function openStore(dir){mkdirSync(dir,{recursive:true,mode:0o700});const path=join(dir,'afk.sqlite');const db=new DatabaseSync(path);chmodSync(path,0o600);db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user',plan TEXT NOT NULL DEFAULT 'free',customer TEXT,subscription TEXT,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS logins(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,label TEXT NOT NULL,username TEXT,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,account_id TEXT NOT NULL REFERENCES accounts(id),name TEXT NOT NULL,host TEXT NOT NULL,port INTEGER NOT NULL,version TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'stopped',desired INTEGER NOT NULL DEFAULT 0,reconnect INTEGER NOT NULL DEFAULT 1,online_since INTEGER,last_error TEXT,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT,session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,kind TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS billing_events(id TEXT PRIMARY KEY,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id); CREATE INDEX IF NOT EXISTS logs_session ON logs(session_id,id);
`);const defaults=[{id:'free',name:'Free',price:0,slots:1},{id:'plus',name:'Plus',price:5,slots:3},{id:'pro',name:'Pro',price:12,slots:8}];db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)').run('plans',JSON.stringify(defaults));migrate(db);return db;}
