import { useEffect, useRef } from 'react';
import { CodeMirrorBlock } from '@milkdown/components/code-block';
import { Crepe, CrepeFeature } from '@milkdown/crepe';
import { htmlInteractivePlugins, insertHtmlInteractiveBlock } from './htmlInteractiveBlock';
import type { RegisterEditorSync } from './useNoteSession';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';

const copyFeedbackTimers = new WeakMap<HTMLButtonElement, number>();

function showCopyFeedback() {
  const button = document.activeElement;
  if (!(button instanceof HTMLButtonElement) || !button.classList.contains('copy-button')) return;

  const label = Array.from(button.childNodes).find(node => node.nodeType === Node.TEXT_NODE);
  if (!label) return;

  const previousTimer = copyFeedbackTimers.get(button);
  if (previousTimer) window.clearTimeout(previousTimer);

  label.textContent = '已复制';
  button.dataset.copied = 'true';
  button.setAttribute('aria-live', 'polite');
  button.setAttribute('aria-label', '已复制');

  const timer = window.setTimeout(() => {
    label.textContent = '复制';
    delete button.dataset.copied;
    button.setAttribute('aria-label', '复制代码');
    copyFeedbackTimers.delete(button);
  }, 1600);
  copyFeedbackTimers.set(button, timer);
}

// Replacing off-screen CodeMirror instances with shorter placeholders changes
// the document height and makes code-heavy notes jump while scrolling.
CodeMirrorBlock.TEARDOWN_DELAY = 2_147_483_647;

type MilkdownEditorProps = {
  markdown: string;
  registerEditorSync: RegisterEditorSync;
  readonly?: boolean;
  onChange: (markdown: string) => void;
  onUploadImage: (file: File) => Promise<string>;
};

export function MilkdownEditor({ markdown, readonly = false, onChange, onUploadImage, registerEditorSync }: MilkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const onChangeRef = useRef(onChange);
  const onUploadImageRef = useRef(onUploadImage);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onUploadImageRef.current = onUploadImage;
  }, [onUploadImage]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let disposed = false;
    let ready = false;
    let lastReportedMarkdown = '';
    let unregisterSync: (() => void) | undefined;
    const uploadImage = (file: File) => onUploadImageRef.current(file);
    const crepe = new Crepe({
      root,
      defaultValue: markdown,
      featureConfigs: {
        [CrepeFeature.Placeholder]: { text: '开始记录，输入 / 插入内容…' },
        [CrepeFeature.CodeMirror]: {
          copyText: '复制',
          onCopy: showCopyFeedback
        },
        [CrepeFeature.ImageBlock]: {
          onUpload: uploadImage
        },
        [CrepeFeature.BlockEdit]: {
          buildMenu: builder => {
            builder.getGroup('advanced').addItem('html-interactive', {
              label: 'HTML 交互块',
              icon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18m-11 4-2 2 2 2m4-4 2 2-2 2"/></svg>',
              onRun: insertHtmlInteractiveBlock
            });
          }
        }
      }
    }).setReadonly(readonly);
    crepe.editor.use(htmlInteractivePlugins);

    const publish = (nextMarkdown: string) => {
      if (disposed || !ready || nextMarkdown === lastReportedMarkdown) return;
      lastReportedMarkdown = nextMarkdown;
      onChangeRef.current(nextMarkdown);
    };
    const sync = () => {
      if (!disposed && ready) publish(crepe.getMarkdown());
    };
    // Keep changes flowing during continuous typing; Milkdown's own trailing
    // debounce would otherwise wait indefinitely for a pause.
    let inputTimer: number | undefined;
    const onInput = () => {
      inputTimer ??= window.setTimeout(() => {
        inputTimer = undefined;
        sync();
      }, 200);
    };
    root.addEventListener('input', onInput);
    crepe.on(listener => {
      // Read the live document: a delayed listener payload may predate a manual
      // sync performed by navigation or Ctrl+S.
      listener.markdownUpdated(sync);
      listener.blur(sync);
    });

    crepeRef.current = crepe;
    const creation = crepe.create();
    void creation.then(() => {
      if (!disposed) {
        // Use the editor's normalized initial Markdown as the baseline. Merely
        // opening or focusing a note must not count as an edit.
        lastReportedMarkdown = crepe.getMarkdown();
        ready = true;
        unregisterSync = registerEditorSync(sync);
      }
    });
    void creation.catch(error => {
      if (!disposed) console.error('Milkdown failed to create', error);
    });

    return () => {
      disposed = true;
      unregisterSync?.();
      root.removeEventListener('input', onInput);
      if (inputTimer !== undefined) window.clearTimeout(inputTimer);
      if (crepeRef.current === crepe) crepeRef.current = null;
      if (ready) {
        void crepe.destroy().catch(() => undefined);
      } else {
        void creation.then(() => crepe.destroy()).catch(() => undefined);
      }
    };
  }, [registerEditorSync]);

  useEffect(() => {
    crepeRef.current?.setReadonly(readonly);
  }, [readonly]);

  return <div ref={rootRef} />;
}
