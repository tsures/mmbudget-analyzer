import {fmt,num,dateFmt,monthFmt} from './engine.js';
import {priceOptions,filterProductRows,productCatalog,filterCatalog,sortProducts,monthlyPrices,paidUnitPrice,compareBasket,compareStores,validBasketQuantity,defaultPricePeriods,validPriceRange,catalogUnits,unitLabel,unitComparisonLabel,verifiedPricePeriods} from './product-price-engine.js';

const tabs=[['all','כלל המוצרים'],['up','התייקרויות'],['down','הוזלות'],['history','היסטוריית מחירים'],['frequent','מוצרים נפוצים'],['basket','סל הקניות שלי'],['stores','השוואת מוקדים']];
const freshFilters=()=>({from:'',to:'',merchant:'',category:'',buyer:'',search:'',minPrice:'',maxPrice:'',minVisits:'',change:'',unit:'',comparisonStatus:'',allowMissingUnit:false});
const PAGE=30;
const pct=v=>v===null?'—':`${v>0?'+':''}${(v*100).toFixed(1)}%`;
const tone=v=>v>0?'negative':v<0?'positive':'';
const quantity=n=>new Intl.NumberFormat('he-IL',{maximumFractionDigits:3}).format(n);
const within=(r,min,max)=>r&&r.from>=min&&r.to<=max&&r.from<=r.to&&!!r.from&&!!r.to;
const dateRangeLabel=r=>`${dateFmt(r.from)} – ${dateFmt(r.to)}`;

