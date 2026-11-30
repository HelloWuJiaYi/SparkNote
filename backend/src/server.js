import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Database from 'better-sqlite3';
import archiver from 'archiver';
import { listTodos, registerTodoRoutes } from './todos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..', '..');
const MAX_FOLDER_DEPTH = 3;

function envPath(name, fallback) {
  const value = process.env[name];
  if (!value) return fallback;
  if (process.platform === 'win32' && value.startsWith('/')) return fallback;
  return value;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 4010),
  root: envPath('SPARKNOTE_ROOT', projectRoot),
  dataDir: envPath('DATA_DIR', path.join(projectRoot, 'data')),
  uploadDir: envPath('UPLOAD_DIR', path.join(projectRoot, 'uploads')),
  backupDir: envPath('BACKUP_DIR', path.join(projectRoot, 'data', 'backups')),
  logDir: envPath('LOG_DIR', path.join(projectRoot, 'logs')),
  publicUploadPrefix: process.env.PUBLIC_UPLOAD_PREFIX || '/uploads',
  maxImageMb: Number(process.env.MAX_IMAGE_MB || 10),
  basicUser: process.env.BASIC_AUTH_USER || '',
  basicPass: process.env.BASIC_AUTH_PASS || ''
};

for (const dir of [env.dataDir, env.uploadDir, env.backupDir, env.logDir, path.join(env.uploadDir, 'images')]) {
  fs.mkdirSync(dir, { recursive: true });
}

const dbPath = path.join(env.dataDir, 'sparknote.sqlite');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix) {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

function normalizeName(value, fallback = '未命名') {
  const v = String(value ?? '').trim();
  return v || fallback;
}

function boolInt(v) {
  return v ? 1 : 0;
}

function quoteLike(s) {
  return `%${String(s || '').toLowerCase()}%`;
}

function safeFileName(name) {
  return String(name || 'untitled')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+$/, '_')
    .slice(0, 80) || 'untitled';
}

function dateStamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
  if (!columns.includes(column)) {
    db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  }
}

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      folder_id TEXT NOT NULL,
      title TEXT,
      content TEXT NOT NULL DEFAULT '',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (folder_id) REFERENCES folders(id)
    );

    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      public_url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_images (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(note_id, image_id),
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
      FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL UNIQUE,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      checksum TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_folders_deleted ON folders(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_folders_updated ON folders(updated_at);
    CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
    CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at);
  `);

  ensureColumn('folders', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('folders', 'parent_id', 'TEXT REFERENCES folders(id) ON DELETE CASCADE');
  ensureColumn('notes', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_folders_sort ON folders(sort_order);
    CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);
    CREATE INDEX IF NOT EXISTS idx_notes_sort ON notes(folder_id, sort_order);
  `);

  const defaultFolder = db.prepare('SELECT * FROM folders WHERE is_default = 1').get();
  if (!defaultFolder) {
    const t = nowIso();
    db.prepare(`
      INSERT INTO folders (id, name, is_default, is_pinned, sort_order, created_at, updated_at)
      VALUES (?, ?, 1, 0, 999999, ?, ?)
    `).run(uid('folder'), '默认笔记', t, t);
  }
}

initDb();

function getDefaultFolder() {
  const activeDefault = db.prepare('SELECT * FROM folders WHERE is_default = 1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1').get();
  if (activeDefault) return activeDefault;

  const activeFolder = db.prepare(`
    SELECT * FROM folders
    WHERE deleted_at IS NULL AND parent_id IS NULL
    ORDER BY is_pinned DESC, sort_order ASC, updated_at DESC
    LIMIT 1
  `).get();
  if (activeFolder) return activeFolder;

  const t = nowIso();
  const id = uid('folder');
  db.prepare(`
    INSERT INTO folders (id, name, is_default, is_pinned, sort_order, created_at, updated_at)
    VALUES (?, ?, 1, 0, 999999, ?, ?)
  `).run(id, '未分类', t, t);
  return db.prepare('SELECT * FROM folders WHERE id = ?').get(id);
}

function normalizeEntity(row) {
  if (!row) return row;
  return { ...row, is_default: !!row.is_default, is_pinned: !!row.is_pinned };
}

