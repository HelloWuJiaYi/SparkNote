import { useEffect, useRef, useState } from 'react';
import { ChevronsDownUp, ChevronDown, ChevronRight, FilePlus2, FileText, FolderPlus, NotebookPen, PanelLeftClose, Search, Star, X } from 'lucide-react';
import type { Folder, Note } from './types';
import { classNames, unnamed } from './utils';
import { MenuButton } from './ui';
import { useSortDragFeedback } from './useSortDragFeedback';

export type Item = { kind: 'folder' | 'note'; id: string };
export type RenameTarget = Item & { name: string };
export type DropTarget = Item & { position: 'before' | 'after' | 'inside' };

type Props = {
  folders: Folder[]; notes: Note[]; expanded: string[]; selected: Item | null; activeNoteId?: string;
  rename: RenameTarget | null; busy: boolean; searchOpen: boolean; query: string; results: Note[]; searching: boolean;
  onQuery: (value: string) => void; onSearchToggle: () => void; onCollapse: () => void;
  onToggle: (folder: Folder) => void; onCollapseAll: () => void; onSelect: (item: Item) => void;
  onCreateFolder: () => void; onCreateNote: (folderId?: string) => void;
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
  return <input ref={ref} className="tree-name-input" aria-label={target.kind === 'folder' ? '文件夹名称' : '笔记名称'} value={name} onChange={event => setName(event.target.value)} onClick={event => event.stopPropagation()} onBlur={() => void finish()} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); void finish(); } if (event.key === 'Escape') { finishing.current = true; onCancel(); } }} />;
}

