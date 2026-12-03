import type {Report,Transaction} from './parser.ts';
const rawFields=['page','date','period','ref','amount','account','quantity','unitPrice','line','layer'] as const;
const txFields=[...rawFields,'kind','merchant'] as const;
const balanceFields=['account','period','opening','debitActual','creditActual','debit','credit','interest','closing'] as const;
const receiptFields=['merchant','date','ref','expected','actual','items'] as const;
const checkFields=['page','label','expected','actual','ok'] as const;
const textFields=['description','category','buyer','unit'] as const;
type Diff={section:string;field:string;index:number;expected:unknown;actual:unknown};
const val=(obj:object,key:string)=>((obj as Record<string,unknown>)[key]??null);
const sig=(x:object,keys:readonly string[])=>JSON.stringify(keys.map(k=>val(x,k)));
function bagDiff(expected:object[],actual:object[],keys:readonly string[]){const m=new Map<string,number>();for(const x of expected){const k=sig(x,keys);m.set(k,(m.get(k)||0)+1)}for(const x of actual){const k=sig(x,keys);m.set(k,(m.get(k)||0)-1)}let missing=0,extra=0;for(const n of m.values()){if(n>0)missing+=n;else extra-=n}return {missing,extra};}
export function validateReport(expected:Report,actual:Report){
 const differences:Diff[]=[],textDifferences:Diff[]=[];const groups:[string,object[],object[],readonly string[]][]=[['transactions',expected.transactions,actual.transactions,txFields],['balances',expected.balances,actual.balances,balanceFields],['receipts',expected.receipts,actual.receipts,receiptFields],['checks',expected.checks,actual.checks,checkFields],['issues',expected.issues,actual.issues,['page','message']]];
 const comparisons=groups.map(([section,e,a,fields])=>{const bag=bagDiff(e,a,fields);for(let i=0;i<Math.min(e.length,a.length);i++){for(const field of fields)if(val(e[i],field)!==val(a[i],field)&&differences.length<200)differences.push({section,field,index:i+1,expected:val(e[i],field),actual:val(a[i],field)})}return {section,expected:e.length,actual:a.length,...bag,ok:bag.missing===0&&bag.extra===0}});
 // Pair on the financial identity, including repeated legitimate lines. No fuzzy money comparisons.
 const buckets=new Map<string,Transaction[]>();for(const t of actual.transactions){const k=sig(t,rawFields);let b=buckets.get(k);if(!b)buckets.set(k,b=[]);b.push(t)}
 const textCounts:Record<string,number>={description:0,category:0,buyer:0,unit:0};let ledgerCategoryDifferences=0;let classificationDifferences=0;const classificationExamples:Diff[]=[];
 for(let i=0;i<expected.transactions.length;i++){const e=expected.transactions[i],a=buckets.get(sig(e,rawFields))?.shift();if(!a)continue;if(e.kind!==a.kind||e.merchant!==a.merchant){classificationDifferences++;if(classificationExamples.length<100)classificationExamples.push({section:'classification',field:'kind / merchant',index:i+1,expected:`${e.kind} / ${e.merchant}`,actual:`${a.kind} / ${a.merchant}`})}for(const field of textFields){if(e[field]===a[field])continue;textCounts[field]++;if(field==='category'&&e.layer==='ledger')ledgerCategoryDifferences++;if(textDifferences.length<200)textDifferences.push({section:'transactions',field,index:i+1,expected:e[field],actual:a[field]})}}
 const metadataMatch=expected.id===actual.id&&expected.pages===actual.pages&&expected.type===actual.type&&expected.label===actual.label&&JSON.stringify(expected.range)===JSON.stringify(actual.range);
 const uniqueIds=new Set(actual.transactions.map(t=>t.id)).size===actual.transactions.length;
 const net=(r:Report)=>r.transactions.reduce((n,t)=>n+t.amount,0);
 const checksFailed=actual.checks.filter(c=>!c.ok).length;
 const rawBag=bagDiff(expected.transactions,actual.transactions,rawFields);const rawTransactionParity=rawBag.missing===0&&rawBag.extra===0;
 const receiptIds=new Set(actual.receipts.map(r=>r.id));const receiptIntegrity=actual.type==='ledger'||actual.transactions.every(t=>receiptIds.has(t.receipt))&&actual.receipts.every(r=>{const rows=actual.transactions.filter(t=>t.receipt===r.id);return rows.length===r.items&&-rows.reduce((n,t)=>n+t.amount,0)===r.actual});
 const parity=receiptIntegrity&&metadataMatch&&uniqueIds&&comparisons.every(c=>c.ok)&&ledgerCategoryDifferences===0&&net(expected)===net(actual);
 return {filename:actual.filename,label:actual.label,metadataMatch,uniqueIds,receiptIntegrity,rawTransactionParity,rawTransactionDifferences:rawBag,classificationDifferences,classificationExamples,financialParity:parity,textExact:Object.values(textCounts).every(n=>n===0),textCounts,ledgerCategoryDifferences,netExpected:net(expected),netActual:net(actual),checksFailed,comparisons,differences,textDifferences};
}
