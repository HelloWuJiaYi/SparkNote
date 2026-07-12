import { useEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { CodeMirrorBlock } from '@milkdown/components/code-block';
import { Crepe, CrepeFeature } from '@milkdown/crepe';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/nord.css';

const defaultCodeMirrorTheme = EditorView.theme(
  {
    '.cm-content, .cm-content *': { fontWeight: '350' }
  },
  { dark: false }
);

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
  readonly?: boolean;
  onChange: (markdown: string) => void;
  onUploadImage: (file: File) => Promise<string>;
};

export function MilkdownEditor({ markdown, readonly = false, onChange, onUploadImage }: MilkdownEditorProps) {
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
    let focused = false;
    const uploadImage = (file: File) => onUploadImageRef.current(file);
    const crepe = new Crepe({
      root,
      defaultValue: markdown,
      featureConfigs: {
        [CrepeFeature.CodeMirror]: {
          theme: defaultCodeMirrorTheme,
          copyText: '复制',
          onCopy: showCopyFeedback
        },
        [CrepeFeature.ImageBlock]: {
          onUpload: uploadImage
        }
      }
    }).setReadonly(readonly);

    crepe.on(listener => {
      listener.focus(() => {
        focused = true;
      });
      listener.markdownUpdated((_, nextMarkdown) => {
        if (disposed || !ready || !focused) return;
        onChangeRef.current(nextMarkdown);
      });
    });

    crepeRef.current = crepe;
    const creation = crepe.create();
    void creation.then(() => {
      if (!disposed) ready = true;
    });
    void creation.catch(error => {
      if (!disposed) console.error('Milkdown failed to create', error);
    });

    return () => {
      disposed = true;
      if (crepeRef.current === crepe) crepeRef.current = null;
      if (ready) {
        void crepe.destroy().catch(() => undefined);
      } else {
        void creation.then(() => crepe.destroy()).catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    crepeRef.current?.setReadonly(readonly);
  }, [readonly]);

  return <div ref={rootRef} />;
}
