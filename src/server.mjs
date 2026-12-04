import http from 'node:http';
import { readFileSync,mkdirSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { openStore,spaces,allCategories,canRead,canEdit,canReview,WikiError } from './store.mjs';
import { loadUsers,verifyPassword,token,digest } from './auth.mjs';
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e=escapeHtml;
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const link=(href,text,cls='')=>'<a href="'+e(href)+'"'+(cls?' class="'+e(cls)+'"':'')+'>'+e(text)+'</a>';
const form=(action,inner)=>'<form method="post" action="'+e(action)+'">'+inner+'</form>';
const hidden=(name,value)=>'<input type="hidden" name="'+e(name)+'" value="'+e(value)+'">';
const btn=(label,cls='')=>'<button type="submit" class="'+e(cls)+'">'+e(label)+'</button>';
const field=(name,label,attrs='')=>'<label for="'+e(name)+'">'+e(label)+'</label><input id="'+e(name)+'" name="'+e(name)+'" '+attrs+'>';
const categoryOf=id=>allCategories.find(c=>c.id===id);
const spaceOf=id=>spaces.find(s=>s.id===id);
const titleFor=p=>'/pages/'+encodeURIComponent(p.id);
function renderMarkdown(body){
 const lines=String(body??'').split(/\r?\n/);
 let out='',list=false;
 const close=()=>{if(list){out+='</ul>';list=false;}};
 for(const line of lines){
   if(/^[-*] /.test(line)){if(!list){out+='<ul>';list=true;}out+='<li>'+e(line.slice(2))+'</li>';continue;}
   close();
   if(!line.trim())continue;
   const h=/^(#{1,4})\s+(.+)$/.exec(line);
   if(h){const level=h[1].length+1;out+='<h'+level+'>'+e(h[2])+'</h'+level+'>';}
   else out+='<p>'+e(line)+'</p>';
 }
 close();return out;
}
export {renderMarkdown};
function pageLayout({title,user,session,body}){
 const logout=user?form('/logout',hidden('csrf',session.csrf)+btn('Sign out','secondary')):'';
 const search=user?'<form class="search" method="get" action="/search"><input name="q" type="search" aria-label="Search knowledge" placeholder="Search knowledge…" maxlength="200"><button>Search</button></form>':'';
 const nav=user?'<aside><small>Workspace</small>'+link('/','Knowledge home')+(canReview(user,'corporate')||spaces.some(s=>canReview(user,s.id))?link('/reviews','Review queue'):'')+'<small>Knowledge spaces</small>'+spaces.filter(s=>canRead(user,s.id)).map(s=>link('/spaces/'+s.id,s.title)).join('')+'</aside>':'';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+e(title)+' | ProInspect Wiki</title><link rel="stylesheet" href="/style.css"></head><body><header>'+link('/','ProInspect Wiki')+search+(user?'<span>'+e(user.email)+'</span>':'')+logout+'</header>'+(user?'<div class="shell">'+nav+'<main id="content">'+body+'</main></div>':'<main class="login">'+body+'</main>')+'</body></html>';
}
function articleList(items){
 if(!items.length)return '<p class="muted">No articles yet.</p>';
 return '<div class="grid">'+items.map(p=>'<section class="card"><h2>'+link(titleFor(p),p.title)+'</h2><p class="muted">'+e(spaceOf(p.space)?.title)+' / '+e(categoryOf(p.category)?.title)+'</p><span class="tag">'+e(p.state)+'</span></section>').join('')+'</div>';
}
function securityHeaders(res){
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Cache-Control','no-store');
}
const isLoopback=host=>['127.0.0.1','::1','localhost','[::1]'].includes(host);
const cookie=(req,name)=>{for(const item of String(req.headers.cookie??'').split(';')){const [key,...rest]=item.trim().split('=');if(key===name)return rest.join('=');}return '';};
async function readForm(req){
 if(!String(req.headers['content-type']??'').startsWith('application/x-www-form-urlencoded'))throw new WikiError(415,'Unsupported form type.');
 const buffers=[];let length=0;
 for await(const chunk of req){length+=chunk.length;if(length>1000000)throw new WikiError(413,'Form is too large.');buffers.push(chunk);}
 return new URLSearchParams(Buffer.concat(buffers).toString('utf8'));
}
export function createServer({store,users,origin,secure=false}){
 const base=new URL(origin);
 if(base.origin!==origin||!['http:','https:'].includes(base.protocol))throw Error('WIKI_ORIGIN must be an origin with no trailing slash.');
 if(secure!== (base.protocol==='https:'))throw Error('Secure cookie configuration must match origin.');
 if(!secure&&!isLoopback(base.hostname))throw Error('HTTP only permitted on loopback.');
 const attempts=new Map();
 const cookieHeader=(value,age)=>'wiki_session='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(secure?'; Secure':'');
 return http.createServer(async(req,res)=>{
  securityHeaders(res);
  let user=null,session=null;
  const html=(status,title,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});res.end(pageLayout({title,user,session,body}));};
  const redirect=(to)=>{res.writeHead(303,{Location:to});res.end();};
  try{
   if(req.headers.host!==base.host)throw new WikiError(400,'Unexpected host.');
   const url=new URL(req.url,origin);
   if(url.origin!==origin)throw new WikiError(400,'Unexpected URL.');
   const path=url.pathname;
   const method=req.method;
   if(method!=='GET'&&method!=='POST')throw new WikiError(405,'Method not allowed.');
   if(method==='POST'&&req.headers.origin!==origin)throw new WikiError(403,'Invalid request origin.');
   if(method==='GET'&&path==='/style.css'){res.writeHead(200,{'Content-Type':'text/css; charset=utf-8'});res.end(css);return;}
   const raw=cookie(req,'wiki_session');
   if(/^[0-9a-f]{64}$/.test(raw)){session=store.session(digest(raw));user=session?users.get(session.email):null;if(!user)session=null;}
   if(path==='/login'){
    if(method==='GET'){if(user)return redirect('/');return html(200,'Sign in','<section class="card"><h1>Sign in</h1><p class="muted">Private ProInspect knowledge workspace.</p>'+form('/login',field('email','Email','type="email" required autocomplete="username" maxlength="254"')+field('password','Password','type="password" required autocomplete="current-password" maxlength="256"')+'<p></p>'+btn('Sign in'))+'</section>');}
    const values=await readForm(req);
    const email=String(values.get('email')??'').trim().toLowerCase().slice(0,254);
    const ip=req.socket.remoteAddress??'unknown';
    const now=Date.now(),key='ip:'+ip;
    for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
    const a=attempts.get(key)??{count:0,until:now+600000};
    if(a.count>=10||attempts.size>=5000)throw new WikiError(429,'Too many attempts. Try again later.');
    a.count++;attempts.set(key,a);
    const candidate=users.get(email);
    const ok=verifyPassword(values.get('password'),candidate?.passwordHash);
    if(!candidate||!ok)throw new WikiError(401,'Invalid sign-in credentials.');
    if(session)store.destroySession(digest(raw));
    const newToken=token();store.createSession(digest(newToken),candidate.email,token(),now+8*60*60*1000);
    res.setHeader('Set-Cookie',cookieHeader(newToken,28800));return redirect('/');
   }
   if(!user){if(method==='GET')return redirect('/login');throw new WikiError(401,'Sign in required.');}
   if(method==='POST'){
    const v=await readForm(req);
    if(v.get('csrf')!==session.csrf)throw new WikiError(403,'Invalid request token.');
    if(path==='/logout'){store.destroySession(digest(raw));res.setHeader('Set-Cookie',cookieHeader('',0));return redirect('/login');}
    if(path==='/pages'){const id=store.create(user,v.get('category'),v.get('title'));return redirect('/pages/'+id);}
    const m=/^\/pages\/([0-9a-f-]{36})\/(save|submit|publish|reject|archive)$/.exec(path);
    if(!m)throw new WikiError(404,'Action not found.');
    const [,id,action]=m;const rev=v.get('revision');
    if(action==='save')store.save(user,id,rev,v.get('body'));
    else if(action==='submit')store.submit(user,id,rev);
    else if(action==='archive')store.archive(user,id,rev);
    else store.decide(user,id,rev,action,v.get('note'));
    return redirect('/pages/'+id);
   }
   if(path==='/'){
    const visible=spaces.filter(s=>canRead(user,s.id));const items=store.list(user);
    return html(200,'Knowledge home','<h1>Knowledge home</h1><p class="muted">Browse the knowledge spaces and create approved articles when ready.</p><div class="grid">'+visible.map(s=>'<section class="card"><h2>'+link('/spaces/'+s.id,s.title)+'</h2><p class="muted">'+s.categories.length+' categories · '+items.filter(p=>p.space===s.id&&p.state!=='archived').length+' articles</p></section>').join('')+'</div>');
   }
   let match=/^\/spaces\/([a-z-]+)$/.exec(path);
   if(match){
    const s=spaceOf(match[1]);if(!s||!canRead(user,s.id))throw new WikiError(404,'Space not found.');
    const items=store.list(user,{space:s.id});
    return html(200,s.title,'<div class="crumb">'+link('/','Knowledge home')+'</div><h1>'+e(s.title)+'</h1><div class="grid">'+s.categories.map(c=>'<section class="card"><h2>'+link('/categories/'+c.id,c.title)+'</h2><p class="muted">'+items.filter(p=>p.category===c.id&&p.state!=='archived').length+' articles</p></section>').join('')+'</div>');
   }
   match=/^\/categories\/([a-z-]+-\d+)$/.exec(path);
   if(match){
    const c=categoryOf(match[1]);if(!c||!canRead(user,c.space))throw new WikiError(404,'Category not found.');
    const create=canEdit(user,c.space)?'<section class="card"><h2>Create article</h2>'+form('/pages',hidden('csrf',session.csrf)+hidden('category',c.id)+field('title','Article title','required maxlength="160"')+' '+btn('Create empty draft'))+'</section>':'';
    return html(200,c.title,'<div class="crumb">'+link('/','Knowledge home')+' / '+link('/spaces/'+c.space,spaceOf(c.space).title)+'</div><h1>'+e(c.title)+'</h1>'+create+articleList(store.list(user,{category:c.id})));
   }
   if(path==='/search'){const q=String(url.searchParams.get('q')??'').trim().slice(0,200);return html(200,'Search','<h1>Search</h1><p class="muted">'+(q?'Results for “'+e(q)+'”':'Enter a search term.')+'</p>'+(q?articleList(store.list(user,{query:q})):''));}
   if(path==='/reviews'){
    if(!spaces.some(s=>canReview(user,s.id)))throw new WikiError(403,'Review access required.');
    return html(200,'Review queue','<h1>Review queue</h1>'+articleList(store.list(user).filter(p=>p.state==='review'&&canReview(user,p.space))));
   }
   match=/^\/pages\/([0-9a-f-]{36})$/.exec(path);
   if(match){
    const p=store.get(user,match[1]),edit=canEdit(user,p.space);
    const basePath=titleFor(p),common=hidden('csrf',session.csrf)+hidden('revision',p.revision);
    let controls='';
    if(edit&&['draft','published'].includes(p.state)){
      controls+='<section class="card"><h2>Edit article</h2><p class="muted">Saving new text creates a revision. Readers continue to see the last published version.</p>'+form(basePath+'/save',common+'<label for="body">Markdown source</label><textarea id="body" name="body" maxlength="150000">'+e(p.body)+'</textarea>'+btn('Save revision'))+(p.state==='draft'&&p.body.trim()?form(basePath+'/submit',common+btn('Submit for review','secondary')):'')+'</section>';
    }
    if(p.state==='review'&&canReview(user,p.space)&&p.author!==user.email&&p.submitted_by!==user.email){
      controls+='<section class="card"><h2>Independent review</h2>'+form(basePath+'/publish',common+btn('Approve and publish'))+form(basePath+'/reject',common+field('note','Rejection reason','required maxlength="2000"')+' '+btn('Return to draft','secondary'))+'</section>';
    }
    if(user.role==='admin'&&!['review','archived'].includes(p.state))controls+=form(basePath+'/archive',common+btn('Archive article','secondary'));
    if(edit){
      const h=store.history(user,p.id);
      controls+='<section class="card"><h2>Version history &amp; audit</h2>'+h.revisions.map(r=>'<details><summary>'+e(r.created_at)+' · '+e(r.author)+(r.id===p.published?' · Published':'')+'</summary><pre>'+e(r.body)+'</pre></details>').join('')+'<h3>Activity</h3>'+h.events.map(a=>'<p class="muted">'+e(a.created_at)+' · '+e(a.event)+' · '+e(a.actor)+(a.note?' — '+e(a.note):'')+'</p>').join('')+'</section>';
    }
    const crumb=link('/','Knowledge home')+' / '+link('/spaces/'+p.space,spaceOf(p.space).title)+' / '+link('/categories/'+p.category,categoryOf(p.category).title);
    return html(200,p.title,'<div class="crumb">'+crumb+'</div><div class="row between"><h1>'+e(p.title)+'</h1><span class="tag">'+e(p.state)+'</span></div><section class="article"><h2>Article</h2>'+(p.body.trim()?renderMarkdown(p.body):'<p class="muted">This article is empty.</p>')+'</section>'+controls);
   }
   throw new WikiError(404,'Page not found.');
  }catch(error){
   const status=error instanceof WikiError?error.status:500;
   if(status===500)console.error('Wiki request failed:',error?.name);
   if(!res.headersSent)html(status,'Request unavailable','<section class="card"><h1>Request unavailable</h1><p>'+e(status===500?'An internal error occurred.':error.message)+'</p>'+link(user?'/':'/login',user?'Return to knowledge home':'Return to sign in')+'</section>');else res.end();
  }
 });
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)){
 const host=process.env.WIKI_HOST??'127.0.0.1',port=Number(process.env.WIKI_PORT??8080);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid WIKI_PORT.');
 const origin=process.env.WIKI_ORIGIN??'http://127.0.0.1:'+port;
 if(!isLoopback(host)&&!origin.startsWith('https://'))throw Error('Non-loopback bind requires HTTPS origin and trusted TLS proxy.');
 const dbPath=process.env.WIKI_DB??'data/wiki.sqlite';
 mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
 process.umask(0o077);
 const users=loadUsers(process.env.WIKI_USERS_FILE??'data/users.json');
 const store=openStore(dbPath);
 createServer({store,users,origin,secure:origin.startsWith('https://')}).listen(port,host,()=>console.log('ProInspect Wiki listening on '+host+':'+port));
}
