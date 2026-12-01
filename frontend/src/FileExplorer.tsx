import { useEffect, useRef, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronRight, FilePlus2, FileText, FolderPlus, PanelLeftClose, Search, Star, X } from 'lucide-react';
import type { Folder, Note } from './types';
import { classNames, folderPath, MAX_FOLDER_DEPTH, unnamed } from './utils';
import { MenuButton } from './ui';
import { useSortDragFeedback } from './useSortDragFeedback';

export type Item = { kind: 'folder' | 'note'; id: string };
export type RenameTarget = Item & { name: string };
export type DropTarget = Item & { position: 'before' | 'after' | 'inside' };

type Props = {
  folders: Folder[]; notes: Note[]; expanded: string[]; activeNoteId?: string;
  rename: RenameTarget | null; busy: boolean; searchOpen: boolean; query: string; results: Note[]; searching: boolean;
  onQuery: (value: string) => void; onSearchToggle: () => void; onCollapse: () => void;
  onToggle: (folder: Folder) => void; onToggleAll: (expand: boolean) => void;
  onActivateFolder: (folder: Folder) => void; onOpenNote: (id: string) => void;
  onCreateFolder: (parentId?: string) => void; onCreateNote: (folderId?: string) => void;
  onStartRename: (target: RenameTarget) => void; onRename: (name: string) => Promise<boolean>; onCancelRename: () => void;
  onDelete: (item: Item) => void; onPin: (item: Item) => void; onMove: (note: Note) => void;
  onDrop: (item: Item, target: DropTarget) => void;
};

function NameInput({ target, onSave, onCancel }: { target: RenameTarget; onSave: (name: string) => Promise<boolean>; onCancel: () => void }) {
  const [name, setName] = useState(target.name);
  const ref = useRef<HTMLInputElement>(null);
  const finishing = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const finish = async () => {
    if (finishing.current) return;
    if (!name.trim()) { finishing.current = true; onCancel(); return; }
    finishing.current = true;
    if (!await onSave(name.trim())) { finishing.current = false; ref.current?.focus(); }
  };
  return <input ref={ref} name="item-name" className="tree-name-input" aria-label={target.kind === 'folder' ? '文件夹名称' : '笔记名称'} value={name} onChange={event => setName(event.target.value)} onClick={event => event.stopPropagation()} onBlur={() => void finish()} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); void finish(); } if (event.key === 'Escape') { finishing.current = true; onCancel(); } }} />;
}

