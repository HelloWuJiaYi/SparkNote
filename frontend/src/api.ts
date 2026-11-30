import type { Backup, Folder, Note, Todo, TodoPriority } from './types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers
  });

  if (!res.ok) {
    let message = `请求失败：${res.status}`;
    try {
      const body = await res.json();
      message = body.error || message;
    } catch {}
    throw new Error(message);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) return res.json();
  return res.text() as T;
}

export const api = {
  getTodos: () => request<Todo[]>('/api/todos', { signal: AbortSignal.timeout(15000) }),
  createTodo: (text: string, priority: TodoPriority) => request<Todo>('/api/todos', {
    method: 'POST', body: JSON.stringify({ text, priority }), signal: AbortSignal.timeout(15000)
  }),
  updateTodo: (task: Todo, patch: Partial<Pick<Todo, 'text' | 'completed' | 'priority'>>) => request<Todo>('/api/todos/' + task.id, {
    method: 'PATCH', body: JSON.stringify({ ...patch, revision: task.revision }), signal: AbortSignal.timeout(15000)
  }),
  deleteTodo: (task: Todo) => request<{ ok: boolean }>('/api/todos/' + task.id + '?revision=' + task.revision, {
    method: 'DELETE', signal: AbortSignal.timeout(15000)
  }),
  reorderTodos: (ids: string[]) => request<Todo[]>('/api/todos/reorder', {
    method: 'POST', body: JSON.stringify({ ids }), signal: AbortSignal.timeout(15000)
  }),
  bootstrap: () => request<{ folders: Folder[] }>('/api/bootstrap'),
  getNotes: () => request<Note[]>('/api/notes'),
  getNote: (id: string) => request<Note>(`/api/notes/${id}`),
  createFolder: (name: string, parent_id: string | null = null) => request<Folder>('/api/folders', { method: 'POST', body: JSON.stringify({ name, parent_id }) }),
  updateFolder: (id: string, payload: { name?: string; is_pinned?: boolean }) => request<Folder>(`/api/folders/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteFolder: (id: string) => request<{ ok: boolean }>(`/api/folders/${id}`, { method: 'DELETE' }),
  reorderFolders: (ids: string[], parent_id: string | null = null) => request<{ ok: boolean }>('/api/folders/reorder', { method: 'POST', body: JSON.stringify({ ids, parent_id }) }),
  createNote: (folder_id: string, title: string) => request<Note>('/api/notes', { method: 'POST', body: JSON.stringify({ folder_id, title }) }),
  updateNote: (id: string, payload: Partial<Pick<Note, 'title' | 'content' | 'folder_id' | 'is_pinned' | 'revision'>>) => request<Note>(`/api/notes/${id}`, { method: 'PATCH', body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) }),
  deleteNote: (id: string) => request<{ ok: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),
  reorderNotes: (folder_id: string, ids: string[]) => request<{ ok: boolean }>('/api/notes/reorder', { method: 'POST', body: JSON.stringify({ folder_id, ids }) }),
  search: (q: string) => request<Note[]>(`/api/search?q=${encodeURIComponent(q)}`),
  uploadImage: (file: File) => {
    const body = new FormData(); body.append('file', file);
    return request<{ public_url: string }>('/api/uploads/images', { method: 'POST', body });
  },
  importMarkdown: (id: string, file: File) => {
    const body = new FormData(); body.append('file', file);
    return request<Note>(`/api/notes/${id}/import-md`, { method: 'POST', body });
  },
  getBackups: () => request<Backup[]>('/api/backups'),
  createBackup: () => request<Backup>('/api/backups', { method: 'POST' }),
  deleteBackup: (id: string) => request<{ ok: boolean }>(`/api/backups/${id}`, { method: 'DELETE' })
};
export function downloadUrl(url: string) { window.location.href = url; }
