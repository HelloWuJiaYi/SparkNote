import React, { useRef } from 'react';
import { FileDown, FileInput, FileText, Pencil, X } from 'lucide-react';
import { downloadUrl } from './api';
import type { Folder, Note, StatusState } from './types';
import { absoluteTime, classNames, unnamed } from './utils';
import { MenuButton, StatusIndicator } from './ui';
import type { RegisterEditorSync } from './useNoteSession';

const MilkdownEditor = React.lazy(() => import('./MilkdownEditor').then(module => ({ default: module.MilkdownEditor })));

type Props = {
  note: Note | null; folderPath: Folder[]; status: StatusState; dirty: boolean; resetKey: number; busy: boolean;
  onChange: (patch: Partial<Pick<Note, 'title' | 'content'>>) => void;
  registerEditorSync: RegisterEditorSync;
  onUpload: (file: File) => Promise<string>; onImport: (file: File) => void;
  onClose: () => void; onDelete: () => void; onMove: () => void;
};
export function WorkspaceEditor({ note, folderPath, status, dirty, resetKey, busy, onChange, registerEditorSync, onUpload, onImport, onClose, onDelete, onMove }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const count = note?.content.replace(/\s/g, '').length || 0;
  const noteTitle = note ? unnamed(note.title) : '新标签页';
  const breadcrumbTitle = note ? [...folderPath.map(folder => folder.name), noteTitle].join(' / ') : undefined;
  return <main className="workspace">
    <div className="workspace-tabs"><div className={classNames('document-tab', note && 'active-tab')}><FileText size={15} /><span>{noteTitle}</span>{dirty && <span className="unsaved-dot" title="尚未保存" />}{note && <button className="icon-btn" aria-label="关闭当前笔记" onClick={onClose}><X size={14} /></button>}</div><div className="tabs-spacer" /></div>
    <div className="workspace-toolbar"><nav className="breadcrumb" aria-label="笔记路径" title={breadcrumbTitle}>
      {note ? <>
        {folderPath.map(folder => <React.Fragment key={folder.id}>
          <span>{folder.name}</span><span className="path-divider" aria-hidden="true">/</span>
        </React.Fragment>)}
        <span aria-current="page">{noteTitle}</span>
      </> : <span>SparkNote</span>}
    </nav>{note && <MenuButton><button onClick={() => titleRef.current?.focus()}><Pencil size={14} />重命名</button><button onClick={onMove}>移动到文件夹…</button><button onClick={() => fileRef.current?.click()}><FileInput size={14} />导入 Markdown</button><button onClick={() => downloadUrl('/api/notes/' + note.id + '/export.md')}><FileDown size={14} />导出 Markdown</button><button className="danger-text" onClick={onDelete}>删除笔记</button></MenuButton>}<input ref={fileRef} name="note-markdown" type="file" accept=".md,.markdown,text/markdown,text/plain" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onImport(file); }} /></div>
    <div className="editor-scroll" key={note?.id || 'empty'}>{note ? <article className="document"><input ref={titleRef} name="note-title" className="document-title" aria-label="笔记标题" placeholder="未命名" value={note.title || ''} disabled={busy} onChange={event => onChange({ title: event.target.value })} /><React.Suspense fallback={<div className="editor-loading">正在打开笔记…</div>}><MilkdownEditor key={note.id + ':' + resetKey} markdown={note.content} readonly={busy} registerEditorSync={registerEditorSync} onUploadImage={onUpload} onChange={content => onChange({ content })} /></React.Suspense></article> : <div className="empty-workspace"><FileText size={38} strokeWidth={1.2} /><h1>属于你的笔记空间</h1><p>从左侧打开笔记，或创建一篇新笔记。</p><span>Ctrl + N 新建笔记 · Ctrl + K 搜索</span></div>}</div>
    <footer className="workspace-status"><StatusIndicator status={status} /><div>{note && <><span className="updated-at" title="最后更新">{absoluteTime(note.updated_at)}</span><span>{count.toLocaleString()} 个字符</span></>}</div></footer>
  </main>;
}
