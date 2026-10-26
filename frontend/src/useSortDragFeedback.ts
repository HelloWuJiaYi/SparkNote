import { useEffect, useRef } from 'react';

// Keep native drag feedback neutral over non-sortable parts of this app.
// Invalid drops are swallowed rather than inserted into text fields/editors.
export function useSortDragFeedback(active: boolean, isTarget: (target: Element) => boolean, clearTarget: () => void, finish: () => void) {
  const handlers = useRef({ isTarget, clearTarget, finish });
  handlers.current = { isTarget, clearTarget, finish };
  useEffect(() => {
    if (!active) return;
    document.body.classList.add('sorting-active');
    let finishTimer: number | undefined;
    const inside = (event: DragEvent) => event.target instanceof Element && !!event.target.closest('.app-shell');
    const over = (event: DragEvent) => {
      if (!inside(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      if (!handlers.current.isTarget(event.target as Element)) {
        handlers.current.clearTarget(); event.stopPropagation();
      }
    };
    const drop = (event: DragEvent) => {
      if (!inside(event)) return;
      event.preventDefault();
      if (!handlers.current.isTarget(event.target as Element)) event.stopPropagation();
      finishTimer = window.setTimeout(() => handlers.current.finish(), 0);
    };
    const end = () => handlers.current.finish();
    document.addEventListener('dragenter', over, true);
    document.addEventListener('dragover', over, true);
    document.addEventListener('drop', drop, true);
    document.addEventListener('dragend', end, true);
    return () => {
      if (finishTimer !== undefined) window.clearTimeout(finishTimer);
      document.body.classList.remove('sorting-active');
      document.removeEventListener('dragenter', over, true);
      document.removeEventListener('dragover', over, true);
      document.removeEventListener('drop', drop, true);
      document.removeEventListener('dragend', end, true);
    };
  }, [active]);
}
