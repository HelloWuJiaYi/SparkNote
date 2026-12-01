import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCheck, FileText, Settings } from 'lucide-react';
import { api } from './api';
import type { Folder, Note, StatusState } from './types';
import { FileExplorer, type DropTarget, type Item, type RenameTarget } from './FileExplorer';
import { WorkspaceEditor } from './WorkspaceEditor';
import { TodoWorkspace } from './TodoWorkspace';
import { SettingsModal } from './SettingsModal';
import { Dialog } from './ui';
import { useNoteSession } from './useNoteSession';
import { classNames, folderPath, MAX_FOLDER_DEPTH, unnamed } from './utils';

function readStored<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}
function uniqueName(base: string, names: string[]) {
  const used = new Set(names);
  if (!used.has(base)) return base;
  for (let i = 1; ; i += 1) if (!used.has(base + ' ' + i)) return base + ' ' + i;
}
function ordered<T extends { is_pinned: boolean; sort_order?: number; updated_at: string }>(rows: T[]) {
  return [...rows].sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || (a.sort_order || 0) - (b.sort_order || 0) || b.updated_at.localeCompare(a.updated_at));
}

export function App() {
  const [workspace, setWorkspace] = useState<'notes' | 'todos'>(() => readStored<'notes' | 'todos'>('sparknote:workspace', 'notes') === 'todos' ? 'todos' : 'notes');
  const [todoBusy, setTodoBusy] = useState(false);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [folderId, setFolderId] = useState('');
  const [expanded, setExpanded] = useState<string[]>(() => readStored('sparknote:expanded-folders', []));
  const [collapsed, setCollapsed] = useState(() => readStored('sparknote:explorer-collapsed', false));
  const [width, setWidth] = useState(() => Math.max(220, Math.min(480, Number(readStored('sparknote:explorer-width', 300)) || 300)));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rename, setRename] = useState<RenameTarget | null>(null);
  const [deleting, setDeleting] = useState<(Item & { name: string; folderIds: string[]; noteIds: string[] }) | null>(null);
  const [moving, setMoving] = useState<Note | null>(null);
  const [moveFolderId, setMoveFolderId] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Note[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState<StatusState>({ kind: 'busy', text: '正在加载…' });
  const [resetKey, setResetKey] = useState(0);
  const foldersById = useMemo(() => new Map(folders.map(folder => [folder.id, folder])), [folders]);
  const locked = useRef(false);
  const resizeCleanup = useRef<(() => void) | null>(null);
  const updateSummary = (saved: Note) => {
    const row = { ...saved, content: '' };
    setNotes(previous => previous.some(note => note.id === row.id) ? previous.map(note => note.id === row.id ? row : note) : [...previous, row]);
    setResults(previous => previous.map(note => note.id === row.id ? row : note));
  };
  const session = useNoteSession(updateSummary, setStatus);

  const refresh = async () => {
    const [data, rows] = await Promise.all([api.bootstrap(), api.getNotes()]);
    setFolders(data.folders); setNotes(rows);
    return { folders: data.folders, notes: rows };
  };
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [data, rows] = await Promise.all([api.bootstrap(), api.getNotes()]);
        if (!active) return;
        setFolders(data.folders); setNotes(rows); setFolderId(data.folders.find(folder => folder.parent_id == null)?.id || '');
        const lastId = localStorage.getItem('sparknote:last-note');
        const previous = rows.find(note => note.id === lastId);
        if (previous) {
          const detail = await api.getNote(previous.id);
          if (!active) return;
          session.open(detail); setFolderId(detail.folder_id);
          const path = folderPath(new Map(data.folders.map(folder => [folder.id, folder])), detail.folder_id);
          setExpanded(ids => [...new Set([...ids, ...path.map(folder => folder.id)])]);
        } else setStatus({ kind: 'ok', text: '已就绪' });
      } catch (error) { if (active) setStatus({ kind: 'error', text: (error as Error).message }); }
      finally { if (active) setBusy(false); }
    })();
    return () => { active = false; resizeCleanup.current?.(); };
  }, []);
  useEffect(() => { localStorage.setItem('sparknote:workspace', JSON.stringify(workspace)); }, [workspace]);
  useEffect(() => { localStorage.setItem('sparknote:expanded-folders', JSON.stringify(expanded)); }, [expanded]);
  useEffect(() => { localStorage.setItem('sparknote:explorer-collapsed', JSON.stringify(collapsed)); }, [collapsed]);
  useEffect(() => { localStorage.setItem('sparknote:explorer-width', JSON.stringify(width)); }, [width]);
  useEffect(() => {
    if (session.note) localStorage.setItem('sparknote:last-note', session.note.id);
  }, [session.note?.id]);
  useEffect(() => {
    let active = true;
    if (!query.trim()) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const timer = window.setTimeout(() => {
      api.search(query).then(rows => { if (active) setResults(rows); }).catch(error => { if (active) setStatus({ kind: 'error', text: error.message }); }).finally(() => { if (active) setSearching(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, notes]);

  const run = async (action: () => Promise<void>) => {
    if (locked.current || busy) return false;
    locked.current = true; setBusy(true);
    try { await action(); return true; }
    catch (error) { setStatus({ kind: 'error', text: (error as Error).message }); return false; }
    finally { locked.current = false; setBusy(false); }
  };
  const switchWorkspace = (next: 'notes' | 'todos') => {
    if (todoBusy || busy) return;
    if (next === workspace) { setSettingsOpen(false); setCollapsed(false); return; }
    void run(async () => {
      await session.flush();
      if (next === 'notes' && session.current.current) {
        const saved = await api.getNote(session.current.current.id);
        session.open(saved); updateSummary(saved);
      }
      setWorkspace(next); setSettingsOpen(false); setCollapsed(false);
    });
  };
  const reveal = (id: string) => {
    const path = folderPath(foldersById, id);
    setExpanded(ids => [...new Set([...ids, ...path.map(folder => folder.id)])]);
  };
  const toggleFolder = (folder: Folder) => {
    setExpanded(ids => ids.includes(folder.id) ? ids.filter(id => id !== folder.id) : [...ids, folder.id]);
  };
  const resetSearch = () => { setQuery(''); setSearchOpen(false); };
  const openNote = (id: string) => run(async () => {
    await session.flush();
    if (session.current.current?.id !== id) session.open(await api.getNote(id));
    const note = session.current.current!;
    setFolderId(note.folder_id); reveal(note.folder_id);
    if (window.innerWidth <= 700) setCollapsed(true);
  });
  const closeNote = () => run(async () => {
    await session.flush(); session.open(null); localStorage.removeItem('sparknote:last-note');
  });
  const createFolder = (parentId: string | null = null) => run(async () => {
    if (parentId && folderPath(foldersById, parentId).length >= MAX_FOLDER_DEPTH) throw new Error('文件夹最多支持三级');
    await session.flush(); resetSearch(); setCollapsed(false);
    const siblingNames = folders.filter(row => (row.parent_id ?? null) === parentId).map(row => row.name);
    const folder = await api.createFolder(uniqueName('新文件夹', siblingNames), parentId);
    setFolders(rows => [folder, ...rows]); setFolderId(folder.id);
    if (parentId) reveal(parentId);
    setExpanded(ids => [...ids, folder.id]);
    setRename({ kind: 'folder', id: folder.id, name: folder.name });
    setStatus({ kind: 'ok', text: '文件夹已创建' });
  });
  const createNote = (targetFolderId?: string) => run(async () => {
    await session.flush(); resetSearch(); setCollapsed(false);
    let target = targetFolderId || folderId || folders[0]?.id;
    if (!target || !folders.some(row => row.id === target)) {
      const folder = await api.createFolder('默认笔记'); setFolders(rows => [...rows, folder]); target = folder.id;
    }
    const name = uniqueName('未命名', notes.filter(row => row.folder_id === target).map(row => unnamed(row.title)));
    const note = await api.createNote(target, name);
    updateSummary(note); session.open(note); setFolderId(target); reveal(target);
    setRename({ kind: 'note', id: note.id, name });
  });
  const commitRename = async (name: string) => {
    if (!rename) return true;
    const target = rename;
    return run(async () => {
      await session.flush();
      if (target.kind === 'folder') {
        const folder = await api.updateFolder(target.id, { name });
        setFolders(rows => rows.map(row => row.id === folder.id ? folder : row));
      } else {
        const note = await api.getNote(target.id);
        const saved = await api.updateNote(target.id, { title: name, revision: note.revision });
        updateSummary(saved); if (session.current.current?.id === saved.id) session.open(saved);
      }
      setRename(current => current?.id === target.id ? null : current); setStatus({ kind: 'ok', text: '名称已更新' });
    });
  };
  const askDelete = (item: Item) => {
    const name = item.kind === 'folder' ? foldersById.get(item.id)?.name : unnamed(notes.find(row => row.id === item.id)?.title);
    const folderIds = item.kind === 'folder' ? folders.filter(folder =>
      folderPath(foldersById, folder.id).some(ancestor => ancestor.id === item.id)).map(folder => folder.id) : [];
    const folderSet = new Set(folderIds);
    const noteIds = item.kind === 'folder' ? notes.filter(row => folderSet.has(row.folder_id)).map(row => row.id) : [item.id];
    setDeleting({ ...item, name: name || '未命名', folderIds, noteIds });
  };
  const deleteItem = () => run(async () => {
    if (!deleting) return;
    await session.flush();
    if (deleting.kind === 'folder') await api.deleteFolder(deleting.id); else await api.deleteNote(deleting.id);
    if (session.current.current && deleting.noteIds.includes(session.current.current.id)) {
      session.open(null); localStorage.removeItem('sparknote:last-note');
    }
    const folderSet = new Set(deleting.folderIds);
    const noteSet = new Set(deleting.noteIds);
    if (deleting.kind === 'folder') {
      setFolders(rows => rows.filter(row => !folderSet.has(row.id)));
      setExpanded(ids => ids.filter(id => !folderSet.has(id)));
      if (folderSet.has(folderId)) {
        setFolderId(foldersById.get(deleting.id)?.parent_id ?? folders.find(row => row.parent_id == null && !folderSet.has(row.id))?.id ?? '');
      }
    }
    setNotes(rows => rows.filter(row => !noteSet.has(row.id)));
    setDeleting(null); setStatus({ kind: 'ok', text: '已永久删除' });
  });
  const pin = (item: Item) => run(async () => {
    await session.flush();
    if (item.kind === 'folder') {
      const row = folders.find(folder => folder.id === item.id)!;
      const saved = await api.updateFolder(row.id, { is_pinned: !row.is_pinned });
      setFolders(rows => rows.map(folder => folder.id === saved.id ? saved : folder));
    } else {
      const row = await api.getNote(item.id);
      const saved = await api.updateNote(row.id, { is_pinned: !row.is_pinned, revision: row.revision });
      updateSummary(saved); if (session.current.current?.id === saved.id) session.open(saved);
    }
  });
  const moveNote = async (id: string, target: string) => {
    const note = await api.getNote(id);
    if (note.folder_id === target) return note;
    const saved = await api.updateNote(id, { folder_id: target, revision: note.revision });
    updateSummary(saved);
    if (session.current.current?.id === id) { session.open(saved); setFolderId(target); }
    reveal(target); return saved;
  };
  const showMove = (note: Note) => { setMoving(note); setMoveFolderId(note.folder_id); };
  const confirmMove = () => run(async () => {
    if (!moving) return;
    await session.flush(); await moveNote(moving.id, moveFolderId); setMoving(null); setStatus({ kind: 'ok', text: '笔记已移动' });
  });
  const dropItem = (item: Item, target: DropTarget) => run(async () => {
    await session.flush();
    if (item.id === target.id) return;
    if (item.kind === 'folder') {
      const source = foldersById.get(item.id);
      const destination = foldersById.get(target.id);
      if (!source || !destination || source.parent_id !== destination.parent_id) throw new Error('只能对同一目录下的文件夹排序');
      if (source.is_pinned !== destination.is_pinned) throw new Error('置顶文件夹只能在置顶区域内排序');
      const rows = ordered(folders.filter(folder => folder.parent_id === source.parent_id));
      const remaining = rows.filter(row => row.id !== item.id).map(row => row.id);
      remaining.splice(remaining.indexOf(target.id) + (target.position === 'after' ? 1 : 0), 0, item.id);
      await api.reorderFolders(remaining, source.parent_id);
    } else if (target.kind === 'folder') await moveNote(item.id, target.id);
    else {
      const targetNote = notes.find(note => note.id === target.id)!;
      const sourceNote = notes.find(note => note.id === item.id)!;
      if (sourceNote.is_pinned !== targetNote.is_pinned) throw new Error('置顶笔记只能在置顶区域内排序');
      await moveNote(item.id, targetNote.folder_id);
      const ids = ordered(notes.filter(note => note.folder_id === targetNote.folder_id && note.id !== item.id)).map(note => note.id);
      ids.splice(ids.indexOf(target.id) + (target.position === 'after' ? 1 : 0), 0, item.id);
      await api.reorderNotes(targetNote.folder_id, ids);
    }
    await refresh(); setStatus({ kind: 'ok', text: '位置已更新' });
  });
  const importMarkdown = (file: File) => run(async () => {
    const note = session.current.current;
    if (!note || !confirm('导入 Markdown 会替换当前正文，是否继续？')) return;
    await session.flush(); const saved = await api.importMarkdown(note.id, file);
    session.open(saved); updateSummary(saved); setResetKey(key => key + 1);
  });
  const upload = async (file: File) => {
    try { const image = await api.uploadImage(file); return image.public_url; }
    catch (error) { setStatus({ kind: 'error', text: (error as Error).message }); throw error; }
  };
  const resize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault(); event.currentTarget.focus(); const start = event.clientX; const initial = width;
    const move = (next: PointerEvent) => setWidth(Math.min(480, Math.max(220, Math.min(window.innerWidth - 320, initial + next.clientX - start))));
    const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); document.body.classList.remove('resizing'); resizeCleanup.current = null; };
    resizeCleanup.current?.(); resizeCleanup.current = end;
    document.body.classList.add('resizing'); window.addEventListener('pointermove', move); window.addEventListener('pointerup', end);
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 'n') { event.preventDefault(); if (workspace === 'notes') void createNote(); else document.querySelector<HTMLInputElement>('[aria-label="新任务内容"]')?.focus(); }
      if (event.key.toLowerCase() === 'k' && !(event.target as HTMLElement)?.closest('.milkdown')) { event.preventDefault(); if (workspace === 'notes') { setCollapsed(false); setSearchOpen(true); } else document.querySelector<HTMLInputElement>('[aria-label="查找待办"]')?.focus(); }
      if (event.key.toLowerCase() === 's') { event.preventDefault(); if (workspace === 'notes') void session.flush().catch(() => undefined); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });

  return <div className={classNames('app-shell', collapsed && 'explorer-collapsed')} style={{ '--explorer-width': width + 'px' } as React.CSSProperties}>
    <nav className="activity-bar" aria-label="功能">
      <button className={classNames('activity-button', workspace === 'notes' && !settingsOpen && 'active')} title="笔记" aria-label="笔记" aria-pressed={workspace === 'notes' && !settingsOpen} disabled={busy || todoBusy} onClick={() => switchWorkspace('notes')}><FileText aria-hidden="true" /></button>
      <button className={classNames('activity-button', workspace === 'todos' && !settingsOpen && 'active')} title="待办" aria-label="待办" aria-pressed={workspace === 'todos' && !settingsOpen} disabled={busy || todoBusy} onClick={() => switchWorkspace('todos')}><ClipboardCheck aria-hidden="true" /></button>
      <div className="activity-footer"><button className={classNames('activity-button', settingsOpen && 'active')} title="设置" aria-label="设置" aria-pressed={settingsOpen} disabled={busy || todoBusy} onClick={() => setSettingsOpen(true)}><Settings aria-hidden="true" /></button></div>
    </nav>
    {workspace === 'notes' && !collapsed && <FileExplorer
      folders={ordered(folders)} notes={ordered(notes)} expanded={expanded}
      activeNoteId={session.note?.id} rename={rename} busy={busy} searchOpen={searchOpen}
      query={query} results={results} searching={searching} onQuery={setQuery}
      onSearchToggle={() => { setQuery(''); setSearchOpen(value => !value); }} onCollapse={() => setCollapsed(true)}
      onToggle={toggleFolder}
      onToggleAll={open => setExpanded(open ? folders.map(folder => folder.id) : [])}
      onActivateFolder={folder => { setFolderId(folder.id); toggleFolder(folder); }}
      onOpenNote={id => void openNote(id)}
      onCreateFolder={id => void createFolder(id)} onCreateNote={id => void createNote(id)}
      onStartRename={setRename} onRename={commitRename} onCancelRename={() => setRename(null)}
      onDelete={askDelete} onPin={item => void pin(item)} onMove={showMove} onDrop={(item, target) => void dropItem(item, target)}
    />}
    {!collapsed && <div className="explorer-resizer" role="separator" aria-label="调整文件列表宽度" aria-orientation="vertical" aria-valuenow={width} aria-valuemin={220} aria-valuemax={480} tabIndex={0} onPointerDown={resize} onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setWidth(value => Math.max(220, Math.min(480, value + (event.key === 'ArrowRight' ? 10 : -10)))); } }} />}
    {workspace === 'notes' ? <WorkspaceEditor note={session.note} folderPath={folderPath(foldersById, session.note?.folder_id)} status={status} dirty={session.dirty} busy={busy} resetKey={resetKey} onChange={session.update} registerEditorSync={session.registerEditorSync} onUpload={upload} onImport={file => void importMarkdown(file)} onClose={() => void closeNote()} onDelete={() => session.note && askDelete({ kind: 'note', id: session.note.id })} onMove={() => session.note && showMove(session.note)} /> : <TodoWorkspace collapsed={collapsed} onCollapse={() => setCollapsed(true)} onBusyChange={setTodoBusy} />}
    {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} setStatus={setStatus} />}
    {deleting && <Dialog title={deleting.kind === 'folder' ? '删除文件夹' : '删除笔记'} onClose={() => { if (!busy) setDeleting(null); }}>
      <p className="dialog-message">
        确定永久删除“{deleting.name}”{deleting.kind === 'folder' &&
          `及其中的 ${deleting.folderIds.length > 1 ? (deleting.folderIds.length - 1) + ' 个子文件夹和 ' : ''}${deleting.noteIds.length} 篇笔记`}？此操作无法撤销。
      </p>
      <div className="modal-actions"><button className="secondary-btn" disabled={busy} onClick={() => setDeleting(null)}>取消</button><button className="danger-btn" disabled={busy} onClick={() => void deleteItem()}>{busy ? '删除中…' : '永久删除'}</button></div>
    </Dialog>}
    {moving && <Dialog title="移动笔记" onClose={() => { if (!busy) setMoving(null); }}><label className="form-label">将“{unnamed(moving.title)}”移动到<select name="destination-folder" value={moveFolderId} onChange={event => setMoveFolderId(event.target.value)}>{folders.map(folder => <option value={folder.id} key={folder.id}>{folderPath(foldersById, folder.id).map(segment => segment.name).join(' / ')}</option>)}</select></label><div className="modal-actions"><button className="secondary-btn" disabled={busy} onClick={() => setMoving(null)}>取消</button><button className="primary-btn" disabled={busy || moveFolderId === moving.folder_id} onClick={() => void confirmMove()}>移动</button></div></Dialog>}
  </div>;
}
