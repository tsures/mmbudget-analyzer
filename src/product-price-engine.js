// Price analysis is a read-only projection of verified detail rows from consolidate().
// All amounts are integer agorot; unit prices may be fractional agorot.
export const productText = value => String(value ?? '').normalize('NFC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
// Normalize only explicit spelling variants, never convert package codes.
export const productUnit=value=>{const u=productText(value);return /^(?:ק["״']?ג|kg)$/i.test(u)?'קג':u;};
export const unitLabel=value=>{const u=productUnit(value);return u==='קג'?'ק״ג':u==='יח'?'יחידה':u==='בק'?'בקבוק':u||'יחידה לא ידועה';};
export const unitComparisonLabel=status=>({verified:'יחידות תואמות',assumed:'השוואה בהנחת יחידה','unknown-unit':'יחידה לא ידועה','conflicting-unit':'יחידות סותרות','missing-price':'חסר מחיר בתקופה'})[status]||'חסר מחיר בתקופה';
const cmp = (a,b) => a<b?-1:a>b?1:0;
export const productIdentity = t => JSON.stringify([productText(t.description),productText(t.category),productUnit(t.unit)]);
export const productKey = t => JSON.stringify([productText(t.merchant),productIdentity(t)]);
export const isProductRow = t => t.layer==='detail' && (t.kind==='expense'||t.kind==='refund') && Number.isSafeInteger(t.amount) && !!productText(t.description) && /^\d{4}-\d{2}-\d{2}$/.test(t.date);
// Use actual paid amount, never a list price or a refund, to infer an observed price.
export function paidUnitPrice(t) {
  if(t.kind!=='expense'||!Number.isSafeInteger(t.amount)||t.amount>=0||!Number.isFinite(t.quantity)||t.quantity<=0)return null;
  const price=-t.amount/t.quantity;
  return Number.isFinite(price)&&price>0&&price<=Number.MAX_SAFE_INTEGER?price:null;
}
export const inPriceRange = (t,range={}) => (!range.from||t.date>=range.from)&&(!range.to||t.date<=range.to);
export const validPriceRange = r => !r.from||!r.to||r.from<=r.to;
export function priceOptions(detail){
  const rows=detail.filter(isProductRow), unique=k=>[...new Set(rows.map(t=>productText(t[k])).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'he'));
  const dates=rows.map(t=>t.date).sort();
  return {merchants:unique('merchant'),categories:unique('category'),buyers:unique('buyer'),min:dates[0]||'',max:dates.at(-1)||''};
}
export function filterProductRows(detail,filter={}){
  if(!validPriceRange(filter))return [];
  const q=productText(filter.search).toLocaleLowerCase('he');
  return detail.filter(t=>isProductRow(t)&&inPriceRange(t,filter)&&['merchant','category','buyer'].every(k=>!filter[k]||productText(t[k])===filter[k])&&(!q||productText(t.description).toLocaleLowerCase('he').includes(q)));
}
// Purchase statistics deliberately separate returns and unknown quantities.
// The most recent *date* can contain several prices; don't invent purchase order.
export function priceStats(rows){
  let net=0,gross=0,refunds=0,bought=0,returned=0,unknownQuantity=0,pricedAmount=0,pricedQuantity=0,unpriced=0,min=null,max=null,firstDate='',lastDate='',firstAmount=0,firstQuantity=0,lastAmount=0,lastQuantity=0,firstMin=null,firstMax=null,lastMin=null,lastMax=null;
  const receipts=new Set(),pricedReceipts=new Set(),samples=[];
  for(const t of rows){
    net-=t.amount;
    if(t.kind==='refund'){refunds+=t.amount;if(Number.isFinite(t.quantity)&&t.quantity!==0)returned+=Math.abs(t.quantity);else unknownQuantity++;continue;}
    gross-=t.amount;
    if(t.amount<0){receipts.add(t.receipt||t.id);if(Number.isFinite(t.quantity)&&t.quantity>0)bought+=t.quantity;else unknownQuantity++;}
    const p=paidUnitPrice(t);
    if(p===null){if(t.amount!==0)unpriced++;continue;}
    samples.push({row:t,price:p});pricedReceipts.add(t.receipt||t.id);
    pricedAmount-=t.amount;pricedQuantity+=t.quantity;
    min=min===null?p:Math.min(min,p);max=max===null?p:Math.max(max,p);
    if(!firstDate||t.date<firstDate){firstDate=t.date;firstAmount=0;firstQuantity=0;firstMin=null;firstMax=null;}
    if(t.date===firstDate){firstAmount-=t.amount;firstQuantity+=t.quantity;firstMin=firstMin===null?p:Math.min(firstMin,p);firstMax=firstMax===null?p:Math.max(firstMax,p);}
    if(!lastDate||t.date>lastDate){lastDate=t.date;lastAmount=0;lastQuantity=0;lastMin=null;lastMax=null;}
    if(t.date===lastDate){lastAmount-=t.amount;lastQuantity+=t.quantity;lastMin=lastMin===null?p:Math.min(lastMin,p);lastMax=lastMax===null?p:Math.max(lastMax,p);}
  }
  return {net,gross,refunds,bought,returned,netQuantity:bought-returned,unknownQuantity,receipts:receipts.size,pricedReceipts:pricedReceipts.size,pricedQuantity,pricedAmount,unpriced,average:pricedQuantity>0?pricedAmount/pricedQuantity:null,min,max,firstDate,lastDate,first:firstQuantity>0?firstAmount/firstQuantity:null,last:lastQuantity>0?lastAmount/lastQuantity:null,firstMin,firstMax,lastMin,lastMax,samples};
}
export function comparePrices(base,current){return base!==null&&current!==null&&Number.isFinite(base)&&Number.isFinite(current)&&base>0?(current-base)/base:null;}
const priceChanged = n => n!==null&&Math.abs(n)>1e-10;
// A reported unit is comparable only to the same unit. Empty units never
// become verified comparisons, even if both periods have empty values.
export function productCatalog(rows,base,current,{allowMissingUnit=false,unitEvidence=rows,blockedInferenceMerchants=[]}={}){
  const identityWithoutUnit=t=>JSON.stringify([productText(t.merchant),productText(t.description),productText(t.category)]);
  const known=new Map(),pricedKnown=new Set(),blocked=new Set(blockedInferenceMerchants),ambiguous=new Set();
  for(const t of unitEvidence){if(!isProductRow(t))continue;const k=identityWithoutUnit(t),u=productUnit(t.unit);if(u){if(!known.has(k))known.set(k,new Set());known.get(k).add(u);if(paidUnitPrice(t)!==null)pricedKnown.add(k);}}
  // Fractional quantity cannot be assumed to represent a discrete package.
  for(const t of unitEvidence){if(!isProductRow(t)||productUnit(t.unit))continue;const k=identityWithoutUnit(t),units=known.get(k);if(units?.size===1&&!units.has('קג')&&Number.isFinite(t.quantity)&&!Number.isInteger(t.quantity))ambiguous.add(k);}
  const groups=new Map();
  for(const t of rows){const identity=identityWithoutUnit(t),units=known.get(identity),raw=productUnit(t.unit),conflicting=!raw&&(units?.size>1||ambiguous.has(identity)),inferred=allowMissingUnit&&!raw&&!conflicting&&!blocked.has(productText(t.merchant))&&pricedKnown.has(identity)&&units?.size===1?[...units][0]:null;
    const unit=inferred||raw,key=productKey({...t,unit});
    if(!groups.has(key))groups.set(key,{items:[],inferred:0,unit,conflicting:false});
    const g=groups.get(key);g.items.push(t);if(inferred)g.inferred++;if(conflicting)g.conflicting=true;
  }
  const withoutComparablePrice=s=>({...s,average:null,min:null,max:null,first:null,last:null,firstMin:null,firstMax:null,lastMin:null,lastMax:null});
  return [...groups.entries()].map(([key,{items,inferred,unit,conflicting}])=>{
    const t=items[0],rawStats=priceStats(items),rawBefore=priceStats(validPriceRange(base)?items.filter(x=>inPriceRange(x,base)):[]),rawAfter=priceStats(validPriceRange(current)?items.filter(x=>inPriceRange(x,current)):[]);
    const stats=unit?rawStats:withoutComparablePrice(rawStats),before=unit?rawBefore:withoutComparablePrice(rawBefore),after=unit?rawAfter:withoutComparablePrice(rawAfter);
    const change=unit?comparePrices(before.average,after.average):null;
    const comparedInferred=inferred>0&&[...rawBefore.samples,...rawAfter.samples].some(s=>!productUnit(s.row.unit));
    const comparisonStatus=!unit?(conflicting?'conflicting-unit':'unknown-unit'):change===null?'missing-price':comparedInferred?'assumed':'verified';
    const dates=items.map(x=>x.date).sort();
    return {key,identity:productIdentity({...t,unit}),name:productText(t.description),category:productText(t.category),merchant:productText(t.merchant),unit,inferredUnit:inferred>0,inferredRows:inferred,comparisonStatus,rows:items,...stats,base:before,current:after,baseAverage:before.average,currentAverage:after.average,change:priceChanged(change)?change:change===null?null:0,firstPurchase:dates[0],lastPurchase:dates.at(-1)};
  });
}
export const catalogUnits=products=>[...new Set(products.map(p=>p.unit).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'he'));
export function filterCatalog(products,filter={}){
  const min=filter.minPrice===''||filter.minPrice==null?null:Number(filter.minPrice)*100,max=filter.maxPrice===''||filter.maxPrice==null?null:Number(filter.maxPrice)*100;
  const visits=filter.minVisits===''||filter.minVisits==null?0:Number(filter.minVisits);
  if((min!==null&&(!Number.isFinite(min)||min<0))||(max!==null&&(!Number.isFinite(max)||max<0))||(min!==null&&max!==null&&min>max)||!Number.isInteger(visits)||visits<0)return [];
  return products.filter(p=>(!filter.unit||(filter.unit==='__missing__'?!p.unit:p.unit===filter.unit))&&(!filter.comparisonStatus||p.comparisonStatus===filter.comparisonStatus)&&(min===null||p.average!==null&&p.average>=min)&&(max===null||p.average!==null&&p.average<=max)&&p.receipts>=visits&&(!filter.change||(filter.change==='up'?p.change!==null&&p.change>0:filter.change==='down'?p.change!==null&&p.change<0:filter.change==='same'?p.change===0:p.change===null)));
}
export function sortProducts(products,key='net',direction='desc'){
  return [...products].sort((a,b)=>{const av=a[key],bv=b[key];if(av==null||bv==null){if(av==null&&bv!=null)return 1;if(bv==null&&av!=null)return -1;}else{const d=typeof av==='string'?av.localeCompare(bv,'he'):av-bv;if(d)return direction==='asc'?d:-d;}return cmp(a.key,b.key);});
}
export function monthlyPrices(rows){
  const groups=new Map();for(const t of rows){if(paidUnitPrice(t)===null)continue;const month=t.date.slice(0,7);if(!groups.has(month))groups.set(month,[]);groups.get(month).push(t);}
  return [...groups].sort(([a],[b])=>cmp(a,b)).map(([month,items])=>{const s=priceStats(items);return {month,price:s.average,min:s.min,max:s.max,quantity:s.pricedQuantity,receipts:s.pricedReceipts};});
}
export const validBasketQuantity = v => typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=100000;
// Compare the exact same quantities of the exact same products in both periods.
// Missing observations are excluded from BOTH subtotals and disclosed.
export function compareBasket(products,basket){
  const map=new Map(products.map(p=>[p.key,p]));let base=0,current=0,matched=0;
  const lines=Object.entries(basket).map(([key,entry])=>{
    const p=map.get(key),quantity=entry.quantity,eligible=!!p&&!!p.unit&&p.change!==null&&validBasketQuantity(quantity)&&p.base.average!==null&&p.current.average!==null;
    const a=eligible?Math.round(quantity*p.base.average):null,b=eligible?Math.round(quantity*p.current.average):null;
    const comparable=eligible&&Number.isSafeInteger(a)&&Number.isSafeInteger(b);
    if(comparable){base+=a;current+=b;matched++;}
    return {key,name:p?.name??entry.name,merchant:p?.merchant??entry.merchant,unit:p?.unit??entry.unit,inferredUnit:p?.comparisonStatus==='assumed',comparisonStatus:p?.comparisonStatus??'missing-price',quantity,basePrice:p?.base.average??null,currentPrice:p?.current.average??null,base:comparable?a:null,current:comparable?b:null,comparable,product:p??null};
  });
  return {lines,matched,assumedMatched:lines.filter(l=>l.comparable&&l.inferredUnit).length,missing:lines.length-matched,base,current,difference:current-base,change:matched?comparePrices(base,current):null};
}
// Cross-store comparisons are restricted to the same exact description,
// category and explicitly reported unit. No SKU / barcode is present in PDFs.
export function compareStores(products,first,second){
  if(!first||!second||first===second)return [];
  const map=new Map(products.filter(p=>p.merchant===second&&p.unit&&!p.inferredUnit&&p.average!==null).map(p=>[p.identity,p]));
  return products.filter(p=>p.merchant===first&&p.unit&&!p.inferredUnit&&p.average!==null&&map.has(p.identity)).map(p=>{const other=map.get(p.identity);return {key:p.identity,name:p.name,category:p.category,unit:p.unit,first:p,second:other,difference:other.average-p.average,change:comparePrices(p.average,other.average)};}).sort((a,b)=>Math.abs(b.difference)-Math.abs(a.difference)||cmp(a.key,b.key));
}
// Defaults use the observed date window, not today's clock or an assumed full year.
export function defaultPricePeriods(min,max){
  if(!min||!max)return {base:{from:'',to:''},current:{from:'',to:''}};
  const fromDate=s=>new Date(s+'T00:00:00Z').getTime(),day=86400000;
  const days=Math.round((fromDate(max)-fromDate(min))/day)+1,half=Math.floor(days/2);
  if(half<1)return {base:{from:min,to:min},current:{from:max,to:max}};
  const iso=n=>new Date(n).toISOString().slice(0,10);
  // Prefer two equal non-overlapping ranges, each no longer than one year.
  const length=Math.min(365,half),end=fromDate(max),start=end-(length-1)*day;
  return {base:{from:iso(start-length*day),to:iso(start-day)},current:{from:iso(start),to:max}};
}

// Suggest periods only from actual verified purchases. Never infer a unit,
// change a user-selected date, or compare a purchase date with itself.
// Prefer the existing latest-year defaults, then the latest priced window
// for products observed on at least two distinct dates.
export function verifiedPricePeriods(rows,filter={}){
  if(filter.comparisonStatus&&filter.comparisonStatus!=='verified'||filter.change==='missing')return null;
  const {min,max}=priceOptions(rows);
  if(!min||!max||min===max)return null;
  const latest=defaultPricePeriods(min,max);
  const catalog=productCatalog(rows,latest.base,latest.current);
  const count=products=>filterCatalog(products,filter).filter(p=>p.comparisonStatus==='verified').length;
  const candidate=(periods,products)=>{
    if(periods.base.to>=periods.current.from)return null;
    const comparable=count(products??productCatalog(rows,periods.base,periods.current));
    return comparable?{periods,comparable}:null;
  };
  const recent=candidate(latest,catalog);
  if(recent)return recent;
  const repeated=filterCatalog(catalog,{...filter,comparisonStatus:'',change:''}).filter(p=>p.unit&&p.firstDate&&p.firstDate!==p.lastDate);
  if(!repeated.length)return null;
  const first=repeated.reduce((d,p)=>p.firstDate<d?p.firstDate:d,repeated[0].firstDate),last=repeated.reduce((d,p)=>p.lastDate>d?p.lastDate:d,repeated[0].lastDate);
  const historical=candidate(defaultPricePeriods(first,last));
  if(historical)return historical;
  // Sparse histories may not cross the boundary of adjacent annual ranges.
  // Use two distinct observed purchase dates of the same exact product.
  // Pick the latest eligible pair, not two unrelated products or one date twice.
  let pair=null;
  for(const p of repeated){
    const days=new Map();
    for(const {row} of p.samples){const d=days.get(row.date)||{amount:0,quantity:0};d.amount-=row.amount;d.quantity+=row.quantity;days.set(row.date,d);}
    const dates=[...days.keys()].sort();
    for(let i=dates.length-1;i>0;i--){
      const a=dates[i-1],b=dates[i],x=days.get(a),y=days.get(b),raw=comparePrices(x.amount/x.quantity,y.amount/y.quantity),change=priceChanged(raw)?raw:raw===null?null:0;
      if(!filterCatalog([{...p,change,comparisonStatus:'verified'}],filter).length)continue;
      if(!pair||b>pair.current.from||b===pair.current.from&&a>pair.base.from)pair={base:{from:a,to:a},current:{from:b,to:b}};
      break;
    }
  }
  return pair?candidate(pair):null;
}
