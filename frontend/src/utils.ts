export function absoluteTime(iso?: string | null) {
  if (!iso) return '-';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function relativeTime(iso?: string | null) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diff);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < minute) return '刚刚';
  if (abs < hour) return `${Math.floor(abs / minute)}分钟前`;
  if (abs < day) return `${Math.floor(abs / hour)}小时前`;
  if (abs < 30 * day) return `${Math.floor(abs / day)}天前`;
  return absoluteTime(iso).slice(0, 10);
}

export function unnamed(title?: string | null) {
  const t = String(title || '').trim();
  return t || '未命名';
}

export function classNames(...items: Array<string | false | undefined | null>) {
  return items.filter(Boolean).join(' ');
}

export function formatBytes(bytes?: number) {
  if (!bytes && bytes !== 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

export function draftKey(noteId: string) {
  return `sparknote:draft:${noteId}`;
}

export function loadDraft(noteId: string) {
  const raw = localStorage.getItem(draftKey(noteId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { title: string; content: string; saved_at: number };
  } catch {
    return null;
  }
}

export function saveDraft(noteId: string, title: string, content: string) {
  localStorage.setItem(draftKey(noteId), JSON.stringify({ title, content, saved_at: Date.now() }));
}

export function clearDraft(noteId: string) {
  localStorage.removeItem(draftKey(noteId));
}
