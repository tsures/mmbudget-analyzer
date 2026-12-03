import {consolidate} from './engine.js';
// Version 2 records every explicit retail unit, rather than only "יח".
// A legacy empty unit is not proof that the source PDF omitted it.
export const UNIT_EXTRACTION_VERSION=2;
export const needsUnitUpgrade=r=>r.type==='retail'&&r.unitExtractionVersion!==UNIT_EXTRACTION_VERSION;
export const legacyUnitMerchants=reports=>[...new Set(reports.filter(needsUnitUpgrade).map(r=>r.label))];
const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const withoutUnits=r=>{const {unitExtractionVersion,...report}=r;return {...report,transactions:r.transactions.map(({unit,...t})=>t)};};
// This is deliberately a metadata-only migration. Same SHA-256, same rows,
// same accounting evidence, same provenance. Nothing else can be replaced.
export function prepareUnitUpgrade(reports,replacements){
 const byId=new Map(reports.map(r=>[r.id,r])),updates=new Map();let changedRows=0;
 for(const fresh of replacements){
  const old=byId.get(fresh.id);
  if(!old||old.type!=='retail'||fresh.type!=='retail'||fresh.unitExtractionVersion!==UNIT_EXTRACTION_VERSION)throw Error('נדרש קובץ המקור המדויק של דוח קניות קיים.');
  if(updates.has(fresh.id))throw Error('אותו דוח נבחר יותר מפעם אחת.');
  if(!equal(withoutUnits(old),withoutUnits(fresh)))throw Error(`הפענוח החדש שונה גם בנתונים שאינם יחידות מידה: ${old.filename}. הדוח המקורי נשמר.`);
  if(!needsUnitUpgrade(old)){if(!equal(old,fresh))throw Error('דוח שכבר עודכן אינו זהה לפענוח החדש.');continue;}
  for(let i=0;i<old.transactions.length;i++){
   const previous=old.transactions[i],next=fresh.transactions[i];
   if(typeof next.unit!=='string'||(previous.unit&&previous.unit!==next.unit))throw Error(`יחידת מידה קיימת השתנתה: ${old.filename}. נדרשת בדיקה ידנית.`);
   if(previous.unit!==next.unit)changedRows++;
  }
  updates.set(fresh.id,fresh);
 }
 if(!updates.size)return {updates:[],changedRows:0};
 // Old and new reports can overlap. Do not create new conflicts or lose
 // previously verified rows merely because only one copy was upgraded.
 const before=consolidate(reports),after=consolidate(reports.map(r=>updates.get(r.id)??r));
 const previousConflicts=new Set(before.conflicts.map(c=>c.key)),accepted=new Set(after.transactions.map(t=>t.id));
 if(after.conflicts.some(c=>!previousConflicts.has(c.key))||before.transactions.some(t=>!accepted.has(t.id)))throw Error('עדכון חלקי יוצר חפיפה סותרת. יש לבחור יחד את קובצי המקור של כל דוחות הקניות החופפים. שום דוח לא הוחלף.');
 return {updates:[...updates.values()],changedRows};
}
export function createUnitReprocessor({readPdf,parsePages,store}){
 return async function reprocessFiles(files,progress=()=>{}){
  const selected=Array.from(files||[]);if(!selected.length)return {updated:0,changedRows:0};
  const {reports}=await store.snapshot(),byId=new Map(reports.map(r=>[r.id,r])),fresh=[],seen=new Set();
  for(const file of selected){
   const {id,pages}=await readPdf(file,progress),old=byId.get(id);
   if(!old||old.type!=='retail')throw Error(`${file.name}: נדרש PDF מקורי של דוח קניות שכבר נקלט; לא נמצאה התאמה לפי SHA-256.`);
   if(seen.has(id))continue;seen.add(id);
   if(!needsUnitUpgrade(old))continue;
   fresh.push(await parsePages(pages,old.filename,id));
  }
  // All reads and validation occur before one atomic reports-only write.
  if(!fresh.length)return {updated:0,changedRows:0};
  return store.upgradeReportUnits(fresh);
 };
}
// New report with a different SHA may cover receipts already present in a
// legacy import. Prevent an artificial, unit-only quarantine on that import;
// genuine financial conflicts are still handled by consolidate unchanged.
export function guardUnitOverlap(reports,report){
 if(report.type!=='retail'||report.unitExtractionVersion!==UNIT_EXTRACTION_VERSION)return;
 const old=reports.filter(r=>needsUnitUpgrade(r)&&r.label===report.label);
 if(!old.length)return;
 const newIds=new Set(report.receipts.map(r=>r.id)),overlap=new Set(old.flatMap(r=>r.receipts.filter(x=>newIds.has(x.id)).map(x=>'R:'+JSON.stringify(x.id))));
 if(!overlap.size)return;
 const before=new Set(consolidate(reports).conflicts.map(x=>x.key)),all=[...reports,report],added=consolidate(all).conflicts.filter(c=>overlap.has(c.key)&&!before.has(c.key));
 if(!added.length)return;
 const noUnits=all.map(r=>({...r,transactions:r.transactions.map(t=>({...t,unit:''}))}));
 const genuine=new Set(consolidate(noUnits).conflicts.map(c=>c.key));
 if(added.some(c=>!genuine.has(c.key)))throw Error('הדוח החדש חופף לדוח קניות ישן שחסרות בו יחידות מידה. יש לבצע תחילה פענוח מחדש של הדוחות הקיימים, ולאחר מכן לייבא את הדוח החדש. לא נקלטו נתונים חלקיים.');
}
