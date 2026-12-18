import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('Supabase write RPC blocks revisions beyond JavaScript safe integer range',async()=>{
 const sql=await readFile(new URL('../supabase/001_cloud_state.sql',import.meta.url),'utf8');
 assert.match(sql,/v_revision\s*>=\s*9007199254740991/);
 assert.match(sql,/Cloud revision limit reached; writes are blocked/);
});