function parseImageUrls(content) {
  const urls = new Set();
  const text = String(content || '');
  const md = /!\[[^\]]*\]\(([^)]+)\)/g;
  let m;
  while ((m = md.exec(text))) {
    const url = m[1].trim().replace(/^<|>$/g, '');
    if (url.includes('/uploads/images/')) urls.add(url);
  }
  const html = /<img[^>]+src=["']([^"']+)["']/gi;
  while ((m = html.exec(text))) {
    const url = m[1].trim();
    if (url.includes('/uploads/images/')) urls.add(url);
  }
  return [...urls];
}

function updateNoteImageRefs(noteId, content) {
  const urls = parseImageUrls(content);
  const del = db.prepare('DELETE FROM note_images WHERE note_id = ?');
  const find = db.prepare('SELECT id FROM images WHERE public_url = ? OR public_url = ?');
  const ins = db.prepare(`
    INSERT OR IGNORE INTO note_images (id, note_id, image_id, created_at)
    VALUES (?, ?, ?, ?)
  `);
  del.run(noteId);
  for (const url of urls) {
    const normalized = url.startsWith('http') ? new URL(url).pathname : url;
    const img = find.get(url, normalized);
    if (img) ins.run(uid('nimg'), noteId, img.id, nowIso());
  }
}

function removeUnusedImageRecordsForNote(noteId) {
  const imageIds = db.prepare('SELECT image_id FROM note_images WHERE note_id = ?').all(noteId).map(r => r.image_id);
  const paths = [];
  db.prepare('DELETE FROM note_images WHERE note_id = ?').run(noteId);
  const refCount = db.prepare(`
    SELECT COUNT(*) AS c
    FROM note_images ni
    JOIN notes n ON n.id = ni.note_id
    WHERE ni.image_id = ?
  `);
  const imageById = db.prepare('SELECT * FROM images WHERE id = ?');
  const delImage = db.prepare('DELETE FROM images WHERE id = ?');
  for (const imageId of imageIds) {
    const c = refCount.get(imageId).c;
    if (c === 0) {
      const img = imageById.get(imageId);
      if (img) {
        delImage.run(imageId);
        paths.push(img.file_path);
      }
    }
  }
  return paths;
}

function unlinkImageFiles(paths) {
  for (const file of paths) {
    try { fs.unlinkSync(file); } catch {}
  }
}

function getFolders() {
  const rows = db.prepare(`
    SELECT *
    FROM folders
    WHERE deleted_at IS NULL
    ORDER BY
      CASE WHEN is_pinned = 1 THEN 0 ELSE 1 END ASC,
      is_pinned DESC,
      sort_order ASC,
      updated_at DESC
  `).all();
  return rows.map(row => normalizeEntity(row));
}

function getNotes({ folderId, includeContent = false } = {}) {
  const params = [];
  let where = 'n.deleted_at IS NULL AND f.deleted_at IS NULL';
  if (folderId) {
    where += ' AND n.folder_id = ?';
    params.push(folderId);
  }
  const noteColumns = includeContent
    ? 'n.*'
    : `
      n.id,
      n.folder_id,
      n.title,
      '' AS content,
      n.is_pinned,
      n.sort_order,
      n.revision,
      n.created_at,
      n.updated_at,
      n.deleted_at
    `;
  const rows = db.prepare(`
    SELECT ${noteColumns}, f.name AS folder_name, f.deleted_at AS folder_deleted_at
    FROM notes n
    JOIN folders f ON f.id = n.folder_id
    WHERE ${where}
    ORDER BY n.is_pinned DESC, n.sort_order ASC, n.updated_at DESC
  `).all(...params);
  return rows.map(row => normalizeEntity(row));
}

function getNote(id) {
  const row = db.prepare(`
    SELECT n.*, f.name AS folder_name, f.deleted_at AS folder_deleted_at
    FROM notes n JOIN folders f ON f.id = n.folder_id
    WHERE n.id = ?
  `).get(id);
  return normalizeEntity(row);
}

function markdownExportForNote(note) {
  return [
    '---',
    `id: ${note.id}`,
    `folder: ${note.folder_name || ''}`,
    `created_at: ${note.created_at}`,
    `updated_at: ${note.updated_at}`,
    '---',
    '',
    `# ${normalizeName(note.title, '未命名')}`,
    '',
    note.content || ''
  ].join('\n');
}

