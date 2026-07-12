import type { Backup, ColorTag, Folder, Note, TextTag } from './types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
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
  bootstrap: () => request<{
    folders: Folder[];
    deleted_folders: Folder[];
    color_tags: ColorTag[];
    text_tags: TextTag[];
    default_folder: Folder;
  }>('/api/bootstrap'),

  getFolders: (deleted = false) => request<Folder[]>(`/api/folders?deleted=${deleted}`),
  createFolder: (name: string) => request<Folder>('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ name })
  }),
  updateFolder: (id: string, payload: Partial<{
    name: string;
    is_pinned: boolean;
    color_tag_ids: string[];
    text_tag_ids: string[];
  }>) => request<Folder>(`/api/folders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  }),
  pinFolder: (id: string, pinned: boolean) => request<Folder>(`/api/folders/${id}/${pinned ? 'pin' : 'unpin'}`, {
    method: 'POST'
  }),
  trashFolder: (id: string, mode: 'trash_all' | 'move_notes_to_default') => request<{ ok: boolean }>(`/api/folders/${id}/trash`, {
    method: 'POST',
    body: JSON.stringify({ mode })
  }),
  restoreFolder: (id: string) => request<{ ok: boolean }>(`/api/folders/${id}/restore`, { method: 'POST' }),
  hardDeleteFolder: (id: string) => request<{ ok: boolean }>(`/api/folders/${id}/hard`, { method: 'DELETE' }),
  reorderFolders: (ids: string[]) => request<{ ok: boolean }>('/api/folders/reorder', {
    method: 'POST',
    body: JSON.stringify({ ids })
  }),

  getNotes: (folderId?: string, deleted = false, includeDeletedFolders = false) => {
    const qs = new URLSearchParams();
    if (folderId) qs.set('folder_id', folderId);
    qs.set('deleted', String(deleted));
    qs.set('include_deleted_folders', String(includeDeletedFolders));
    return request<Note[]>(`/api/notes?${qs.toString()}`);
  },
  getNote: (id: string) => request<Note>(`/api/notes/${id}`),
  createNote: (folder_id: string, title = '') => request<Note>('/api/notes', {
    method: 'POST',
    body: JSON.stringify({ folder_id, title })
  }),
  updateNote: (id: string, payload: Partial<{
    title: string;
    content: string;
    folder_id: string;
    is_pinned: boolean;
    revision: number;
    color_tag_ids: string[];
    text_tag_ids: string[];
  }>) => request<Note>(`/api/notes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  }),
  pinNote: (id: string, pinned: boolean) => request<Note>(`/api/notes/${id}/${pinned ? 'pin' : 'unpin'}`, {
    method: 'POST'
  }),
  moveNote: (id: string, folder_id: string) => request<Note>(`/api/notes/${id}/move`, {
    method: 'POST',
    body: JSON.stringify({ folder_id })
  }),
  trashNote: (id: string) => request<{ ok: boolean }>(`/api/notes/${id}/trash`, { method: 'POST' }),
  restoreNote: (id: string) => request<Note>(`/api/notes/${id}/restore`, { method: 'POST' }),
  hardDeleteNote: (id: string) => request<{ ok: boolean }>(`/api/notes/${id}/hard`, { method: 'DELETE' }),
  clearTrash: () => request<{ ok: boolean }>('/api/trash/clear', { method: 'DELETE' }),
  reorderNotes: (folder_id: string, ids: string[]) => request<{ ok: boolean }>('/api/notes/reorder', {
    method: 'POST',
    body: JSON.stringify({ folder_id, ids })
  }),

  search: (payload: { q: string; color_tag_ids?: string[]; text_tag_ids?: string[] }) => {
    const qs = new URLSearchParams();
    qs.set('q', payload.q);
    if (payload.color_tag_ids?.length) qs.set('color_tag_ids', payload.color_tag_ids.join(','));
    if (payload.text_tag_ids?.length) qs.set('text_tag_ids', payload.text_tag_ids.join(','));
    return request<Note[]>(`/api/search?${qs.toString()}`);
  },

  getTextTags: () => request<TextTag[]>('/api/text-tags'),
  createTextTag: (name: string) => request<TextTag>('/api/text-tags', {
    method: 'POST',
    body: JSON.stringify({ name })
  }),
  updateTextTag: (id: string, name: string) => request<TextTag>(`/api/text-tags/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name })
  }),
  deleteTextTag: (id: string) => request<{ ok: boolean }>(`/api/text-tags/${id}`, { method: 'DELETE' }),

  getColorTags: () => request<ColorTag[]>('/api/color-tags'),
  updateColorTag: (id: string, name: string) => request<ColorTag>(`/api/color-tags/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name })
  }),

  uploadImage: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ id: string; public_url: string; url?: string; file_name: string; size_bytes: number; mime_type: string }>('/api/uploads/images', {
      method: 'POST',
      body: fd
    });
  },

  importMarkdown: async (noteId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<Note>(`/api/notes/${noteId}/import-md`, {
      method: 'POST',
      body: fd
    });
  },

  getBackups: () => request<Backup[]>('/api/backups'),
  createBackup: () => request<Backup>('/api/backups', { method: 'POST' }),
  deleteBackup: (id: string) => request<{ ok: boolean }>(`/api/backups/${id}`, { method: 'DELETE' })
};

export function downloadUrl(url: string) {
  window.location.href = url;
}
