import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import type { TodoPriority } from './types';
import { classNames } from './utils';

const options: { value: TodoPriority; label: string }[] = [
  { value: 'low', label: '待办' }, { value: 'normal', label: '一般' }, { value: 'urgent', label: '紧急' }
];
type Props = { value: TodoPriority; onChange: (value: TodoPriority) => void; label: string; disabled?: boolean; variant?: 'create' | 'task' };

export function PriorityPicker({ value, onChange, label, disabled = false, variant = 'task' }: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const selectedIndex = options.findIndex(option => option.value === value);
  const place = () => {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(168, window.innerWidth - 16);
    const height = menu.current?.offsetHeight || 130;
    const top = rect.bottom + 6 + height <= window.innerHeight - 8 ? rect.bottom + 6 : Math.max(8, rect.top - height - 6);
    setPosition({ top, left: Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width)), width });
  };
  const show = () => { if (!disabled) { setActiveIndex(selectedIndex); place(); setOpen(true); } };
  const choose = (next: TodoPriority) => {
    setOpen(false); button.current?.focus();
    if (!disabled && next !== value) onChange(next);
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent | FocusEvent) => {
      if (!button.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);
  return <div className={'priority-picker priority-picker-' + variant}>
    <button ref={button} type="button" role="combobox" className={classNames('priority-trigger', 'priority-' + value, open && 'open')} aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open ? id + '-' + activeIndex : undefined} disabled={disabled} onClick={() => open ? setOpen(false) : show()} onKeyDown={event => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
      if (event.key === 'Tab') setOpen(false);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) show(); else setActiveIndex(index => (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
      }
      if (open && (event.key === 'Home' || event.key === 'End')) { event.preventDefault(); setActiveIndex(event.key === 'Home' ? 0 : options.length - 1); }
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (open) choose(options[activeIndex].value); else show(); }
    }}><span className="priority-dot" aria-hidden="true" /><span>{options[selectedIndex].label}</span><ChevronDown size={12} aria-hidden="true" /></button>
    {open && position && createPortal(<div ref={menu} id={id} className="priority-menu" role="listbox" aria-label={label} style={position}>{options.map((option, index) => <div key={option.value} id={id + '-' + index} role="option" aria-selected={value === option.value} className={classNames('priority-option', 'priority-' + option.value, activeIndex === index && 'highlighted')} onPointerMove={() => setActiveIndex(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(option.value)}><span className="priority-dot" aria-hidden="true" /><span>{option.label}</span>{value === option.value && <Check size={14} className="priority-check" aria-hidden="true" />}</div>)}</div>, document.body)}
  </div>;
}
