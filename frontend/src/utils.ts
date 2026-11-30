import type { Folder } from './types';

export const MAX_FOLDER_DEPTH = 3;

export function folderPath(folders: ReadonlyMap<string, Folder>, id?: string | null) {
  const path: Folder[] = [];
  while (id && path.length < MAX_FOLDER_DEPTH) {
    const folder = folders.get(id);
    if (!folder) break;
    path.push(folder);
    id = folder.parent_id;
  }
  return path.reverse();
}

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

// Remove drafts written by older versions. Note content is no longer persisted
// in browser storage; keep unrelated workspace preferences untouched.
export function removeLegacyNoteDrafts() {
  try {
    const keys = Object.keys(localStorage).filter(key => key.startsWith('sparknote:draft:'));
    keys.forEach(key => localStorage.removeItem(key));
  } catch { /* Storage access may be disabled by browser settings. */ }
}
