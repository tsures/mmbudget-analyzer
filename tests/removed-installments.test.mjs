import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';
import {consolidate,analytics} from '../src/engine.js';

// Inspect the element tree without adding a DOM or React runtime dependency.
const React={Component:class{constructor(props){this.props=props;}},
  createElement:(type,props,...children)=>({type,props:props||{},children})};
const App=createApp(React,{});
function titles(node,result=[]){
  if(!node||typeof node!=='object')return result;
  if(node.props?.title)result.push(node.props.title);
  for(const child of node.children||[])titles(child,result);
  return result;
}
for(const mode of ['ledger','detail']){
  test(`UI ${mode}: no future obligations or installment panels; historical analysis retained`,()=>{
    const app=new App({});
    app.state.filter.mode=mode;
    const data=consolidate([]),a=analytics(data,app.state.filter);
    const overview=titles(app.renderOverview(a,data));
    const advanced=titles(app.renderAnalytics(a,data));
    assert.ok(![...overview,...advanced].some(t=>/התחייבויות עתידיות|תשלומים עתידיים|פריסת תשלומים/.test(t)));
    for(const t of ['הוצאות קבועות משוערות','הפקדות לחיסכון אישי','יתרת חיסכון אישי'])assert.ok(overview.includes(t),t);
    assert.ok(!advanced.includes('תחזית הוצאות'));
    for(const t of ['השוואת הוצאות בין תקופות','תשלומים חוזרים','השוואת חודשים עוקבים','מגמה חודשית'])assert.ok(advanced.includes(t),t);
  });
}
