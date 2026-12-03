// A backup is local financial data, not an authenticated or encrypted document.
// Validate shape before making any database changes. Keep original report evidence.
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const string = x => typeof x === 'string';
const integer = x => Number.isSafeInteger(x);
const nullable = x => x == null || integer(x);
const date = x => {if (!string(x) || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false; const d = new Date(x+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===x;};
const period = x => string(x) && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
const strings = (x,fields) => fields.every(k => string(x[k]));
const page = (x,r) => integer(x.page) && x.page >= 1 && x.page <= r.pages;
const kinds = new Set(['expense','income','credit','refund','transfer','cash','saving']);
const unique = (rows,key) => new Set(rows.map(key)).size === rows.length;
function requireValid(ok, message) {if (!ok) throw new Error('גיבוי לא תקין: '+message);}
export function makeBackup(snapshot) {return {format:'personal-finance-intelligence',version:1,engineVersion:4,createdAt:new Date().toISOString(),...snapshot};}
export function validateBackup(value) {
  requireValid(isObject(value)&&value.format==='personal-finance-intelligence'&&value.version===1&&value.engineVersion===4,'גרסה או פורמט אינם נתמכים.');
  const {reports,budgets}=value;
  requireValid(Array.isArray(reports)&&isObject(budgets)&&reports.every(isObject),'מבנה נתונים חסר.');
  requireValid(unique(reports,r=>r.id),'מזהי דוחות כפולים.');
  for (const r of reports) {
    requireValid(/^[a-f0-9]{64}$/.test(r.id)&&strings(r,['id','filename','label'])&&['ledger','retail','meal'].includes(r.type)&&integer(r.pages)&&r.pages>0&&r.pages<=500,'פרטי דוח.');
    requireValid(r.unitExtractionVersion===undefined||(r.type==='retail'&&r.unitExtractionVersion===2),'גרסת חילוץ יחידות.');
    requireValid(['transactions','balances','receipts','checks','issues'].every(k=>Array.isArray(r[k])&&r[k].every(isObject))&&Array.isArray(r.range)&&r.range.length===2&&r.range.every(x=>x===''||date(x)),'מבנה דוח.');
    requireValid(r.transactions.every(t=>strings(t,['id','date','period','ref','description','kind','category','merchant','account','unit','buyer','line','receipt','sourceId','source','layer'])&&t.id.length>0&&t.sourceId===r.id&&date(t.date)&&period(t.period)&&integer(t.amount)&&kinds.has(t.kind)&&['ledger','detail'].includes(t.layer)&&t.layer===(r.type==='ledger'?'ledger':'detail')&&page(t,r)&&(t.quantity===null||Number.isFinite(t.quantity))&&nullable(t.unitPrice)),'תנועות.');
    // Duplicated/conflicting row IDs remain available to v4 quarantine; do not silently drop them.
    requireValid(r.balances.every(b=>strings(b,['account','period','source'])&&period(b.period)&&page(b,r)&&['opening','debitActual','creditActual'].every(k=>integer(b[k]))&&['debit','credit','interest','closing'].every(k=>nullable(b[k]))),'יתרות.');
    requireValid(r.receipts.every(x=>strings(x,['id','ref','date','buyer','merchant','source'])&&date(x.date)&&page(x,r)&&nullable(x.expected)&&integer(x.actual)&&integer(x.items)&&x.items>=0&&(x.incomplete===undefined||typeof x.incomplete==='boolean')),'קבלות.');
    requireValid(r.checks.every(c=>page(c,r)&&string(c.label)&&nullable(c.expected)&&integer(c.actual)&&typeof c.ok==='boolean'),'בדיקות מקור.');
    requireValid(r.issues.every(i=>page(i,r)&&strings(i,['message','raw'])),'הערות מקור.');
  }
  requireValid(Object.entries(budgets).every(([k,v])=>/^(ledger|detail):.+/.test(k)&&integer(v)&&v>=0&&v<=1000000000),'יעדי תקציב.');
  return {reports,budgets};
}
export async function readBackup(file) {
  if (file.size > 100*1024*1024) throw new Error('קובץ גיבוי גדול מ־100 מגה־בייט.');
  return validateBackup(JSON.parse(await file.text()));
}
