import { useEffect, useState } from 'react';
import { Archive, Download, LoaderCircle, Plus } from 'lucide-react';
import { api, downloadUrl } from './api';
import type { Backup, StatusState } from './types';
import { absoluteTime, formatBytes } from './utils';
import { Dialog } from './ui';

export function SettingsModal({ onClose, setStatus }: { onClose: () => void; setStatus: (status: StatusState) => void }) {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => { let active = true; api.getBackups().then(rows => { if (active) setBackups(rows); }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  const create = async () => {
    setBusy(true); setError('');
    try { await api.createBackup(); setBackups(await api.getBackups()); setStatus({ kind: 'ok', text: '备份已创建' }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (backup: Backup) => {
    if (!confirm('永久删除备份 V' + backup.version + '？')) return;
    setBusy(true); setError('');
    try { await api.deleteBackup(backup.id); setBackups(rows => rows.filter(row => row.id !== backup.id)); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <Dialog title="设置" onClose={onClose} className="settings-modal">
    <section className="setting-section"><h3>数据导出</h3><div className="setting-row"><div><strong>导出全部数据</strong><p>下载包含 Markdown 笔记、待办清单和图片的 ZIP 文件。</p></div><button className="secondary-btn" onClick={() => downloadUrl('/api/download/all.zip')}><Download size={15} />全部下载</button></div></section>
    <section className="setting-section"><div className="section-head"><div><h3>服务器备份</h3><p>保存数据库和上传图片的完整副本。</p></div><button className="secondary-btn" disabled={busy || loading} onClick={create}>{busy ? <LoaderCircle size={15} className="spinning" /> : <Plus size={15} />}创建备份</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <p className="muted">正在加载备份…</p> : backups.length ? <div className="backup-list">{backups.map(backup => <div className="backup-row" key={backup.id}><Archive size={18} /><div className="backup-info"><strong>备份 V{backup.version}</strong><span>{absoluteTime(backup.created_at)} · {formatBytes(backup.size_bytes)}</span></div><button className="text-btn" onClick={() => downloadUrl('/api/backups/' + backup.id + '/download')}>下载</button><button className="text-btn danger-text" disabled={busy} onClick={() => remove(backup)}>删除</button></div>)}</div> : <div className="settings-empty">还没有备份</div>}
    </section><div className="settings-about"><span>SparkNote</span><span>个人 Markdown 笔记空间 · 1.0.0</span></div>
  </Dialog>;
}
