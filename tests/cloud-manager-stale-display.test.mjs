import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../cloud/cloud-manager-ui.mjs',import.meta.url),'utf8');
test('failed cloud refresh hides stale financial and station data',()=>{
 assert.match(ui,/catch\(e\)\{try\{session\.lock\(\)\}catch\(_\)\{\}el\('stations'\)\.replaceChildren\(\)/);
 assert.match(ui,/Cloud refresh failed — editing locked/);
 assert.match(ui,/Cloud totals unavailable until a successful refresh/);
 assert.match(ui,/No financial edits allowed/);
});
test('failed owner login clears any previous financial view',()=>{
 assert.match(ui,/client\?\.logout\(\);client=null;session=null;needsRefresh=false/);
 assert.match(ui,/el\('financialSummary'\)\.textContent='Sign in to view verified cloud totals\.'/);
});