export function FileExplorer(props: Props) {
  const { folders, notes, expanded, activeNoteId, rename, busy } = props;
  const [drag, setDrag] = useState<Item | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const foldersById = new Map(folders.map(folder => [folder.id, folder]));
  const foldersByParent = new Map<string | null, Folder[]>();
  const notesByFolder = new Map<string, Note[]>();
  for (const folder of folders) {
    const parent = folder.parent_id ?? null;
    const siblings = foldersByParent.get(parent) ?? [];
    siblings.push(folder);
    foldersByParent.set(parent, siblings);
  }
  for (const note of notes) {
    const siblings = notesByFolder.get(note.folder_id) ?? [];
    siblings.push(note);
    notesByFolder.set(note.folder_id, siblings);
  }
  const roots = foldersByParent.get(null) ?? [];
  const expandedIds = new Set(expanded);
  const canCollapse = roots.some(folder => expandedIds.has(folder.id));
  const toggleAllLabel = canCollapse ? '全部折叠' : '全部展开';
  const canDrop = (source: Item | null, target: Item) => {
    if (!source || source.id === target.id) return false;
    return source.kind === 'note' || (target.kind === 'folder' &&
      (foldersById.get(source.id)?.parent_id ?? null) === (foldersById.get(target.id)?.parent_id ?? null));
  };
  useSortDragFeedback(!!drag, target => {
    const row = target.closest<HTMLElement>('[data-tree-row]');
    const key = row?.dataset.treeRow;
    if (!key) return false;
    const [kind, id] = key.split(':');
    return canDrop(drag, { kind: kind === 'folder' ? 'folder' : 'note', id });
  }, () => setDrop(null), () => { setDrag(null); setDrop(null); });
  useEffect(() => { if (props.searchOpen) searchRef.current?.focus(); }, [props.searchOpen]);
  const isRenaming = (item: Item) => rename?.kind === item.kind && rename.id === item.id;
  const keyFor = (item: Item) => item.kind + ':' + item.id;
  const activateRow = (item: Item) => {
    if (isRenaming(item)) return;
    if (item.kind === 'note') props.onOpenNote(item.id);
    else {
      const folder = foldersById.get(item.id);
      if (folder) props.onActivateFolder(folder);
    }
  };
  const begin = (event: React.DragEvent, item: Item) => { if (busy || rename) { event.preventDefault(); return; } setDrag(item); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', keyFor(item)); };
  const over = (event: React.DragEvent<HTMLElement>, item: Item) => {
    if (!drag || !canDrop(drag, item)) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    setDrop({ ...item, position: drag.kind === 'note' && item.kind === 'folder' ? 'inside' : event.clientY < rect.top + rect.height / 2 ? 'before' : 'after' });
  };
  const finish = (event: React.DragEvent, item: Item) => {
    event.preventDefault(); event.stopPropagation();
    if (drag && drop && drop.id === item.id && canDrop(drag, item)) props.onDrop(drag, drop);
    setDrag(null); setDrop(null);
  };
  const dropClass = (item: Item) => drop?.id === item.id ? 'drop-' + drop.position : '';
  const keyboard = (event: React.KeyboardEvent<HTMLElement>, item: Item, name: string) => {
    if ((event.target as HTMLElement).closest('button, input')) return;
    if (event.key === 'F2') { event.preventDefault(); props.onStartRename({ ...item, name }); }
    if (event.key === 'Delete') { event.preventDefault(); props.onDelete(item); }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateRow(item); }
    if (item.kind === 'folder' && ((event.key === 'ArrowRight' && !expandedIds.has(item.id)) || (event.key === 'ArrowLeft' && expandedIds.has(item.id)))) { event.preventDefault(); const folder = foldersById.get(item.id); if (folder) props.onToggle(folder); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const rows = Array.from(event.currentTarget.closest('.explorer')?.querySelectorAll<HTMLElement>('[data-tree-row]') || []);
      const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]; next?.focus();
    }
  };
  const renderNote = (note: Note, search = false, level?: number) => {
    const item: Item = { kind: 'note', id: note.id };
    const path = search ? folderPath(foldersById, note.folder_id).map(folder => folder.name).join(' / ') || note.folder_name : undefined;
    return <div key={note.id} role={search ? 'listitem' : 'treeitem'} aria-level={level} aria-selected={activeNoteId === note.id} data-tree-row={keyFor(item)} tabIndex={0} title={unnamed(note.title)} className={classNames('tree-row note-row', search && 'search-result', activeNoteId === note.id && 'active', drag?.id === note.id && 'dragging', dropClass(item))} draggable={!search && !isRenaming(item) && !busy} onDragStart={event => begin(event, item)} onDragOver={event => over(event, item)} onDrop={event => finish(event, item)} onDragEnd={() => { setDrag(null); setDrop(null); }} onClick={() => activateRow(item)} onKeyDown={event => keyboard(event, item, unnamed(note.title))} onContextMenu={event => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>('.menu-wrap button')?.click(); }}>
      <FileText className="note-file-icon" size={15} strokeWidth={1.5} />{isRenaming(item) ? <NameInput key={keyFor(item)} target={rename!} onSave={props.onRename} onCancel={props.onCancelRename} /> : <span className="tree-label">{unnamed(note.title)}{path && <small title={path}>{path}</small>}</span>}{note.is_pinned && <Star size={11} className="pin-icon" />}<MenuButton><button onClick={() => props.onStartRename({ ...item, name: unnamed(note.title) })}>重命名</button><button onClick={() => props.onPin(item)}>{note.is_pinned ? '取消置顶' : '置顶'}</button><button onClick={() => props.onMove(note)}>移动到文件夹…</button><button className="danger-text" onClick={() => props.onDelete(item)}>删除</button></MenuButton>
    </div>;
  };
  const renderFolder = (folder: Folder, level: number) => {
    const item: Item = { kind: 'folder', id: folder.id };
    const childFolders = foldersByParent.get(folder.id) ?? [];
    const childNotes = notesByFolder.get(folder.id) ?? [];
    const open = expandedIds.has(folder.id);
    const groupId = 'folder-children-' + folder.id;
    return <div className="tree-folder" key={folder.id} role="none">
      <div role="treeitem" aria-label={folder.name} aria-level={level} aria-expanded={open} aria-owns={open ? groupId : undefined} tabIndex={0} data-tree-row={keyFor(item)} title={folder.name} className={classNames('tree-row folder-row', drag?.id === folder.id && 'dragging', dropClass(item))} draggable={!isRenaming(item) && !busy} onDragStart={event => begin(event, item)} onDragOver={event => over(event, item)} onDrop={event => finish(event, item)} onDragEnd={() => { setDrag(null); setDrop(null); }} onClick={() => activateRow(item)} onKeyDown={event => keyboard(event, item, folder.name)} onContextMenu={event => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>('.menu-wrap button')?.click(); }}>
        <button className="folder-chevron" tabIndex={-1} aria-label={(open ? '收起 ' : '展开 ') + folder.name} onClick={event => { event.stopPropagation(); props.onToggle(folder); }}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
        {isRenaming(item) ? <NameInput key={keyFor(item)} target={rename!} onSave={props.onRename} onCancel={props.onCancelRename} /> : <span className="tree-label">{folder.name}</span>}
        {folder.is_pinned && <Star size={11} className="pin-icon" />}
        <MenuButton>
          {level < MAX_FOLDER_DEPTH && <button onClick={() => props.onCreateFolder(folder.id)}>新建子文件夹</button>}
          <button onClick={() => props.onCreateNote(folder.id)}>新建笔记</button>
          <button onClick={() => props.onStartRename({ ...item, name: folder.name })}>重命名</button>
          <button onClick={() => props.onPin(item)}>{folder.is_pinned ? '取消置顶' : '置顶'}</button>
          <button className="danger-text" onClick={() => props.onDelete(item)}>删除</button>
        </MenuButton>
      </div>
      {open && <div id={groupId} role="group" className="folder-children">
        {childFolders.map(child => renderFolder(child, level + 1))}
        {childNotes.map(note => renderNote(note, false, level + 1))}
        {!childFolders.length && !childNotes.length && <div className="tree-empty-folder">空文件夹</div>}
      </div>}
    </div>;
  };
  return <aside className="explorer" aria-label="文件导航">
    <div className="explorer-header"><span>文件</span><button className="icon-btn" title="收起文件列表" aria-label="收起文件列表" onClick={props.onCollapse}><PanelLeftClose size={16} /></button></div>
    <div className="explorer-tools">
      <button className="icon-btn" title="新建文件夹" aria-label="新建文件夹" disabled={busy} onClick={() => props.onCreateFolder()}><FolderPlus size={18} /></button>
      <button className="icon-btn" title="新建笔记 (Ctrl+N)" aria-label="新建笔记" disabled={busy} onClick={() => props.onCreateNote()}><FilePlus2 size={18} /></button>
      <button className="icon-btn" title={toggleAllLabel} aria-label={toggleAllLabel} disabled={!roots.length || !!props.query.trim()} onClick={() => props.onToggleAll(!canCollapse)}>{canCollapse ? <ChevronsDownUp size={18} /> : <ChevronsUpDown size={18} />}</button>
      <button className={classNames('icon-btn', props.searchOpen && 'selected')} title="搜索笔记 (Ctrl+K)" aria-label="搜索笔记" onClick={props.onSearchToggle}><Search size={17} /></button>
    </div>
    {props.searchOpen && <div className="explorer-search"><Search size={14} /><input ref={searchRef} name="note-search" aria-label="搜索内容" placeholder="搜索笔记…" value={props.query} onChange={event => props.onQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') props.onSearchToggle(); }} /><button className="icon-btn" aria-label="关闭搜索" onClick={props.onSearchToggle}><X size={14} /></button></div>}
    <div className="explorer-scroll">
      {props.query.trim() ? <div role="list" aria-label="搜索结果">
        <div className="search-summary">{props.searching ? '搜索中…' : props.results.length + ' 篇笔记'}</div>
        {props.results.map(note => renderNote(note, true))}
        {!props.searching && !props.results.length && <p className="tree-empty">没有找到相关笔记</p>}
      </div> : <div role="tree" aria-label="文件夹和笔记">
        {roots.map(folder => renderFolder(folder, 1))}
        {!roots.length && <p className="tree-empty">点击上方按钮创建文件夹或笔记</p>}
      </div>}
    </div>
    <div className="explorer-footer"><FileText size={17} strokeWidth={1.5} aria-hidden="true" /><strong>SparkNote</strong><span>{notes.length} 篇笔记</span></div>
  </aside>;
}
