import {spaces} from './taxonomy.mjs';
import {css} from './theme.mjs';
import {resolveAccess} from './access.mjs';
const ORIGIN='https://wiki.proinspect.systems', LIMIT=10*1024*1024;
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const e=esc, uuid=()=>crypto.randomUUID(), at=()=>new Date().toISOString();
const err=(s,m)=>{throw Object.assign(new Error(m),{status:s})};
const link=(href,text)=>'<a href="'+e(href)+'">'+e(text)+'</a>';
const hidden=(n,v)=>'<input type="hidden" name="'+e(n)+'" value="'+e(v)+'">';
const button=t=>'<button type="submit">'+e(t)+'</button>';
const form=(url,body,multi=false)=>'<form method="post" action="'+e(url)+'"'+(multi?' enctype="multipart/form-data"':'')+'>'+body+'</form>';
const input=(n,t,extra='')=>'<label>'+e(t)+'<input name="'+e(n)+'" '+extra+'></label>';
const textarea=(n,t,v='')=>'<label>'+e(t)+'<textarea name="'+e(n)+'" maxlength="150000">'+e(v)+'</textarea></label>';
const select=(n,t,options)=>'<label>'+e(t)+'<select name="'+e(n)+'">'+options.map(([v,l])=>'<option value="'+e(v)+'">'+e(l)+'</option>').join('')+'</select></label>';
const headers={'Content-Security-Policy':"default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
function response(body,status=200,extra={}){return new Response(body,{status,headers:{...headers,...extra}});}
const redirect=to=>response(null,303,{Location:to});
const title=v=>{v=String(v??'').trim();if(!v||v.length>160)err(400,'A title of 1–160 characters is required.');return v;};
const text=(v,n=150000)=>{v=String(v??'');if(v.length>n)err(400,'Text exceeds the limit.');return v;};
const access=(u,s)=>u.role==='admin'||u.spaces.includes(s);
const edit=(u,s)=>access(u,s)&&u.role!=='reader';
const review=(u,s)=>access(u,s)&&['admin','reviewer'].includes(u.role);
const validRole=r=>['admin','reviewer','editor','reader'].includes(r);
const kinds={article:'Knowledge articles',decision:'Decision register',inbox:'Knowledge inbox'};
const pathFor=p=>'/pages/'+p.id;
const docPath=d=>'/documents/'+d.id;
const spaceName=id=>spaces.find(s=>s.id===id)?.title??id;
const categoryName=id=>spaces.flatMap(s=>s.categories).find(c=>c.id===id)?.title??id;
const statusTag=s=>'<span class="tag">'+e(s)+'</span>';
const empty=t=>'<p class="muted">'+e(t)+'</p>';
const panel=b=>'<section class="card">'+b+'</section>';
const markdown=s=>String(s??'').split(/\r?\n/).filter(x=>x.trim()).map(x=>{const h=/^(#{1,4})\s+(.+)$/.exec(x);return h?'<h'+(h[1].length+1)+'>'+e(h[2])+'</h'+(h[1].length+1)+'>':'<p>'+e(x)+'</p>';}).join('');
const escLike=s=>s.replace(/[\\%_]/g,x=>'\\'+x);
const matchId=/^[a-f0-9-]{36}$/;
const formatBytes=n=>Math.ceil(n/1024)+' KB';
const schema=[
"CREATE TABLE IF NOT EXISTS grants(email TEXT PRIMARY KEY,role TEXT NOT NULL,spaces TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1)",
"CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY,category TEXT NOT NULL,space TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,state TEXT NOT NULL,latest TEXT,published TEXT,submitted_by TEXT,owner TEXT NOT NULL DEFAULT '',review_date TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS revisions(id TEXT PRIMARY KEY,page_id TEXT NOT NULL,body TEXT NOT NULL,author TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,category TEXT NOT NULL,space TEXT NOT NULL,title TEXT NOT NULL,latest TEXT,published TEXT,archived INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY,document_id TEXT NOT NULL,object_key TEXT NOT NULL,filename TEXT NOT NULL,size INTEGER NOT NULL,sha256 TEXT NOT NULL,media_type TEXT NOT NULL,extracted TEXT NOT NULL,state TEXT NOT NULL,author TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS document_links(page_id TEXT NOT NULL,document_id TEXT NOT NULL,PRIMARY KEY(page_id,document_id))",
"CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,target TEXT NOT NULL,event TEXT NOT NULL,actor TEXT NOT NULL,revision TEXT,note TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE INDEX IF NOT EXISTS pages_space ON pages(space,category,kind,state)",
"CREATE INDEX IF NOT EXISTS versions_doc ON versions(document_id,created_at)",
"CREATE INDEX IF NOT EXISTS revisions_page ON revisions(page_id,created_at)",
"CREATE INDEX IF NOT EXISTS documents_space ON documents(space,category,archived)",
"CREATE TRIGGER IF NOT EXISTS immutable_revision_update BEFORE UPDATE ON revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END",
"CREATE TRIGGER IF NOT EXISTS immutable_revision_delete BEFORE DELETE ON revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END",
"CREATE TRIGGER IF NOT EXISTS immutable_audit_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END",
"CREATE TRIGGER IF NOT EXISTS immutable_audit_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END"
];
const all=spaces.flatMap(s=>s.categories.map(c=>({...c,space:s.id})));
function layout(u,t,b){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+e(t)+' | ProInspect Wiki</title><link rel="stylesheet" href="/style.css"></head><body><header>'+link('/','ProInspect Wiki')+'<form class="search" method="get" action="/search"><input name="q" type="search" maxlength="200" aria-label="Search knowledge" placeholder="Search articles and documents…">'+button('Search')+'</form><span>'+e(u.email)+'</span>'+link('/cdn-cgi/access/logout','Sign out')+'</header><div class="shell"><aside><small>Workspace</small>'+[['/','Knowledge home'],['/documents','Document library'],['/records/decision','Decision register'],['/records/inbox','Knowledge inbox'],['/reviews','Review queue'],['/review-dates','Review register'],...(u.role==='admin'?[['/admin','Administration']]:[])].map(([p,n])=>link(p,n)).join('')+'<small>Knowledge spaces</small>'+spaces.filter(s=>access(u,s.id)).map(s=>link('/spaces/'+s.id,s.title)).join('')+'</aside><main>'+b+'</main></div></body></html>';}
async function boundedForm(request){
 const declared=Number(request.headers.get('content-length')??0);
 if(declared>LIMIT+256*1024)err(413,'Upload exceeds the limit.');
 const ct=request.headers.get('content-type')??'';
 if(!ct.startsWith('application/x-www-form-urlencoded')&&!ct.startsWith('multipart/form-data;'))err(415,'Unsupported form type.');
 const reader=request.body?.getReader();if(!reader)err(400,'Missing request body.');
 const parts=[];let n=0;
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>LIMIT+256*1024){await reader.cancel();err(413,'Upload exceeds the limit.');}parts.push(value);}
 return new Response(new Blob(parts),{headers:{'Content-Type':ct}}).formData();
}
export async function inspectFile(file){
 if(!file||typeof file.arrayBuffer!=='function'||!file.size||file.size>LIMIT)err(400,'Select a file of 1 byte to 10 MB.');
 const filename=String(file.name??'').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').slice(0,180);
 const ext=filename.toLowerCase().split('.').pop();
 const media={txt:'text/plain',md:'text/markdown',csv:'text/csv',pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp3:'audio/mpeg',mp4:'video/mp4'}[ext];
 if(!media)err(415,'File format is not supported.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 let extracted='',state='quarantined';
 if(['txt','md','csv'].includes(ext)){
  try{extracted=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{err(415,'Text files must be valid UTF-8.');}
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(extracted))err(415,'Text file contains binary control characters.');
  // Text remains a draft until an independent reviewer approves it. No HTML rendering.
  state='review';extracted=extracted.slice(0,150000);
 }else{
  const signature=(...a)=>a.every((v,i)=>bytes[i]===v);
  if(ext==='pdf'&&!signature(37,80,68,70,45))err(415,'Invalid PDF signature.');
  if(['docx','xlsx','pptx'].includes(ext)&&!signature(80,75,3,4))err(415,'Invalid Office file signature.');
  if(['jpg','jpeg'].includes(ext)&&!signature(255,216,255))err(415,'Invalid JPEG signature.');
  if(ext==='png'&&!signature(137,80,78,71,13,10,26,10))err(415,'Invalid PNG signature.');
  if(ext==='webp'&&(!signature(82,73,70,70)||String.fromCharCode(...bytes.slice(8,12))!=='WEBP'))err(415,'Invalid WebP signature.');
 }
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 return {filename,bytes,media,extracted,state,sha256};
}
export class WikiData{
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;for(const statement of schema)this.sql.exec(statement);}
 rows(q,...args){return this.sql.exec(q,...args).toArray();}
 one(q,...args){return this.rows(q,...args)[0];}
 run(q,...args){this.sql.exec(q,...args);}
 txn(f){return this.ctx.storage.transactionSync(f);}
 audit(target,event,u,revision=null,note=''){this.run('INSERT INTO audit VALUES(?,?,?,?,?,?,?)',uuid(),target,event,u.email,revision,note,at());}
 user(email){if(email===String(this.env.ADMIN_EMAIL??'').toLowerCase())return {email,role:'admin',spaces:[]};const g=this.one('SELECT * FROM grants WHERE email=? AND active=1',email);if(!g||!validRole(g.role))return null;return {email,role:g.role,spaces:JSON.parse(g.spaces)};}
 category(u,id,write=false){const c=all.find(x=>x.id===id);if(!c||!(write?edit(u,c.space):access(u,c.space)))err(404,'Category unavailable.');return c;}
 page(u,id,write=false){const p=this.one('SELECT * FROM pages WHERE id=?',id);if(!p||!(write?edit(u,p.space):access(u,p.space))||(p.state==='archived'&&!edit(u,p.space)))err(404,'Article unavailable.');const revision=edit(u,p.space)?p.latest:p.published;if(!revision)err(404,'Article unavailable.');const r=this.one('SELECT * FROM revisions WHERE id=? AND page_id=?',revision,id);if(!r)err(404,'Revision unavailable.');return {...p,view:r,state:edit(u,p.space)?p.state:'published'};}
 doc(u,id,write=false){const d=this.one('SELECT * FROM documents WHERE id=?',id);if(!d||!(write?edit(u,d.space):access(u,d.space))||(d.archived&&!edit(u,d.space)))err(404,'Document unavailable.');const version=edit(u,d.space)?d.latest:d.published;if(!version)err(404,'Document unavailable.');const v=this.one('SELECT * FROM versions WHERE id=? AND document_id=?',version,id);if(!v)err(404,'Document unavailable.');return {...d,view:v};}
 pageList(u,{space,category,kind='article',query='',allKinds=false}={}){
  const pattern='%'+escLike(query.toLowerCase())+'%';const out=[];
  for(const s of spaces.filter(s=>access(u,s.id)&&(!space||s.id===space))){
   const editAllowed=edit(u,s.id);
   const v=this.rows('SELECT p.id,p.title,p.category,p.space,p.kind,p.state,p.review_date,p.updated_at FROM pages p JOIN revisions r ON r.id='+ (editAllowed?'p.latest':'p.published') +' WHERE p.space=? AND p.state<>? AND (? IS NULL OR p.category=?) AND (?=1 OR p.kind=?) AND (lower(p.title) LIKE ? ESCAPE ? OR lower(r.body) LIKE ? ESCAPE ?) ORDER BY p.updated_at DESC LIMIT 100',s.id,'archived',category??null,category??null,allKinds?1:0,kind,pattern,'\\',pattern,'\\');
   out.push(...v.map(p=>({...p,state:editAllowed?p.state:'published'})));
  }
  return out.sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,100);
 }
 docList(u,query='',category=null){const pattern='%'+escLike(query.toLowerCase())+'%',out=[];
  for(const s of spaces.filter(s=>access(u,s.id))){const ed=edit(u,s.id);out.push(...this.rows('SELECT d.id,d.title,d.space,d.category,v.filename,v.state,v.size,v.created_at FROM documents d JOIN versions v ON v.id='+(ed?'d.latest':'d.published')+' WHERE d.space=? AND d.archived=0 AND (? IS NULL OR d.category=?) AND (lower(d.title) LIKE ? ESCAPE ? OR lower(v.filename) LIKE ? ESCAPE ? OR lower(v.extracted) LIKE ? ESCAPE ?) ORDER BY v.created_at DESC LIMIT 100',s.id,category,category,pattern,'\\',pattern,'\\',pattern,'\\'));}
  return out.sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100);
 }
 articles(items){return items.length?'<div class="grid">'+items.map(p=>panel('<h2>'+link(pathFor(p),p.title)+'</h2>'+empty(spaceName(p.space)+' / '+categoryName(p.category)) +statusTag(p.state))).join('')+'</div>':empty('No articles yet.');}
 documents(items){return items.length?'<div class="grid">'+items.map(d=>panel('<h2>'+link(docPath(d),d.title)+'</h2>'+empty(d.filename+' · '+formatBytes(d.size)) +statusTag(d.state))).join('')+'</div>':empty('No documents uploaded.');}
 categorySelect(u){return select('category','Knowledge category',all.filter(c=>edit(u,c.space)).map(c=>[c.id,spaceName(c.space)+' / '+c.title]));}
 newArticle(u,kind,category){if(!spaces.some(s=>edit(u,s.id)))return '';return panel('<h2>Create '+(kind==='article'?'article':kind==='decision'?'decision draft':'inbox record')+'</h2>'+form('/pages',hidden('kind',kind)+(category?hidden('category',category):this.categorySelect(u))+input('title','Title','required maxlength="160"')+button('Create empty draft')));}
 newDocument(u,category){if(!spaces.some(s=>edit(u,s.id)))return '';return panel('<h2>Upload document</h2>'+empty('Maximum 10 MB. UTF-8 text, Markdown and CSV can be reviewed and searched. Binary files remain quarantined until a malware scanning service is connected.')+form('/documents', (category?hidden('category',category):this.categorySelect(u))+input('title','Document title','required maxlength="160"')+input('file','File','type="file" required')+button('Upload to private storage'),true));}
 async upload(u,v,id=null){
  let d=null,c;
  if(id){d=this.doc(u,id,true);if(d.archived)err(409,'Document archived.');if(v.get('expected')!==d.latest)err(409,'Document changed. Reload.');c=this.category(u,d.category,true);}
  else c=this.category(u,v.get('category'),true);
  const t=d?.title??title(v.get('title'));
  const f=await inspectFile(v.get('file')),vid=uuid(),did=id??uuid(),key='documents/'+did+'/'+vid;
  // The private object is written first. If metadata fails, remove the unreferenced object.
  await this.env.DOCUMENTS.put(key,f.bytes,{httpMetadata:{contentType:'application/octet-stream'}});
  try{this.txn(()=>{
   if(d){const current=this.one('SELECT * FROM documents WHERE id=?',did);if(current.latest!==d.latest||current.archived)err(409,'Document changed. Reload.');}
   else this.run('INSERT INTO documents(id,category,space,title,created_at) VALUES(?,?,?,?,?)',did,c.id,c.space,t,at());
   if(this.one('SELECT id FROM versions WHERE document_id=? AND sha256=?',did,f.sha256))err(409,'This exact file is already a version of this document.');
   this.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?,?,?,?,?)',vid,did,key,f.filename,f.bytes.length,f.sha256,f.media,f.extracted,f.state,u.email,at());
   this.run('UPDATE documents SET latest=? WHERE id=?',vid,did);this.audit(did,'uploaded',u,vid,f.state);
  });}catch(error){try{await this.env.DOCUMENTS.delete(key);}catch{/* private orphan; operational reconciliation required */}throw error;}
  return redirect('/documents/'+did);
 }
 async fetch(request){
  const email=request.headers.get('x-wiki-verified-email')??'',u=this.user(email);
  if(!u)return response('No wiki permission assigned.',403);
  const url=new URL(request.url),p=url.pathname;
  const html=(t,b,status=200)=>response(layout(u,t,b),status,{'Content-Type':'text/html; charset=utf-8'});
  try{
   if(request.method==='POST'){
    if(request.headers.get('origin')!==ORIGIN)err(403,'Invalid request origin.');
    const v=await boundedForm(request),id=v.get('id'),expected=v.get('expected');
    if(p==='/pages'){
     const c=this.category(u,v.get('category'),true),k=String(v.get('kind')??'article');if(!Object.hasOwn(kinds,k))err(400,'Invalid record type.');
     const pid=uuid(),rid=uuid(),t=title(v.get('title')),time=at();
     this.txn(()=>{this.run('INSERT INTO pages(id,category,space,kind,title,state,latest,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',pid,c.id,c.space,k,t,'draft',rid,time,time);this.run('INSERT INTO revisions VALUES(?,?,?,?,?)',rid,pid,'',u.email,time);this.audit(pid,'created',u,rid);});
     return redirect('/pages/'+pid);
    }
    if(p==='/documents')return await this.upload(u,v);
    if(p==='/admin/grants'){
     if(u.role!=='admin')err(403,'Administrator required.');
     const address=String(v.get('email')??'').trim().toLowerCase(),role=String(v.get('role')),scope=v.getAll('spaces').map(String);
     if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)||address.length>254||address===String(this.env.ADMIN_EMAIL).toLowerCase()||!validRole(role)||scope.some(s=>!spaces.some(x=>x.id===s))||(role!=='admin'&&!scope.length))err(400,'Invalid user grant.');
     this.txn(()=>{this.run('INSERT INTO grants VALUES(?,?,?,1) ON CONFLICT(email) DO UPDATE SET role=excluded.role,spaces=excluded.spaces,active=1',address,role,JSON.stringify([...new Set(scope)]));this.audit('user:'+address,'grant_saved',u,null,role);});return redirect('/admin');
    }
    if(p==='/admin/revoke'){
     if(u.role!=='admin')err(403,'Administrator required.');const address=String(v.get('email')??'');this.txn(()=>{this.run('UPDATE grants SET active=0 WHERE email=?',address);this.audit('user:'+address,'grant_revoked',u);});return redirect('/admin');
    }
    if(typeof id!=='string'||!matchId.test(id))err(400,'Invalid record.');
    if(p==='/documents/version')return await this.upload(u,v,id);
    if(p==='/documents/review'||p==='/documents/archive'){
     this.txn(()=>{const d=this.doc(u,id,true);if(d.latest!==expected||d.archived)err(409,'Document changed. Reload.');
      if(p==='/documents/archive'){if(u.role!=='admin')err(403,'Administrator required.');this.run('UPDATE documents SET archived=1 WHERE id=?',id);this.audit(id,'archived',u,d.latest);return;}
      if(!review(u,d.space)||d.view.author===u.email)err(403,'Independent reviewer required.');
      if(d.view.state!=='review')err(409,'File not ready for review. Binary files require a scan.');
      const action=v.get('action');if(action==='publish'){this.run("UPDATE versions SET state='published' WHERE id=?",d.latest);this.run('UPDATE documents SET published=? WHERE id=?',d.latest,id);}
      else if(action==='reject'){this.run("UPDATE versions SET state='rejected' WHERE id=?",d.latest);}else err(400,'Invalid review action.');
      this.audit(id,String(action),u,d.latest,text(v.get('note'),2000));});return redirect('/documents/'+id);
    }
    if(p==='/pages/link'){
     this.txn(()=>{const a=this.page(u,id,true),d=this.doc(u,String(v.get('document')),true);if(a.state==='archived'||d.archived||a.space!==d.space)err(403,'Links must stay within the same space.');if(a.latest!==expected)err(409,'Article changed.');this.run('INSERT OR IGNORE INTO document_links VALUES(?,?)',a.id,d.id);this.audit(id,'document_linked',u,a.latest,d.id);});return redirect('/pages/'+id);
    }
    if(!['/pages/save','/pages/submit','/pages/review','/pages/archive'].includes(p))err(404,'Unknown action.');
    this.txn(()=>{const a=this.page(u,id,true);if(a.latest!==expected||a.state==='archived')err(409,'Article changed. Reload.');
     if(p==='/pages/save'){if(!['draft','published'].includes(a.state))err(409,'Resolve the review before editing.');
      const b=text(v.get('body')),t=title(v.get('title')),owner=text(v.get('owner'),160),date=String(v.get('review_date')??'');if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))err(400,'Invalid review date.');
      const rid=uuid();this.run('INSERT INTO revisions VALUES(?,?,?,?,?)',rid,id,b,u.email,at());
      // The title is kept immutable after creation to avoid leaking unpublished metadata.
      if(t!==a.title)err(400,'Article titles are immutable in this release.');
      this.run("UPDATE pages SET latest=?,state='draft',submitted_by=NULL,owner=?,review_date=?,updated_at=? WHERE id=?",rid,owner,date,at(),id);this.audit(id,'saved',u,rid);
     }else if(p==='/pages/submit'){if(a.state!=='draft'||!a.view.body.trim())err(409,'A non-empty draft is required.');this.run("UPDATE pages SET state='review',submitted_by=?,updated_at=? WHERE id=?",u.email,at(),id);this.audit(id,'submitted',u,a.latest);
     }else if(p==='/pages/review'){
      if(!review(u,a.space)||a.view.author===u.email||a.submitted_by===u.email)err(403,'Independent reviewer required.');if(a.state!=='review')err(409,'Not awaiting review.');
      const action=v.get('action'),note=text(v.get('note'),2000).trim();
      if(action==='publish')this.run("UPDATE pages SET published=latest,state='published',submitted_by=NULL,updated_at=? WHERE id=?",at(),id);
      else if(action==='reject'&&note)this.run("UPDATE pages SET state='draft',submitted_by=NULL,updated_at=? WHERE id=?",at(),id);
      else err(400,'A rejection reason is required.');
      this.audit(id,String(action),u,a.latest,note);
     }else{if(u.role!=='admin'||a.state==='review')err(403,'Administrator required; resolve pending review first.');this.run("UPDATE pages SET state='archived',updated_at=? WHERE id=?",at(),id);this.audit(id,'archived',u,a.latest);}
    });return redirect('/pages/'+id);
   }
   if(request.method!=='GET')err(405,'Method not allowed.');
   if(p==='/style.css')return response(css,200,{'Content-Type':'text/css; charset=utf-8'});
   if(p==='/'){
    return html('Knowledge home','<h1>Knowledge home</h1>'+empty('Private business knowledge workspace. Select a space to create or view knowledge.')+'<div class="grid">'+spaces.filter(s=>access(u,s.id)).map(s=>panel('<h2>'+link('/spaces/'+s.id,s.title)+'</h2>'+empty(s.categories.length+' categories · '+this.pageList(u,{space:s.id}).length+' articles'))).join('')+'</div>');
   }
   if(p.startsWith('/spaces/')){const s=spaces.find(x=>x.id===p.slice(8));if(!s||!access(u,s.id))err(404,'Space unavailable.');return html(s.title,'<h1>'+e(s.title)+'</h1><div class="grid">'+s.categories.map(c=>panel('<h2>'+link('/categories/'+c.id,c.title)+'</h2>'+empty(this.pageList(u,{category:c.id}).length+' articles · '+this.docList(u,'',c.id).length+' documents'))).join('')+'</div>');}
   if(p.startsWith('/categories/')){const c=this.category(u,p.slice(12));return html(c.title,'<div class="crumb">'+link('/spaces/'+c.space,spaceName(c.space))+'</div><h1>'+e(c.title)+'</h1>'+this.newArticle(u,'article',c.id)+this.articles(this.pageList(u,{category:c.id}))+'<h2>Documents</h2>'+this.newDocument(u,c.id)+this.documents(this.docList(u,'',c.id)));}
   if(p==='/documents')return html('Document library','<h1>Document library</h1>'+this.newDocument(u)+this.documents(this.docList(u)));
   if(p==='/search'){const q=String(url.searchParams.get('q')??'').trim().slice(0,200);return html('Search','<h1>Search</h1>'+empty(q?'Results for '+q:'Enter a search term.')+(q?'<h2>Knowledge articles and records</h2>'+this.articles(this.pageList(u,{query:q,allKinds:true}))+'<h2>Documents</h2>'+this.documents(this.docList(u,q)):''));}
   if(p==='/records/decision'||p==='/records/inbox'){const k=p.split('/').pop();return html(kinds[k],'<h1>'+e(kinds[k])+'</h1>'+this.newArticle(u,k)+this.articles(this.pageList(u,{kind:k})));}
   if(p==='/reviews'){return html('Review queue','<h1>Review queue</h1><h2>Articles and records</h2>'+this.articles(this.pageList(u,{allKinds:true}).filter(a=>a.state==='review'&&review(u,a.space)))+'<h2>Documents</h2>'+this.documents(this.docList(u).filter(d=>d.state==='review'&&review(u,d.space))));}
   if(p==='/review-dates'){const items=this.pageList(u,{allKinds:true}).filter(a=>a.review_date&&edit(u,a.space)).sort((a,b)=>a.review_date.localeCompare(b.review_date));return html('Review register','<h1>Review register</h1>'+(items.length?items.map(a=>panel(link(pathFor(a),a.title)+' · '+e(a.review_date))).join(''):empty('No scheduled reviews.')));}
   if(p==='/admin'){if(u.role!=='admin')err(403,'Administrator required.');return html('Administration','<h1>Administration</h1>'+panel('<h2>Users and knowledge-space grants</h2>'+empty('A grant alone does not allow sign-in: the user must also be allowed by the wiki-specific Cloudflare Access policy.')+form('/admin/grants',input('email','Email','type="email" required')+select('role','Role',['reader','editor','reviewer','admin'].map(x=>[x,x]))+'<fieldset><legend>Knowledge spaces (administrators have all)</legend>'+spaces.map(s=>'<label><input type="checkbox" name="spaces" value="'+e(s.id)+'"> '+e(s.title)+'</label>').join('')+'</fieldset>'+button('Save grant')))+this.rows('SELECT * FROM grants ORDER BY email').map(g=>panel(e(g.email)+' · '+e(g.role)+' · '+(g.active?'active':'revoked')+(g.active?form('/admin/revoke',hidden('email',g.email)+button('Revoke')):''))).join(''));}
   const pm=/^\/pages\/([a-f0-9-]{36})$/.exec(p);
   if(pm){const a=this.page(u,pm[1]),ed=edit(u,a.space),common=hidden('id',a.id)+hidden('expected',a.latest);let b='<div class="crumb">'+link('/categories/'+a.category,categoryName(a.category))+'</div><h1>'+e(a.title)+'</h1>'+statusTag(a.state)+'<section class="article">'+(a.view.body.trim()?markdown(a.view.body):empty('This article is empty.'))+'</section>';
    if(ed&&['draft','published'].includes(a.state))b+=panel('<h2>Edit article</h2>'+form('/pages/save',common+hidden('title',a.title)+textarea('body','Markdown source',a.view.body)+input('owner','Knowledge owner','maxlength="160" value="'+e(a.owner)+'"')+input('review_date','Next review date','type="date" value="'+e(a.review_date)+'"')+button('Save revision'))+(a.state==='draft'&&a.view.body.trim()?form('/pages/submit',common+button('Submit for review')):''));
    if(a.state==='review'&&review(u,a.space)&&a.view.author!==u.email&&a.submitted_by!==u.email)b+=panel('<h2>Independent review</h2>'+form('/pages/review',common+hidden('action','publish')+button('Approve and publish'))+form('/pages/review',common+hidden('action','reject')+input('note','Rejection reason','required maxlength="2000"')+button('Return to draft')));
    const linked=this.rows('SELECT document_id FROM document_links WHERE page_id=?',a.id).map(x=>{try{return this.doc(u,x.document_id);}catch{return null;}}).filter(d=>d&&!d.archived);
    b+=panel('<h2>Linked documents</h2>'+(linked.length?linked.map(d=>'<p>'+link(docPath(d),d.title)+'</p>').join(''):empty('No linked documents.'))+(ed&&a.state!=='archived'?form('/pages/link',common+select('document','Document',this.docList(u).filter(d=>d.space===a.space).map(d=>[d.id,d.title]))+button('Link document')):''));
    if(ed)b+=panel('<h2>Version history</h2>'+this.rows('SELECT * FROM revisions WHERE page_id=? ORDER BY created_at DESC',a.id).map(r=>'<details><summary>'+e(r.created_at)+' · '+e(r.author)+(r.id===a.published?' · Published':'')+'</summary><pre>'+e(r.body)+'</pre></details>').join('')+'<h3>Audit history</h3>'+this.rows('SELECT * FROM audit WHERE target=? ORDER BY created_at DESC',a.id).map(r=>empty(r.created_at+' · '+r.event+' · '+r.actor+' '+r.note)).join(''));
    if(u.role==='admin'&&!['review','archived'].includes(a.state))b+=form('/pages/archive',common+button('Archive article'));
    return html(a.title,b);
   }
   const dm=/^\/documents\/([a-f0-9-]{36})(?:\/download\/([a-f0-9-]{36}))?$/.exec(p);
   if(dm){const d=this.doc(u,dm[1]),ed=edit(u,d.space),common=hidden('id',d.id)+hidden('expected',d.latest);
    if(dm[2]){const v=this.one('SELECT * FROM versions WHERE id=? AND document_id=?',dm[2],d.id);if(!v||d.archived||v.state!=='published'||(!ed&&v.id!==d.published))err(404,'Download unavailable.');const object=await this.env.DOCUMENTS.get(v.object_key);if(!object)err(404,'Stored object unavailable.');return response(object.body,200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(v.filename),'Content-Length':String(v.size)});}
    let b='<div class="crumb">'+link('/categories/'+d.category,categoryName(d.category))+'</div><h1>'+e(d.title)+'</h1>'+panel('<h2>'+e(d.view.filename)+'</h2>'+empty(formatBytes(d.view.size)+' · '+d.view.media_type)+statusTag(d.archived?'archived':d.view.state)+(d.view.state==='published'&&!d.archived?'<p>'+link(docPath(d)+'/download/'+d.view.id,'Download original')+'</p>':'')+(d.view.extracted?'<h3>Text preview</h3><pre>'+e(d.view.extracted)+'</pre>':empty('No safe extracted text available. Binary content remains quarantined pending scanning.')));
    if(ed&&!d.archived)b+=panel('<h2>Upload new version</h2>'+form('/documents/version',common+input('file','File','type="file" required')+button('Upload version'),true));
    if(ed&&review(u,d.space)&&d.view.author!==u.email&&d.view.state==='review')b+=panel('<h2>Independent document review</h2>'+form('/documents/review',common+hidden('action','publish')+button('Approve text document'))+form('/documents/review',common+hidden('action','reject')+input('note','Reason','maxlength="2000"')+button('Reject')));
    if(ed)b+=panel('<h2>Version history</h2>'+this.rows('SELECT * FROM versions WHERE document_id=? ORDER BY created_at DESC',d.id).map(v=>'<p>'+e(v.filename)+' · '+e(v.created_at)+' · '+e(v.state)+(v.state==='published'&&!d.archived?' · '+link(docPath(d)+'/download/'+v.id,'Download'):'')+'</p>').join('')+'<h3>Audit history</h3>'+this.rows('SELECT * FROM audit WHERE target=? ORDER BY created_at DESC',d.id).map(a=>empty(a.created_at+' · '+a.event+' · '+a.actor+' '+a.note)).join(''));
    if(u.role==='admin'&&!d.archived)b+=form('/documents/archive',common+button('Archive document'));
    return html(d.title,b);
   }
   err(404,'Page not found.');
  }catch(error){return html('Request unavailable',panel('<h1>Request unavailable</h1><p>'+e(error.status?error.message:'An internal error occurred.')+'</p>'+link('/','Return to knowledge home')),error.status??500);}
 }
}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url);if(url.origin!==ORIGIN)return response('Not found.',404);
 const {email,reason}=await resolveAccess(request,env,ctx);
 if(!email){
  // Never log tokens, cookies, email addresses or identity payloads.
  console.warn('wiki_access_rejected',reason);
  return response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ProInspect Wiki — Sign-in required</title><main><h1>ProInspect Wiki</h1><h2>Sign-in could not be verified</h2><p>Restart your Cloudflare Access session and sign in again.</p><p><a href="/cdn-cgi/access/logout">Restart secure sign-in</a></p></main></html>',401,{'Content-Type':'text/html; charset=utf-8'});
 }
 if(request.method==='POST'&&request.headers.get('origin')!==ORIGIN)return response('Invalid request origin.',403);
 if(!['GET','POST'].includes(request.method))return response('Method not allowed.',405);
 const h=new Headers(request.headers);h.delete('x-wiki-verified-email');h.delete('cf-access-jwt-assertion');h.delete('cookie');h.set('x-wiki-verified-email',email);
 return env.WIKI.get(env.WIKI.idFromName('proinspect-wiki-v1')).fetch(new Request(request,{headers:h}));
}};