async function createZip(zipPath, build) {
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    build(archive);
    archive.finalize();
  });
  return fs.statSync(zipPath);
}

function addDirectoryToArchive(archive, dir, dest) {
  if (fs.existsSync(dir)) {
    archive.directory(dir, dest);
  }
}

function makeAllDownloadZip(zipPath) {
  return createZip(zipPath, archive => {
    const folders = db.prepare('SELECT * FROM folders WHERE deleted_at IS NULL ORDER BY is_default ASC, name ASC').all();
    const foldersById = new Map(folders.map(folder => [folder.id, folder]));
    const exportPaths = new Map();
    const usedPaths = new Set();
    function exportPath(folder) {
      if (exportPaths.has(folder.id)) return exportPaths.get(folder.id);
      const parent = foldersById.get(folder.parent_id);
      const base = (parent ? exportPath(parent) + '/' : '') + safeFileName(folder.name);
      let folderPath = base;
      for (let suffix = 2; usedPaths.has(folderPath.toLowerCase()); suffix++) folderPath = base + '_' + suffix;
      usedPaths.add(folderPath.toLowerCase());
      exportPaths.set(folder.id, folderPath);
      return folderPath;
    }
    const todos = listTodos(db);
    const manifest = {
      todo_count: todos.length,
      product: 'SparkNote',
      exported_at: nowIso(),
      folder_count: folders.length,
      note_count: 0,
      image_count: db.prepare('SELECT COUNT(*) AS c FROM images').get().c
    };

    for (const folder of folders) {
      const folderName = exportPath(folder);
      archive.append('', { name: `SparkNote_Export/notes/${folderName}/`, type: 'directory' });
      const notes = getNotes({ folderId: folder.id, includeContent: true });
      for (const note of notes) {
        manifest.note_count++;
        const noteName = `${safeFileName(normalizeName(note.title, '未命名'))}_${note.id.slice(-6)}.md`;
        archive.append(markdownExportForNote(note), { name: `SparkNote_Export/notes/${folderName}/${noteName}` });
      }
    }

    archive.append(JSON.stringify(todos, null, 2), { name: 'SparkNote_Export/todos.json' });
    const priorityNames = { low: '待办', normal: '一般', urgent: '紧急' };
    const checklist = todos.map(task => '- [' + (task.completed ? 'x' : ' ') + '] ' + task.text.replace(/\r?\n/g, ' ') + ' · ' + priorityNames[task.priority]);
    archive.append('# 待办清单\n\n' + checklist.join('\n') + '\n', { name: 'SparkNote_Export/todos.md' });
    archive.append(JSON.stringify(manifest, null, 2), { name: 'SparkNote_Export/manifest.json' });
    addDirectoryToArchive(archive, path.join(env.uploadDir, 'images'), 'SparkNote_Export/assets/images');
  });
}

function makeBackupZip(zipPath, tempDbPath) {
  return createZip(zipPath, archive => {
    const manifest = {
      product: 'SparkNote',
      backup_at: nowIso(),
      db_file: 'sparknote.sqlite',
      upload_dir: 'uploads/images'
    };
    archive.file(tempDbPath, { name: 'data/sparknote.sqlite' });
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
    addDirectoryToArchive(archive, path.join(env.uploadDir, 'images'), 'uploads/images');
  });
}

function requireEntityExists(table, id) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) {
    const err = new Error('资源不存在');
    err.statusCode = 404;
    throw err;
  }
  return row;
}

function validateFolderParent(parentId) {
  if (parentId == null) return null;
  if (typeof parentId !== 'string' || !parentId.trim()) {
    throw Object.assign(new Error('无效的上级文件夹'), { statusCode: 400 });
  }
  const folder = requireEntityExists('folders', parentId);
  if (folder.deleted_at) throw Object.assign(new Error('上级文件夹不存在'), { statusCode: 404 });
  return folder.id;
}

const app = Fastify({
  logger: env.nodeEnv === 'development'
});

await app.register(cors, { origin: true });
await app.register(multipart, {
  limits: {
    fileSize: env.maxImageMb * 1024 * 1024
  }
});