export function FileExplorer(props: Props) {
  const { folders, notes, expanded, selected, activeNoteId, rename, busy } = props;
  const [drag, setDrag] = useState<Item | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useSortDragFeedback(!!drag, target => {
    const row = target.closest<HTMLElement>('[data-tree-row]');
    const key = row?.dataset.treeRow;
    if (!drag || !key || key === drag.kind + ':' + drag.id) return false;
    return !(drag.kind === 'folder' && key.startsWith('note:'));
  }, () => setDrop(null), () => { setDrag(null); setDrop(null); });
  useEffect(() => { if (props.searchOpen) searchRef.current?.focus(); }, [props.searchOpen]);
  const isRenaming = (item: Item) => rename?.kind === item.kind && rename.id === item.id;
  const keyFor = (item: Item) => item.kind + ':' + item.id;
  const selectedRow = (item: Item) => selected?.id === item.id && selected.kind === item.kind;
  const begin = (event: React.DragEvent, item: Item) => { if (busy || rename) { event.preventDefault(); return; } setDrag(item); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', keyFor(item)); };
  const over = (event: React.DragEvent<HTMLElement>, item: Item) => {
    if (!drag || drag.id === item.id || (drag.kind === 'folder' && item.kind === 'note')) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    setDrop({ ...item, position: drag.kind === 'note' && item.kind === 'folder' ? 'inside' : event.clientY < rect.top + rect.height / 2 ? 'before' : 'after' });
  };
  const finish = (event: React.DragEvent, item: Item) => {
    event.preventDefault(); event.stopPropagation();
    if (drag && drop && drop.id === item.id) props.onDrop(drag, drop);
    setDrag(null); setDrop(null);
  };
  const dropClass = (item: Item) => drop?.id === item.id ? 'drop-' + drop.position : '';
  const keyboard = (event: React.KeyboardEvent<HTMLElement>, item: Item, name: string) => {
    if ((event.target as HTMLElement).closest('button, input')) return;
    if (event.key === 'F2') { event.preventDefault(); props.onStartRename({ ...item, name }); }
    if (event.key === 'Delete') { event.preventDefault(); props.onDelete(item); }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); props.onSelect(item); }
    if (item.kind === 'folder' && ((event.key === 'ArrowRight' && !expanded.includes(item.id)) || (event.key === 'ArrowLeft' && expanded.includes(item.id)))) { event.preventDefault(); const folder = folders.find(row => row.id === item.id); if (folder) props.onToggle(folder); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const rows = Array.from(event.currentTarget.closest('.explorer')?.querySelectorAll<HTMLElement>('[data-tree-row]') || []);
      const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]; next?.focus();
    }
  };
  const renderNote = (note: Note, search = false) => {
    const item: Item = { kind: 'note', id: note.id };
    return <div key={note.id} role={search ? 'listitem' : 'treeitem'} aria-selected={activeNoteId === note.id} data-tree-row={keyFor(item)} tabIndex={0} title={unnamed(note.title)} className={classNames('tree-row note-row', search && 'search-result', activeNoteId === note.id && 'active', drag?.id === note.id && 'dragging', dropClass(item))} draggable={!search && !isRenaming(item) && !busy} onDragStart={event => begin(event, item)} onDragOver={event => over(event, item)} onDrop={event => finish(event, item)} onDragEnd={() => { setDrag(null); setDrop(null); }} onClick={() => { if (!isRenaming(item)) props.onSelect(item); }} onKeyDown={event => keyboard(event, item, unnamed(note.title))} onContextMenu={event => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>('.menu-wrap button')?.click(); }}>
      <FileText className="note-file-icon" size={15} strokeWidth={1.5} />{isRenaming(item) ? <NameInput key={keyFor(item)} target={rename!} onSave={props.onRename} onCancel={props.onCancelRename} /> : <span className="tree-label">{unnamed(note.title)}{search && <small>{note.folder_name}</small>}</span>}{note.is_pinned && <Star size={11} className="pin-icon" />}<MenuButton><button onClick={() => props.onStartRename({ ...item, name: unnamed(note.title) })}>重命名</button><button onClick={() => props.onPin(item)}>{note.is_pinned ? '取消置顶' : '置顶'}</button><button onClick={() => props.onMove(note)}>移动到文件夹…</button><button className="danger-text" onClick={() => props.onDelete(item)}>删除</button></MenuButton>
    </div>;
  };
  return <aside className="explorer" aria-label="文件导航">
    <div className="explorer-header"><span>文件</span><button className="icon-btn" title="收起文件列表" aria-label="收起文件列表" onClick={props.onCollapse}><PanelLeftClose size={16} /></button></div>
    <div className="explorer-tools"><button className="icon-btn" title="新建笔记 (Ctrl+N)" aria-label="新建笔记" disabled={busy} onClick={() => props.onCreateNote()}><FilePlus2 size={18} /></button><button className="icon-btn" title="新建文件夹" aria-label="新建文件夹" disabled={busy} onClick={props.onCreateFolder}><FolderPlus size={18} /></button><button className="icon-btn" title="全部折叠" aria-label="全部折叠" onClick={props.onCollapseAll}><ChevronsDownUp size={18} /></button><button className={classNames('icon-btn', props.searchOpen && 'selected')} title="搜索笔记 (Ctrl+K)" aria-label="搜索笔记" onClick={props.onSearchToggle}><Search size={17} /></button></div>
    {props.searchOpen && <div className="explorer-search"><Search size={14} /><input ref={searchRef} aria-label="搜索内容" placeholder="搜索笔记…" value={props.query} onChange={event => props.onQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') props.onSearchToggle(); }} /><button className="icon-btn" aria-label="关闭搜索" onClick={props.onSearchToggle}><X size={14} /></button></div>}
    <div className="explorer-scroll">{props.query.trim() ? <div role="list" aria-label="搜索结果"><div className="search-summary">{props.searching ? '搜索中…' : props.results.length + ' 篇笔记'}</div>{props.results.map(note => renderNote(note, true))}{!props.searching && !props.results.length && <p className="tree-empty">没有找到相关笔记</p>}</div> : <div role="tree" aria-label="文件夹和笔记">{folders.map(folder => {
      const item: Item = { kind: 'folder', id: folder.id };
      const children = notes.filter(note => note.folder_id === folder.id);
      const open = expanded.includes(folder.id);
      return <div className="tree-folder" key={folder.id}><div role="treeitem" aria-expanded={open} aria-selected={selectedRow(item)} tabIndex={0} data-tree-row={keyFor(item)} title={folder.name} className={classNames('tree-row folder-row', selectedRow(item) && 'active', drag?.id === folder.id && 'dragging', dropClass(item))} draggable={!isRenaming(item) && !busy} onDragStart={event => begin(event, item)} onDragOver={event => over(event, item)} onDrop={event => finish(event, item)} onDragEnd={() => { setDrag(null); setDrop(null); }} onClick={() => { if (!isRenaming(item)) { props.onSelect(item); props.onToggle(folder); } }} onKeyDown={event => keyboard(event, item, folder.name)} onContextMenu={event => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>('.menu-wrap button')?.click(); }}><button className="folder-chevron" tabIndex={-1} aria-label={(open ? '收起 ' : '展开 ') + folder.name} onClick={event => { event.stopPropagation(); props.onToggle(folder); }}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>{isRenaming(item) ? <NameInput key={keyFor(item)} target={rename!} onSave={props.onRename} onCancel={props.onCancelRename} /> : <span className="tree-label">{folder.name}</span>}{folder.is_pinned && <Star size={11} className="pin-icon" />}<MenuButton><button onClick={() => props.onCreateNote(folder.id)}>新建笔记</button><button onClick={() => props.onStartRename({ ...item, name: folder.name })}>重命名</button><button onClick={() => props.onPin(item)}>{folder.is_pinned ? '取消置顶' : '置顶'}</button><button className="danger-text" onClick={() => props.onDelete(item)}>删除</button></MenuButton></div>{open && <div role="group" className="folder-children">{children.map(note => renderNote(note))}{!children.length && <div className="tree-empty-folder">空文件夹</div>}</div>}</div>;
    })}{!folders.length && <p className="tree-empty">点击上方按钮创建文件夹或笔记</p>}</div>}</div>
    <div className="explorer-footer"><NotebookPen size={17} strokeWidth={1.5} aria-hidden="true" /><strong>SparkNote</strong><span>{notes.length} 篇笔记</span></div>
  </aside>;
}
