export const fmt = n => n == null ? '—' : new Intl.NumberFormat('he-IL',{style:'currency',currency:'ILS',maximumFractionDigits:2,minimumFractionDigits:0}).format(n/100);
export const num = n => new Intl.NumberFormat('he-IL').format(n);
export const dateFmt = s => s ? s.split('-').reverse().join('/') : '—';
export const monthFmt = s => s ? s.split('-').reverse().join('/') : '—';
export const monthShift = (s,n) => {const [y,m]=s.split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7)};
export const kindNames={expense:'הוצאה',income:'הכנסה מזוהה',credit:'זיכוי / תקבול לבדיקה',refund:'החזר הוצאה',transfer:'העברה פנימית',cash:'משיכת מזומן',saving:'חיסכון',};
export const expense = t => t.kind==='expense' ? -t.amount : t.kind==='refund' ? -t.amount : 0;
export const income = t => t.kind==='income' ? t.amount : 0;
export const credit = t => t.kind==='credit' ? t.amount : 0;
export const sum = (rows,fn) => rows.reduce((s,t)=>s+fn(t),0);
export const group = (rows,key,fn=expense) => {const m=new Map();for(const t of rows){const k=key(t);m.set(k,(m.get(k)||0)+fn(t));}return [...m.entries()].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value)};
export const normalize = s => s.replace(/[\u200e\u200f]/g,'').replace(/\b\d{1,2}[./]\d{2,4}\b/g,'').replace(/\b\d{1,2}\.\d{1,2}\b/g,'').replace(/\s+/g,' ').trim();
// Business classification is derived from preserved source rows. This also
// upgrades reports already stored in IndexedDB, without changing their IDs.
const savingText=s=>String(s??'').normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/חסכון/g,'חיסכון').replace(/\s+/g,' ').trim();
export const isPersonalSavingsAccount=account=>/^(?:חיסכון פרטי|חיסכון אישי)$/.test(savingText(account));
const isPersonalSavingsLabel=s=>/^(?:חיסכון|חיסכון אישי|חיסכון פרטי)$/.test(savingText(s));
function personalSavingsRole(t){
 if(t.layer!=='ledger')return null;
 const text=savingText(t.description), privateAccount=isPersonalSavingsAccount(t.account);
 const child=/חיסכון (?:לכל ילד|לילדים|ילדים)/.test(text)||/חיסכון (?:לכל ילד|לילדים|ילדים)/.test(savingText(t.merchant));
 const explicit=/חיסכון ה?(?:אישי|פרטי)(?:$|[^א-ת])|(?:הפקד[הת]|משיכ[הת]|העברה)\s+(?:ל|מ|מה)?חיסכון(?:$|[^א-ת])/.test(text)||(['transfer','saving','cash'].includes(t.kind)&&/(?:לחיסכון|מחיסכון|מהחיסכון)(?:$|[^א-ת])/.test(text));
 if(!privateAccount&&(child||!(explicit||isPersonalSavingsLabel(text)||isPersonalSavingsLabel(t.category)||isPersonalSavingsLabel(t.merchant))))return null;
 // Interest increases the customer's savings and is investment income, not a deposit.
 return t.amount>=0&&/ריבית/.test(text)&&!/(?:העברה|הפקדה|משיכה)/.test(text)?'interest':'movement';
}
const markPersonalSavings=(t,role)=>({...t,savingsRole:role,kind:role==='interest'?'income':t.kind==='transfer'?'transfer':'saving',category:'חיסכון אישי',merchant:'חיסכון אישי'});
export function personalSavingsSummary(rows){
 const byPair=new Map(),interestRows=[],movementRows=[];
 for(const t of rows){
  if(t.savingsRole==='interest'){interestRows.push(t);continue;}
  if(t.savingsRole!=='movement')continue;
  if(!t.transferPairId){movementRows.push(t);continue;}
  const old=byPair.get(t.transferPairId);
  // Prefer the savings-account side; when only the budget account is selected,
  // the mirrored amount still represents the same deposit or withdrawal.
  if(!old||isPersonalSavingsAccount(t.account)&&!isPersonalSavingsAccount(old.account))byPair.set(t.transferPairId,t);
 }
 movementRows.push(...byPair.values());
 const direction=t=>isPersonalSavingsAccount(t.account)?t.amount:-t.amount;
 const depositRows=movementRows.filter(t=>direction(t)>0),withdrawalRows=movementRows.filter(t=>direction(t)<0);
 const deposits=sum(depositRows,direction),withdrawals=-sum(withdrawalRows,direction),interest=sum(interestRows,t=>t.amount);
 return {deposits,withdrawals,interest,net:deposits-withdrawals,depositRows,withdrawalRows,interestRows};
}
// Compare business content, not just identifiers or file provenance. A conflict
// has no automatic winner: every version of the affected group is excluded.
const txFields=['id','layer','account','period','date','ref','description','amount','kind','category','merchant','quantity','unitPrice','unit','buyer','line','receipt'];
const balanceFields=['account','period','opening','debitActual','creditActual','debit','credit','interest','closing'];
const receiptFields=['id','ref','date','buyer','merchant','expected','actual','items','incomplete'];
const sig=(row,fields)=>JSON.stringify(fields.map(k=>row[k]??null));
const ledgerKey=(account,period)=>'L:'+JSON.stringify([account,period]);
const receiptKey=id=>'R:'+JSON.stringify(id);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const contentKey=g=>JSON.stringify([g.rows.map(t=>sig(t,txFields)).sort(),g.balances.map(b=>sig(b,balanceFields)).sort(),g.receipts.map(r=>sig(r,receiptFields)).sort()]);
const validReceipt=g=>{
 const r=g.receipts[0];
 return g.receipts.length===1&&!!r&&g.rows.length>0&&!r.incomplete&&Number.isSafeInteger(r.expected)&&Number.isSafeInteger(r.actual)&&r.expected===r.actual&&r.items===g.rows.length&&r.actual===-sum(g.rows,t=>t.amount)&&g.rows.every(t=>Number.isSafeInteger(t.amount)&&t.receipt===r.id&&t.ref===r.ref&&t.date===r.date&&t.merchant===r.merchant);
};
const validLedgerBalance=b=>[b.opening,b.closing,b.debit,b.credit,b.debitActual,b.creditActual,b.interest??0].every(Number.isSafeInteger)&&b.debit===b.debitActual&&b.credit===b.creditActual&&b.closing===b.opening+b.creditActual-b.debitActual+(b.interest||0);
export function consolidate(reports){
 const tx=[],conflicts=[],quarantined=[],summaries=[],groups=new Map(),idOwners=new Map(),collisionKeys=new Set(),blockedLedgerMonths=new Set();let duplicates=0;
 const reportStats=Object.create(null);
 const blockLedger=g=>{if(g.key.startsWith('L:'))for(const t of [...g.rows,...g.balances])blockedLedgerMonths.add(t.period);};
 for(const r of reports){
  const stat=reportStats[r.id]??(reportStats[r.id]={accepted:0,duplicates:0,conflicts:0,quarantined:0});
  const local=new Map();
  const group=k=>{if(!local.has(k))local.set(k,{key:k,rows:[],balances:[],receipts:[],source:r.filename,sourceId:r.id,stat});return local.get(k)};
  for(const t of r.transactions){const k=t.layer==='ledger'?ledgerKey(t.account,t.period):receiptKey(t.receipt);group(k).rows.push(t);if(!idOwners.has(t.id))idOwners.set(t.id,new Set());idOwners.get(t.id).add(k)}
  for(const b of r.balances)group(ledgerKey(b.account,b.period)).balances.push(b);
  for(const receipt of r.receipts)group(receiptKey(receipt.id)).receipts.push(receipt);
  for(const g of local.values()){
   g.signature=contentKey(g);if(!groups.has(g.key))groups.set(g.key,[]);groups.get(g.key).push(g);
  }
 }
 for(const keys of idOwners.values())if(keys.size>1)for(const k of keys)collisionKeys.add(k);
 for(const [key,versions] of [...groups].sort(([a],[b])=>cmp(a,b))){
  versions.sort((a,b)=>cmp(a.sourceId,b.sourceId)||cmp(a.source,b.source)||cmp(a.signature,b.signature));
  const first=versions[0];
  const variantConflict=versions.some(g=>g.signature!==first.signature||new Set(g.rows.map(t=>t.id)).size!==g.rows.length||g.balances.length>1||g.receipts.length>1)||collisionKeys.has(key);
  if(variantConflict){
   const count=sum(versions,g=>g.rows.length),sources=[...new Set(versions.map(g=>g.source))];
   conflicts.push({key,source:sources[0],previous:sources.slice(1).join(' · '),sources,count,message:'תוכן סותר או מזהה כפול; כל הגרסאות של הקבוצה מבודדות עד להכרעה.'});
   for(const g of versions){blockLedger(g);g.stat.conflicts+=g.rows.length;g.stat.quarantined+=g.rows.length;quarantined.push({key,source:g.source,sourceId:g.sourceId,count:g.rows.length,reason:'conflict',ids:g.rows.map(t=>t.id)});}
   continue;
  }
  // Receipt evidence is mandatory. No summary, incorrect total or incomplete
  // item rows may become a verified expense merely because they were extracted.
  if(key.startsWith('R:')&&!validReceipt(first)){
   for(const g of versions){g.stat.quarantined+=g.rows.length;quarantined.push({key,source:g.source,sourceId:g.sourceId,count:g.rows.length,reason:'unverified-receipt',ids:g.rows.map(t=>t.id)});}
   continue;
  }
  if(first.rows.some(t=>!Number.isSafeInteger(t.amount))){
   for(const g of versions){blockLedger(g);g.stat.quarantined+=g.rows.length;quarantined.push({key,source:g.source,sourceId:g.sourceId,count:g.rows.length,reason:'invalid-amount',ids:g.rows.map(t=>t.id)});}
   continue;
  }
  tx.push(...[...first.rows].sort((a,b)=>cmp(a.id,b.id)));summaries.push(...first.balances);first.stat.accepted+=first.rows.length;
  for(const g of versions.slice(1)){duplicates+=g.rows.length;g.stat.duplicates+=g.rows.length;}
 }
 // Preserve raw rows for source audit; normalize only the effective ledger.
 const classified=tx.map(t=>{const role=personalSavingsRole(t);return role?markPersonalSavings(t,role):t;});
 // Match each internal transfer at most once, using the same strict document,
 // account, date, month and amount identity as v4. A newly recognized saving
 // can pair with its mirrored saving/transfer only across a savings account.
 const candidates=classified.filter(t=>t.layer==='ledger'&&(t.kind==='transfer'||t.savingsRole==='movement'));
 const paired=new Map();
 for(const t of candidates){
  if(paired.has(t.id)||!t.ref||t.amount===0)continue;
  const match=candidates.find(u=>!paired.has(u.id)&&u.id!==t.id&&t.ref===u.ref&&t.period===u.period&&t.date===u.date&&t.account!==u.account&&t.amount===-u.amount&&((t.kind==='transfer'&&u.kind==='transfer')||(isPersonalSavingsAccount(t.account)!==isPersonalSavingsAccount(u.account)&&(t.savingsRole==='movement'||u.savingsRole==='movement'))));
  if(match){const personal=t.savingsRole==='movement'||match.savingsRole==='movement';const id=JSON.stringify([t.id,match.id].sort());paired.set(t.id,{id,personal});paired.set(match.id,{id,personal});}
 }
 const transactions=classified.map(t=>{const pair=paired.get(t.id);const row=pair?.personal?{...markPersonalSavings(t,'movement'),kind:'transfer'}:t;return {...row,transferConfirmed:!!pair,...(pair?{transferPairId:pair.id}:{})};});
 const ledger=transactions.filter(t=>t.layer==='ledger'), detail=transactions.filter(t=>t.layer==='detail');
 const ledgerMonths=new Set(summaries.filter(b=>b.account==='תקציב אישי'&&!blockedLedgerMonths.has(b.period)&&validLedgerBalance(b)).map(b=>b.period));
 const links=[];for(const p of [...new Set(detail.map(t=>t.period))].sort()){for(const m of [...new Set(detail.filter(t=>t.period===p).map(t=>t.merchant))]){const d=detail.filter(t=>t.period===p&&t.merchant===m);const l=ledger.filter(t=>t.period===p&&t.merchant===m&&t.account==='תקציב אישי');const a=sum(d,expense),b=sum(l,expense);links.push({period:p,merchant:m,detail:a,ledger:l.length?b:null,difference:l.length?a-b:null,status:!ledgerMonths.has(p)?'אין דוח תקציב':!l.length?'אין חיוב תואם':a===b?'תואם':'פער — לא אוחד',ids:d.map(t=>t.id),ledgerIds:l.map(t=>t.id)})}}
 return {transactions,ledger,detail,summaries,duplicates,conflicts,quarantined,reportStats,links,ledgerMonths,blockedLedgerMonths};
}
export function selectRows(data,filter){let rows=filter.mode==='ledger'?data.ledger:data.detail;return rows.filter(t=>(!filter.year||t.period.startsWith(filter.year))&&(!filter.month||t.period===filter.month)&&(!filter.category||t.category===filter.category)&&(!filter.merchant||t.merchant===filter.merchant)&&(!filter.buyer||t.buyer===filter.buyer)&&(!filter.account||t.account===filter.account)&&(!filter.from||t.date>=filter.from)&&(!filter.to||t.date<=filter.to))}
export function monthSeries(rows,periods){return periods.map(p=>{const rr=rows.filter(t=>t.period===p);return {name:p,expense:sum(rr,expense),income:sum(rr,income),credit:sum(rr,credit),count:rr.length}})}
export function getPeriods(data,filter,rows){let pp=filter.mode==='ledger'?[...new Set([...data.ledgerMonths,...data.ledger.map(t=>t.period)])]:[...new Set(data.detail.map(t=>t.period))];return pp.filter(p=>(!filter.year||p.startsWith(filter.year))&&(!filter.month||p===filter.month)&&(!filter.from||p>=filter.from.slice(0,7))&&(!filter.to||p<=filter.to.slice(0,7))).sort()}
// Calendar comparisons use the same active non-date filters for both sides.
// A selected year/month limits the current side, not the comparison history.
// Retail report coverage is observed, not proof that a whole month was supplied.
function comparePeriods(data,filter,periods,offset){
 if(filter.from||filter.to)return [];
 const broad={...filter,year:'',month:'',from:'',to:''};
 const rows=selectRows(data,broad),byPeriod=new Map();
 for(const t of rows){if(!byPeriod.has(t.period))byPeriod.set(t.period,[]);byPeriod.get(t.period).push(t);}
 const ledger=filter.mode==='ledger',coverage=new Map();
 if(!ledger)for(const t of data.detail){if(filter.merchant&&t.merchant!==filter.merchant)continue;if(!coverage.has(t.period))coverage.set(t.period,new Set());coverage.get(t.period).add(t.merchant);}
 const accountMonths=ledger&&filter.account&&filter.account!=='תקציב אישי'?new Set(data.summaries.filter(b=>b.account===filter.account&&!data.blockedLedgerMonths?.has(b.period)&&validLedgerBalance(b)).map(b=>b.period)):data.ledgerMonths;
 const available=p=>ledger?accountMonths.has(p):coverage.has(p);
 const result=[];
 for(const name of periods){
  const previous=monthShift(name,offset);
  if(!available(name)||!available(previous))continue;
  const currentRows=byPeriod.get(name)||[],previousRows=byPeriod.get(previous)||[];
  const current=sum(currentRows,expense),prior=sum(previousRows,expense);
  const differentCoverage=!ledger&&JSON.stringify([...coverage.get(name)].sort())!==JSON.stringify([...coverage.get(previous)].sort());
  result.push({name,previous,current,prior,difference:current-prior,change:prior>0&&!(offset===-12&&differentCoverage)?(current-prior)/prior:null,differentCoverage,rows:[...currentRows,...previousRows].filter(t=>t.kind==='expense'||t.kind==='refund')});
 }
 return result;
}
export function consecutiveMonthComparisons(data,filter,periods){
 return comparePeriods(data,filter,periods,-1);
}
export function yearOverYearComparisons(data,filter,periods){
 return comparePeriods(data,filter,periods,-12);
}
// The card owns its reporting periods; all other active filters apply to both.
// Coverage comes from the accepted source layer, not the selected category/buyer.
export function expenseComparisonContext(data,filter){
 const broad={...filter,year:'',month:'',from:'',to:''},ledger=filter.mode==='ledger',coverage=new Map();
 if(ledger){
  const accountMonths=filter.account&&filter.account!=='תקציב אישי'
   ?new Set(data.summaries.filter(b=>b.account===filter.account&&!data.blockedLedgerMonths?.has(b.period)&&validLedgerBalance(b)).map(b=>b.period))
   :data.ledgerMonths;
  for(const p of accountMonths)coverage.set(p,new Set());
 }else{
  for(const t of data.detail){
   if(filter.merchant&&t.merchant!==filter.merchant)continue;
   if(filter.account&&t.account!==filter.account)continue;
   if(!coverage.has(t.period))coverage.set(t.period,new Set());
   coverage.get(t.period).add(t.merchant);
  }
 }
 const months=[...coverage.keys()].sort(),rows=selectRows(data,broad).filter(t=>t.kind==='expense'||t.kind==='refund');
 return {months,rows,coverage,ledger};
}
const monthNumber=p=>Number(p.slice(0,4))*12+Number(p.slice(5,7))-1;
export function compareExpenseRanges(context,baseRange,currentRange){
 const {months,rows,coverage,ledger}=context;
 const inspect=range=>{
  if(!range||!months.includes(range.start)||!months.includes(range.end)||range.start>range.end)return null;
  const selected=months.filter(p=>p>=range.start&&p<=range.end),count=monthNumber(range.end)-monthNumber(range.start)+1;
  const selectedSet=new Set(selected),matched=rows.filter(t=>selectedSet.has(t.period));
  const sources=[...new Set(selected.flatMap(p=>[...coverage.get(p)]))].sort();
  const varyingCoverage=!ledger&&selected.some(p=>coverage.get(p).size!==sources.length);
  return {...range,count,observedMonths:selected.length,missingMonths:count-selected.length,rows:matched,total:sum(matched,expense),sources,varyingCoverage};
 };
 const base=inspect(baseRange),current=inspect(currentRange);
 if(!base||!current)return null;
 const missing=base.missingMonths+current.missingMonths;
 const differentCoverage=!ledger&&JSON.stringify(base.sources)!==JSON.stringify(current.sources);
 const difference=current.total-base.total;
 const comparable=!missing&&!differentCoverage;
 return {base,current,difference,change:comparable&&base.total>0?difference/base.total:null,missing,differentCoverage,comparable,unequalDuration:base.count!==current.count,varyingCoverage:base.varyingCoverage||current.varyingCoverage};
}
export function recurring(rows){const map=new Map();for(const t of rows.filter(t=>t.layer==='ledger'&&t.kind==='expense'&&t.merchant!=='אשראי'&&!['כלבו','מרכולית','חדר אוכל','פאב'].includes(t.merchant))){const k=normalize(t.description);if(!map.has(k))map.set(k,[]);map.get(k).push(t)}
 const result=[];for(const [name,ts] of map){const monthly=group(ts,t=>t.period,expense);if(monthly.length<3)continue;const total=sum(ts,expense),avg=Math.round(total/monthly.length);const periods=monthly.map(x=>x.name).sort();const consecutive=periods.filter((p,i)=>i>0&&monthShift(periods[i-1],1)===p).length;if(consecutive<2)continue;const fixed=monthly.every(x=>Math.abs(x.value-avg)<=Math.max(100,avg*.05));result.push({name,avg,total,months:monthly.length,fixed,ids:ts.map(t=>t.id)})}return result.sort((a,b)=>b.avg-a.avg)}
