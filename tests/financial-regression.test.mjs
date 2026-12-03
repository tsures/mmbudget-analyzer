import test from 'node:test';
import assert from 'node:assert/strict';
import {runSyntheticSuite} from '../src/synthetic-suite.js';
const suite=await runSyntheticSuite();
for(const r of suite.results)test(`${r.id}: ${r.title}`,()=>{assert.equal(r.status,'PASS',JSON.stringify({expected:r.expected,actual:r.actual,error:r.error}));});
