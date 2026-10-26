import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, X } from 'lucide-react';
import type { StatusState } from './types';
import { classNames } from './utils';

export function MenuButton({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const menuWidth = 188;
    const nextLeft = Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.right - menuWidth));
    const nextTop = Math.max(12, Math.min(window.innerHeight - 220, rect.bottom + 6));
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
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener('keydown', escape);
    document.addEventListener('mousedown', close);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  return (
    <div className="menu-wrap" onClick={e => e.stopPropagation()}>
      <button ref={buttonRef} type="button" className="icon-btn ghost" onClick={toggleOpen} title="更多" aria-label="更多" aria-expanded={open}>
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


export function StatusIndicator({ status }: { status: StatusState }) {
  return <div className={classNames('status-indicator', 'status-' + status.kind)} role="status" aria-live="polite"><span className="status-dot" />{status.text}</div>;
}

export function Dialog({ title, children, onClose, className = '' }: { title: string; children: React.ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, [tabindex="0"]') || []);
      if (!items.length) return;
      if (event.shiftKey && (document.activeElement === items[0] || document.activeElement === ref.current)) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (!event.shiftKey && (document.activeElement === items.at(-1) || document.activeElement === ref.current)) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, []);
  return <div className="modal-mask" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div ref={ref} className={'modal ' + className} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button></div>{children}</div></div>;
}
