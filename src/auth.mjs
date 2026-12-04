import { randomBytes,scryptSync,timingSafeEqual,createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spaces } from './store.mjs';
export const token=()=>randomBytes(32).toString('hex');
export const digest=x=>createHash('sha256').update(x).digest('hex');
export function passwordHash(password){if(typeof password!=='string'||password.length<14||password.length>256)throw Error('Use a password of 14–256 characters.');const salt=randomBytes(16).toString('hex');return 'scrypt:'+salt+':'+scryptSync(password,salt,64).toString('hex');}
const dummy='scrypt:'+ '0'.repeat(32)+':'+ '0'.repeat(128);
export function verifyPassword(password,encoded=dummy){
 const [,salt,hash]=encoded.split(':');
 if(typeof password!=='string'||password.length>256)return false;
 return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(hash,'hex'));
}
export function loadUsers(path){
 const raw=JSON.parse(readFileSync(path,'utf8'));
 if(!Array.isArray(raw)||!raw.length)throw Error('A users file is required.');
 const result=new Map(), valid=new Set(spaces.map(s=>s.id));
 for(const u of raw){
  const email=String(u.email??'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||result.has(email)||!['admin','reviewer','editor','reader'].includes(u.role)||!/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/.test(u.passwordHash)||!Array.isArray(u.spaces)||u.spaces.some(s=>!valid.has(s)))throw Error('Invalid or duplicate user configuration.');
  result.set(email,{email,role:u.role,passwordHash:u.passwordHash,spaces:[...new Set(u.spaces)]});
 }
 if(![...result.values()].some(u=>u.role==='admin'))throw Error('Configure at least one administrator.');
 return result;
}
