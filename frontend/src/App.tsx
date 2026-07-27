import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  FileDown,
  FileInput,
  FolderPlus,
  GripVertical,
  Home,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { api, downloadUrl } from './api';
import type { Backup, ColorTag, Folder, Mode, Note, StatusState, TextTag } from './types';
import { absoluteTime, classNames, clearDraft, formatBytes, loadDraft, relativeTime, saveDraft, unnamed } from './utils';

const MilkdownEditor = React.lazy(() =>
  import('./MilkdownEditor').then(module => ({ default: module.MilkdownEditor }))
);

function StatusCenter({ status }: { status: StatusState }) {
  return (
    <div className={classNames('status-center', `status-${status.kind}`)} role="status" aria-live="polite">
      <div className="status-light" aria-hidden="true" />
      <div className="status-message">{status.text}</div>
    </div>
  );
}

function TagBadges({ textTags, colorTags, compact = false }: { textTags?: TextTag[]; colorTags?: ColorTag[]; compact?: boolean }) {
  const hasTags = (textTags?.length || 0) + (colorTags?.length || 0) > 0;
  if (!hasTags) return <div className="tag-line muted-line">无标签</div>;
  return (
    <div className={classNames('tag-line', compact && 'compact')}>
      {(colorTags || []).map(c => <span className="color-dot" key={c.id} style={{ background: c.color_value }} title={c.name} />)}
      {(textTags || []).map(t => <span className="text-badge" key={t.id}>{t.name}</span>)}
    </div>
  );
}

function TimeLine({ left, right }: { left?: string | null; right?: string | null }) {
  return (
    <div className="time-line">
      <span>{absoluteTime(left)}</span>
      <span>{relativeTime(right || left)}</span>
    </div>
  );
}

type DragState = {
  id: string;
  insertIndex: number | null;
  height: number;
};

function dropIndexFromPointer(event: React.DragEvent<HTMLElement>, draggedId: string) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-sortable-id]'))
    .filter(item => item.dataset.sortableId !== draggedId);
  const nextIndex = items.findIndex(item => {
    const rect = item.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2;
  });
  return nextIndex < 0 ? items.length : nextIndex;
}

function constrainDropIndex<T extends { id: string; is_pinned: boolean }>(rows: T[], draggedId: string, insertIndex: number) {
  const dragged = rows.find(row => row.id === draggedId);
  if (!dragged) return insertIndex;
  const remaining = rows.filter(row => row.id !== draggedId);
  const pinnedCount = remaining.filter(row => row.is_pinned).length;
  return dragged.is_pinned
    ? Math.min(insertIndex, pinnedCount)
    : Math.max(insertIndex, pinnedCount);
}

function reorderAtIndex<T extends { id: string }>(rows: T[], draggedId: string, insertIndex: number) {
  const fromIndex = rows.findIndex(row => row.id === draggedId);
  if (fromIndex < 0) return rows;
  const next = [...rows];
  const [dragged] = next.splice(fromIndex, 1);
  next.splice(Math.max(0, Math.min(insertIndex, next.length)), 0, dragged);
  return next;
}

function DragPlaceholder({ height, kind }: { height: number; kind: 'folder' | 'note' }) {
  return (
    <div
      className="drag-placeholder"
      style={{ height }}
      data-drag-placeholder={kind}
      aria-hidden="true"
    >
      <span>{kind === 'folder' ? '文件夹将移动到这里' : '笔记将移动到这里'}</span>
    </div>
  );
}

function renderSortableRows<T extends { id: string }>(
  rows: T[],
  drag: DragState | null,
  kind: 'folder' | 'note',
  renderRow: (row: T, index: number, dragging: boolean) => React.ReactElement
) {
  if (!drag) return rows.map((row, index) => renderRow(row, index, false));
  if (drag.insertIndex === null) {
    return rows.map((row, index) => renderRow(row, index, row.id === drag.id));
  }

  const rendered: React.ReactNode[] = [];
  let availableIndex = 0;
  rows.forEach((row, index) => {
    const dragging = row.id === drag.id;
    if (!dragging && drag.insertIndex === availableIndex) {
      rendered.push(<DragPlaceholder key={`${kind}-drag-placeholder`} height={drag.height} kind={kind} />);
    }
    rendered.push(renderRow(row, index, dragging));
    if (!dragging) availableIndex += 1;
  });
  if (drag.insertIndex >= availableIndex) {
    rendered.push(<DragPlaceholder key={`${kind}-drag-placeholder`} height={drag.height} kind={kind} />);
  }
  return rendered;
}


function MenuButton({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const menuWidth = 138;
    const nextLeft = Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.right - menuWidth));
    const nextTop = Math.max(12, Math.min(window.innerHeight - 148, rect.bottom + 6));
    const nextPos = { top: nextTop, left: nextLeft };
    setPos(nextPos);
    return nextPos;
  };

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (updatePosition()) setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const reposition = () => updatePosition();
    document.addEventListener('mousedown', close);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  return (
    <div className="menu-wrap" onClick={e => e.stopPropagation()}>
      <button ref={buttonRef} type="button" className="icon-btn ghost" onClick={toggleOpen} title="更多">
        <MoreHorizontal size={15} />
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} className="item-menu" style={{ top: pos.top, left: pos.left }} onClick={() => setOpen(false)}>
          {children}
        </div>,
        document.body
      )}
    </div>
  );
}

