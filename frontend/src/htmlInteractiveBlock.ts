import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { redo, undo } from '@milkdown/kit/prose/history';
import { Fragment, type Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $node, $remark, $view } from '@milkdown/kit/utils';
import { createHtmlInteractivePreview } from './htmlInteractivePreview';
import './html-interactive-block.css';

const nodeType = 'htmlInteractiveBlock';
const fenceLanguage = 'html-interactive';
const fenceVersion = 'sparknote:v1';
const sourceSelector = '.html-interactive-source';

type FenceTreeNode = {
  type: string;
  lang?: string | null;
  meta?: string | null;
  children?: FenceTreeNode[];
};

const htmlInteractiveRemark = $remark('htmlInteractiveRemark', () => () => tree => {
  function readInteractiveFences(node: FenceTreeNode) {
    if (node.type === 'code' && node.lang === fenceLanguage && node.meta === fenceVersion) {
      node.type = nodeType;
    }
    node.children?.forEach(readInteractiveFences);
  }
  readInteractiveFences(tree);
});

const htmlInteractiveNode = $node(nodeType, () => ({
  group: 'block',
  content: 'text*',
  marks: '',
  whitespace: 'pre',
  atom: true,
  selectable: true,
  parseDOM: [{
    tag: 'div[data-sparknote-html-interactive]',
    preserveWhitespace: 'full'
  }],
  toDOM: () => ['div', { 'data-sparknote-html-interactive': '' }, 0],
  parseMarkdown: {
    match: node => node.type === nodeType,
    runner: (state, node, type) => {
      state.openNode(type);
      if (typeof node.value === 'string' && node.value) state.addText(node.value);
      state.closeNode();
    }
  },
  toMarkdown: {
    match: node => node.type.name === nodeType,
    runner: (state, node) => {
      // The Markdown writer escapes the fence by lengthening it around backticks in the source.
      state.addNode('code', undefined, node.textContent, {
        lang: fenceLanguage,
        meta: fenceVersion
      });
    }
  }
}));

function toolbarButton(text: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  return button;
}

class HtmlInteractiveView implements NodeView {
  readonly dom = document.createElement('div');
  private readonly toolbar = document.createElement('div');
  private readonly source = document.createElement('textarea');
  private readonly output = document.createElement('div');
  private readonly status = document.createElement('div');
  private readonly selectBlock = toolbarButton('HTML 交互块');
  private readonly toggle = toolbarButton('编辑源码');
  private readonly editableObserver: MutationObserver;
  private preview?: ReturnType<typeof createHtmlInteractivePreview>;
  private editing: boolean;

  constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined
  ) {
    this.dom.className = 'html-interactive-block';
    this.dom.contentEditable = 'false';
    this.toolbar.className = 'html-interactive-toolbar';
    this.toolbar.addEventListener('pointermove', () => this.toolbar.removeAttribute('data-wait-for-pointer'));
    this.selectBlock.className = 'html-interactive-label';
    this.selectBlock.setAttribute('aria-label', '选中 HTML 交互块');
    this.selectBlock.addEventListener('click', () => this.select());
    this.toggle.addEventListener('click', event => {
      if (!this.view.editable) return;
      this.editing = !this.editing;
      // The pointer may still be over the toolbar when it moves into the preview.
      this.toolbar.toggleAttribute('data-wait-for-pointer', !this.editing && event.detail > 0);
      this.render();
      if (this.editing) this.source.focus();
    });
    this.toolbar.append(this.selectBlock, this.toggle);

    this.source.className = 'html-interactive-source';
    this.source.name = 'interactive-html-source';
    this.source.setAttribute('aria-label', 'HTML 交互块源码');
    this.source.placeholder = '编写或粘贴 HTML、CSS 和 JavaScript…';
    this.source.spellcheck = false;
    this.source.setAttribute('autocapitalize', 'off');
    this.source.setAttribute('autocomplete', 'off');
    this.source.value = node.textContent;
    this.source.addEventListener('pointerdown', () => {
      const pos = this.getPos();
      const { state } = this.view;
      if (pos === undefined || !(state.selection instanceof NodeSelection) || state.selection.from !== pos) return;
      // Release the whole-block selection before the textarea starts its native drag selection.
      this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + 1)));
    });
    this.source.addEventListener('input', () => this.saveSource());
    this.source.addEventListener('keydown', event => {
      if (event.isComposing || !this.view.editable) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.select();
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          event.preventDefault();
          const command = key === 'y' || event.shiftKey ? redo : undo;
          command(this.view.state, this.view.dispatch);
        }
      }
    });

    this.output.className = 'html-interactive-output';
    this.status.className = 'html-interactive-status';
    this.status.setAttribute('role', 'status');
    this.dom.append(this.toolbar, this.source, this.output, this.status);
    this.editing = view.editable && node.textContent.length === 0;
    this.editableObserver = new MutationObserver(() => {
      if (!this.view.editable) this.editing = false;
      this.render();
    });
    this.editableObserver.observe(view.dom, { attributes: true, attributeFilter: ['contenteditable'] });
    this.render();
  }

  update(node: ProseMirrorNode) {
    if (node.type !== this.node.type) return false;
    const text = node.textContent;
    const changed = text !== this.node.textContent;
    this.node = node;
    if (changed) {
      if (this.source.value !== text) {
        const { selectionStart, selectionEnd } = this.source;
        this.source.value = text;
        this.source.setSelectionRange(selectionStart, selectionEnd);
      }
      if (!this.editing) this.render();
    }
    return true;
  }

  selectNode() {
    // ProseMirror's default selection also makes the wrapper draggable.
    // Crepe's block handle can move the block without taking over textarea selection.
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode() {
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  stopEvent(event: Event) {
    if (!(event.target instanceof HTMLElement)) return false;
    return event.target === this.source || Boolean(event.target.closest('button'));
  }

  ignoreMutation() {
    return true;
  }

  destroy() {
    this.editableObserver.disconnect();
    this.preview?.destroy();
  }

  private select() {
    const pos = this.getPos();
    if (!this.view.editable || pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)));
    this.view.focus();
  }

  private saveSource() {
    const pos = this.getPos();
    if (!this.view.editable || pos === undefined || this.node.textContent === this.source.value) return;
    const { state } = this.view;
    const text = this.source.value;
    const content = text ? state.schema.text(text) : Fragment.empty;
    this.view.dispatch(state.tr.replaceWith(pos + 1, pos + this.node.nodeSize - 1, content));
  }

  private render() {
    const text = this.node.textContent;
    const editing = this.view.editable && this.editing;
    this.dom.dataset.mode = editing ? 'source' : 'preview';
    this.toolbar.hidden = !this.view.editable;
    this.toggle.textContent = editing ? '预览' : '编辑源码';
    this.source.hidden = !editing;
    this.output.hidden = editing || !text.trim();

    if (this.preview && (this.output.hidden || this.preview.source !== text)) {
      this.preview.destroy();
      this.preview = undefined;
    }

    if (editing) {
      this.setStatus('');
    } else if (this.output.hidden) {
      this.setStatus('此 HTML 交互块暂无内容。');
    } else if (!this.preview) {
      this.setStatus('');
      this.preview = createHtmlInteractivePreview(
        text,
        message => this.setStatus(message),
        // Chromium can retain the parent document's hover target across an iframe boundary.
        () => this.toolbar.setAttribute('data-wait-for-pointer', '')
      );
      this.output.append(this.preview.frame);
    }
  }

  private setStatus(text: string) {
    this.status.hidden = !text;
    this.status.textContent = text;
  }
}

const htmlInteractiveView = $view(htmlInteractiveNode, () =>
  (node, view, getPos) => new HtmlInteractiveView(node, view, getPos)
);

export const htmlInteractivePlugins = [...htmlInteractiveRemark, htmlInteractiveNode, htmlInteractiveView];

export function insertHtmlInteractiveBlock(ctx: Ctx) {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  const { selection } = state;
  if (!view.editable || !(selection instanceof TextSelection) || !selection.empty) return;

  const { $from } = selection;
  const depth = $from.depth;
  if (!depth || !$from.parent.isTextblock) return;
  const type = htmlInteractiveNode.type(ctx);
  const parent = $from.node(depth - 1);
  const index = $from.index(depth - 1);
  if (!parent.canReplaceWith(index, index + 1, type)) return;

  const pos = $from.before();
  const tr = state.tr.replaceWith(pos, $from.after(), type.create());
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView());
  const block = view.nodeDOM(pos);
  if (block instanceof HTMLElement) block.querySelector<HTMLTextAreaElement>(sourceSelector)?.focus();
}
