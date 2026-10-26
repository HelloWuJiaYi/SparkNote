import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Note, StatusState } from './types';

export type RegisterEditorSync = (sync: () => void) => () => void;
const SAVE_DELAY_MS = 400;
const MAX_SAVE_WAIT_MS = 2000;

export function useNoteSession(onSaved: (note: Note) => void, setStatus: (status: StatusState) => void) {
  const [note, setNote] = useState<Note | null>(null);
  const [dirty, setDirty] = useState(false);
  const current = useRef<Note | null>(null);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const pendingSince = useRef<number | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const editorSync = useRef<(() => void) | null>(null);
  const callbacks = useRef({ onSaved, setStatus });
  callbacks.current = { onSaved, setStatus };

  const registerEditorSync = useCallback<RegisterEditorSync>(sync => {
    editorSync.current = sync;
    return () => { if (editorSync.current === sync) editorSync.current = null; };
  }, []);

  const flush = useCallback(async () => {
    // Milkdown's change listener is debounced. Read its current document before
    // saving or navigating so the final keystrokes cannot be skipped.
    editorSync.current?.();
    while (saving.current) await saving.current;
    if (!current.current || savedVersion.current === version.current) return;
    const task = (async () => {
      while (current.current && savedVersion.current !== version.current) {
        const snapshot = current.current;
        const snapshotVersion = version.current;
        callbacks.current.setStatus({ kind: 'busy', text: '保存中…' });
        const saved = await api.updateNote(snapshot.id, {
          title: snapshot.title, content: snapshot.content, revision: snapshot.revision
        });
        // Accept the server revision while retaining any newer in-memory edits.
        current.current = { ...saved, title: current.current.title, content: current.current.content };
        savedVersion.current = snapshotVersion;
        editorSync.current?.();
        setNote(current.current);
        callbacks.current.onSaved(current.current);
        if (savedVersion.current === version.current) {
          pendingSince.current = null;
          setDirty(false);
          callbacks.current.setStatus({ kind: 'ok', text: '已保存' });
        }
      }
    })();
    saving.current = task;
    try { await task; }
    catch (error) {
      pendingSince.current = Date.now();
      callbacks.current.setStatus({ kind: 'error', text: '保存失败：' + (error as Error).message + '。内容尚未保存到服务器' });
      throw error;
    } finally { if (saving.current === task) saving.current = null; }
  }, []);

  const open = (next: Note | null) => {
    current.current = next;
    version.current = 0;
    savedVersion.current = 0;
    pendingSince.current = null;
    setNote(next);
    setDirty(false);
    callbacks.current.setStatus({ kind: 'ok', text: '已保存' });
  };

  const update = (patch: Partial<Pick<Note, 'title' | 'content'>>) => {
    if (!current.current) return;
    const next = { ...current.current, ...patch };
    if (next.title === current.current.title && next.content === current.current.content) return;
    if (pendingSince.current === null) pendingSince.current = Date.now();
    current.current = next;
    version.current += 1;
    setNote(next);
    setDirty(true);
    callbacks.current.onSaved(next);
    callbacks.current.setStatus({ kind: 'warning', text: '尚未保存' });
  };

  useEffect(() => {
    if (!dirty) return;
    const elapsed = Date.now() - (pendingSince.current ?? Date.now());
    const delay = Math.max(0, Math.min(SAVE_DELAY_MS, MAX_SAVE_WAIT_MS - elapsed));
    const timer = window.setTimeout(() => { void flush().catch(() => undefined); }, delay);
    return () => window.clearTimeout(timer);
  }, [note?.title, note?.content, dirty, flush]);

  useEffect(() => {
    const save = () => { void flush().catch(() => undefined); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') save(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      editorSync.current?.();
      if (savedVersion.current !== version.current) {
        event.preventDefault(); event.returnValue = '';
        save();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('blur', save);
    window.addEventListener('online', save);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('blur', save);
      window.removeEventListener('online', save);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flush]);

  return { note, dirty, update, flush, open, current, registerEditorSync };
}