function FolderItem({
  folder,
  active,
  trash,
  onSelect,
  onPin,
  onDelete,
  onRestore,
  onHardDelete,
  onRename,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  dragging
}: {
  folder: Folder;
  active: boolean;
  trash?: boolean;
  onSelect: () => void;
  onPin: () => void;
  onDelete: () => void;
  onRestore?: () => void;
  onHardDelete?: () => void;
  onRename: () => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  dragging?: boolean;
}) {
  const draggable = !trash;
  return (
    <div
      className={classNames('sidebar-list-item folder-item', active && 'active', draggable && 'draggable', dragging && 'dragging-source')}
      onClick={onSelect}
      draggable={draggable}
      data-sortable-id={draggable ? folder.id : undefined}
      onDragStart={draggable ? onDragStart : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      onDragOver={draggable ? onDragOver : undefined}
      onDrop={draggable ? onDrop : undefined}
    >
      <div className="item-main-row">
        <div className="item-title">
          {draggable && <GripVertical size={13} className="drag-handle" />}
          {folder.is_pinned && <Star size={12} fill="currentColor" />}
          <span>{folder.name}</span>
        </div>
        <MenuButton>
          {!trash && <button type="button" onClick={onRename}>改名 / 标签</button>}
          {!trash && <button type="button" onClick={onPin}>{folder.is_pinned ? '取消置顶' : '置顶'}</button>}
          {!trash && <button type="button" className="danger" onClick={onDelete}>删除</button>}
          {trash && <button type="button" onClick={onRestore}>还原</button>}
          {trash && <button type="button" className="danger" onClick={onHardDelete}>彻底删除</button>}
        </MenuButton>
      </div>
      <TagBadges textTags={folder.text_tags} colorTags={folder.color_tags} />
      <TimeLine left={trash ? folder.deleted_at : folder.updated_at} right={trash ? folder.deleted_at : folder.updated_at} />
    </div>
  );
}

function NoteItem({
  note,
  active,
  trash,
  search,
  onSelect,
  onPin,
  onDelete,
  onRestore,
  onHardDelete,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  dragging
}: {
  note: Note;
  active: boolean;
  trash?: boolean;
  search?: boolean;
  onSelect: () => void;
  onPin?: () => void;
  onDelete?: () => void;
  onRestore?: () => void;
  onHardDelete?: () => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  dragging?: boolean;
}) {
  const draggable = !trash && !search;
  const hasMenu = Boolean((!trash && (onPin || onDelete)) || (trash && (onRestore || onHardDelete)));
  return (
    <div
      className={classNames('sidebar-list-item note-item', active && 'active', draggable && 'draggable', dragging && 'dragging-source')}
      onClick={onSelect}
      draggable={draggable}
      data-sortable-id={draggable ? note.id : undefined}
      onDragStart={draggable ? onDragStart : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      onDragOver={draggable ? onDragOver : undefined}
      onDrop={draggable ? onDrop : undefined}
    >
      {search && <div className="path-line">{note.folder_name || '未知文件夹'} → {unnamed(note.title)}</div>}
      <div className="item-main-row">
        <div className="item-title">
          {draggable && <GripVertical size={13} className="drag-handle" />}
          {note.is_pinned && <Star size={12} fill="currentColor" />}
          <span>{unnamed(note.title)}</span>
        </div>
        {hasMenu && (
          <MenuButton>
            {!trash && onPin && <button type="button" onClick={onPin}>{note.is_pinned ? '取消置顶' : '置顶'}</button>}
            {!trash && onDelete && <button type="button" className="danger" onClick={onDelete}>删除</button>}
            {trash && onRestore && <button type="button" onClick={onRestore}>还原</button>}
            {trash && onHardDelete && <button type="button" className="danger" onClick={onHardDelete}>彻底删除</button>}
          </MenuButton>
        )}
      </div>
      <TagBadges textTags={note.text_tags} colorTags={note.color_tags} />
      <TimeLine left={trash ? note.deleted_at : note.updated_at} right={trash ? note.deleted_at : note.updated_at} />
    </div>
  );
}

function SelectorModal({
  title,
  folder,
  note,
  folders,
  colorTags,
  textTags,
  onClose,
  onSave
}: {
  title: string;
  folder?: Folder;
  note?: Note;
  folders?: Folder[];
  colorTags: ColorTag[];
  textTags: TextTag[];
  onClose: () => void;
  onSave: (payload: { name?: string; title?: string; folder_id?: string; color_tag_ids: string[]; text_tag_ids: string[] }) => void;
}) {
  const initialName = folder ? folder.name : (note ? unnamed(note.title) : '');
  const [name, setName] = useState(initialName);
  const [folderId, setFolderId] = useState(note?.folder_id || '');
  const [selectedColors, setSelectedColors] = useState<string[]>((folder?.color_tags || note?.color_tags || []).map(t => t.id));
  const [selectedTexts, setSelectedTexts] = useState<string[]>((folder?.text_tags || note?.text_tags || []).map(t => t.id));

  const toggle = (id: string, list: string[], limit: number, setter: (v: string[]) => void) => {
    if (list.includes(id)) setter(list.filter(x => x !== id));
    else if (list.length < limit) setter([...list, id]);
  };

  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className="modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>

        <label className="form-label">
          名称
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>

        {note && folders && (
          <label className="form-label">
            所属文件夹
            <select value={folderId} onChange={e => setFolderId(e.target.value)}>
              {folders.filter(f => !f.deleted_at).map(f => <option value={f.id} key={f.id}>{f.name}</option>)}
            </select>
          </label>
        )}

        <div className="form-label">
          颜色标签，最多 5 个
          <div className="choice-row">
            {colorTags.map(c => (
              <button type="button" key={c.id} className={classNames('color-choice', selectedColors.includes(c.id) && 'selected')} onClick={() => toggle(c.id, selectedColors, 5, setSelectedColors)}>
                <span style={{ background: c.color_value }} />{c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="form-label">
          文字标签，最多 3 个
          <div className="choice-row">
            {textTags.map(t => (
              <button type="button" key={t.id} className={classNames('text-choice', selectedTexts.includes(t.id) && 'selected')} onClick={() => toggle(t.id, selectedTexts, 3, setSelectedTexts)}>
                {t.name}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <button className="secondary-btn" onClick={onClose}>取消</button>
          <button className="primary-btn" onClick={() => onSave({
            name,
            title: name,
            folder_id: folderId,
            color_tag_ids: selectedColors,
            text_tag_ids: selectedTexts
          })}>保存</button>
        </div>
      </div>
    </div>
  );
}

function DeleteFolderDialog({ folder, onClose, onConfirm }: { folder: Folder; onClose: () => void; onConfirm: (mode: 'trash_all' | 'move_notes_to_default') => void }) {
  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className="modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3>删除文件夹？</h3>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <p className="muted">你正在删除「{folder.name}」。删除后文件夹和其中笔记会一起进入回收站；图片不会被删除。</p>
        <label className="radio-card"><input type="radio" checked readOnly /><span><strong>文件夹和笔记一起进回收站</strong><em>回收站中可以还原，也可以彻底删除。</em></span></label>
        <div className="modal-actions"><button className="secondary-btn" onClick={onClose}>取消</button><button className="danger-btn" onClick={() => onConfirm('trash_all')}>确认删除</button></div>
      </div>
    </div>
  );
}

function TagManager({ textTags, onClose, onReload, setStatus }: { textTags: TextTag[]; onClose: () => void; onReload: () => void; setStatus: (s: StatusState) => void }) {
  const [newName, setNewName] = useState('');
  const create = async () => {
    try {
      if (!newName.trim()) return;
      await api.createTextTag(newName.trim());
      setNewName('');
      setStatus({ kind: 'ok', text: '标签已创建' });
      onReload();
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  const rename = async (tag: TextTag) => {
    const name = prompt('新的标签名', tag.name);
    if (!name) return;
    try { await api.updateTextTag(tag.id, name); setStatus({ kind: 'ok', text: '标签已更新' }); onReload(); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  const remove = async (tag: TextTag) => {
    if (!confirm(`删除标签「${tag.name}」？它会从所有笔记和文件夹中移除。`)) return;
    try { await api.deleteTextTag(tag.id); setStatus({ kind: 'ok', text: '标签已删除' }); onReload(); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className="modal large" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-head"><h3>标签管理</h3><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
        <div className="inline-form"><input placeholder="新增文字标签" value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') create(); }} /><button className="primary-btn" onClick={create}>新增</button></div>
        <div className="table">
          <div className="table-row table-head-row"><span>标签名</span><span>使用次数</span><span>操作</span></div>
          {textTags.map(tag => <div className="table-row" key={tag.id}><span>{tag.name}</span><span>{tag.usage_count || 0}</span><span className="row-actions"><button onClick={() => rename(tag)}>改名</button><button className="danger-text" onClick={() => remove(tag)}>删除</button></span></div>)}
        </div>
      </div>
    </div>
  );
}

function SettingsModal({ colorTags, onClose, onReload, setStatus }: { colorTags: ColorTag[]; onClose: () => void; onReload: () => void; setStatus: (s: StatusState) => void }) {
  const [backups, setBackups] = useState<Backup[]>([]);
  const loadBackups = async () => {
    try { setBackups(await api.getBackups()); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  useEffect(() => { loadBackups(); }, []);
  const renameColor = async (tag: ColorTag) => {
    const name = prompt('颜色标签语义', tag.name);
    if (!name) return;
    try { await api.updateColorTag(tag.id, name); setStatus({ kind: 'ok', text: '颜色标签已更新' }); onReload(); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  const createBackup = async () => {
    try { setStatus({ kind: 'busy', text: '备份中…' }); await api.createBackup(); setStatus({ kind: 'ok', text: '备份完成' }); loadBackups(); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  const deleteBackup = async (b: Backup) => {
    if (!confirm(`删除备份 V${b.version}？`)) return;
    try { await api.deleteBackup(b.id); setStatus({ kind: 'ok', text: '备份已删除' }); loadBackups(); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };
  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className="modal large" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-head"><h3>设置</h3><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
        <section className="setting-section"><h4>颜色标签语义</h4><div className="choice-row">{colorTags.map(c => <button className="color-choice" key={c.id} onClick={() => renameColor(c)}><span style={{ background: c.color_value }} />{c.name}</button>)}</div></section>
        <section className="setting-section"><div className="section-head"><h4>服务器备份</h4><button className="primary-btn" onClick={createBackup}><Upload size={15} /> 创建备份</button></div><div className="table"><div className="table-row table-head-row"><span>版本</span><span>时间</span><span>大小</span><span>操作</span></div>{backups.map(b => <div className="table-row" key={b.id}><span>V{b.version}</span><span>{absoluteTime(b.created_at)}</span><span>{formatBytes(b.size_bytes)}</span><span className="row-actions"><button onClick={() => downloadUrl(`/api/backups/${b.id}/download`)}>下载</button><button className="danger-text" onClick={() => deleteBackup(b)}>删除</button></span></div>)}</div></section>
      </div>
    </div>
  );
}

function NoteEditor({ note, folders, colorTags, textTags, status, readonly, emptyTitle = 'SparkNote', emptyText = '选择或新建一篇笔记，开始记录。', onSaved, setStatus }: { note: Note | null; folders: Folder[]; colorTags: ColorTag[]; textTags: TextTag[]; status: StatusState; readonly?: boolean; emptyTitle?: string; emptyText?: string; onSaved: (note: Note) => void; setStatus: (s: StatusState) => void }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [revision, setRevision] = useState(1);
  const [metaOpen, setMetaOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const [editorNoteId, setEditorNoteId] = useState<string | null>(null);
  const saveTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!note) {
      setTitle('');
      setContent('');
      setRevision(1);
      setDirty(false);
      setEditorNoteId(null);
      return;
    }
    let nextTitle = note.title || '';
    let nextContent = note.content || '';
    const draft = loadDraft(note.id);
    if (draft && (draft.title !== nextTitle || draft.content !== nextContent)) {
      const restore = confirm('发现这篇笔记有未同步的本地草稿，是否恢复？');
      if (restore) {
        nextTitle = draft.title;
        nextContent = draft.content;
        setStatus({ kind: 'warning', text: '已恢复本地草稿，等待保存' });
      }
    }
    setTitle(nextTitle);
    setContent(nextContent);
    setRevision(note.revision);
    setDirty(false);
    setEditorNoteId(note.id);
    if (draft) window.setTimeout(() => setDirty(true), 0);
  }, [note?.id]);

  useEffect(() => {
    if (!note || readonly || !dirty) return;
    saveDraft(note.id, title, content);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      try {
        setStatus({ kind: 'busy', text: '保存中…' });
        const saved = await api.updateNote(note.id, { title, content, revision });
        clearDraft(note.id);
        setRevision(saved.revision);
        setDirty(false);
        onSaved(saved);
        setStatus({ kind: 'ok', text: '已保存' });
      } catch (e) {
        setStatus({ kind: 'error', text: (e as Error).message });
      }
    }, 950);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [title, content, dirty, note?.id, readonly]);

  const uploadImage = async (file: File) => {
    try {
      setStatus({ kind: 'busy', text: '上传中…' });
      const image = await api.uploadImage(file);
      const url = image.public_url || image.url || '';
      setStatus({ kind: 'ok', text: '图片已插入' });
      return url;
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
      throw e;
    }
  };

  const importMd = async (file?: File) => {
    if (!file || !note) return;
    if (!confirm('导入 Markdown 会覆盖当前笔记正文，是否继续？')) return;
    try {
      setStatus({ kind: 'busy', text: '导入中…' });
      const saved = await api.importMarkdown(note.id, file);
      setTitle(saved.title || '');
      setContent(saved.content || '');
      setRevision(saved.revision);
      setEditorResetKey(v => v + 1);
      onSaved(saved);
      setStatus({ kind: 'ok', text: '导入完成' });
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const saveMeta = async (payload: { title?: string; folder_id?: string; color_tag_ids: string[]; text_tag_ids: string[] }) => {
    if (!note) return;
    try {
      const saved = await api.updateNote(note.id, { title: payload.title, folder_id: payload.folder_id, color_tag_ids: payload.color_tag_ids, text_tag_ids: payload.text_tag_ids, revision });
      setTitle(saved.title || ''); setRevision(saved.revision); onSaved(saved); setMetaOpen(false); setStatus({ kind: 'ok', text: '笔记信息已保存' });
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  return (
    <div className="editor">
      <div className="editor-titlebar">
        <input value={note ? title : ''} disabled={readonly || !note} placeholder={note ? '未命名' : '暂无笔记'} onChange={e => { setTitle(e.target.value); setDirty(true); }} />
        <div className="title-actions">
          {!readonly && <button className="secondary-btn" disabled={!note} onClick={() => setMetaOpen(true)}>标签 / 移动</button>}
        </div>
      </div>

      <div className="meta-bar">
        <div className="meta-left">
          <span className="meta-date">{note ? `更新 ${absoluteTime(note.updated_at)}` : '尚未选择笔记'}</span>
          {note && <TagBadges textTags={note.text_tags} colorTags={note.color_tags} compact />}
        </div>
        <div className="meta-actions">
          <StatusCenter status={status} />
          {!readonly && (
            <label className={classNames('mini-action', !note && 'disabled')} aria-disabled={!note}>
              <FileInput size={15} />导入
              {note && <input type="file" accept=".md,.markdown,text/markdown,text/plain" onChange={e => importMd(e.target.files?.[0])} hidden />}
            </label>
          )}
          <button className="mini-action" disabled={!note} onClick={() => note && downloadUrl(`/api/notes/${note.id}/export.md`)}><FileDown size={15} />导出</button>
        </div>
      </div>

      <div className="editor-body">
        {note ? (
          <React.Suspense fallback={null}>
            {editorNoteId === note.id && (
              <MilkdownEditor
                key={`${editorNoteId}:${editorResetKey}`}
                markdown={content}
                readonly={readonly}
                onUploadImage={uploadImage}
                onChange={next => {
                  if (next === content) return;
                  setContent(next);
                  setDirty(true);
                }}
              />
            )}
          </React.Suspense>
        ) : (
          <div className="empty-editor"><h2>{emptyTitle}</h2><p>{emptyText}</p></div>
        )}
      </div>

      {metaOpen && note && <SelectorModal title="笔记信息" note={note} folders={folders} colorTags={colorTags} textTags={textTags} onClose={() => setMetaOpen(false)} onSave={saveMeta} />}
    </div>
  );
}

function noteListRow(note: Note): Note {
  return { ...note, content: '' };
}

export function App() {
  const [mode, setMode] = useState<Mode>('normal');
  const [folders, setFolders] = useState<Folder[]>([]);
  const [deletedFolders, setDeletedFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [deletedNotes, setDeletedNotes] = useState<Note[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [colorTags, setColorTags] = useState<ColorTag[]>([]);
  const [textTags, setTextTags] = useState<TextTag[]>([]);
  const [status, setStatus] = useState<StatusState>({ kind: 'ok', text: '已保存' });

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Note[]>([]);
  const [searchColorIds, setSearchColorIds] = useState<string[]>([]);
  const [searchTextIds, setSearchTextIds] = useState<string[]>([]);

  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editFolder, setEditFolder] = useState<Folder | null>(null);
  const [deleteFolder, setDeleteFolder] = useState<Folder | null>(null);
  const [folderDrag, setFolderDrag] = useState<DragState | null>(null);
  const [noteDrag, setNoteDrag] = useState<DragState | null>(null);
  const [lastNormalFolderId, setLastNormalFolderId] = useState('');
  const [folderColumnCollapsed, setFolderColumnCollapsed] = useState(() => localStorage.getItem('sparknote:folder-column-collapsed') === 'true');
  const [noteColumnCollapsed, setNoteColumnCollapsed] = useState(() => localStorage.getItem('sparknote:note-column-collapsed') === 'true');
  const notesCacheRef = useRef<Record<string, Note[]>>({});
  const noteDetailsCacheRef = useRef<Record<string, Note>>({});
  const selectNoteRequestRef = useRef(0);
  const loadNotesRequestRef = useRef(0);
  const activeFolderIdRef = useRef('');

  const selectedFolder = useMemo(() => folders.find(f => f.id === selectedFolderId) || folders[0], [folders, selectedFolderId]);

  const openNote = async (id: string) => {
    const requestId = ++selectNoteRequestRef.current;
    const cached = noteDetailsCacheRef.current[id];
    if (cached) setSelectedNote(cached);
    const note = await api.getNote(id);
    noteDetailsCacheRef.current[id] = note;
    if (requestId === selectNoteRequestRef.current) setSelectedNote(note);
    return note;
  };

  const loadBootstrap = async () => {
    const data = await api.bootstrap();
    setFolders(data.folders);
    setDeletedFolders(data.deleted_folders);
    setColorTags(data.color_tags);
    setTextTags(data.text_tags);
    if (!selectedFolderId && data.folders[0]) {
      setSelectedFolderId(data.folders[0].id);
      setLastNormalFolderId(data.folders[0].id);
    }
  };

  const loadNotes = async (folderId = selectedFolderId, autoSelect = true) => {
    if (!folderId) return [] as Note[];
    const requestId = ++loadNotesRequestRef.current;
    const cached = notesCacheRef.current[folderId];
    if (cached && activeFolderIdRef.current === folderId) setNotes(cached);
    const rows = await api.getNotes(folderId, false);
    notesCacheRef.current[folderId] = rows;

    // Ignore a slower response from a folder that is no longer active.
    if (requestId !== loadNotesRequestRef.current || activeFolderIdRef.current !== folderId) return rows;

    setNotes(rows);
    if (autoSelect && mode === 'normal') {
      if (!rows.length) {
        selectNoteRequestRef.current += 1;
        setSelectedNote(null);
      } else if (!selectedNote || !rows.some(n => n.id === selectedNote.id)) {
        await openNote(rows[0].id);
      }
    }
    return rows;
  };

  const loadDeleted = async () => {
    const [df, dn] = await Promise.all([api.getFolders(true), api.getNotes(undefined, true, true)]);
    setDeletedFolders(df);
    setDeletedNotes(dn);
  };

  const reloadTextTags = async () => setTextTags(await api.getTextTags());

  const reloadAll = async () => {
    try { await loadBootstrap(); if (selectedFolderId) await loadNotes(selectedFolderId); await loadDeleted(); }
    catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  useLayoutEffect(() => {
    if (activeFolderIdRef.current === selectedFolderId) return;

    activeFolderIdRef.current = selectedFolderId;
    loadNotesRequestRef.current += 1;
    selectNoteRequestRef.current += 1;
    setSelectedNote(null);
    setNotes(selectedFolderId ? (notesCacheRef.current[selectedFolderId] || []) : []);
  }, [selectedFolderId]);

  useEffect(() => { reloadAll(); }, []);
  useEffect(() => { if (mode === 'normal' && selectedFolderId) loadNotes(selectedFolderId).catch(e => setStatus({ kind: 'error', text: (e as Error).message })); }, [selectedFolderId]);
  useEffect(() => { localStorage.setItem('sparknote:folder-column-collapsed', String(folderColumnCollapsed)); }, [folderColumnCollapsed]);
  useEffect(() => { localStorage.setItem('sparknote:note-column-collapsed', String(noteColumnCollapsed)); }, [noteColumnCollapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const target = e.target;
        if (target instanceof Element && target.closest('.milkdown')) return;
        e.preventDefault();
        setFolderColumnCollapsed(false);
        setMode('search');
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#global-search')?.focus());
      }
      if (e.key === 'Escape' && mode === 'search') { setMode('normal'); setQuery(''); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'search') return;
    const hasFilter = searchColorIds.length > 0 || searchTextIds.length > 0;
    if (!query.trim() && !hasFilter) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try { setSearchResults(await api.search({ q: query, color_tag_ids: searchColorIds, text_tag_ids: searchTextIds })); }
      catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
    }, 340);
    return () => window.clearTimeout(timer);
  }, [query, searchColorIds.join(','), searchTextIds.join(','), mode]);

  const selectNote = async (id: string) => {
    try { await openNote(id); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const createFolder = async () => {
    const name = prompt('文件夹名', '新文件夹');
    if (!name) return;
    try { const folder = await api.createFolder(name); await reloadAll(); setSelectedFolderId(folder.id); setStatus({ kind: 'ok', text: '文件夹已创建' }); }
    catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const createNote = async () => {
    if (!selectedFolder) return;
    try {
      const note = await api.createNote(selectedFolder.id);
      noteDetailsCacheRef.current[note.id] = note;
      const next = [noteListRow(note), ...notes];
      notesCacheRef.current[selectedFolder.id] = next;
      setNotes(next);
      setSelectedNote(note);
      setStatus({ kind: 'ok', text: '笔记已创建' });
    }
    catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const enterTrash = async () => {
    if (mode === 'normal' && selectedFolderId) setLastNormalFolderId(selectedFolderId);
    setMode('trash');
    setQuery('');
    setSelectedFolderId('');
    setSelectedNote(null);
    try { await loadDeleted(); setStatus({ kind: 'warning', text: '回收站只读' }); }
    catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const returnToNotes = async () => {
    const targetId = lastNormalFolderId || folders[0]?.id || '';
    setMode('normal');
    setQuery('');
    setSearchResults([]);
    setSelectedFolderId(targetId);
    setSelectedNote(null);
    if (!targetId) return;
    try {
      const rows = await api.getNotes(targetId, false);
      notesCacheRef.current[targetId] = rows;
      setNotes(rows);
      if (rows[0]) await openNote(rows[0].id);
      setStatus({ kind: 'ok', text: '已返回笔记' });
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const deleteNote = async (note: Note) => {
    if (!confirm(`将「${unnamed(note.title)}」放入回收站？`)) return;
    try {
      await api.trashNote(note.id);
      delete noteDetailsCacheRef.current[note.id];
      const rows = await loadNotes(note.folder_id, false);
      if (selectedNote?.id === note.id) {
        const next = rows.find(n => n.id !== note.id);
        if (next) await openNote(next.id);
        else setSelectedNote(null);
      }
      await loadDeleted();
      setStatus({ kind: 'ok', text: '笔记已放入回收站' });
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const clearTrash = async () => {
    const count = deletedFolders.length + deletedNotes.length;
    if (!count) return;
    if (!confirm(`确认清空回收站？将彻底删除 ${count} 项内容，且无法恢复。`)) return;
    try {
      setStatus({ kind: 'busy', text: '清空回收站…' });
      await api.clearTrash();
      setSelectedFolderId('');
      setSelectedNote(null);
      await reloadAll();
      setStatus({ kind: 'ok', text: '回收站已清空' });
    } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const saveFolderMeta = async (payload: { name?: string; color_tag_ids: string[]; text_tag_ids: string[] }) => {
    if (!editFolder) return;
    try { await api.updateFolder(editFolder.id, { name: payload.name, color_tag_ids: payload.color_tag_ids, text_tag_ids: payload.text_tag_ids }); setEditFolder(null); await reloadAll(); setStatus({ kind: 'ok', text: '文件夹已保存' }); }
    catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); }
  };

  const onNoteSaved = (saved: Note) => {
    noteDetailsCacheRef.current[saved.id] = saved;
    setSelectedNote(saved);
    setNotes(prev => {
      const row = noteListRow(saved);
      const staysInCurrentFolder = !selectedFolderId || saved.folder_id === selectedFolderId;
      const exists = prev.some(n => n.id === saved.id);
      const next = staysInCurrentFolder
        ? (exists ? prev.map(n => n.id === saved.id ? { ...n, ...row } : n) : [row, ...prev])
        : prev.filter(n => n.id !== saved.id);
      if (selectedFolderId) notesCacheRef.current[selectedFolderId] = next;
      if (saved.folder_id !== selectedFolderId) {
        const targetCache = notesCacheRef.current[saved.folder_id] || [];
        notesCacheRef.current[saved.folder_id] = targetCache.some(n => n.id === saved.id)
          ? targetCache.map(n => n.id === saved.id ? { ...n, ...row } : n)
          : [row, ...targetCache];
      }
      return next;
    });
  };

  const handleFolderDragStart = (event: React.DragEvent<HTMLDivElement>, id: string) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `folder:${id}`);
    setFolderDrag({ id, insertIndex: null, height: event.currentTarget.getBoundingClientRect().height });
  };

  const handleFolderDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!folderDrag) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const insertIndex = constrainDropIndex(folders, folderDrag.id, dropIndexFromPointer(event, folderDrag.id));
    setFolderDrag(current => current && current.insertIndex !== insertIndex ? { ...current, insertIndex } : current);
  };

  const handleFolderDrop = async () => {
    if (!folderDrag) return;
    const currentIndex = folders.findIndex(folder => folder.id === folderDrag.id);
    const nextFolders = reorderAtIndex(folders, folderDrag.id, folderDrag.insertIndex ?? currentIndex);
    const ids = nextFolders.map(folder => folder.id);
    setFolders(nextFolders);
    setFolderDrag(null);
    try { await api.reorderFolders(ids); await loadBootstrap(); setStatus({ kind: 'ok', text: '文件夹顺序已更新' }); }
    catch (e) {
      await loadBootstrap().catch(() => undefined);
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  };

  const handleNoteDragStart = (event: React.DragEvent<HTMLDivElement>, id: string) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `note:${id}`);
    setNoteDrag({ id, insertIndex: null, height: event.currentTarget.getBoundingClientRect().height });
  };

  const handleNoteDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!noteDrag) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const insertIndex = constrainDropIndex(notes, noteDrag.id, dropIndexFromPointer(event, noteDrag.id));
    setNoteDrag(current => current && current.insertIndex !== insertIndex ? { ...current, insertIndex } : current);
  };

  const handleNoteDrop = async () => {
    if (!selectedFolderId || !noteDrag) return;
    const currentIndex = notes.findIndex(note => note.id === noteDrag.id);
    const nextNotes = reorderAtIndex(notes, noteDrag.id, noteDrag.insertIndex ?? currentIndex);
    const ids = nextNotes.map(note => note.id);
    setNotes(nextNotes);
    setNoteDrag(null);
    try { await api.reorderNotes(selectedFolderId, ids); await loadNotes(selectedFolderId); setStatus({ kind: 'ok', text: '笔记顺序已更新' }); }
    catch (e) {
      await loadNotes(selectedFolderId).catch(() => undefined);
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  };

  const currentListTitle = mode === 'trash' ? '回收站' : selectedFolder?.name || '笔记';

  const renderFolderColumn = () => {
    if (folderColumnCollapsed) {
      return (
        <aside id="folder-column" className="folder-column collapsed-column">
          <div className="collapsed-column-head">
            <button type="button" className="icon-btn ghost column-toggle" title="展开文件夹列表" aria-label="展开文件夹列表" aria-controls="folder-column" aria-expanded={false} onClick={() => setFolderColumnCollapsed(false)}>
              <PanelLeftOpen size={17} />
            </button>
          </div>
          <span className="collapsed-column-label">文件夹</span>
        </aside>
      );
    }

    const toggleColor = (id: string) => setSearchColorIds(v => v.includes(id) ? v.filter(x => x !== id) : [...v, id]);
    const toggleText = (id: string) => setSearchTextIds(v => v.includes(id) ? v.filter(x => x !== id) : [...v, id].slice(0, 3));
    const trashCount = deletedFolders.length + deletedNotes.length;

    return (
      <aside id="folder-column" className="folder-column">
        <div className="app-brand">
          <strong>SparkNote</strong>
          <div className="brand-actions">
            <button type="button" className="icon-btn ghost column-toggle" title="收起文件夹列表" aria-label="收起文件夹列表" aria-controls="folder-column" aria-expanded onClick={() => setFolderColumnCollapsed(true)}>
              <PanelLeftClose size={17} />
            </button>
          </div>
        </div>
        <div className="search-status-row">
          <div className={classNames('search-box', mode === 'search' && 'active')} onClick={() => setMode('search')}>
            <Search size={15} />
            <input id="global-search" placeholder="搜索笔记 / Ctrl K" value={mode === 'search' ? query : ''} onFocus={() => setMode('search')} onChange={e => { setMode('search'); setQuery(e.target.value); }} />
            {mode === 'search' && <button type="button" className="search-exit" onClick={e => { e.stopPropagation(); setMode('normal'); setQuery(''); setSearchResults([]); }}><X size={13} /></button>}
          </div>
        </div>

        <div
          className={classNames('folder-list', folderDrag && 'sorting')}
          onDragOver={handleFolderDragOver}
          onDrop={event => {
            event.preventDefault();
            void handleFolderDrop();
          }}
        >
          {mode === 'search' ? (
            <>
              <div className="search-filter-panel">
                <div className="filter-title">搜索结果</div>
                <div className="choice-row soft">{colorTags.map(c => <button key={c.id} className={classNames('color-choice small', searchColorIds.includes(c.id) && 'selected')} onClick={() => toggleColor(c.id)}><span style={{ background: c.color_value }} />{c.name}</button>)}</div>
                <div className="choice-row soft">{textTags.map(t => <button key={t.id} className={classNames('text-choice small', searchTextIds.includes(t.id) && 'selected')} onClick={() => toggleText(t.id)}>{t.name}</button>)}</div>
              </div>
              <div className="search-result-list">
                {searchResults.map(note => <NoteItem key={note.id} note={note} active={selectedNote?.id === note.id} search onSelect={() => selectNote(note.id)} />)}
                {searchResults.length === 0 && <div className="empty-list">输入关键词或选择标签后，结果会显示在这里。</div>}
              </div>
            </>
          ) : mode === 'trash' ? (
            <>
              <div className="trash-summary">
                <div>
                  <strong>回收站</strong>
                  <span>{trashCount ? `${trashCount} 项已删除内容` : '暂无已删除内容'}</span>
                </div>
                <button type="button" className="danger-text" disabled={!trashCount} onClick={clearTrash}>清空</button>
              </div>
              {deletedFolders.length === 0 ? <p className="side-empty">暂无已删除文件夹</p> : deletedFolders.map(folder => <FolderItem key={folder.id} folder={folder} active={selectedFolderId === folder.id} trash onSelect={() => { setSelectedFolderId(folder.id); setSelectedNote(null); }} onPin={() => {}} onDelete={() => {}} onRename={() => {}} onRestore={async () => { await api.restoreFolder(folder.id); setSelectedFolderId(''); setSelectedNote(null); await reloadAll(); setStatus({ kind: 'ok', text: '文件夹已还原' }); }} onHardDelete={async () => { if (confirm('彻底删除文件夹及其已删除笔记？')) { await api.hardDeleteFolder(folder.id); setSelectedFolderId(''); setSelectedNote(null); await reloadAll(); setStatus({ kind: 'ok', text: '文件夹已彻底删除' }); } }} />)}
            </>
          ) : (
            renderSortableRows(folders, folderDrag, 'folder', (folder, _index, dragging) => <FolderItem key={folder.id} folder={folder} active={selectedFolderId === folder.id} onSelect={() => { setMode('normal'); setLastNormalFolderId(folder.id); setSelectedFolderId(folder.id); }} onPin={async () => { await api.pinFolder(folder.id, !folder.is_pinned); await reloadAll(); }} onDelete={() => setDeleteFolder(folder)} onRename={() => setEditFolder(folder)} onDragStart={event => handleFolderDragStart(event, folder.id)} onDragEnd={() => setFolderDrag(null)} dragging={dragging} />)
          )}
        </div>

        <div className="sidebar-footer">
          {mode === 'trash' ? <button className="active" onClick={returnToNotes}><Home size={15} /> 返回笔记</button> : <button onClick={createFolder}><FolderPlus size={15} /> 新建文件夹</button>}
          <button onClick={() => setSettingsOpen(true)}><Settings size={15} /> 设置</button>
          <button onClick={() => setTagManagerOpen(true)}><Tag size={15} /> 标签管理</button>
          <button className={classNames(mode === 'trash' && 'active')} onClick={enterTrash}><Trash2 size={15} /> 回收站</button>
        </div>
      </aside>
    );
  };

  const renderNoteColumn = () => {
    if (noteColumnCollapsed) {
      return (
        <aside id="note-column" className="note-column collapsed-column">
          <div className="collapsed-column-head">
            <button type="button" className="icon-btn ghost column-toggle" title="展开笔记列表" aria-label="展开笔记列表" aria-controls="note-column" aria-expanded={false} onClick={() => setNoteColumnCollapsed(false)}>
              <PanelLeftOpen size={17} />
            </button>
          </div>
          <span className="collapsed-column-label">笔记</span>
        </aside>
      );
    }

    const collapseButton = (
      <button type="button" className="icon-btn ghost column-toggle" title="收起笔记列表" aria-label="收起笔记列表" aria-controls="note-column" aria-expanded onClick={() => setNoteColumnCollapsed(true)}>
        <PanelLeftClose size={17} />
      </button>
    );

    if (mode === 'search') {
      return <aside id="note-column" className="note-column muted-column"><div className="panel-head"><h2>当前笔记</h2>{collapseButton}</div><div className="empty-list">搜索结果已放在左侧。点击任意结果后，可在右侧阅读或编辑。</div></aside>;
    }

    if (mode === 'trash') {
      const list = selectedFolderId ? deletedNotes.filter(n => n.folder_id === selectedFolderId) : deletedNotes;
      return <aside id="note-column" className="note-column"><div className="panel-head"><h2>已删除笔记</h2><div className="panel-head-actions"><button className="secondary-btn compact-btn" onClick={returnToNotes}>返回笔记</button>{collapseButton}</div></div><div className="note-list">{list.map(note => <NoteItem key={note.id} note={note} active={selectedNote?.id === note.id} trash onSelect={() => selectNote(note.id)} onRestore={async () => { await api.restoreNote(note.id); await reloadAll(); setSelectedNote(null); setStatus({ kind: 'ok', text: '笔记已还原' }); }} onHardDelete={async () => { if (confirm('彻底删除笔记？如果图片没有被其他未删除笔记引用，也会删除图片文件。')) { await api.hardDeleteNote(note.id); await reloadAll(); setSelectedNote(null); setStatus({ kind: 'ok', text: '笔记已彻底删除' }); } }} />)}{list.length === 0 && <div className="empty-list">回收站中没有笔记。</div>}</div></aside>;
    }

    return <aside id="note-column" className="note-column"><div className="panel-head"><h2>{currentListTitle}</h2><div className="panel-head-actions"><button className="icon-btn strong" title="新建笔记" aria-label="新建笔记" onClick={createNote}><Plus size={17} /></button>{collapseButton}</div></div><div className={classNames('note-list', noteDrag && 'sorting')} onDragOver={handleNoteDragOver} onDrop={event => { event.preventDefault(); void handleNoteDrop(); }}>{renderSortableRows(notes, noteDrag, 'note', (note, _index, dragging) => <NoteItem key={note.id} note={note} active={selectedNote?.id === note.id} onSelect={() => selectNote(note.id)} onPin={async () => { const saved = await api.pinNote(note.id, !note.is_pinned); onNoteSaved(saved); await loadNotes(); }} onDelete={() => deleteNote(note)} onDragStart={event => handleNoteDragStart(event, note.id)} onDragEnd={() => setNoteDrag(null)} dragging={dragging} />)}{notes.length === 0 && <div className="empty-list">这个文件夹还没有笔记。</div>}</div></aside>;
  };

  return (
    <div className={classNames('app-shell', `mode-${mode}`, folderColumnCollapsed && 'folder-column-collapsed', noteColumnCollapsed && 'note-column-collapsed')}>
      {renderFolderColumn()}
      {renderNoteColumn()}
      <main className="editor-column"><NoteEditor note={selectedNote} folders={folders} colorTags={colorTags} textTags={textTags} status={status} readonly={mode === 'trash' || !!selectedNote?.deleted_at} emptyTitle={mode === 'trash' ? '回收站' : 'SparkNote'} emptyText={mode === 'trash' ? '选择一篇已删除笔记查看内容，或点击“返回笔记”回到正常模式。' : '选择或新建一篇笔记，开始记录。'} onSaved={onNoteSaved} setStatus={setStatus} /></main>

      {tagManagerOpen && <TagManager textTags={textTags} onClose={() => setTagManagerOpen(false)} onReload={async () => { await reloadTextTags(); await reloadAll(); }} setStatus={setStatus} />}
      {settingsOpen && <SettingsModal colorTags={colorTags} onClose={() => setSettingsOpen(false)} onReload={reloadAll} setStatus={setStatus} />}
      {editFolder && <SelectorModal title="文件夹信息" folder={editFolder} colorTags={colorTags} textTags={textTags} onClose={() => setEditFolder(null)} onSave={saveFolderMeta} />}
      {deleteFolder && <DeleteFolderDialog folder={deleteFolder} onClose={() => setDeleteFolder(null)} onConfirm={async mode => { try { await api.trashFolder(deleteFolder.id, mode); setDeleteFolder(null); await reloadAll(); setStatus({ kind: 'ok', text: '文件夹已放入回收站' }); } catch (e) { setStatus({ kind: 'error', text: (e as Error).message }); } }} />}
      <a className="floating-download" onClick={() => downloadUrl('/api/download/all.zip')}><Download size={15} /> 全部下载</a>
    </div>
  );
}
