// An opaque sandbox origin protects the editor. The outer frame also restricts
// where the inner frame can navigate, which the inner document's CSP cannot do.
const resourcePolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ');

const previewChannel = 'sparknote:html-interactive:v1';
// Form submit handlers can run locally. CSP form-action blocks navigation.
const sandboxPermissions = 'allow-scripts allow-forms';
const maxHeight = 10000;

function frameHead(frameSources: string) {
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${resourcePolicy}; frame-src ${frameSources}">`;
}

function previewDocument(source: string) {
  return `${frameHead("'none'")}
<style>html { overflow: hidden } body { margin: 0 }</style>
<script>
  (() => {
    const send = (kind, height) =>
      parent.postMessage({ channel: '${previewChannel}', kind, height }, '*');
    const schedule = requestAnimationFrame.bind(window);
    let pending = false;
    let body;
    let previousHeight;
    const resize = new ResizeObserver(measure);

    function measure() {
      if (pending) return;
      pending = true;
      schedule(() => {
        pending = false;
        if (!document.body) return;
        if (body !== document.body) {
          if (body) resize.unobserve(body);
          body = document.body;
          resize.observe(body);
        }
        const box = body.getBoundingClientRect();
        const margin = parseFloat(getComputedStyle(body).marginBottom) || 0;
        const height = Math.ceil(box.top + Math.max(box.height, body.scrollHeight) + margin);
        if (height !== previousHeight) {
          previousHeight = height;
          send('height', height);
        }
      });
    }

    new MutationObserver(measure).observe(document.documentElement, {
      subtree: true, childList: true, attributes: true, characterData: true
    });
    addEventListener('resize', measure);
    addEventListener('load', measure);
    document.documentElement.addEventListener('pointerenter', () => send('pointer-enter'));
    addEventListener('submit', event => {
      const method = event.submitter?.getAttribute('formmethod') ?? event.target.method;
      if (method?.toLowerCase() !== 'dialog') event.preventDefault();
    });
    addEventListener('error', () => send('error'));
    addEventListener('unhandledrejection', () => send('error'));
    measure();
  })();
</script>
${source}`;
}

function wrapperDocument(source: string) {
  // Escape HTML token openers so source stays inert inside the trusted bridge.
  const serializedDocument = JSON.stringify(previewDocument(source)).replaceAll('<', '\\u003c');
  return `${frameHead('about:')}
<style>html, body, iframe { display: block; width: 100%; height: 100%; border: 0; margin: 0; overflow: hidden }</style>
<body>
<script>
  const preview = document.createElement('iframe');
  preview.title = 'HTML 交互内容';
  preview.setAttribute('sandbox', '${sandboxPermissions}');
  preview.setAttribute('scrolling', 'no');
  preview.referrerPolicy = 'no-referrer';
  addEventListener('message', event => {
    if (event.source !== preview.contentWindow || event.data?.channel !== '${previewChannel}') return;
    const { kind, height } = event.data;
    if (kind === 'error' || kind === 'pointer-enter' || (kind === 'height' && Number.isFinite(height))) {
      parent.postMessage({ channel: '${previewChannel}', kind, height: kind === 'height' ? height : 0 }, '*');
    }
  });
  preview.srcdoc = ${serializedDocument};
  document.body.append(preview);
</script>`;
}

export function createHtmlInteractivePreview(
  source: string,
  setStatus: (message: string) => void,
  onPointerEnter: () => void
) {
  const frame = document.createElement('iframe');
  frame.className = 'html-interactive-frame';
  frame.title = 'HTML 交互块预览';
  frame.loading = 'lazy';
  frame.setAttribute('sandbox', sandboxPermissions);
  frame.setAttribute('scrolling', 'no');
  frame.referrerPolicy = 'no-referrer';
  frame.height = '96';
  let failed = false;
  let capped = false;

  const onMessage = ({ source: sender, data }: MessageEvent) => {
    if (sender !== frame.contentWindow || data?.channel !== previewChannel) return;
    if (data.kind === 'pointer-enter') {
      onPointerEnter();
      return;
    }
    if (data.kind === 'error') {
      failed = true;
    } else if (data.kind === 'height' && Number.isFinite(data.height)) {
      const height = Math.ceil(Math.min(maxHeight, Math.max(32, data.height)));
      if (frame.height !== String(height)) frame.height = String(height);
      capped = data.height > maxHeight;
    } else {
      return;
    }
    setStatus(failed ? '预览中的脚本执行出错，请检查 HTML 源码。' : capped ? '预览内容超过显示高度。' : '');
  };

  window.addEventListener('message', onMessage);
  frame.srcdoc = wrapperDocument(source);

  return {
    frame,
    source,
    destroy() {
      window.removeEventListener('message', onMessage);
      frame.remove();
    }
  };
}