export function analytics(data,filter){const rows=selectRows(data,filter);const periods=getPeriods(data,filter,rows), monthly=monthSeries(rows,periods);const out=sum(rows,expense),inc=sum(rows,income),cr=sum(rows,credit),rec=recurring(rows);const fixedIds=new Set(rec.filter(r=>r.fixed).flatMap(r=>r.ids));const fixed=sum(rows.filter(t=>fixedIds.has(t.id)),expense);const categories=group(rows.filter(t=>['expense','refund'].includes(t.kind)),t=>t.category).filter(x=>x.value!==0);const merchants=group(rows.filter(t=>['expense','refund'].includes(t.kind)),t=>t.merchant).filter(x=>x.value!==0);const latest=monthly[monthly.length-1],prev=monthly[monthly.length-2];const comparable=latest&&prev&&monthShift(prev.name,1)===latest.name&&filter.mode==='ledger'&&!filter.from&&!filter.to&&data.ledgerMonths.has(latest.name)&&data.ledgerMonths.has(prev.name);const change=comparable&&prev.expense>0?(latest.expense-prev.expense)/prev.expense:null;
 const blockedPeriods=filter.mode==='ledger'?[...(data.blockedLedgerMonths??[])].filter(p=>(!filter.year||p.startsWith(filter.year))&&(!filter.month||p===filter.month)&&(!filter.from||p>=filter.from.slice(0,7))&&(!filter.to||p<=filter.to.slice(0,7))).sort():[];
 const covered=filter.mode==='ledger'&&!filter.from&&!filter.to&&blockedPeriods.length===0&&periods.length>0&&periods.every((p,i)=>data.ledgerMonths.has(p)&&(!i||monthShift(periods[i-1],1)===p));const current=new Date().toLocaleDateString('sv-SE').slice(0,7);const currentMonth=monthly.find(m=>m.name===current);const days=covered?periods.reduce((n,p)=>{const [y,m]=p.split('-').map(Number);return n+new Date(y,m,0).getDate()},0):0;
 const expRows=rows.filter(t=>t.kind==='expense');const count=filter.mode==='detail'?new Set(rows.map(t=>t.receipt)).size:rows.length;
 const positive=merchants.filter(x=>x.value>0);let running=0;const pareto=positive.map(x=>({...x,cumulative:(running+=x.value)/sum(positive,x=>x.value)}));
 const forecast=covered&&periods.length>=6&&periods.every((p,i)=>!i||p===monthShift(periods[i-1],1))?Math.round(sum(monthly.slice(-3),x=>x.expense)/3):null;
 const unknown=rows.filter(t=>['cash','saving','transfer','credit'].includes(t.kind));const insights=[];
 if(merchants[0]&&out>0){const positive=merchants.filter(x=>x.value>0),top=positive.slice(0,3),share=sum(top,x=>x.value)/sum(positive,x=>x.value);insights.push({title:'ריכוז הוצאות',text:`${Math.round(share*100)}% מסכומי ההוצאה החיוביים לפי מוקד מרוכזים ב${top.length===1?'מוקד אחד':`־${top.length} מוקדים`}.`,detail:top.map(x=>x.name).join(' · '),ids:rows.filter(t=>top.some(x=>x.name===t.merchant)&&expense(t)!==0).map(t=>t.id),tone:'blue'})}
 if(change!==null)insights.push({title:'שינוי חודשי',text:`בחודש ${monthFmt(latest.name)} ההוצאות ${change>=0?'עלו':'ירדו'} ב־${Math.abs(change*100).toFixed(1)}% לעומת החודש הקודם.`,detail:`${fmt(latest.expense)} לעומת ${fmt(prev.expense)}`,ids:rows.filter(t=>t.period===latest.name||t.period===prev.name).map(t=>t.id),tone:change>0?'amber':'green'});
 if(comparable){const nowRows=rows.filter(t=>t.period===latest.name),prevRows=rows.filter(t=>t.period===prev.name);for(const cat of group(nowRows,t=>t.category).filter(x=>x.value>0).slice(0,4)){const before=sum(prevRows.filter(t=>t.category===cat.name),expense);if(before>0&&Math.abs(cat.value-before)>=10000&&Math.abs((cat.value-before)/before)>=.15){const pct=(cat.value-before)/before;insights.push({title:'שינוי בקטגוריה',text:`ההוצאות בקטגוריה ${cat.name} ${pct>=0?'עלו':'ירדו'} ב־${Math.abs(pct*100).toFixed(1)}% בחודש ${monthFmt(latest.name)}.`,detail:`${fmt(cat.value)} לעומת ${fmt(before)} בחודש הקודם`,ids:rows.filter(t=>t.category===cat.name&&[latest.name,prev.name].includes(t.period)).map(t=>t.id),tone:pct>0?'amber':'green'});break;}}}
 if(rec.length)insights.push({title:'תשלומים חוזרים אפשריים',text:`זוהו ${rec.length} דפוסי תשלום חוזרים, מתוכם ${rec.filter(r=>r.fixed).length} בסכום יציב.`,detail:'זיהוי לפי תיאור, חודשים עוקבים וסכום. אינו הוכחה להתחייבות.',ids:rec.flatMap(r=>r.ids),tone:'green'});
 const card=rows.filter(t=>t.merchant==='אשראי'&&t.kind==='expense');if(card.length&&out>0)insights.push({title:'אשראי ללא פירוט',text:`${fmt(sum(card,expense))} מופיעים כחיובי אשראי מרוכזים.`,detail:'ללא דוחות כרטיסים לא ניתן לדעת באילו בתי עסק בוצעו הקניות.',ids:card.map(t=>t.id),tone:'amber'});
 if(unknown.length)insights.push({title:'תנועות מחוץ להוצאות הצריכה',text:`${num(unknown.length)} תנועות של חיסכון, מזומן, זיכויים או העברות מופרדות מההוצאות.`,detail:'אפשר לבדוק את התנועות ולבחון את משמעותן.',ids:unknown.map(t=>t.id),tone:'blue'});
 if(expRows.length){const t=[...expRows].sort((a,b)=>a.amount-b.amount)[0];insights.push({title:'הוצאה בולטת',text:`הרשומה הגדולה בתקופה: ${fmt(-t.amount)}.`,detail:t.description,ids:[t.id],tone:'amber'})}
 return {rows,periods,monthly,monthComparisons:consecutiveMonthComparisons(data,filter,periods),yearComparisons:yearOverYearComparisons(data,filter,periods),personalSavings:personalSavingsSummary(rows),out,inc,cr,rec,fixed,fixedIds,categories,merchants,latest,prev,change,covered,blockedPeriods,currentMonth,days,count,pareto,forecast,insights,unknown,expRows};}