export function createProductPrices(React,{el,Panel,Metric,Empty,btn,select,opt,Icon,DateField}){
 const price=v=>el('bdi',{className:'money',dir:'ltr'},v==null?'—':fmt(Math.round(v)));
 const change=v=>el('bdi',{dir:'ltr',className:tone(v)},pct(v));
 const span=(value,props={})=>el('span',props,value);
 const field=(label,props)=>el('label',{className:'filter'},span(label),el('input',props));
 const dateField=(label,value,onChange,min,max,required=false)=>el(DateField,{label,value,onChange,min,max,required});
 // Only the four comparison endpoints use this calendar. The shared DateField
 // and the existing default periods remain unchanged.
 const monthsHeb=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
 const monthOf=date=>date.slice(0,7);
 const unique=values=>[...new Set(values)];
 const availableMonths=dates=>unique(dates.map(monthOf));
 class ReportDatePicker extends React.Component{
  constructor(props){super(props);this.state={open:false,month:''};this.dialog=null;this.trigger=null;}
  open=()=>{
   const {dates,value}=this.props,months=availableMonths(dates);
   if(!months.length)return;
   const nearest=dates.find(d=>d>=value)||dates.at(-1);
   const month=months.includes(monthOf(value))?monthOf(value):monthOf(nearest);
   this.setState({open:true,month},()=>{if(this.dialog&&!this.dialog.open)this.dialog.showModal();});
  };
  close=()=>{if(this.dialog?.open)this.dialog.close();this.setState({open:false},()=>this.trigger?.focus());};
  choose=date=>{if(!this.props.dates.includes(date))return;this.props.onChange(date);this.close();};
  render(){
   const {label,value,dates}=this.props,{open}=this.state,months=availableMonths(dates),years=unique(months.map(m=>m.slice(0,4)));
   const month=months.includes(this.state.month)?this.state.month:months[0],index=months.indexOf(month),year=month?.slice(0,4)||'',monthNumber=Number(month?.slice(5,7)),yearMonths=months.filter(m=>m.startsWith(year+'-'));
   const allowed=new Set(dates);
   const days=month?new Date(Date.UTC(Number(year),monthNumber,0)).getUTCDate():0;
   const offset=month?new Date(Date.UTC(Number(year),monthNumber-1,1)).getUTCDay():0;
   return el('div',{className:'filter price-date-field'},span(label),
    el('button',{type:'button',className:'price-date-trigger','aria-label':`${label}: ${dateFmt(value)}`,'aria-haspopup':'dialog','aria-expanded':open,disabled:!dates.length,ref:b=>{this.trigger=b;},onClick:this.open},el('bdi',{dir:'ltr'},dateFmt(value)),el(Icon,{name:'calendar',size:17})),
    open&&month&&el('dialog',{className:'price-date-dialog','aria-label':label,ref:d=>{this.dialog=d;},onCancel:e=>{e.preventDefault();this.close();}},
     el('div',{className:'price-date-dialog-head'},el('strong',null,label),el('button',{type:'button',className:'price-date-close','aria-label':'סגירת לוח השנה',onClick:this.close},el(Icon,{name:'close',size:18}))),
     el('div',{className:'price-date-nav'},
      el('button',{type:'button','aria-label':'לחודש הקודם עם נתונים',disabled:index<=0,onClick:()=>this.setState({month:months[index-1]})},'›'),
      el('select',{'aria-label':'שנה',value:year,onChange:e=>{const y=e.target.value;const preferred=y+month.slice(4);this.setState({month:months.includes(preferred)?preferred:months.find(m=>m.startsWith(y+'-'))});}},years.map(y=>opt(y))),
      el('select',{'aria-label':'חודש',value:month,onChange:e=>this.setState({month:e.target.value})},yearMonths.map(m=>opt(monthsHeb[Number(m.slice(5,7))-1],m))),
      el('button',{type:'button','aria-label':'לחודש הבא עם נתונים',disabled:index===months.length-1,onClick:()=>this.setState({month:months[index+1]})},'‹')),
     el('div',{className:'price-date-grid'},['א','ב','ג','ד','ה','ו','ש'].map((d,i)=>span(d,{key:'weekday'+i,className:'price-date-weekday','aria-hidden':true})),Array.from({length:offset},(_,i)=>span('',{key:'blank'+i,'aria-hidden':true})),Array.from({length:days},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0');return el('button',{key:date,type:'button',disabled:!allowed.has(date),'aria-label':dateFmt(date),'aria-pressed':value===date,onClick:()=>this.choose(date)},String(i+1));})),
     el('p',{className:'price-date-caption'},'ניתן לבחור רק תאריכים שמופיעים בדוחות הקניות בטווח הסינון.'),
     !allowed.has(value)&&el('p',{className:'price-date-caption'},'גבול תקופת ברירת המחדל נשמר עד לבחירת תאריך קיים.')));
  }
 }
 const choice=(label,value,values,onChange,all)=>select(label,value,[opt(all,''),...values.map(v=>opt(v))],onChange);
 const warning=text=>el('p',{className:'price-note'},text);
 const tabButton=(id,title,active,onClick)=>el('button',{key:id,type:'button',className:'price-tab '+(active?'active':''),'aria-pressed':active,onClick},title);
 const rowValue=(label,value)=>el('div',{className:'price-mini-stat'},span(label,{className:'muted'}),el('strong',null,value));
 const table=(headers,body,label)=>el('div',{className:'table-scroll price-table-scroll',role:'region','aria-label':label,tabIndex:0},el('table',{className:'data-table price-table'},el('thead',null,el('tr',null,headers.map((t,i)=>el('th',{key:i,scope:'col'},t)))),el('tbody',null,body)));
 const pagination=(page,total,onChange)=>{const pages=Math.max(1,Math.ceil(total/PAGE));return el('div',{className:'price-pages'},span(`${num(total)} תוצאות · עמוד ${page+1} מתוך ${pages}`,{className:'muted'}),el('div',null,el('button',{type:'button',className:'button outline small',disabled:page===0,onClick:()=>onChange(page-1)},'הקודם'),el('button',{type:'button',className:'button outline small',disabled:page>=pages-1,onClick:()=>onChange(page+1)},'הבא')));};
 const pageIndex=(n,count)=>Math.max(0,Math.min(n,Math.ceil(count/PAGE)-1));
 function HistoryChart({points}){
  if(!points.length)return el(Empty,{text:'אין רכישות עם מחיר וכמות תקינים בתקופה.'});
  const width=Math.max(360,points.length*76+74),height=230,left=67,right=15,top=16,bottom=43,step=(width-left-right)/points.length;
  const maximum=Math.max(1,...points.map(p=>p.price)),minimum=0,y=n=>top+(maximum-n)/(maximum-minimum)*(height-top-bottom),x=i=>left+(i+.5)*step;
  // Split at missing calendar months: no invented interpolated prices.
  const monthIndex=s=>Number(s.slice(0,4))*12+Number(s.slice(5,7));
  const segments=[];for(let i=0;i<points.length;i++){if(i===0||monthIndex(points[i].month)-monthIndex(points[i-1].month)!==1)segments.push([]);segments.at(-1).push(`${x(i)},${y(points[i].price)}`);}
  return el('div',{className:'price-history-chart',role:'region','aria-label':'גרף מחירים חודשי, גלילה אופקית',tabIndex:0},el('svg',{width:'100%',style:{minWidth:width},viewBox:`0 0 ${width} ${height}`,role:'img','aria-label':'מחיר ממוצע משוקלל בחודשים שבהם נרכש המוצר'},Array.from({length:5},(_,i)=>{const n=maximum*(1-i/4);return el('g',{key:i},el('line',{x1:left,y1:y(n),x2:width-right,y2:y(n),stroke:'#e3e9f2',strokeDasharray:'4 4'}),el('text',{x:left-8,y:y(n)+4,textAnchor:'end',className:'axis'},(n/100).toFixed(2)));}),segments.filter(s=>s.length>1).map((s,i)=>el('polyline',{key:i,points:s.join(' '),fill:'none',stroke:'#276dce',strokeWidth:2.5})),points.map((p,i)=>el('g',{key:p.month},el('title',null,`${monthFmt(p.month)}: ${fmt(Math.round(p.price))}, ${quantity(p.quantity)} כמות מדווחת`),el('circle',{cx:x(i),cy:y(p.price),r:4.5,fill:'#276dce',stroke:'#fff',strokeWidth:1.5}),el('text',{x:x(i),y:height-16,textAnchor:'middle',className:'axis'},monthFmt(p.month))))));
 }
 class ProductPrices extends React.Component{
  constructor(props){super(props);this.state={filters:freshFilters(),periods:null,tab:'all',sort:'net',direction:'desc',page:0,historyKey:'',historyPage:0,stores:['',''],storePage:0};this.cached=null;this.windowCache=null;}
  setFilter=(key,value)=>this.setState(s=>({filters:{...s.filters,[key]:value},page:0,historyPage:0,storePage:0,...(['from','to'].includes(key)?{periods:null}:{}),...(key==='change'&&value&&['up','down'].includes(s.tab)&&value!==s.tab?{tab:'all'}:{})}));
  reset=()=>this.setState({filters:freshFilters(),periods:null,page:0,historyPage:0,storePage:0});
  setTab=tab=>this.setState(s=>({tab,page:0,historyPage:0,storePage:0,...(['up','down'].includes(tab)&&s.filters.change&&s.filters.change!==tab?{filters:{...s.filters,change:''}}:{})}));
  getContext(){
   const detail=this.props.data.detail,filters=this.state.filters,saved=this.state.periods,legacyMerchants=this.props.legacyMerchants||[],legacyKey=JSON.stringify(legacyMerchants);
   if(this.cached&&this.cached.detail===detail&&this.cached.filters===filters&&this.cached.saved===saved&&this.cached.legacyKey===legacyKey)return this.cached;
   const all=priceOptions(detail),rows=filterProductRows(detail,filters),observed=priceOptions(rows);
   // Default periods depend only on the purchase-date window, never on search,
   // product filters, or an opt-in to inferred units. Cache the expensive scan.
   if(!this.windowCache||this.windowCache.detail!==detail||this.windowCache.from!==filters.from||this.windowCache.to!==filters.to){
    const windowRows=filterProductRows(detail,{from:filters.from,to:filters.to}),window=priceOptions(windowRows),dates=unique(windowRows.map(t=>t.date)).sort(),min=window.min,max=window.max;
    const latest=defaultPricePeriods(min,max),suggestion=verifiedPricePeriods(windowRows),defaults=suggestion?.periods||latest;
    this.windowCache={detail,from:filters.from,to:filters.to,min,max,dates,latest,defaults};
   }
   const {min,max,dates,latest,defaults}=this.windowCache;
   const hasSaved=saved&&within(saved.base,min,max)&&within(saved.current,min,max);
   const periods=hasSaved?saved:defaults;
   const products=productCatalog(rows,periods.base,periods.current,{allowMissingUnit:filters.allowMissingUnit,unitEvidence:detail,blockedInferenceMerchants:legacyMerchants}),visible=filterCatalog(products,filters);
   const historicalDefault=!hasSaved&&JSON.stringify(defaults)!==JSON.stringify(latest);
   // A filtered catalog may need different comparison dates. Offer them as an
   // explicit action; never replace a manually chosen period on filter changes.
   const suggested=!visible.some(p=>p.change!==null)&&rows.length?verifiedPricePeriods(rows,filters):null;
   const suggestion=suggested&&JSON.stringify(suggested.periods)!==JSON.stringify(periods)?suggested:null;
   this.cached={detail,filters,saved,legacyKey,legacyMerchants,all,observed,min,max,dates,periods,latest,historicalDefault,suggestion,rows,products,visible};return this.cached;
  }
  setPeriod=(side,key,value)=>{if(!value)return;const {periods,dates}=this.getContext();if(!dates.includes(value))return;const r={...periods[side],[key]:value};if(r.from>r.to){if(key==='from')r.to=r.from;else r.from=r.to;}this.setState({periods:{...periods,[side]:r},page:0,storePage:0});};
  usePeriods=periods=>this.setState({periods,page:0,historyPage:0,storePage:0});
  useVerifiedPeriods=periods=>this.setState(s=>({periods,filters:{...s.filters,allowMissingUnit:false},page:0,historyPage:0,storePage:0}));
  add=p=>{if(this.props.basket[p.key]){this.setTab('basket');return;}this.props.onBasket(b=>({...b,[p.key]:{name:p.name,merchant:p.merchant,unit:p.unit,quantity:1}}));};
  remove=key=>this.props.onBasket(b=>{const next={...b};delete next[key];return next;});
  editQuantity=(key,value)=>this.props.onBasket(b=>({...b,[key]:{...b[key],quantity:value===''?'':Number(value)}}));
  openHistory=p=>this.setState({tab:'history',historyKey:p.key,historyPage:0});
  sorting=key=>this.setState(s=>({sort:key,direction:s.sort===key&&s.direction==='desc'?'asc':'desc',page:0}));
  renderFilters(ctx){const {filters:f,all,periods,observed,min,max}=ctx;const units=catalogUnits(ctx.products);const unitOptions=[opt('כל היחידות',''),...units.map(u=>opt(unitLabel(u),u)),opt('יחידה לא ידועה','__missing__')];if(f.unit&&!unitOptions.some(o=>o.props.value===f.unit))unitOptions.push(opt(unitLabel(f.unit),f.unit));
   const missingUnits=ctx.rows.filter(t=>!String(t.unit??'').trim()).length;
   const invalid=!validPriceRange(f),invalidNumbers=(f.minPrice!==''&&Number(f.minPrice)<0)||(f.maxPrice!==''&&Number(f.maxPrice)<0)||(f.minPrice!==''&&f.maxPrice!==''&&Number(f.minPrice)>Number(f.maxPrice))||(f.minVisits!==''&&(!Number.isInteger(Number(f.minVisits))||Number(f.minVisits)<0)),overlap=periods.base.from&&periods.current.from&&periods.base.from<=periods.current.to&&periods.current.from<=periods.base.to;
   const periodFields=(side,title)=>el('fieldset',{className:'expense-compare-range'},el('legend',null,title),el('div',{className:'price-fields'},el(ReportDatePicker,{label:`${title} — מתאריך`,value:periods[side].from,dates:ctx.dates,onChange:v=>this.setPeriod(side,'from',v)}),el(ReportDatePicker,{label:`${title} — עד תאריך`,value:periods[side].to,dates:ctx.dates,onChange:v=>this.setPeriod(side,'to',v)})));
   return el(Panel,{title:'סינון רכישות',sub:all.min?`טווח נתונים זמין: ${dateFmt(all.min)} – ${dateFmt(all.max)} · פירוט קניות מאומת בלבד`: 'יש לייבא דוחות הכוללים פירוט מוצרים.',action:btn('ניקוי מסננים',this.reset,'button ghost small')},
    el('div',{className:'price-filter-grid'},dateField('מתאריך קנייה',f.from,v=>this.setFilter('from',v),all.min,all.max),dateField('עד תאריך קנייה',f.to,v=>this.setFilter('to',v),all.min,all.max),choice('מוקד קנייה',f.merchant,all.merchants,v=>this.setFilter('merchant',v),'כל המוקדים'),choice('קבוצת מוצרים',f.category,all.categories,v=>this.setFilter('category',v),'כל הקבוצות'),choice('קונה',f.buyer,all.buyers,v=>this.setFilter('buyer',v),'כל הקונים'),field('חיפוש מוצר',{type:'search',placeholder:'שם המוצר',value:f.search,onChange:e=>this.setFilter('search',e.target.value)}),field('מחיר ממוצע מ־₪',{type:'number',min:0,step:'0.01',value:f.minPrice,onChange:e=>this.setFilter('minPrice',e.target.value)}),field('מחיר ממוצע עד ₪',{type:'number',min:0,step:'0.01',value:f.maxPrice,onChange:e=>this.setFilter('maxPrice',e.target.value)}),field('מינימום קבלות רכישה',{type:'number',min:0,step:1,value:f.minVisits,onChange:e=>this.setFilter('minVisits',e.target.value)}),select('יחידת מידה',f.unit,unitOptions,v=>this.setFilter('unit',v)),select('אמינות השוואה',f.comparisonStatus,[opt('כל המצבים',''),...['verified','assumed','unknown-unit','conflicting-unit','missing-price'].map(v=>opt(unitComparisonLabel(v),v))],v=>this.setFilter('comparisonStatus',v)),select('שינוי במחיר',f.change,[opt('כל המוצרים',''),opt('התייקרו','up'),opt('הוזלו','down'),opt('ללא שינוי','same'),opt('חסר מחיר השוואה','missing')],v=>this.setFilter('change',v))),
    invalid&&warning('טווח התאריכים אינו תקין: תאריך ההתחלה מאוחר מתאריך הסיום.'),invalidNumbers&&warning('טווח המחירים או מינימום הקבלות אינם תקינים.'),
    el('div',{className:'price-period-heading'},el('h3',null,'תקופות השוואת מחירים'),span('בחירה זו חלה על שינויי המחיר ועל סל הקניות',{className:'muted'})),
    min?el('div',{className:'expense-compare-ranges'},periodFields('base','תקופת בסיס'),periodFields('current','תקופת השוואה')):warning('אין רכישות בטווח המסונן.'),
    ctx.historicalDefault&&el('div',{className:'price-note'},el('p',null,'נבחרו תקופות קודמות עם מחירים ביחידות תואמות, משום שבתקופות האחרונות בדוח אין השוואה מאומתת. התאריכים המוצגים הם התקופות המחושבות בפועל.'),btn('השוואת התקופות האחרונות בדוח',()=>this.usePeriods(ctx.latest),'button outline small')),
    ctx.suggestion&&el('div',{className:'price-note'},el('p',null,`נמצאו ${num(ctx.suggestion.comparable)} מוצרים בני השוואה ביחידות תואמות בתקופות ${dateRangeLabel(ctx.suggestion.periods.base)} מול ${dateRangeLabel(ctx.suggestion.periods.current)}.`),btn('בחירת תקופות עם מחירים תואמים',()=>this.useVerifiedPeriods(ctx.suggestion.periods),'button outline small')),
    overlap&&warning('תקופות ההשוואה חופפות. המחירים מחושבים מהתצפיות בכל תקופה, כולל רכישות המופיעות בשתיהן.'),
    min&&warning('טווח הקנייה ומסנני המוקד, הקונה והמוצר מגבילים את התצפיות בשתי התקופות. תאריך שלא מופיע בדוחות אינו מחיר אפס.'),
    ctx.legacyMerchants.length>0&&el('div',{className:'price-note'},el('p',null,'נדרש פענוח מחדש של דוחות קניות ישנים במוקדים: '+ctx.legacyMerchants.join(', ')+'. עד אז לא ניתן להסיק מהם יחידות מידה חסרות.'),this.props.onUpgrade&&btn('עדכון דוחות קיימים',this.props.onUpgrade,'button outline small')),
    missingUnits>0&&el('div',{className:'price-unit-option'},el('label',null,el('input',{type:'checkbox',checked:f.allowMissingUnit,onChange:e=>this.setFilter('allowMissingUnit',e.target.checked)}),el('strong',null,'אפשר השוואה לפי כמות מדווחת כשיחידת המידה חסרה')),el('p',{className:'muted'},`${num(missingUnits)} שורות ללא יחידת מידה. באישור מפורש, שם מוצר, קבוצה ומוקד זהים עם יחידה ידועה אחת וללא סתירה בכמויות יושוו גם לשורות ללא יחידה. דוחות ישנים חייבים לעבור עדכון תחילה. זוהי הנחה ולא אימות; המוצרים יסומנו. יחידות סותרות לא יאוחדו.`)));
  }
  renderCatalog(ctx){const {visible,periods}=ctx,{tab,sort,direction}=this.state;
   const filtered=visible.filter(p=>tab==='up'?p.change!==null&&p.change>0:tab==='down'?p.change!==null&&p.change<0:true);
   const key=tab==='up'||tab==='down'?'change':tab==='frequent'?'receipts':sort,dir=tab==='down'?'asc':tab==='up'||tab==='frequent'?'desc':direction;
   const products=sortProducts(filtered,key,dir),page=pageIndex(this.state.page,products.length);
   const cols=[['name','מוצר'],['merchant','מוקד'],['baseAverage','מחיר בסיס'],['currentAverage','מחיר השוואה'],['change','שינוי מחיר'],['average','מחיר ממוצע'],['netQuantity','כמות נטו לפי יחידה'],['net','סך נטו'],['receipts','קבלות'],['min','מינימום'],['max','מקסימום'],['last','מחיר אחרון*'],['category','קבוצה'],['firstPurchase','רכישה ראשונה'],['lastPurchase','רכישה אחרונה']];
   const sortHead=(k,label)=>el('button',{type:'button',className:'price-sort',onClick:()=>{this.setState({tab:'all'});this.sorting(k);},'aria-label':`מיון לפי ${label}${key===k?', '+(dir==='asc'?'עולה':'יורד'):''}`},label,key===k?(dir==='asc'?' ↑':' ↓'):'');
   const cell=(content,key)=>el('td',{key},content);
   return el(Panel,{title:tabs.find(t=>t[0]===tab)?.[1]||'כלל המוצרים',sub:`מחיר משוקלל בתקופות ${dateRangeLabel(periods.base)} מול ${dateRangeLabel(periods.current)}`},products.length?el('div',{className:'stack'},table([sortHead(...cols[0]),'סל',...cols.slice(1).map(([k,label])=>sortHead(k,label))],products.slice(page*PAGE,(page+1)*PAGE).map(p=>el('tr',{key:p.key},cell(el('div',null,el('button',{type:'button',className:'table-link price-product-name',onClick:()=>this.openHistory(p)},p.name),el('small',{className:'muted'},unitLabel(p.unit)),p.unpriced>0&&el('small',{className:'muted'},`${p.unpriced} שורות ללא מחיר תקין`),el('small',{className:p.inferredUnit?'price-assumption':'muted'},unitComparisonLabel(p.comparisonStatus)),p.inferredUnit&&p.comparisonStatus!=='assumed'&&el('small',{className:'price-assumption'},'הנתונים הכוללים כוללים יחידות משוערות')),'name'),cell(btn(this.props.basket[p.key]?'בסל':'הוספה',()=>this.add(p),'button outline small'),'basket'),cell(p.merchant,'merchant'),cell(price(p.base.average),'base'),cell(price(p.current.average),'current'),cell(el('div',null,change(p.change),p.change!==null&&el('small',{className:p.inferredUnit?'price-assumption':'muted'},unitComparisonLabel(p.comparisonStatus))),'change'),cell(price(p.average),'avg'),cell(el('div',null,el('bdi',null,quantity(p.netQuantity)),p.unknownQuantity>0&&el('small',{className:'muted'},'כמות חלקית')),'qty'),cell(price(p.net),'net'),cell(num(p.receipts),'visits'),cell(price(p.min),'min'),cell(price(p.max),'max'),cell(price(p.last),'last'),cell(p.category||'—','category'),cell(el('bdi',null,dateFmt(p.firstPurchase)),'first'),cell(el('bdi',null,dateFmt(p.lastPurchase)),'lastDate'))),'טבלת מוצרים ומחירים'),pagination(page,products.length,p=>this.setState({page:p}))):el(Empty,{text:tab==='up'||tab==='down'?(visible.some(p=>p.change!==null)?`לא נמצאו מוצרים ש${tab==='up'?'התייקרו':'הוזלו'} בתקופות ובמסננים שנבחרו.`:'אין מוצר עם מחיר בר השוואה בשתי התקופות שנבחרו. בדקו את תקופות ההשוואה ויחידות המידה.'):'לא נמצאו מוצרים העונים למסננים.'}),el('p',{className:'muted price-help'},'* מחיר אחרון הוא המחיר המשוקלל ביום הרכישה האחרון. כמות וסכום נטו כוללים החזרות; המחירים מחושבים רק מרכישות בסכום ובכמות חיוביים.'));
  }
  renderHistory(ctx){const products=sortProducts(ctx.visible,'name','asc'),p=products.find(p=>p.key===this.state.historyKey)||products[0];if(!p)return el(Panel,{title:'היסטוריית מחירים'},el(Empty,{text:'אין מוצרים להצגת היסטוריה במסננים הנוכחיים.'}));
   const rows=[...p.rows].sort((a,b)=>b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id))),page=pageIndex(this.state.historyPage,rows.length);
   return el(Panel,{title:'היסטוריית מחירים',sub:'מחירים ששולמו בפועל; ללא אומדן של ימים שלא נרכש בהם המוצר',action:btn(this.props.basket[p.key]?'פתיחת הסל':'הוספה לסל',()=>this.add(p),'button outline small')},
    select('מוצר',p.key,products.map(x=>opt(`${x.name} · ${x.merchant} · ${x.unit||'ללא יחידה'}`,x.key)),v=>this.setState({historyKey:v,historyPage:0})),
    el('div',{className:'price-mini-grid'},rowValue('יחידת מידה',unitLabel(p.unit)),rowValue('אמינות השוואה',unitComparisonLabel(p.comparisonStatus)),rowValue('מחיר ראשון (יום)',price(p.first)),rowValue('מחיר אחרון (יום)',price(p.last)),rowValue('מחיר מינימלי',price(p.min)),rowValue('מחיר מקסימלי',price(p.max)),rowValue('מחיר ממוצע',price(p.average)),rowValue('שינוי בין התקופות',change(p.change)),rowValue('מחיר בסיס',price(p.base.average)),rowValue('מחיר השוואה',price(p.current.average)),rowValue('כמות שנרכשה',quantity(p.bought)),rowValue('כמות שהוחזרה',quantity(p.returned))),
    p.inferredUnit&&warning('השוואת מוצר זה כוללת '+num(p.inferredRows)+' שורות ללא יחידה, לפי התאמה מדויקת של שם, מוקד וקבוצה.'),p.unit?el(HistoryChart,{points:monthlyPrices(p.rows)}):warning('אין גרף השוואת מחירים: יחידת המידה חסרה או אינה חד־משמעית. פירוט הרכישות נשמר להלן.'),
    el('p',{className:'muted price-help'},'כל נקודה מייצגת ממוצע משוקלל בחודש שבו נצפה מחיר. אין חיבור בין חודשים שאינם עוקבים. מספר קבלות עם מחיר תקין בתקופת הבסיס: '+num(p.base.pricedReceipts)+'; בתקופת ההשוואה: '+num(p.current.pricedReceipts)+'.'),
    table(['תאריך','קונה','כמות מדווחת','יחידה במקור','מחיר לכמות מדווחת','סכום נטו','מסמך','מקור'],rows.slice(page*PAGE,(page+1)*PAGE).map(t=>el('tr',{key:t.id},el('td',null,el('bdi',null,dateFmt(t.date))),el('td',null,t.buyer||'—'),el('td',null,t.quantity==null?'—':quantity(t.quantity)),el('td',null,unitLabel(t.unit)),el('td',null,price(paidUnitPrice(t))),el('td',null,price(-t.amount),t.kind==='refund'&&el('small',{className:'muted'},'החזר')),el('td',null,t.ref),el('td',null,btn('פרטי מקור',()=>this.props.onDrill(p.name,[t]),'button ghost small')))),'היסטוריית רכישות למוצר'),pagination(page,rows.length,p=>this.setState({historyPage:p})));
  }
  renderBasket(ctx){const result=compareBasket(ctx.visible,this.props.basket),{periods}=ctx,complete=result.lines.length>0&&result.missing===0;
   return el(Panel,{title:'סל הקניות שלי',sub:'אותם מוצרים ואותן כמויות בשתי התקופות. הסל נשמר בזיכרון במהלך השימוש הנוכחי.'},
    !result.lines.length?el(Empty,{text:'הוסיפו מוצרים מהטבלה כדי להשוות את עלות הסל.'}):el('div',{className:'stack'},
     table(['מוצר','כמות לסל','מחיר בסיס לפי יחידה','מחיר השוואה לפי יחידה','עלות בסיס','עלות השוואה','מצב',''],result.lines.map(line=>el('tr',{key:line.key},el('td',null,line.name,el('small',{className:'muted'},`${line.merchant} · ${unitLabel(line.unit)}`),line.inferredUnit&&el('small',{className:'price-assumption'},'הנחת יחידה')),el('td',null,el('input',{type:'number',className:'price-quantity',min:'0.001',max:100000,step:'any',value:line.quantity,'aria-label':`כמות ${line.name} ${line.merchant}`,'aria-invalid':!validBasketQuantity(line.quantity),onChange:e=>this.editQuantity(line.key,e.target.value)})),el('td',null,price(line.basePrice)),el('td',null,price(line.currentPrice)),el('td',null,price(line.base)),el('td',null,price(line.current)),el('td',null,line.comparable?(line.inferredUnit?'בר השוואה בהנחה':'בר השוואה'):!validBasketQuantity(line.quantity)?'כמות לא תקינה':unitComparisonLabel(line.comparisonStatus)),el('td',null,el('button',{type:'button',className:'button ghost small','aria-label':`הסרת ${line.name} מהסל`,onClick:()=>this.remove(line.key)},'הסרה')))),'סל מוצרים להשוואה'),
     el('div',{className:'price-mini-grid'},rowValue('עלות בסיס'+(complete?'':' — תת־סל'),result.matched?price(result.base):'—'),rowValue('עלות השוואה'+(complete?'':' — תת־סל'),result.matched?price(result.current):'—'),rowValue('הפרש כספי'+(complete?'':' — תת־סל'),result.matched?price(result.difference):'—'),rowValue(complete?'שינוי בעלות הסל':'שינוי בתת־הסל בלבד',change(result.change))),
     result.assumedMatched>0&&warning(`${num(result.assumedMatched)} מוצרים בסכום ההשוואה מבוססים על הנחת יחידת מידה שאישרתם, ולא על יחידה מפורשת בשתי התקופות.`),
     result.missing>0&&warning(`ל־${result.missing} מתוך ${result.lines.length} מוצרים חסר מחיר בר השוואה או כמות תקינה. שני הסכומים כוללים רק ${result.matched} מוצרים משותפים; אין להסיק מהם את עלות הסל המלא.`),
     el('p',{className:'muted price-help'},`${dateRangeLabel(periods.base)} מול ${dateRangeLabel(periods.current)} · הכמויות שהוזנו קבועות בשתי התקופות. המחירים הם ממוצעים משוקללים; עלות כל שורה מעוגלת לאגורה.`),btn('הוספת מוצרים',()=>this.setTab('all'),'button outline small')));
  }
  renderStores(ctx){const stores=ctx.all.merchants,first=stores.includes(this.state.stores[0])?this.state.stores[0]:stores[0]||'',second=stores.includes(this.state.stores[1])&&this.state.stores[1]!==first?this.state.stores[1]:stores.find(x=>x!==first)||'';
   // The cross-store tab owns its two merchant filters; all other filters remain.
   const {merchant,...filter}=ctx.filters;
   const rows=filterProductRows(ctx.detail,filter),products=filterCatalog(productCatalog(rows,ctx.periods.base,ctx.periods.current),filter),comparisons=compareStores(products,first,second),page=pageIndex(this.state.storePage,comparisons.length);
   return el(Panel,{title:'השוואת מוקדים',sub:'מחירים משוקללים בטווח הקנייה, על בסיס שם מוצר, קבוצה ויחידת מידה זהים בלבד'},stores.length<2?el(Empty,{text:'נדרש פירוט קניות משני מוקדים לפחות.'}):el('div',{className:'stack'},el('div',{className:'price-fields'},select('מוקד בסיס',first,stores.map(x=>opt(x)),v=>this.setState({stores:[v,second===v?stores.find(x=>x!==v):second],storePage:0})),select('מוקד להשוואה',second,stores.filter(x=>x!==first).map(x=>opt(x)),v=>this.setState({stores:[first,v],storePage:0}))),comparisons.length?el('div',{className:'stack'},table(['מוצר',first+' — מחיר',second+' — מחיר','הפרש','שינוי','קבלות בסיס','קבלות השוואה','מקור'],comparisons.slice(page*PAGE,(page+1)*PAGE).map(c=>el('tr',{key:c.key},el('td',null,c.name,el('small',{className:'muted'},c.category+' · '+unitLabel(c.unit))),el('td',null,price(c.first.average)),el('td',null,price(c.second.average)),el('td',null,price(c.difference)),el('td',null,change(c.change)),el('td',null,num(c.first.pricedReceipts)),el('td',null,num(c.second.pricedReceipts)),el('td',null,btn('פירוט',()=>this.props.onDrill(c.name+' — השוואת מוקדים',[...c.first.rows,...c.second.rows]),'button ghost small')))),'השוואת מחירים בין מוקדים'),pagination(page,comparisons.length,p=>this.setState({storePage:p}))):el(Empty,{text:'לא נמצאו מוצרים עם שם, קבוצה ויחידה זהים ומחיר נצפה בשני המוקדים.'}),warning('בחירת שני המוקדים כאן מחליפה את מסנן המוקד הכללי עבור טבלה זו. זיהוי לפי תיאור בדוח, ללא ברקוד; ייתכנו מבצעים, הבדלי אריזה או שמות קטועים.')));
  }
  render(){const ctx=this.getContext(),{visible}=ctx,{tab}=this.state;
   const rows=visible.flatMap(p=>p.rows),up=visible.filter(p=>p.change!==null&&p.change>0).length,down=visible.filter(p=>p.change!==null&&p.change<0).length,comparable=visible.filter(p=>p.change!==null).length;
   const assumed=visible.filter(p=>p.comparisonStatus==='assumed').length;const net=visible.reduce((s,p)=>s+p.net,0),basketCount=Object.keys(this.props.basket).length;
   return el('div',{className:'stack product-price-screen'},this.renderFilters(ctx),el('div',{className:'metrics price-metrics'},el(Metric,{title:'סך רכישות נטו',value:price(net),sub:`${num(rows.length)} שורות תנועה`,icon:'wallet',onClick:rows.length?()=>this.props.onDrill('רכישות מסוננות',rows):undefined}),el(Metric,{title:'מוצרים שונים',value:num(visible.length),sub:'לפי שם, מוקד, קבוצה ויחידה',icon:'list',onClick:()=>this.setTab('all')}),el(Metric,{title:'מוצרים שהתייקרו',value:num(up),sub:comparable?`${num(comparable)} מוצרים בני השוואה${assumed?' · '+num(assumed)+' בהנחה':''}`:'אין מחירים בני השוואה בתקופות שנבחרו',icon:'out',tone:'amber',onClick:()=>this.setTab('up')}),el(Metric,{title:'מוצרים שהוזלו',value:num(down),sub:`${num(visible.length-comparable)} ללא מחיר השוואה`,icon:'in',tone:'green',onClick:()=>this.setTab('down')})),
    el('div',{className:'price-tabs',role:'group','aria-label':'תצוגות ניתוח מחירים'},tabs.map(([key,title])=>tabButton(key,key==='basket'?`${title} (${basketCount})`:title,tab===key,()=>this.setTab(key)))),
    !comparable&&visible.length>0&&warning('אין מוצרים עם מחיר בר השוואה בשתי התקופות. בדקו את התאריכים, יחידות המידה ועדכון דוחות קיימים.'),tab==='history'?this.renderHistory(ctx):tab==='basket'?this.renderBasket(ctx):tab==='stores'?this.renderStores(ctx):this.renderCatalog(ctx),
    el('p',{className:'muted price-help'},'הניתוח משתמש רק בפירוט קניות שאוחד ואומת. שמות, קבוצות ויחידות נשמרים בנפרד; אין התאמה לפי דמיון שמות או המרת אריזות. מחיר ממוצע = סכום הרכישות התקינות חלקי כמותן, באותה יחידת מידה. אין השוואת מחיר מאומתת כאשר היחידה אינה ידועה. המחיר אינו מחיר מדף עדכני, אלא מחיר היסטורי ששולם.'));
  }
 }
 return ProductPrices;
}
