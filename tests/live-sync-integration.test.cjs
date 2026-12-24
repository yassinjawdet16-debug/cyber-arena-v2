const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('index.html', 'utf8');
const inline = [...html.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi)]
  .map(match => match[1]).join('\n');
assert.ok(inline.length > 0, 'main app inline script must exist');

function section(start, end) {
  const a = inline.indexOf(start);
  assert.notEqual(a, -1, 'missing section start: ' + start);
  const b = inline.indexOf(end, a + start.length);
  assert.notEqual(b, -1, 'missing section end: ' + end);
  return inline.slice(a, b);
}

// Local save remains local-only: cloud writes must never be attached to every UI save.
const save = section('function save(){', 'function setStatus(');
assert.match(save, /localStorage\\.setItem/);
assert.doesNotMatch(save, /cloudAdapter|adapter\\.save|fetch\\s*\\(/);

// Realtime is read-only and only starts after an explicit baseline exists.
const live = section('function startLiveSync(){', 'async function cloudUpload()');
assert.match(live, /!cloudSession\\?\\.baseline/);
assert.match(live, /CyberArenaLiveSync\\.createReceiver/);
assert.match(live, /CyberArenaRealtime\\.createSubscription/);
assert.match(live, /cloudSession\\.realtime\\.start\\(\\)/);
assert.match(live, /hasPendingLocalEdits/);
assert.match(live, /pre_live_sync_/);
assert.match(live, /bridgeUrl:data\\.settings\\.bridgeUrl/);
assert.match(live, /bridgeToken:data\\.settings\\.bridgeToken/);

// Active sessions remain protected from snapshot upload, sync and recovery.
const upload = section('async function cloudUpload(){', 'async function cloudSync(){');
assert.match(upload, /Object\\.keys\\(data\\.active\\)\\.length/);
assert.match(upload, /End active sessions before cloud upload/);
const sync = section('async function cloudSync(){', 'async function cloudRecover(){');
assert.match(sync, /Object\\.keys\\(remote\\.payload\\.active\\|\\|\\{\\}\\)\\.length/);
assert.match(sync, /End active sessions before syncing/);
const recover = section('async function cloudRecover(){', 'function cloudSignOut(){');
assert.match(recover, /Object\\.keys\\(remote\\.payload\\.active\\|\\|\\{\\}\\)\\.length/);
assert.match(recover, /Object\\.keys\\(data\\.active\\)\\.length/);
assert.match(recover, /pre_cloud_restore_/);

// Sign-out stops both network components and leaves local data intact.
const signOut = section('function cloudSignOut(){', 'function toggleArenaMenu(');
assert.match(signOut, /cloudSession\\?\\.realtime\\)cloudSession\\.realtime\\.stop/);
assert.match(signOut, /cloudSession\\?\\.authSession\\)cloudSession\\.authSession\\.stop/);
assert.match(signOut, /Local data remains available/);

// Dependencies are loaded after the inline app code, in dependency order.
const scripts = ['cloud/cloud-sync.js', 'cloud/auth-session.js', 'cloud/live-sync.js', 'cloud/realtime-transport.js'];
let previous = -1;
for (const path of scripts) {
  const position = html.indexOf('src="./' + path + '"');
  assert.ok(position > previous, path + ' must load in the expected order');
  previous = position;
}

console.log('PASS live-sync app integration guards: local-only save, baseline-gated read-only receiver, active-session protections, recovery safety, sign-out and script order');
