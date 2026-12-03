import fs from 'node:fs/promises';
import {runSyntheticSuite} from '../src/synthetic-suite.js';
import {auditReports,referenceList} from '../src/regression.js';
import {parsePages} from '../src/parser.ts';
const args=process.argv.slice(2);
if(args.length!==0&&args.length!==2){console.error('Usage: npm run regression -- [debug-PRIVATE.json initial-reports.json]');process.exit(2)}
const synthetic=await runSyntheticSuite();let audit=null;
if(args.length){
  try{
    const raw=JSON.parse(await fs.readFile(args[0],'utf8')).raw;
    const reference=referenceList(JSON.parse(await fs.readFile(args[1],'utf8')));
    if(!Array.isArray(raw))throw Error('Invalid debug file: raw array required');
    const reports=[],errors=[],seen=new Set();
    for(const r of raw){try{if(seen.has(r.id))throw Error('Duplicate file hash');seen.add(r.id);reports.push(await parsePages(r.pages,r.filename,r.id))}catch(e){errors.push({filename:r.filename,error:e.message})}}
    audit=auditReports(reference,reports,errors);
  }catch(e){console.error(e.message);process.exit(2)}
}
const blocking=synthetic.criticalFailures>0||!!audit&&(!audit.strictFinancialParity||audit.textReview||audit.dataChecks.some(c=>!c.ok)||audit.extras.length>0);
const status=blocking?'NOT_READY':!audit?'INCOMPLETE':'REFERENCE_AND_SYNTHETIC_PASS';
console.log(JSON.stringify({version:4,mode:audit?'debug-replay':'synthetic-only',status,synthetic,audit,limitations:['Replay starts from PDF.js text coordinates; file decoding and browser runtime are not retested.','No independent-family, storage, network, PWA or deployment validation.']},null,2));
process.exitCode=synthetic.criticalFailures||audit&&blocking?1:0;
