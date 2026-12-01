import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCheck, Circle, CircleCheck, ClipboardCheck, GripVertical, ListTodo, LoaderCircle, PanelLeftClose, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import { api } from './api';
import type { StatusState, Todo, TodoPriority } from './types';
import { classNames } from './utils';
import { Dialog, MenuButton, StatusIndicator } from './ui';
import { PriorityPicker } from './PriorityPicker';
import { useSortDragFeedback } from './useSortDragFeedback';

type Filter = 'all' | 'active' | 'completed';
type Props = { collapsed: boolean; onCollapse: () => void; onBusyChange: (busy: boolean) => void };
const filterNames: Record<Filter, string> = { all: '全部任务', active: '未完成', completed: '已完成' };

export function TodoWorkspace({ collapsed, onCollapse, onBusyChange }: Props) {
  const [tasks, setTasks] = useState<Todo[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('low');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<StatusState>({ kind: 'busy', text: '正在加载任务…' });
  const [editing, setEditing] = useState<Todo | null>(null);
  const [editText, setEditText] = useState('');
  const [deleting, setDeleting] = useState<Todo | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const locked = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const busy = loading || pending;
  const activeCount = tasks.filter(task => !task.completed).length;
  const completedCount = tasks.length - activeCount;
  const counts = { all: tasks.length, active: activeCount, completed: completedCount };
  const visible = tasks.filter(task => (filter === 'all' || (filter === 'completed' ? task.completed : !task.completed)) && task.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const canReorder = filter === 'all' && !query.trim();
  useSortDragFeedback(!!dragging, target => {
    const row = target.closest<HTMLElement>('[data-todo-id]');
    return !!row && row.dataset.todoId !== dragging && canReorder && !busy;
  }, () => setDrop(null), () => { setDragging(null); setDrop(null); });

  useEffect(() => {
    let active = true;
    api.getTodos().then(rows => {
      if (active) { setTasks(rows); setLoaded(true); setStatus({ kind: 'ok', text: '已同步' }); }
    }).catch(error => {
      if (active) setStatus({ kind: 'error', text: '加载失败：' + error.message });
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { if (editing) { editRef.current?.focus(); editRef.current?.select(); } }, [editing?.id]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const execute = async (action: () => Promise<void>, message = '已保存', progress = '保存中…') => {
    if (locked.current || loading) return false;
    locked.current = true; setPending(true); setStatus({ kind: 'busy', text: progress });
    try { await action(); setStatus({ kind: 'ok', text: message }); return true; }
    catch (error) { setStatus({ kind: 'error', text: (error as Error).message }); return false; }
    finally { locked.current = false; setPending(false); }
  };
  const refresh = () => execute(async () => { setTasks(await api.getTodos()); setLoaded(true); }, '已同步', '正在刷新…');
  const update = (task: Todo, patch: Partial<Pick<Todo, 'text' | 'priority' | 'completed'>>) => execute(async () => {
    const saved = await api.updateTodo(task, patch);
    setTasks(rows => rows.map(row => row.id === saved.id ? saved : row));
  });
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy || !loaded) return;
    const ok = await execute(async () => {
      const created = await api.createTodo(text.trim(), priority);
      setTasks(rows => [...rows, created]); setText('');
      // Reveal the new item even if the previous view hid active tasks.
      setFilter('all'); setQuery('');
    }, '任务已添加');
    if (ok) requestAnimationFrame(() => inputRef.current?.focus());
  };
  const edit = (task: Todo) => { setEditing(task); setEditText(task.text); };
  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!editing || !editText.trim()) return;
    if (await update(editing, { text: editText.trim() })) setEditing(null);
  };
  const remove = async () => {
    if (!deleting) return;
    if (await execute(async () => {
      await api.deleteTodo(deleting);
      setTasks(rows => rows.filter(task => task.id !== deleting.id));
    }, '任务已删除')) setDeleting(null);
  };
  const reorder = (ids: string[]) => execute(async () => { setTasks(await api.reorderTodos(ids)); }, '顺序已更新');
  const move = (task: Todo, offset: number) => {
    const ids = tasks.map(row => row.id); const from = ids.indexOf(task.id); const to = from + offset;
    if (to < 0 || to >= ids.length) return;
    ids.splice(from, 1); ids.splice(to, 0, task.id); void reorder(ids);
  };
  const finishDrop = (event: React.DragEvent, task: Todo) => {
    event.preventDefault();
    if (dragging && drop?.id === task.id && dragging !== task.id && canReorder) {
      const ids = tasks.filter(row => row.id !== dragging).map(row => row.id);
      ids.splice(ids.indexOf(task.id) + Number(drop.after), 0, dragging);
      void reorder(ids);
    }
    setDragging(null); setDrop(null);
  };
  const chooseFilter = (next: Filter) => { setFilter(next); if (window.innerWidth <= 700) onCollapse(); };

  return <>
    {!collapsed && <aside className="explorer todo-sidebar" aria-label="待办导航">
      <div className="explorer-header"><span>待办</span><button className="icon-btn" title="收起待办列表" aria-label="收起待办列表" onClick={onCollapse}><PanelLeftClose size={16} /></button></div>
      <div className="todo-sidebar-heading">我的任务</div>
      <nav className="todo-views" aria-label="任务视图">{(['all', 'active', 'completed'] as Filter[]).map(view => {
        const Icon = view === 'all' ? ListTodo : view === 'active' ? Circle : CircleCheck;
        return <button key={view} className={classNames('todo-view', filter === view && 'active')} aria-pressed={filter === view} onClick={() => chooseFilter(view)}><Icon size={17} strokeWidth={1.6} /><span>{filterNames[view]}</span><small>{counts[view]}</small></button>;
      })}</nav>
      <div className="todo-sidebar-summary"><span>完成进度</span><strong>{tasks.length ? Math.round(completedCount / tasks.length * 100) : 0}%</strong><div className="todo-progress" role="progressbar" aria-label="任务完成进度" aria-valuenow={completedCount} aria-valuemin={0} aria-valuemax={Math.max(1, tasks.length)}><span style={{ width: (tasks.length ? completedCount / tasks.length * 100 : 0) + '%' }} /></div><p>{completedCount} / {tasks.length} 项已完成</p></div>
      <div className="todo-sidebar-space" /><div className="explorer-footer"><ClipboardCheck size={17} strokeWidth={1.5} aria-hidden="true" /><strong>待办清单</strong><span>{tasks.length} 项任务</span></div>
    </aside>}
    <main className="workspace todo-workspace">
      <div className="workspace-tabs"><div className="document-tab active-tab"><ListTodo size={15} /><span>待办清单</span></div><div className="tabs-spacer" /></div>
      <div className="workspace-toolbar"><div className="breadcrumb"><span>待办</span><span className="path-divider">/</span><span>{filterNames[filter]}</span></div><button className="icon-btn" title="刷新任务" aria-label="刷新任务" disabled={busy} onClick={() => void refresh()}><RefreshCw size={15} className={loading ? 'spinning' : ''} /></button></div>
      <div className="editor-scroll"><section className="todo-content" aria-labelledby="todo-heading">
        <header className="todo-page-heading"><div><h1 id="todo-heading">{filterNames[filter]}</h1><p>{activeCount} 项待完成<span>·</span>{completedCount} 项已完成</p></div><span className="todo-heading-icon"><ListTodo size={30} strokeWidth={1.2} /></span></header>
        <form className="todo-create" onSubmit={event => void add(event)}><Plus size={19} /><input ref={inputRef} name="new-task" aria-label="新任务内容" placeholder="添加一项任务，按 Enter 保存…" maxLength={2000} value={text} disabled={busy || !loaded} onChange={event => setText(event.target.value)} /><PriorityPicker label="新任务优先级" value={priority} disabled={busy || !loaded} variant="create" onChange={setPriority} /><button className="primary-btn" type="submit" disabled={busy || !loaded || !text.trim()}>添加</button></form>
        {status.kind === 'error' && <div className="todo-error" role="alert"><span>{status.text}</span><button className="text-btn" disabled={busy} onClick={() => void refresh()}>刷新重试</button></div>}
        <div className="todo-list-toolbar"><span>{query.trim() ? '找到 ' + visible.length + ' 项任务' : visible.length + ' 项任务'}</span><div className="todo-search"><Search size={14} /><input name="task-search" aria-label="查找待办" placeholder="查找任务…" value={query} onChange={event => setQuery(event.target.value)} />{query && <button className="icon-btn" aria-label="清除任务搜索" onClick={() => setQuery('')}><X size={13} /></button>}</div></div>
        {loading ? <div className="todo-empty"><LoaderCircle size={26} className="spinning" /><p>正在加载任务…</p></div> : !loaded ? null : visible.length ? <ul className="todo-list" aria-label="任务列表">{visible.map(task => {
          const index = tasks.findIndex(row => row.id === task.id);
          return <li key={task.id} data-todo-id={task.id} aria-label={task.text} className={classNames('todo-row', task.completed && 'completed', dragging === task.id && 'dragging', drop?.id === task.id && (drop.after ? 'todo-drop-after' : 'todo-drop-before'))} onDragOver={event => {
            if (!dragging || dragging === task.id || !canReorder || busy) return;
            event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
            setDrop({ id: task.id, after: event.clientY > rect.top + rect.height / 2 });
          }} onDrop={event => finishDrop(event, task)}>
            <button className="todo-drag" title={canReorder ? '拖动排序；Alt+方向键上下移动' : '在全部任务视图中排序'} aria-label={'拖动排序：' + task.text} disabled={busy || !canReorder} draggable={!busy && canReorder} onDragStart={event => { setDragging(task.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.id); const row = event.currentTarget.closest('li'); if (row) event.dataTransfer.setDragImage(row, 18, 18); }} onDragEnd={() => { setDragging(null); setDrop(null); }} onKeyDown={event => { if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); move(task, event.key === 'ArrowUp' ? -1 : 1); } }}><GripVertical size={15} /></button>
            <input className="todo-checkbox" type="checkbox" name="task-completed" checked={task.completed} disabled={busy} aria-label={(task.completed ? '标记未完成：' : '标记完成：') + task.text} onChange={() => void update(task, { completed: !task.completed })} />
            <span className="todo-text" onDoubleClick={() => { if (!busy) edit(task); }}>{task.text}</span>
            <PriorityPicker label={'任务优先级：' + task.text} value={task.priority} disabled={busy || task.completed} onChange={value => void update(task, { priority: value })} />
            <div className="todo-row-actions"><button className="icon-btn" title="编辑任务" aria-label={'编辑：' + task.text} disabled={busy} onClick={() => edit(task)}><Pencil size={14} /></button><MenuButton><button disabled={busy} onClick={() => edit(task)}>编辑任务</button><button disabled={busy || !canReorder || index === 0} onClick={() => move(task, -1)}><ArrowUp size={14} />上移</button><button disabled={busy || !canReorder || index === tasks.length - 1} onClick={() => move(task, 1)}><ArrowDown size={14} />下移</button><button className="danger-text" disabled={busy} onClick={() => setDeleting(task)}>删除任务</button></MenuButton></div>
          </li>;
        })}</ul> : <div className="todo-empty"><CheckCheck size={34} strokeWidth={1.2} /><h2>{query.trim() ? '没有找到相关任务' : filter === 'completed' ? '还没有已完成的任务' : filter === 'active' ? '当前任务都已完成' : '还没有待办事项'}</h2><p>{query.trim() ? '试试其他关键词。' : '在上方添加任务，逐项完成。'}</p></div>}
      </section></div>
      <footer className="workspace-status"><StatusIndicator status={status} /><div><span>{tasks.length} 项任务</span><span>{completedCount} 项已完成</span></div></footer>
    </main>
    {editing && <Dialog title="编辑任务" className="todo-edit-dialog" onClose={() => { if (!pending) setEditing(null); }}><form onSubmit={event => void saveEdit(event)}><label className="form-label">任务内容<textarea ref={editRef} name="task-text" className="todo-edit-input" aria-label="任务内容" rows={4} maxLength={2000} value={editText} disabled={pending} onChange={event => setEditText(event.target.value)} /></label>{status.kind === 'error' && <p className="form-error" role="alert">{status.text}</p>}<div className="modal-actions"><button className="secondary-btn" type="button" disabled={pending} onClick={() => setEditing(null)}>取消</button><button className="primary-btn" type="submit" disabled={pending || !editText.trim()}>保存</button></div></form></Dialog>}
    {deleting && <Dialog title="删除任务" onClose={() => { if (!pending) setDeleting(null); }}><p className="dialog-message">确定永久删除“{deleting.text}”？此操作无法撤销。</p>{status.kind === 'error' && <p className="form-error" role="alert">{status.text}</p>}<div className="modal-actions"><button className="secondary-btn" disabled={pending} onClick={() => setDeleting(null)}>取消</button><button className="danger-btn" disabled={pending} onClick={() => void remove()}>{pending ? '删除中…' : '永久删除'}</button></div></Dialog>}
  </>;
}
