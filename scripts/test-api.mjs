import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = path.join(root, '.codex-tmp');
await fs.mkdir(tempRoot, { recursive: true });
const temp = await fs.mkdtemp(path.join(tempRoot, 'api-regression-'));
const listener = net.createServer();
listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const base = 'http://127.0.0.1:' + port;
const child = spawn(process.execPath, ['backend/src/server.js'], {
  cwd: root, windowsHide: true,
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'test', BASIC_AUTH_USER: '', BASIC_AUTH_PASS: '',
    DATA_DIR: path.join(temp, 'data'), UPLOAD_DIR: path.join(temp, 'uploads'), BACKUP_DIR: path.join(temp, 'backups'), LOG_DIR: path.join(temp, 'logs') },
  stdio: ['ignore', 'pipe', 'pipe']
});
let logs = ''; child.stdout.on('data', data => { logs += data; }); child.stderr.on('data', data => { logs += data; });
const exited = once(child, 'exit');
async function request(url, method = 'GET', body) {
  const options = { method };
  if (body instanceof FormData) options.body = body;
  else if (body !== undefined) { options.body = JSON.stringify(body); options.headers = { 'Content-Type': 'application/json' }; }
  const response = await fetch(base + url, options);
  assert.equal(response.ok, true, method + ' ' + url + ': ' + await response.clone().text());
  return response.headers.get('content-type')?.includes('application/json') ? response.json() : response;
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(base + '/api/health')).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(ready, 'Server failed to start: ' + logs);
  const bootstrap = await request('/api/bootstrap');
  assert.deepEqual(Object.keys(bootstrap), ['folders']);
  for (const url of ['/api/text-tags', '/api/color-tags', '/api/trash/clear']) assert.equal((await fetch(base + url)).status, 404);
  const first = await request('/api/folders', 'POST', { name: '运维' });
  const second = await request('/api/folders', 'POST', { name: '项目资料' });
  let a = await request('/api/notes', 'POST', { folder_id: first.id, title: 'PM2 使用文档' });
  let b = await request('/api/notes', 'POST', { folder_id: first.id, title: 'SQLite 使用文档' });
  a = await request('/api/notes/' + a.id, 'PATCH', { content: '初始正文 needle-content', revision: a.revision });
  assert.equal((await request('/api/notes')).find(note => note.id === a.id).content, '');
  assert.equal((await fetch(base + '/api/notes/' + a.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'stale', revision: a.revision - 1 }) })).status, 409);
  assert.equal((await request('/api/notes/' + a.id)).content, '初始正文 needle-content');
  assert.equal((await request('/api/search?q=needle-content'))[0].id, a.id);
  const revision = a.revision;
  await request('/api/notes/reorder', 'POST', { folder_id: first.id, ids: [b.id, a.id] });
  assert.equal((await request('/api/notes/' + a.id)).revision, revision, 'Sorting must not conflict with content autosave');
  a = await request('/api/notes/' + a.id, 'PATCH', { folder_id: second.id, title: '重命名笔记', revision });
  assert.equal(a.folder_id, second.id);
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5XsAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' }), 'shared.png');
  const image = await request('/api/uploads/images', 'POST', form);
  a = await request('/api/notes/' + a.id, 'PATCH', { content: '![shared](' + image.public_url + ')', revision: a.revision });
  b = await request('/api/notes/' + b.id, 'PATCH', { content: '![shared](' + image.public_url + ')', revision: b.revision });
  const md = await request('/api/notes/' + a.id + '/export.md');
  assert.doesNotMatch(await md.text(), /^(tags|colors):/m);
  const imported = new FormData(); imported.append('file', new Blob(['# 导入正文\n\n![shared](' + image.public_url + ')'], { type: 'text/markdown' }), 'note.md');
  a = await request('/api/notes/' + a.id + '/import-md', 'POST', imported);
  assert.match(a.content, /导入正文/);
  const backup = await request('/api/backups', 'POST');
  assert(backup.size_bytes > 0);
  assert.equal((await request('/api/backups')).length, 1);
  await request('/api/backups/' + backup.id, 'DELETE');
  assert.equal((await request('/api/backups')).length, 0);
  assert.equal((await request('/api/download/all.zip')).headers.get('content-type'), 'application/zip');
  await request('/api/folders/' + first.id, 'DELETE');
  assert.equal((await fetch(base + '/api/notes/' + b.id)).status, 404, 'Nonempty folder deletion must remove its notes');
  assert.equal((await request('/api/folders')).some(folder => folder.id === first.id), false);
  assert.equal((await fetch(base + image.public_url)).status, 200, 'Shared image must survive while another note references it');
  await request('/api/notes/' + a.id, 'DELETE');
  assert.equal((await fetch(base + '/api/notes/' + a.id)).status, 404);
  await assert.rejects(fs.access(image.file_path), 'Last-reference deletion should remove the image file');
  assert.equal((await fetch(base + '/api/notes/' + a.id + '/restore', { method: 'POST' })).status, 404);
  for (const folder of await request('/api/folders')) await request('/api/folders/' + folder.id, 'DELETE');
  const fallback = await request('/api/notes', 'POST', { title: '空空间中新建' });
  assert(fallback.folder_id);
  console.log('PASS: tag/bin removal; list/detail; revisions; search; rename/move/order; import/export; backup; permanent deletion; shared images; empty workspace.');
} finally {
  child.kill(); await exited;
  const resolved = path.resolve(temp);
  assert(resolved.startsWith(path.resolve(tempRoot) + path.sep));
  await fs.rm(resolved, { recursive: true, force: true });
}