app.addHook('onRequest', async (request, reply) => {
  if (!env.basicUser || !env.basicPass) return;

  const url = request.raw.url || '';
  if (url.startsWith('/uploads/')) return;

  const header = request.headers.authorization || '';
  const expected = `Basic ${Buffer.from(`${env.basicUser}:${env.basicPass}`).toString('base64')}`;
  if (header !== expected) {
    reply.header('WWW-Authenticate', 'Basic realm="SparkNote"');
    return reply.code(401).send('Authentication required');
  }
});

app.setErrorHandler((error, request, reply) => {
  const statusCode = error.statusCode || 500;
  reply.code(statusCode).send({
    error: error.message || '服务器错误',
    statusCode
  });
});

app.register(fastifyStatic, {
  root: env.uploadDir,
  prefix: '/uploads/'
});

const distDir = path.join(projectRoot, 'frontend', 'dist');
if (fs.existsSync(distDir)) {
  app.register(fastifyStatic, {
    root: distDir,
    prefix: '/',
    decorateReply: false
  });
}

app.get('/api/health', async () => ({
  ok: true,
  time: nowIso(),
  db: dbPath
}));

registerTodoRoutes(app, db);

app.get('/api/bootstrap', async () => ({ folders: getFolders() }));

app.get('/api/folders', async () => getFolders());

app.post('/api/folders', async request => {
  return db.transaction(() => {
    const parentId = validateFolderParent(request.body?.parent_id);
    if (parentId) {
      const depth = db.prepare(`
        WITH RECURSIVE ancestors(id, parent_id) AS (
          SELECT id, parent_id FROM folders WHERE id = ?
          UNION ALL
          SELECT f.id, f.parent_id FROM folders f JOIN ancestors a ON f.id = a.parent_id
        )
        SELECT COUNT(*) FROM ancestors
      `).pluck().get(parentId);
      if (depth >= MAX_FOLDER_DEPTH) throw Object.assign(new Error('文件夹最多支持三级'), { statusCode: 400 });
    }
    const t = nowIso();
    const id = uid('folder');
    db.prepare(`
      INSERT INTO folders (id, name, parent_id, is_default, is_pinned, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, 0, 0, ?, ?, ?)
    `).run(id, normalizeName(request.body?.name, '新文件夹'), parentId, -Date.now(), t, t);
    return normalizeEntity(requireEntityExists('folders', id));
  }).immediate();
});

app.patch('/api/folders/:id', async request => {
  const folder = requireEntityExists('folders', request.params.id);
  const t = nowIso();
  const name = request.body?.name !== undefined ? normalizeName(request.body.name, '未命名文件夹') : folder.name;
  const isPinned = request.body?.is_pinned !== undefined ? boolInt(request.body.is_pinned) : folder.is_pinned;

  const tx = db.transaction(() => {
    db.prepare('UPDATE folders SET name = ?, is_pinned = ?, updated_at = ? WHERE id = ?')
      .run(name, isPinned, t, folder.id);
  });
  tx();
  return normalizeEntity(db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id));
});


app.post('/api/folders/reorder', async request => {
  const ids = Array.isArray(request.body?.ids) ? request.body.ids : [];
  if (ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) {
    throw Object.assign(new Error('文件夹排序列表无效'), { statusCode: 400 });
  }
  const tx = db.transaction(() => {
    const parentId = validateFolderParent(request.body?.parent_id);
    const siblings = new Set(db.prepare('SELECT id FROM folders WHERE parent_id IS ? AND deleted_at IS NULL').pluck().all(parentId));
    if (ids.some(id => !siblings.has(id))) {
      throw Object.assign(new Error('只能对同一目录下的文件夹排序'), { statusCode: 409 });
    }
    const t = nowIso();
    const update = db.prepare('UPDATE folders SET sort_order = ?, updated_at = ? WHERE id = ?');
    ids.forEach((id, index) => update.run(index * 10, t, id));
  });
  tx.immediate();
  return { ok: true };
});

app.post('/api/folders/:id/pin', async request => {
  const folder = requireEntityExists('folders', request.params.id);
  db.prepare('UPDATE folders SET is_pinned = 1, updated_at = ? WHERE id = ?').run(nowIso(), folder.id);
  return normalizeEntity(db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id));
});

