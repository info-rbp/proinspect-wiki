// Prefer Cloudflare's verified request context; cryptographically verify application JWTs when it is absent.
const dec=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0));
const json=x=>JSON.parse(new TextDecoder().decode(dec(x)));
const keyCache=new Map();
const hasAudience=(aud,expected)=>typeof expected==='string'&&expected.length>0&&(typeof aud==='string'?aud===expected:Array.isArray(aud)&&aud.includes(expected));
const cleanEmail=value=>{const e=typeof value==='string'?value.trim().toLowerCase():'';return e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)?e:null;};
export async function verifyAccess(token,{issuer,audience},fetcher=fetch,now=Math.floor(Date.now()/1000)){
 try{
  if(!issuer||!audience||!token||token.length>16000||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer))return null;
  const parts=token.split('.');if(parts.length!==3)return null;
  const [h,p,s]=parts,head=json(h),payload=json(p);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||payload.iss!==issuer||!hasAudience(payload.aud,audience)||!Number.isFinite(payload.exp)||payload.exp<=now||(payload.iat!==undefined&&(!Number.isFinite(payload.iat)||payload.iat>now+60))||(payload.nbf!==undefined&&(!Number.isFinite(payload.nbf)||payload.nbf>now+60))||!cleanEmail(payload.email)||(payload.type&&payload.type!=='app'))return null;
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
  return ok?cleanEmail(payload.email):null;
 }catch{return null;}
}
function authorizationCookie(request){
 const values=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('CF_Authorization=')).map(s=>s.slice('CF_Authorization='.length));
 return values.length===1?values[0]:null;
}
// ctx.access is a runtime capability, not a client header. Bind it to this exact app audience.
export async function resolveAccess(request,env,ctx,verify=verifyAccess){
 const audience=env.ACCESS_AUD;
 if(!audience)return {email:null,reason:'configuration'};
 if(ctx?.access){
  if(!hasAudience(ctx.access.aud,audience))return {email:null,reason:'context_audience_mismatch'};
  try{const identity=await ctx.access.getIdentity();const email=cleanEmail(identity?.email);if(email)return {email,reason:'verified_context'};}catch{/* A valid signed token may still be available. */}
 }
 const header=request.headers.get('cf-access-jwt-assertion');
 // A present but invalid assertion is never replaced with an alternate cookie.
 const token=header||authorizationCookie(request);
 if(!token)return {email:null,reason:'missing_assertion'};
 const email=await verify(token,{issuer:env.ACCESS_ISSUER,audience});
 return {email,reason:email?(header?'verified_assertion':'verified_application_cookie'):'invalid_assertion'};
}
