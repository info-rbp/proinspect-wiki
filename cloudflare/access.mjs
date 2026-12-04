// Verify signed Cloudflare Access application JWTs; never trust unsigned identity headers.
const dec=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0));
const json=x=>JSON.parse(new TextDecoder().decode(dec(x)));
const keyCache=new Map();
export async function verifyAccess(token,{issuer,audience},fetcher=fetch,now=Math.floor(Date.now()/1000)){
 try{
  if(!issuer||!audience||!token||token.length>16000||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer))return null;
  const parts=token.split('.');if(parts.length!==3)return null;
  const [h,p,s]=parts,head=json(h),payload=json(p);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||payload.iss!==issuer||!Array.isArray(payload.aud)||!payload.aud.includes(audience)||!Number.isFinite(payload.exp)||payload.exp<=now||!Number.isFinite(payload.iat)||payload.iat>now+60||(payload.nbf!==undefined&&(!Number.isFinite(payload.nbf)||payload.nbf>now+60))||typeof payload.email!=='string'||(payload.type&&payload.type!=='app'))return null;
  let cached=keyCache.get(issuer);
  if(!cached||cached.until<=now||!cached.keys.some(k=>k.kid===head.kid)){
   const response=await fetcher(issuer+'/cdn-cgi/access/certs',{redirect:'error'});if(!response.ok)return null;
   const data=await response.json();if(!Array.isArray(data.keys))return null;
   cached={keys:data.keys,until:now+300};keyCache.set(issuer,cached);
  }
  const jwk=cached.keys.find(k=>k.kid===head.kid&&k.kty==='RSA');
  if(!jwk)return null;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const ok=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,dec(s),new TextEncoder().encode(h+'.'+p));
  const email=payload.email.trim().toLowerCase();
  return ok&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254?email:null;
 }catch{return null;}
}
