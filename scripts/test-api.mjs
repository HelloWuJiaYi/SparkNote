import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'backend', 'package.json'));
const Database = require('better-sqlite3');
const tempRoot = path.join(root, '.codex-tmp');
await fs.mkdir(tempRoot, { recursive: true });
const temp = await fs.mkdtemp(path.join(tempRoot, 'api-regression-'));
const dataDir = path.join(temp, 'data');
await fs.mkdir(dataDir);
const legacy = new Database(path.join(dataDir, 'sparknote.sqlite'));
try {
  legacy.exec(`
    CREATE TABLE folders (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
    );
    INSERT INTO folders (id, name, is_default, created_at, updated_at)
    VALUES ('legacy-folder', '迁移前目录', 1, '2026-01-01', '2026-01-01');
  `);
} finally { legacy.close(); }
const listener = net.createServer();
listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const base = 'http://127.0.0.1:' + port;
const child = spawn(process.execPath, ['backend/src/server.js'], {
  cwd: root, windowsHide: true,
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'test', BASIC_AUTH_USER: '', BASIC_AUTH_PASS: '',
    DATA_DIR: dataDir, UPLOAD_DIR: path.join(temp, 'uploads'), BACKUP_DIR: path.join(temp, 'backups'), LOG_DIR: path.join(temp, 'logs') },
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
function zipEntry(buffer, name) {
  let eocd = buffer.length - 22;
  while (eocd >= 0 && buffer.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert(eocd >= 0, 'ZIP directory not found');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const current = buffer.subarray(offset + 46, offset + 46 + nameLength).toString();
    if (current === name) {
      const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      const compressed = buffer.subarray(start, start + size);
      assert([0, 8].includes(method));
      return method === 8 ? inflateRawSync(compressed) : compressed;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  assert.fail('Missing ZIP entry: ' + name);
}
async function expectStatus(url, method, body, expected) {
  const response = await fetch(base + url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal(response.status, expected, await response.text());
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
  assert.equal(bootstrap.folders.find(folder => folder.id === 'legacy-folder').parent_id, null);
  for (const url of ['/api/text-tags', '/api/color-tags', '/api/trash/clear']) assert.equal((await fetch(base + url)).status, 404);
  const first = await request('/api/folders', 'POST', { name: '运维' });
  const second = await request('/api/folders', 'POST', { name: '项目资料' });
  const nested = await request('/api/folders', 'POST', { name: '数据库', parent_id: first.id });
  const sibling = await request('/api/folders', 'POST', { name: '辅助目录', parent_id: first.id });
  const deepest = await request('/api/folders', 'POST', { name: '备份', parent_id: nested.id });
  assert.equal(first.parent_id, null);
  assert.equal(nested.parent_id, first.id);
  assert.equal(deepest.parent_id, nested.id);
  await expectStatus('/api/folders', 'POST', { name: '第四级', parent_id: deepest.id }, 400);
  await expectStatus('/api/folders', 'POST', { name: '不存在的上级', parent_id: 'unknown' }, 404);
  await request('/api/folders/reorder', 'POST', { parent_id: first.id, ids: [nested.id, sibling.id] });
  await expectStatus('/api/folders/reorder', 'POST', { parent_id: nested.id, ids: [deepest.id, second.id] }, 409);
  assert.deepEqual((await request('/api/folders')).filter(folder => folder.parent_id === first.id).map(folder => folder.id), [nested.id, sibling.id]);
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
  b = await request('/api/notes/' + b.id, 'PATCH', { folder_id: deepest.id, revision: b.revision });
  assert.equal(b.folder_id, deepest.id);
  assert((await request('/api/search?q=运维')).some(note => note.id === b.id), 'Search must match ancestor names');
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
  assert.deepEqual(await request('/api/todos'), []);
  await expectStatus('/api/todos', 'POST', { text: '   ' }, 400);
  await expectStatus('/api/todos', 'POST', { text: 'invalid', priority: 'highest' }, 400);
  await expectStatus('/api/todos', 'POST', { text: 'x'.repeat(2001) }, 400);
  let todoA = await request('/api/todos', 'POST', { text: '待办任务 A' });
  const todoB = await request('/api/todos', 'POST', { text: '待办任务 B', priority: 'normal' });
  assert.equal(todoA.priority, 'low'); assert.equal(todoA.completed, false);
  todoA = await request('/api/todos/' + todoA.id, 'PATCH', { text: '修改后的待办', completed: true, priority: 'urgent', revision: todoA.revision });
  assert.equal(todoA.text, '修改后的待办'); assert.equal(todoA.completed, true); assert.equal(todoA.priority, 'urgent');
  assert.deepEqual((await request('/api/todos')).map(row => row.id), [todoA.id, todoB.id], 'Priority/completion must not implicitly reorder');
  await expectStatus('/api/todos/' + todoA.id, 'PATCH', { text: 'stale', revision: 1 }, 409);
  await expectStatus('/api/todos/' + todoA.id, 'PATCH', { text: 'missing revision' }, 400);
  await expectStatus('/api/todos/' + todoA.id, 'PATCH', { text: '   ', revision: todoA.revision }, 400);
  await expectStatus('/api/todos/' + todoA.id, 'PATCH', { priority: 'invalid', revision: todoA.revision }, 400);
  const todoRevision = todoA.revision;
  const sorted = await request('/api/todos/reorder', 'POST', { ids: [todoB.id, todoA.id] });
  assert.deepEqual(sorted.map(row => row.id), [todoB.id, todoA.id]);
  assert.equal(sorted.find(row => row.id === todoA.id).revision, todoRevision);
  await expectStatus('/api/todos/reorder', 'POST', { ids: [todoA.id, todoA.id] }, 400);
  await expectStatus('/api/todos/reorder', 'POST', { ids: [todoA.id] }, 409);
  await expectStatus('/api/todos/reorder', 'POST', { ids: [todoA.id, 'unknown'] }, 409);
  assert.deepEqual((await request('/api/todos')).map(row => row.id), [todoB.id, todoA.id], 'Invalid reorder must roll back');
  todoA = await request('/api/todos/' + todoA.id, 'PATCH', { completed: false, revision: todoA.revision });
  assert.equal(todoA.completed, false);
  todoA = await request('/api/todos/' + todoA.id, 'PATCH', { completed: true, revision: todoA.revision });
  await expectStatus('/api/todos/' + todoA.id + '?revision=1', 'DELETE', undefined, 409);
  await expectStatus('/api/todos/' + todoA.id, 'DELETE', undefined, 400);
  await request('/api/todos/' + todoB.id + '?revision=' + todoB.revision, 'DELETE');
  await expectStatus('/api/todos/' + todoB.id + '?revision=' + todoB.revision, 'DELETE', undefined, 404);
  assert.equal((await request('/api/todos')).length, 1);
  const backup = await request('/api/backups', 'POST');
  assert(backup.size_bytes > 0);
  const backupBytes = Buffer.from(await (await request('/api/backups/' + backup.id + '/download')).arrayBuffer());
  const backupDbPath = path.join(temp, 'restore-check.sqlite');
  await fs.writeFile(backupDbPath, zipEntry(backupBytes, 'data/sparknote.sqlite'));
  const restored = new Database(backupDbPath, { readonly: true });
  try {
    assert.equal(restored.prepare('SELECT text FROM todos WHERE id = ?').get(todoA.id).text, todoA.text);
    assert.equal(restored.prepare('SELECT parent_id FROM folders WHERE id = ?').get(deepest.id).parent_id, nested.id);
  }
  finally { restored.close(); }
  assert.equal((await request('/api/backups')).length, 1);
  await request('/api/backups/' + backup.id, 'DELETE');
  assert.equal((await request('/api/backups')).length, 0);
  const allDownload = await request('/api/download/all.zip');
  assert.equal(allDownload.headers.get('content-type'), 'application/zip');
  const exportBytes = Buffer.from(await allDownload.arrayBuffer());
  const todoExport = JSON.parse(zipEntry(exportBytes, 'SparkNote_Export/todos.json').toString());
  assert.equal(todoExport[0].id, todoA.id); assert.equal(todoExport[0].completed, true);
  assert.match(zipEntry(exportBytes, 'SparkNote_Export/todos.md').toString(), /- \[x\] 修改后的待办/);
  assert.match(zipEntry(exportBytes, 'SparkNote_Export/notes/运维/数据库/备份/SQLite 使用文档_' + b.id.slice(-6) + '.md').toString(), /SQLite 使用文档/);
  assert.equal(zipEntry(exportBytes, 'SparkNote_Export/notes/运维/辅助目录/').length, 0);
  assert.equal(JSON.parse(zipEntry(exportBytes, 'SparkNote_Export/manifest.json').toString()).todo_count, 1);
  await request('/api/folders/' + first.id, 'DELETE');
  assert.equal((await fetch(base + '/api/notes/' + b.id)).status, 404, 'Nonempty folder deletion must remove its notes');
  assert.equal((await request('/api/folders')).some(folder => [first.id, nested.id, deepest.id, sibling.id].includes(folder.id)), false);
  assert.equal((await fetch(base + image.public_url)).status, 200, 'Shared image must survive while another note references it');
  await request('/api/notes/' + a.id, 'DELETE');
  assert.equal((await fetch(base + '/api/notes/' + a.id)).status, 404);
  await assert.rejects(fs.access(image.file_path), 'Last-reference deletion should remove the image file');
  assert.equal((await fetch(base + '/api/notes/' + a.id + '/restore', { method: 'POST' })).status, 404);
  for (const folder of await request('/api/folders')) await request('/api/folders/' + folder.id, 'DELETE');
  const fallback = await request('/api/notes', 'POST', { title: '空空间中新建' });
  assert(fallback.folder_id);
  console.log('PASS: legacy migration; folder depth/reorder/search; nested export/deletion; note revisions/move/import; backup and shared images; empty workspace; todo CRUD/revisions/order/validation and backup/export.');
} finally {
  child.kill(); await exited;
  const resolved = path.resolve(temp);
  assert(resolved.startsWith(path.resolve(tempRoot) + path.sep));
  await fs.rm(resolved, { recursive: true, force: true });
}