app.post('/api/folders/:id/unpin', async request => {
  const folder = requireEntityExists('folders', request.params.id);
  db.prepare('UPDATE folders SET is_pinned = 0, updated_at = ? WHERE id = ?').run(nowIso(), folder.id);
  return normalizeEntity(db.prepare('SELECT * FROM folders WHERE id = ?').get(folder.id));
});

app.delete('/api/folders/:id', async request => {
  const tx = db.transaction(() => {
    const folder = requireEntityExists('folders', request.params.id);
    const noteIds = db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT id FROM folders WHERE id = ?
        UNION ALL
        SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
      )
      SELECT n.id FROM notes n JOIN subtree s ON n.folder_id = s.id
    `).pluck().all(folder.id);
    const deleteNote = db.prepare('DELETE FROM notes WHERE id = ?');
    const paths = [];
    for (const id of noteIds) {
      for (const file of removeUnusedImageRecordsForNote(id)) paths.push(file);
      deleteNote.run(id);
    }
    db.prepare('DELETE FROM folders WHERE id = ?').run(folder.id);
    return paths;
  });
  unlinkImageFiles(tx.immediate());
  return { ok: true };
});

app.get('/api/notes', async request => getNotes({ folderId: request.query.folder_id }));

app.get('/api/notes/:id', async request => {
  const note = getNote(request.params.id);
  if (!note || note.deleted_at || note.folder_deleted_at) {
    const err = new Error('笔记不存在');
    err.statusCode = 404;
    throw err;
  }
  return note;
});

app.post('/api/notes', async request => {
  const folderId = request.body?.folder_id || getDefaultFolder().id;
  const folder = requireEntityExists('folders', folderId);
  if (folder.deleted_at) {
    const err = new Error('不能在已删除文件夹中创建笔记');
    err.statusCode = 400;
    throw err;
  }
  const t = nowIso();
  const id = uid('note');
  const sortOrder = Date.now() * -1;
  db.prepare(`
    INSERT INTO notes (id, folder_id, title, content, is_pinned, sort_order, revision, created_at, updated_at)
    VALUES (?, ?, ?, '', 0, ?, 1, ?, ?)
  `).run(id, folderId, request.body?.title || '', sortOrder, t, t);
  return getNote(id);
});

app.patch('/api/notes/:id', async request => {
  const note = requireEntityExists('notes', request.params.id);
  if (note.deleted_at) {
    const err = new Error('已删除的笔记不可编辑');
    err.statusCode = 400;
    throw err;
  }

  if (request.body?.revision !== undefined && Number(request.body.revision) !== Number(note.revision)) {
    const err = new Error('当前笔记在其他窗口有更新');
    err.statusCode = 409;
    throw err;
  }

  const folderId = request.body?.folder_id || note.folder_id;
  const folder = requireEntityExists('folders', folderId);
  if (folder.deleted_at) {
    const err = new Error('不能移动到已删除文件夹');
    err.statusCode = 400;
    throw err;
  }

  const next = {
    title: request.body?.title !== undefined ? String(request.body.title) : note.title,
    content: request.body?.content !== undefined ? String(request.body.content) : note.content,
    folder_id: folderId,
    is_pinned: request.body?.is_pinned !== undefined ? boolInt(request.body.is_pinned) : note.is_pinned
  };

  const t = nowIso();
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE notes
      SET title = ?, content = ?, folder_id = ?, is_pinned = ?, revision = revision + 1, updated_at = ?
      WHERE id = ?
    `).run(next.title, next.content, next.folder_id, next.is_pinned, t, note.id);

    if (request.body?.content !== undefined) updateNoteImageRefs(note.id, next.content);
  });
  tx();

  return getNote(note.id);
});


app.post('/api/notes/reorder', async request => {
  const folderId = request.body?.folder_id;
  const ids = Array.isArray(request.body?.ids) ? request.body.ids : [];
  if (!folderId) {
    const err = new Error('缺少 folder_id');
    err.statusCode = 400;
    throw err;
  }
  const t = nowIso();
  const update = db.prepare('UPDATE notes SET sort_order = ?, updated_at = ? WHERE id = ? AND folder_id = ? AND deleted_at IS NULL');
  const tx = db.transaction(() => {
    ids.forEach((id, index) => update.run(index * 10, t, id, folderId));
  });
  tx();
  return { ok: true };
});

