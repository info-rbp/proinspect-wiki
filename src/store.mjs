import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
export const spaces = JSON.parse(readFileSync(new URL('../config/spaces.json', import.meta.url), 'utf8'));
export const allCategories = spaces.flatMap(s => s.categories.map(c => ({...c, space:s.id})));
export const canRead = (u, space) => !!u && (u.role === 'admin' || u.spaces.includes(space));
export const canEdit = (u, space) => canRead(u, space) && ['admin','editor','reviewer'].includes(u.role);
export const canReview = (u, space) => canRead(u, space) && ['admin','reviewer'].includes(u.role);
export class WikiError extends Error { constructor(status,message) {super(message);this.status=status;} }
const fail=(status,message)=>{throw new WikiError(status,message)};
const timestamp=()=>new Date().toISOString();
const titleText=v=>{const s=String(v??'').trim();if(!s||s.length>160)fail(400,'Title must contain 1–160 characters.');return s;};
const bodyText=v=>{const s=String(v??'');if(s.length>150000)fail(400,'Article exceeds the 150,000 character limit.');return s;};
export function openStore(path=':memory:'){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS pages(
 id TEXT PRIMARY KEY, category TEXT NOT NULL, space TEXT NOT NULL, title TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','review','published','archived')),
 latest TEXT, published TEXT, submitted_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS revisions(
 id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), body TEXT NOT NULL,
 author TEXT NOT NULL, created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS revision_page ON revisions(page_id,created_at);
 CREATE INDEX IF NOT EXISTS page_space ON pages(space,category,state);
 CREATE TABLE IF NOT EXISTS audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT, page_id TEXT NOT NULL REFERENCES pages(id),
 event TEXT NOT NULL, actor TEXT NOT NULL, revision TEXT, note TEXT NOT NULL, created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(
 token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS revisions_no_update BEFORE UPDATE ON revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END;
 CREATE TRIGGER IF NOT EXISTS revisions_no_delete BEFORE DELETE ON revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END;
 CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
 CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;`);
 const one=(sql,...args)=>db.prepare(sql).get(...args);
 const many=(sql,...args)=>db.prepare(sql).all(...args);
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const txn=fn=>{db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}};
 const audit=(p,event,u,rev,note='')=>run('INSERT INTO audit(page_id,event,actor,revision,note,created_at) VALUES(?,?,?,?,?,?)',p,event,u.email,rev,note,timestamp());
 const get=(id)=>one('SELECT * FROM pages WHERE id=?',id);
 const revision=(id)=>id?one('SELECT * FROM revisions WHERE id=?',id):null;
 const permitted=(u,p)=>{if(!p||!canRead(u,p.space))fail(404,'Article not found.');return p;};
 const draft=(u,id)=>{const p=permitted(u,get(id));if(!canEdit(u,p.space))fail(403,'Editing not permitted.');return p;};
 const check=(p,expected)=>{if(p.latest!==expected)fail(409,'The article changed. Reload before saving.');};
 function view(u,p){
   if(!canRead(u,p.space))return null;
   if(p.state==='archived'&& !canEdit(u,p.space))return null;
   const edit=canEdit(u,p.space);
   const rev=revision(edit?p.latest:p.published);
   if(!rev)return null;
   return {id:p.id,title:p.title,space:p.space,category:p.category,state:edit?p.state:'published',revision:rev.id,body:rev.body,author:edit?rev.author:undefined,published:edit?p.published:undefined,submitted_by:edit?p.submitted_by:undefined,updated_at:rev.created_at};
 }
 return {db,
  list(u,{space,category,query}={}){
   const q=String(query??'').trim().toLowerCase().slice(0,200);
   return many('SELECT * FROM pages ORDER BY updated_at DESC,id').filter(p=>(!space||space===p.space)&&(!category||category===p.category)).map(p=>view(u,p)).filter(p=>p&&(!q||(p.title+' '+p.body).toLowerCase().includes(q)));
  },
  get(u,id){const p=permitted(u,get(id));const v=view(u,p);if(!v)fail(404,'Article not found.');return v;},
  create(u,category,title){
   const c=allCategories.find(x=>x.id===category);
   if(!c||!canEdit(u,c.space))fail(403,'Category unavailable.');
   title=titleText(title);
   return txn(()=>{const id=randomUUID(),rev=randomUUID(),at=timestamp();
    run('INSERT INTO pages(id,category,space,title,state,latest,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',id,c.id,c.space,title,'draft',rev,at,at);
    run('INSERT INTO revisions VALUES(?,?,?,?,?)',rev,id,'',u.email,at);audit(id,'created',u,rev);return id;});
  },
  save(u,id,expected,body){
   body=bodyText(body);
   return txn(()=>{const p=draft(u,id);check(p,expected);if(!['draft','published'].includes(p.state))fail(409,'Article is not editable in this state.');
    if(revision(p.latest).body===body)return p.latest;
    const rev=randomUUID(),at=timestamp();
    run('INSERT INTO revisions VALUES(?,?,?,?,?)',rev,id,body,u.email,at);
    run("UPDATE pages SET latest=?,state='draft',submitted_by=NULL,updated_at=? WHERE id=?",rev,at,id);
    audit(id,'saved',u,rev);return rev;});
  },
  submit(u,id,expected){
   return txn(()=>{const p=draft(u,id);check(p,expected);if(p.state!=='draft'||!revision(p.latest).body.trim())fail(409,'A non-empty draft is required.');
    run("UPDATE pages SET state='review',submitted_by=?,updated_at=? WHERE id=?",u.email,timestamp(),id);audit(id,'submitted',u,p.latest);});
  },
  decide(u,id,expected,decision,note=''){
   note=String(note).trim().slice(0,2000);
   return txn(()=>{const p=permitted(u,get(id));if(!canReview(u,p.space))fail(403,'Review not permitted.');check(p,expected);
    if(p.state!=='review')fail(409,'Article is not awaiting review.');
    if(p.submitted_by===u.email||revision(p.latest).author===u.email)fail(403,'A different reviewer is required.');
    if(decision==='publish'){run("UPDATE pages SET published=latest,state='published',submitted_by=NULL,updated_at=? WHERE id=?",timestamp(),id);}
    else if(decision==='reject'){if(!note)fail(400,'A rejection reason is required.');run("UPDATE pages SET state='draft',submitted_by=NULL,updated_at=? WHERE id=?",timestamp(),id);}
    else fail(400,'Invalid decision.');
    audit(id,decision,u,p.latest,note);});
  },
  archive(u,id,expected){
   return txn(()=>{const p=permitted(u,get(id));if(u.role!=='admin')fail(403,'Administrator required.');check(p,expected);
    if(p.state==='review'||p.state==='archived')fail(409,'Resolve review before archiving.');
    run("UPDATE pages SET state='archived',updated_at=? WHERE id=?",timestamp(),id);audit(id,'archived',u,p.latest);});
  },
  history(u,id){const p=draft(u,id);return {revisions:many('SELECT * FROM revisions WHERE page_id=? ORDER BY created_at DESC,rowid DESC',p.id),events:many('SELECT * FROM audit WHERE page_id=? ORDER BY id DESC',p.id)};},
  createSession(hash,email,csrf,expires){run('DELETE FROM sessions WHERE expires<=?',Date.now());run('INSERT INTO sessions VALUES(?,?,?,?)',hash,email,csrf,expires);},
  session(hash){return one('SELECT * FROM sessions WHERE token_hash=? AND expires>?',hash,Date.now());},
  destroySession(hash){run('DELETE FROM sessions WHERE token_hash=?',hash);}
 };
}
