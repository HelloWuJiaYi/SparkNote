import crypto from 'node:crypto';

export function listTodos(db) {
  return db.prepare('SELECT * FROM todos ORDER BY sort_order ASC, created_at ASC, id ASC')
    .all().map(row => ({ ...row, completed: !!row.completed }));
}

function fail(statusCode, message) { const error = new Error(message); error.statusCode = statusCode; throw error; }
function taskById(db, id) {
  const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
  if (!row) fail(404, '任务不存在');
  return { ...row, completed: !!row.completed };
}
function taskText(value) {
  const text = value.trim();
  if (!text) fail(400, '任务内容不能为空');
  return text;
}
const priority = { type: 'string', enum: ['low', 'normal', 'urgent'] };
const text = { type: 'string', minLength: 1, maxLength: 2000 };
const revision = { type: 'integer', minimum: 1 };

export function registerTodoRoutes(app, db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      priority TEXT NOT NULL DEFAULT 'low' CHECK (priority IN ('low', 'normal', 'urgent')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_todos_order ON todos(sort_order, created_at);
  `);

  app.get('/api/todos', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return listTodos(db);
  });

  app.post('/api/todos', { schema: { body: {
    type: 'object', required: ['text'], additionalProperties: false,
    properties: { text, priority }
  } } }, async (request, reply) => {
    const id = 'todo_' + crypto.randomBytes(12).toString('hex');
    const now = new Date().toISOString();
    const position = db.prepare('SELECT COALESCE(MAX(sort_order), -10) + 10 AS position FROM todos').get().position;
    db.prepare(`INSERT INTO todos (id, text, priority, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, taskText(request.body.text), request.body.priority || 'low', position, now, now);
    reply.code(201);
    return taskById(db, id);
  });

  app.patch('/api/todos/:id', { schema: { body: {
    type: 'object', required: ['revision'], minProperties: 2, additionalProperties: false,
    properties: { text, priority, completed: { type: 'boolean' }, revision }
  } } }, async request => {
    const task = taskById(db, request.params.id);
    const patch = request.body;
    const nextText = patch.text === undefined ? task.text : taskText(patch.text);
    const result = db.prepare(`UPDATE todos SET text = ?, completed = ?, priority = ?,
      revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?`)
      .run(nextText, Number(patch.completed ?? task.completed), patch.priority ?? task.priority,
        new Date().toISOString(), task.id, patch.revision);
    if (!result.changes) fail(409, '这条任务已在其他窗口更新，请刷新后重试');
    return taskById(db, task.id);
  });

  app.delete('/api/todos/:id', { schema: { querystring: {
    type: 'object', required: ['revision'], properties: { revision }
  } } }, async request => {
    const task = taskById(db, request.params.id);
    const result = db.prepare('DELETE FROM todos WHERE id = ? AND revision = ?').run(task.id, request.query.revision);
    if (!result.changes) fail(409, '这条任务已在其他窗口更新，请刷新后重试');
    return { ok: true };
  });

  app.post('/api/todos/reorder', { schema: { body: {
    type: 'object', required: ['ids'], additionalProperties: false,
    properties: { ids: { type: 'array', uniqueItems: true, items: { type: 'string', minLength: 1 } } }
  } } }, async request => {
    const ids = request.body.ids;
    db.transaction(() => {
      const current = db.prepare('SELECT id FROM todos').all();
      const known = new Set(current.map(row => row.id));
      if (ids.length !== current.length || ids.some(id => !known.has(id))) {
        fail(409, '任务列表有更新，请刷新后重新排序');
      }
      const update = db.prepare('UPDATE todos SET sort_order = ? WHERE id = ?');
      ids.forEach((id, index) => update.run(index * 10, id));
    })();
    return listTodos(db);
  });
}