app.post('/api/notes/:id/pin', async request => {
  const note = requireEntityExists('notes', request.params.id);
  db.prepare('UPDATE notes SET is_pinned = 1, updated_at = ?, revision = revision + 1 WHERE id = ?')
    .run(nowIso(), note.id);
  return getNote(note.id);
});

app.post('/api/notes/:id/unpin', async request => {
  const note = requireEntityExists('notes', request.params.id);
  db.prepare('UPDATE notes SET is_pinned = 0, updated_at = ?, revision = revision + 1 WHERE id = ?')
    .run(nowIso(), note.id);
  return getNote(note.id);
});

app.post('/api/notes/:id/move', async request => {
  const note = requireEntityExists('notes', request.params.id);
  const folderId = request.body?.folder_id;
  if (!folderId) {
    const err = new Error('缺少 folder_id');
    err.statusCode = 400;
    throw err;
  }
  const folder = requireEntityExists('folders', folderId);
  if (folder.deleted_at) {
    const err = new Error('不能移动到已删除文件夹');
    err.statusCode = 400;
    throw err;
  }
  db.prepare('UPDATE notes SET folder_id = ?, updated_at = ?, revision = revision + 1 WHERE id = ?')
    .run(folderId, nowIso(), note.id);
  return getNote(note.id);
});

app.delete('/api/notes/:id', async request => {
  const tx = db.transaction(() => {
    const note = requireEntityExists('notes', request.params.id);
    const paths = removeUnusedImageRecordsForNote(note.id);
    db.prepare('DELETE FROM notes WHERE id = ?').run(note.id);
    return paths;
  });
  unlinkImageFiles(tx.immediate());
  return { ok: true };
});

app.get('/api/search', async request => {
  const like = quoteLike(String(request.query.q || '').trim());
  const rows = db.prepare(`
    WITH RECURSIVE folder_paths(id, name, full_path) AS (
      SELECT id, name, name FROM folders WHERE parent_id IS NULL AND deleted_at IS NULL
      UNION ALL
      SELECT f.id, f.name, p.full_path || ' / ' || f.name
      FROM folders f JOIN folder_paths p ON f.parent_id = p.id WHERE f.deleted_at IS NULL
    )
    SELECT n.id, n.folder_id, n.title, '' AS content, n.is_pinned, n.sort_order,
      n.revision, n.created_at, n.updated_at, f.name AS folder_name
    FROM notes n JOIN folder_paths f ON f.id = n.folder_id
    WHERE n.deleted_at IS NULL
      AND (lower(n.title) LIKE ? OR lower(n.content) LIKE ? OR lower(f.full_path) LIKE ?)
    ORDER BY n.is_pinned DESC, n.updated_at DESC LIMIT 200
  `).all(like, like, like);
  return rows.map(normalizeEntity);
});

