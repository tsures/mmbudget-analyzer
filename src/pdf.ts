import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {sha256,type Page} from './parser.ts';
pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
export const pdfjsVersion=pdfjs.version;
const asset=(p:string)=>new URL(`${import.meta.env.BASE_URL}pdfjs/${p}/`,document.baseURI).href;
export async function readPdf(file:File,progress:(text:string)=>void):Promise<{id:string;pages:Page[]}>{
 if(!file.name.toLowerCase().endsWith('.pdf')||file.size<5||file.size>25*1024*1024)throw Error('נדרש PDF תקין עד 25 MB.');
 const data=new Uint8Array(await file.arrayBuffer());const id=await sha256(data);
 const task=pdfjs.getDocument({data,stopAtErrors:true,isEvalSupported:false,cMapUrl:asset('cmaps'),cMapPacked:true,standardFontDataUrl:asset('standard_fonts'),wasmUrl:asset('wasm'),iccUrl:asset('iccs')});
 const pages:Page[]=[];
 try{const doc=await task.promise;if(doc.numPages>500)throw Error('הקובץ חורג ממגבלת 500 עמודים.');for(let p=1;p<=doc.numPages;p++){
   progress(`${file.name} — ${p}/${doc.numPages}`);const page=await doc.getPage(p),viewport=page.getViewport({scale:1});
   if(page.rotate!==0)throw Error(`עמוד ${p} מסובב; נדרשת תבנית דוח מקורית.`);
   const content=await page.getTextContent();const items:Page['items']=[];
   for(const it of content.items){if(!('str' in it)||!it.str.trim())continue;const t=pdfjs.Util.transform(viewport.transform,it.transform);items.push({text:it.str,left:t[4],right:t[4]+Math.abs(it.width),y:t[5]-Math.abs(it.height)*.45,dir:it.dir})}
   pages.push({number:p,width:viewport.width,height:viewport.height,items});page.cleanup();await new Promise<void>(r=>requestAnimationFrame(()=>r()));
  }
  if(!pages.some(p=>p.items.length))throw Error('לא נמצאה שכבת טקסט בקובץ. OCR אינו נתמך.');
  return {id,pages};
 }finally{await task.destroy()}
}
