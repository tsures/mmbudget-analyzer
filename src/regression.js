// Regression harness, deliberately separate from the production engine.
import { consolidate, analytics, expense, income, credit, sum } from './engine.js';
import { validateReport } from './validate.ts';

const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
};
export const equal = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const by = (xs, key) => [...xs].sort((a,b) => String(key(a)).localeCompare(String(key(b))) || JSON.stringify(canonical(a)).localeCompare(JSON.stringify(canonical(b))));
const grouped = xs => by(xs, x=>x.name);
const moneyByKind = rows => Object.fromEntries([...new Set(rows.map(t=>t.kind))].sort().map(k=>[k,sum(rows.filter(t=>t.kind===k),t=>t.amount)]));
export function snapshot(reports, filter={}) {return snapshotData(consolidate(reports),filter);}
function snapshotData(d, filter={}) {
  const mode=filter.mode||'ledger', a=analytics(d,{...filter,mode});
  return {
    transactionCount:d.transactions.length, ledgerCount:d.ledger.length, detailCount:d.detail.length,
    balanceCount:d.summaries.length, conflicts:d.conflicts.length, duplicates:d.duplicates,
    coveredMonths:[...d.ledgerMonths].sort(), selectedCount:a.rows.length, displayCount:a.count,
    expense:a.out, income:a.inc, credit:a.cr, signedNet:sum(a.rows,t=>t.amount),
    byKind:moneyByKind(a.rows), fixed:a.fixed, forecast:a.forecast, change:a.change,
    covered:a.covered, days:a.days, monthly:a.monthly,
    categories:grouped(a.categories), merchants:grouped(a.merchants),
    recurring:by(a.rec.map(({ids,...r})=>({...r,count:ids.length})),r=>r.name),
    transfers:d.ledger.filter(t=>t.kind==='transfer').length,
    confirmedTransfers:d.ledger.filter(t=>t.transferConfirmed).length,
    links:by(d.links.map(({ids,ledgerIds,...r})=>({...r,detailCount:ids.length,ledgerCount:ledgerIds.length})),r=>`${r.period}|${r.merchant}`),
    balances:by(d.summaries.map(({account,period,opening,debitActual,creditActual,debit,credit,interest,closing})=>({account,period,opening,debitActual,creditActual,debit,credit,interest,closing})),r=>`${r.account}|${r.period}`)
  };
}
export function compareSnapshots(expected, actual) {
  return Object.keys(expected).map(key=>({key,ok:equal(expected[key],actual[key]),expected:expected[key],actual:actual[key]}));
}
// Pair only on the unchanged raw financial identity. Preserve multiplicity.
const rawFields=['page','date','period','ref','amount','account','quantity','unitPrice','line','layer'];
const identity=t=>JSON.stringify(rawFields.map(k=>t[k]??null));
function pairReports(reference,actual){
 const pairs=[];let complete=true;
 for(const e of reference){const a=actual.find(r=>r.id===e.id);if(!a){complete=false;continue;}
  if(new Set(e.transactions.map(t=>t.id)).size!==e.transactions.length||new Set(a.transactions.map(t=>t.id)).size!==a.transactions.length)complete=false;
  const bins=new Map();for(const t of a.transactions){const k=identity(t);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(t);}
  for(const t of e.transactions){const u=bins.get(identity(t))?.shift();if(!u){complete=false;continue;}pairs.push({reportId:e.id,report:e.filename,t,u});}
  if([...bins.values()].some(b=>b.length))complete=false;
 }
 return {pairs,complete};
}
// These are candidate corrections, not a blanket approval of changed classifications.
const cashCandidate=(t,u)=>t.kind==='expense'&&t.merchant==='לא מסווג'&&t.category==='לא מסווג'&&u.kind==='cash'&&u.merchant==='משיכת מזומן'&&u.category==='משיכות מזומן'&&t.amount<0&&/משיכה|כספומט|משך\s/.test(u.description);
function classificationAudit(pairs) {
 const changes=[];
 for(const {report,t,u} of pairs){
  if(t.kind!==u.kind||t.merchant!==u.merchant||(t.layer==='ledger'&&t.category!==u.category)){
   changes.push({report,period:t.period,amount:t.amount,from:{kind:t.kind,merchant:t.merchant,category:t.category},to:{kind:u.kind,merchant:u.merchant,category:u.category},description:u.description,candidateCashCorrection:cashCandidate(t,u),expenseDelta:expense(u)-expense(t),incomeDelta:income(u)-income(t),creditDelta:credit(u)-credit(t)});
  }
 }
 return {count:changes.length,changes,expenseDelta:sum(changes,t=>t.expenseDelta),incomeDelta:sum(changes,t=>t.incomeDelta),creditDelta:sum(changes,t=>t.creditDelta),approvalRequired:changes.length>0};
}
// A label-order change is a candidate explanation, never proof of semantic
// equivalence. Require a one-to-one mapping, exact character multiplicities
// and, for recurring charges, the same raw transaction membership and metrics.
const chars=s=>[...String(s).normalize('NFKC').replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'')].sort().join('');
const labelCandidate=(x,y)=>x!==y&&chars(x)===chars(y);
function attributeDifferences(reference,actualData,pairing,scopes,strictChecks){
 const result={totalDifferences:strictChecks.filter(c=>!c.ok).length,classificationExplained:0,categoryLabelExplained:0,recurringLabelExplained:0,explained:0,unexplained:0,adjustedPassed:0,adjustedTotal:strictChecks.length,adjustedFailures:[],categoryMappings:[],recurringMappings:[],approvalRequired:true};
 if(!pairing.complete){result.unexplained=result.totalDifferences;result.adjustedPassed=strictChecks.filter(c=>c.ok).length;result.adjustedFailures=strictChecks.filter(c=>!c.ok);return result;}
 const {pairs}=pairing;
 const byReport=new Map(),forward=new Map(),backward=new Map(),idMap=new Map(),ambiguousIds=new Set();
 const addLabel=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v);};
 for(const {reportId,t,u} of pairs){
  if(!byReport.has(reportId))byReport.set(reportId,new Map());
  byReport.get(reportId).set(t.id,u);
  if(idMap.has(t.id)&&idMap.get(t.id)!==u.id)ambiguousIds.add(t.id);else idMap.set(t.id,u.id);
  if(t.layer==='detail'){addLabel(forward,t.category,u.category);addLabel(backward,u.category,t.category);}
 }
 const labelMap=new Map();
 for(const [from,targets] of forward){const to=[...targets][0];if(targets.size===1&&backward.get(to)?.size===1&&labelCandidate(from,to)){
   labelMap.set(from,to);result.categoryMappings.push({from,to,count:pairs.filter(({t,u})=>t.layer==='detail'&&t.category===from&&u.category===to).length});
 }}
 const adjusted=(labels)=>reference.map(r=>({...r,transactions:r.transactions.map(t=>{const u=byReport.get(r.id)?.get(t.id);if(!u)return t;
  if(cashCandidate(t,u))return {...t,kind:u.kind,merchant:u.merchant,category:u.category};
  if(labels&&t.layer==='detail'&&labelMap.get(t.category)===u.category)return {...t,category:u.category};
  return t;
 })}));
 const classData=consolidate(adjusted(false)),labelData=consolidate(adjusted(true));
 const recurringEquivalent=(scope)=>{
  const ex=analytics(labelData,scope).rec,ac=analytics(actualData,scope).rec;
  if(ex.length!==ac.length)return false;
  const memberKey=ids=>JSON.stringify([...ids].sort());const bins=new Map();
  for(const item of ac){const key=memberKey(item.ids);if(bins.has(key))return false;bins.set(key,item);}
  const names=[];
  for(const x of ex){if(x.ids.some(id=>ambiguousIds.has(id)||!idMap.has(id)))return false;const y=bins.get(memberKey(x.ids.map(id=>idMap.get(id))));if(!y)return false;
   bins.delete(memberKey(y.ids));const {ids:xi,name:xn,...xm}=x,{ids:yi,name:yn,...ym}=y;
   if(!equal(xm,ym)||xn!==yn&&!labelCandidate(xn,yn))return false;
   if(xn!==yn)names.push({from:xn,to:yn,count:xi.length});
  }
  for(const m of names)if(!result.recurringMappings.some(x=>x.from===m.from&&x.to===m.to))result.recurringMappings.push(m);
  return bins.size===0;
 };
 for(const scope of scopes){
  const c=snapshotData(classData,scope),l=snapshotData(labelData,scope),a=snapshotData(actualData,scope);
  const checks=strictChecks.filter(x=>equal(x.scope,scope));
  for(const check of checks){const k=check.key;let reason=null;
   const classOk=equal(c[k],a[k]),labelOk=equal(l[k],a[k]);
   const recurringOk=k==='recurring'&&!labelOk&&recurringEquivalent(scope);
   if(!check.ok){if(classOk){reason='classification';result.classificationExplained++;}else if(labelOk){reason='category-label';result.categoryLabelExplained++;}else if(recurringOk){reason='recurring-label';result.recurringLabelExplained++;}}
   if(labelOk||recurringOk)result.adjustedPassed++;else result.adjustedFailures.push({scope,key:k,expected:l[k],actual:a[k],wasStrictFailure:!check.ok});
   if(reason)check.candidateExplanation=reason;
  }
 }
 result.explained=result.classificationExplained+result.categoryLabelExplained+result.recurringLabelExplained;
 result.unexplained=result.totalDifferences-result.explained;result.approvalRequired=result.totalDifferences>0;
 return result;
}
export function referenceList(value){
  if(!Array.isArray(value)||!value.length||value.some(r=>!r||typeof r.id!=='string'||!['ledger','retail','meal'].includes(r.type)||!['transactions','receipts','balances','checks','issues','range'].every(k=>Array.isArray(r[k]))))throw Error('נדרש מערך דוחות תקין מתוך initial-reports.json.');
  if(new Set(value.map(r=>r.id)).size!==value.length)throw Error('מזהי דוחות כפולים בקובץ הייחוס.');
  for(const r of value){if(r.transactions.some(t=>typeof t.id!=='string'||typeof t.description!=='string'||typeof t.period!=='string'||typeof t.date!=='string'||!Number.isSafeInteger(t.amount)))throw Error('רשומות לא תקינות בקובץ הייחוס.');}
  return value;
}
export function auditReports(reference, reports, errors=[]){
  const ref=reference||[], matched=[], missing=[], extras=[];
  const actualById=new Map(reports.map(r=>[r.id,r]));
  for(const r of ref){const a=actualById.get(r.id);if(a)matched.push({expected:r,actual:a,comparison:validateReport(r,a)});else missing.push(r.filename)}
  for(const a of reports)if(!ref.some(r=>r.id===a.id))extras.push({filename:a.filename,label:a.label,transactions:a.transactions.length,range:a.range,printedChecks:{passed:a.checks.filter(c=>c.ok).length,total:a.checks.length},issues:a.issues.length});
  const referenceComplete=!!ref.length&&missing.length===0;
  const e=matched.map(x=>x.expected),a=matched.map(x=>x.actual);
  let analytic=null;
  if(matched.length){
    const scopes=[{mode:'ledger'},{mode:'detail'}];
    const periods=[...new Set(e.flatMap(r=>r.transactions.map(t=>t.period)))].sort();
    for(const year of new Set(periods.map(p=>p.slice(0,4))))for(const mode of ['ledger','detail'])scopes.push({mode,year});
    for(const month of periods)for(const mode of ['ledger','detail'])scopes.push({mode,month});
    const expectedData=consolidate(e),actualData=consolidate(a);
    const checks=scopes.flatMap(scope=>compareSnapshots(snapshotData(expectedData,scope),snapshotData(actualData,scope)).map(c=>({scope,...c})));
    const pairing=pairReports(e,a);const classification=classificationAudit(pairing.pairs);
    const attribution=attributeDifferences(e,actualData,pairing,scopes,checks);
    const deltaChecks=scopes.flatMap(scope=>{
      if(scope.mode!=='ledger')return [];
      const relevant=classification.changes.filter(t=>(!scope.year||t.period.startsWith(scope.year))&&(!scope.month||t.period===scope.month));
      const x=snapshotData(expectedData,scope),y=snapshotData(actualData,scope);
      return ['expense','income','credit'].map(key=>{const expected=sum(relevant,t=>t[key+'Delta']),actual=y[key]-x[key];return {scope,key,expected,actual,ok:expected===actual}});
    });
    analytic={scope:referenceComplete?'all-reference-reports':'matched-subset-only',ok:checks.every(c=>c.ok),total:checks.length,passed:checks.filter(c=>c.ok).length,checks:checks.filter(c=>!c.ok),classification,attribution,classificationDeltaChecks:{total:deltaChecks.length,passed:deltaChecks.filter(c=>c.ok).length,failures:deltaChecks.filter(c=>!c.ok)}};
  }
  const data=consolidate(reports);const reverse=consolidate([...reports].reverse());
  const orderKey=d=>by(d.transactions.map(t=>({id:t.id,amount:t.amount,kind:t.kind,merchant:t.merchant,category:t.category,transferConfirmed:t.transferConfirmed,unitPrice:t.unitPrice})),x=>x.id);
  const reimport=consolidate([...reports,...reports]);
  const integrityKey=d=>({rows:orderKey(d),balances:by(d.summaries,b=>`${b.account}|${b.period}`),conflicts:d.conflicts,quarantined:d.quarantined,months:[...d.ledgerMonths].sort(),blockedMonths:[...d.blockedLedgerMonths].sort()});
  const printed=reports.flatMap(r=>r.checks.map(c=>({...c,filename:r.filename})));
  const sourceIssues=reports.flatMap(r=>r.issues.map(i=>({...i,filename:r.filename})));
  const dataChecks=[
    {key:'reimport-idempotent',ok:equal(orderKey(data),orderKey(reimport)),expected:data.transactions.length,actual:reimport.transactions.length},
    {key:'reverse-order-invariant',ok:equal(integrityKey(data),integrityKey(reverse)),expected:data.transactions.length,actual:reverse.transactions.length},
    {key:'no-unresolved-overlaps',ok:data.conflicts.length===0,expected:0,actual:data.conflicts.length},
    {key:'no-quarantined-groups',ok:data.quarantined.length===0,expected:0,actual:new Set(data.quarantined.map(q=>q.key)).size},
    {key:'all-input-rows-accounted-for',ok:data.transactions.length+data.duplicates+sum(data.quarantined,q=>q.count)===sum(reports,r=>r.transactions.length),expected:sum(reports,r=>r.transactions.length),actual:data.transactions.length+data.duplicates+sum(data.quarantined,q=>q.count)},
    {key:'all-source-checks-pass',ok:printed.every(c=>c.ok)&&printed.length>0,expected:printed.length,actual:printed.filter(c=>c.ok).length},
    {key:'no-source-issues',ok:sourceIssues.length===0,expected:0,actual:sourceIssues.length},
    {key:'all-selected-inputs-accepted',ok:errors.length===0,expected:0,actual:errors.length},
    {key:'reference-complete',ok:referenceComplete,expected:ref.length,actual:matched.length}
  ];
  const rawParity=referenceComplete&&matched.every(x=>x.comparison.rawTransactionParity&&x.comparison.metadataMatch&&x.comparison.uniqueIds&&x.comparison.receiptIntegrity&&x.comparison.comparisons.filter(c=>c.section!=='transactions').every(c=>c.ok));
  return {referenceLoaded:!!ref.length,referenceComplete,rawParity,strictFinancialParity:rawParity&&matched.every(x=>x.comparison.financialParity)&&analytic?.ok===true,textReview:matched.some(x=>!x.comparison.textExact),missing,extras,matched:matched.map(x=>x.comparison),analytics:analytic,dataChecks,counts:{reports:reports.length,transactions:reports.reduce((n,r)=>n+r.transactions.length,0),consolidated:data.transactions.length,duplicates:data.duplicates,quarantinedRows:sum(data.quarantined,q=>q.count),quarantinedGroups:new Set(data.quarantined.map(q=>q.key)).size,receipts:reports.reduce((n,r)=>n+r.receipts.length,0),balances:data.summaries.length},printedChecks:{total:printed.length,passed:printed.filter(c=>c.ok).length,failures:printed.filter(c=>!c.ok)},errors,sourceIssues,conflicts:data.conflicts,quarantined:data.quarantined};
}