app.post('/api/uploads/images', async request => {
  const file = await request.file();
  if (!file) {
    const err = new Error('没有上传文件');
    err.statusCode = 400;
    throw err;
  }

  const allowed = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
  if (!allowed.has(file.mimetype)) {
    const err = new Error('仅支持 png/jpg/webp/gif 图片');
    err.statusCode = 400;
    throw err;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of file.file) {
    size += chunk.length;
    if (size > env.maxImageMb * 1024 * 1024) {
      const err = new Error(`单张图片不能超过 ${env.maxImageMb}MB`);
      err.statusCode = 400;
      throw err;
    }
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = db.prepare('SELECT * FROM images WHERE sha256 = ?').get(sha256);
  if (existing) return existing;

  const extMap = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif'
  };

  const d = new Date();
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dir = path.join(env.uploadDir, 'images', yyyy, mm);
  fs.mkdirSync(dir, { recursive: true });

  const fileName = `${sha256.slice(0, 24)}${extMap[file.mimetype] || '.img'}`;
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, buffer);

  const publicUrl = `${env.publicUploadPrefix}/images/${yyyy}/${mm}/${fileName}`;
  const id = uid('img');
  db.prepare(`
    INSERT INTO images (id, file_name, file_path, public_url, mime_type, size_bytes, sha256, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, fileName, filePath, publicUrl, file.mimetype, size, sha256, nowIso());

  return db.prepare('SELECT * FROM images WHERE id = ?').get(id);
});

app.get('/api/notes/:id/export.md', async (request, reply) => {
  const note = getNote(request.params.id);
  if (!note) {
    const err = new Error('笔记不存在');
    err.statusCode = 404;
    throw err;
  }
  const fileName = `${safeFileName(normalizeName(note.title, '未命名'))}_${dateStamp()}.md`;
  reply.header('Content-Type', 'text/markdown; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  return markdownExportForNote(note);
});

app.post('/api/notes/:id/import-md', async request => {
  const note = requireEntityExists('notes', request.params.id);
  const file = await request.file();
  if (!file) {
    const err = new Error('没有上传 Markdown 文件');
    err.statusCode = 400;
    throw err;
  }
  const chunks = [];
  for await (const chunk of file.file) chunks.push(chunk);
  const content = Buffer.concat(chunks).toString('utf8');
  const t = nowIso();
  db.prepare('UPDATE notes SET content = ?, updated_at = ?, revision = revision + 1 WHERE id = ?')
    .run(content, t, note.id);
  updateNoteImageRefs(note.id, content);
  return getNote(note.id);
});

app.get('/api/download/all.zip', async (request, reply) => {
  const fileName = `sparknote_download_${dateStamp()}.zip`;
  const zipPath = path.join(env.dataDir, fileName);
  await makeAllDownloadZip(zipPath);
  reply.header('Content-Type', 'application/zip');
  reply.header('Content-Disposition', `attachment; filename="${fileName}"`);
  return reply.send(fs.createReadStream(zipPath));
});

app.get('/api/backups', async () => {
  return db.prepare('SELECT * FROM backups ORDER BY version DESC').all();
});

app.post('/api/backups', async () => {
  const nextVersion = (db.prepare('SELECT COALESCE(MAX(version), 0) + 1 AS v FROM backups').get().v);
  const stamp = dateStamp();
  const fileName = `sparknote_backup_V${nextVersion}_${stamp}.zip`;
  const zipPath = path.join(env.backupDir, fileName);
  const tempDb = path.join(env.backupDir, `sparknote_backup_temp_${stamp}.sqlite`);

  const escaped = tempDb.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  const stat = await makeBackupZip(zipPath, tempDb);
  try { fs.unlinkSync(tempDb); } catch {}

  const checksum = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  const id = uid('backup');
  db.prepare(`
    INSERT INTO backups (id, version, file_name, file_path, size_bytes, checksum, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, nextVersion, fileName, zipPath, stat.size, checksum, nowIso());

  return db.prepare('SELECT * FROM backups WHERE id = ?').get(id);
});

app.get('/api/backups/:id/download', async (request, reply) => {
  const backup = requireEntityExists('backups', request.params.id);
  if (!fs.existsSync(backup.file_path)) {
    const err = new Error('备份文件不存在');
    err.statusCode = 404;
    throw err;
  }
  reply.header('Content-Type', 'application/zip');
  reply.header('Content-Disposition', `attachment; filename="${backup.file_name}"`);
  return reply.send(fs.createReadStream(backup.file_path));
});

app.delete('/api/backups/:id', async request => {
  const backup = requireEntityExists('backups', request.params.id);
  try {
    if (fs.existsSync(backup.file_path)) fs.unlinkSync(backup.file_path);
  } catch {}
  db.prepare('DELETE FROM backups WHERE id = ?').run(backup.id);
  return { ok: true };
});

app.setNotFoundHandler(async (request, reply) => {
  if (request.url.startsWith('/api/')) return reply.code(404).send({ error: '接口不存在' });
  const indexPath = path.join(distDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    reply.header('Content-Type', 'text/html; charset=utf-8');
    return reply.send(fs.createReadStream(indexPath));
  }
  return reply.type('text/html').send(`
    <h1>SparkNote backend is running</h1>
    <p>Build frontend first: <code>npm run build --prefix frontend</code></p>
  `);
});

try {
  await app.listen({ host: env.host, port: env.port });
  console.log(`SparkNote running on http://${env.host}:${env.port}`);
  console.log(`Database: ${dbPath}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
