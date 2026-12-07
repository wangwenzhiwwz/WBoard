import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Bold,
  CheckSquare,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
  Type,
} from 'lucide-react';

export type NotionBlockType =
  | 'p'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'quote'
  | 'divider';

interface ParsedLine {
  type: NotionBlockType;
  indent: number;
  body: string;
  checked?: boolean;
  num?: number;
}

interface NotionLiveEditorProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  initialLineIndex?: number | null;
  enableFormatBar?: boolean;
}

interface InlineToken {
  type: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'link';
  text: string;
  url?: string;
}

const INLINE_RE =
  /(\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/g;

function parseInlineTokens(input: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let last = 0;
  INLINE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_RE.exec(input)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', text: input.slice(last, m.index) });
    if (m[2] !== undefined) tokens.push({ type: 'bold', text: m[2] });
    else if (m[3] !== undefined) tokens.push({ type: 'italic', text: m[3] });
    else if (m[4] !== undefined) tokens.push({ type: 'strike', text: m[4] });
    else if (m[5] !== undefined) tokens.push({ type: 'code', text: m[5] });
    else if (m[6] !== undefined) tokens.push({ type: 'link', text: m[6], url: m[7] });
    last = INLINE_RE.lastIndex;
  }
  if (last < input.length) tokens.push({ type: 'text', text: input.slice(last) });
  return tokens;
}

function parseMarkdownLine(rawLine: string): ParsedLine {
  if (/^---+$/.test(rawLine.trim())) {
    return { type: 'divider', indent: 0, body: '' };
  }
  const checkMatch = rawLine.match(/^(\s*)\[([ xX])\]\s+(.*)$/);
  if (checkMatch) {
    return {
      type: 'todo',
      indent: checkMatch[1].length,
      checked: checkMatch[2].toLowerCase() === 'x',
      body: checkMatch[3],
    };
  }
  const bulletMatch = rawLine.match(/^(\s*)[-•]\s+(.*)$/);
  if (bulletMatch) {
    return {
      type: 'bullet',
      indent: bulletMatch[1].length,
      body: bulletMatch[2],
    };
  }
  const numMatch = rawLine.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
  if (numMatch) {
    return {
      type: 'numbered',
      indent: numMatch[1].length,
      num: parseInt(numMatch[2], 10) || 1,
      body: numMatch[3],
    };
  }
  const quoteMatch = rawLine.match(/^>\s+(.*)$/);
  if (quoteMatch) {
    return { type: 'quote', indent: 0, body: quoteMatch[1] };
  }
  const hMatch = rawLine.match(/^(#{1,3})\s+(.*)$/);
  if (hMatch) {
    const level = hMatch[1].length;
    return {
      type: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3',
      indent: 0,
      body: hMatch[2],
    };
  }
  const indentMatch = rawLine.match(/^(\s*)(.*)$/);
  return {
    type: 'p',
    indent: indentMatch ? indentMatch[1].length : 0,
    body: indentMatch ? indentMatch[2] : rawLine,
  };
}

function appendInlineDom(container: HTMLElement, text: string) {
  if (!text) {
    container.appendChild(document.createElement('br'));
    return;
  }
  const tokens = parseInlineTokens(text);
  if (tokens.length === 0) {
    container.appendChild(document.createElement('br'));
    return;
  }
  for (const tok of tokens) {
    if (tok.type === 'bold') {
      const el = document.createElement('strong');
      el.className = 'font-semibold';
      el.textContent = tok.text;
      container.appendChild(el);
    } else if (tok.type === 'italic') {
      const el = document.createElement('em');
      el.className = 'italic';
      el.textContent = tok.text;
      container.appendChild(el);
    } else if (tok.type === 'strike') {
      const el = document.createElement('s');
      el.className = 'opacity-70';
      el.textContent = tok.text;
      container.appendChild(el);
    } else if (tok.type === 'code') {
      const el = document.createElement('code');
      el.className = 'px-1 py-0.5 rounded bg-black/10 font-mono text-[0.9em]';
      el.textContent = tok.text;
      container.appendChild(el);
    } else if (tok.type === 'link') {
      const el = document.createElement('a');
      el.href = tok.url || '#';
      el.setAttribute('data-md-link', 'true');
      el.className = 'underline decoration-current underline-offset-2 hover:opacity-70';
      el.textContent = tok.text;
      container.appendChild(el);
    } else {
      container.appendChild(document.createTextNode(tok.text));
    }
  }
}

function createCheckSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('class', 'w-2.5 h-2.5');
  svg.setAttribute('fill', 'none');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M2.5 6.2L5 8.5L9.5 3.5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.6');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

function applyBlockMetaAndChrome(
  blockEl: HTMLElement,
  type: NotionBlockType,
  indent: number,
  options?: { checked?: boolean; num?: number; preserveContent?: HTMLElement | DocumentFragment }
) {
  blockEl.setAttribute('data-block', 'true');
  blockEl.setAttribute('data-type', type);
  blockEl.setAttribute('data-indent', String(indent));
  if (options?.checked !== undefined) {
    blockEl.setAttribute('data-checked', options.checked ? 'true' : 'false');
  } else {
    blockEl.removeAttribute('data-checked');
  }
  if (options?.num !== undefined) {
    blockEl.setAttribute('data-num', String(options.num));
  } else {
    blockEl.removeAttribute('data-num');
  }

  // Extract existing content nodes if preserving
  let contentNodes: Node[] = [];
  if (options?.preserveContent) {
    contentNodes = Array.from(options.preserveContent.childNodes);
  }

  blockEl.innerHTML = '';
  blockEl.style.paddingLeft = '';

  if (type === 'divider') {
    blockEl.className = 'py-2 flex items-center select-none';
    blockEl.setAttribute('contenteditable', 'false');
    const line = document.createElement('div');
    line.className = 'h-px w-full bg-current opacity-20';
    blockEl.appendChild(line);
    return;
  }

  blockEl.removeAttribute('contenteditable');

  if (type === 'todo') {
    const checked = Boolean(options?.checked);
    blockEl.className = 'flex items-start gap-2 leading-relaxed rounded';
    blockEl.style.paddingLeft = indent > 0 ? `${indent * 12}px` : '';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('contenteditable', 'false');
    btn.setAttribute('data-marker', 'true');
    btn.setAttribute('data-todo-toggle', 'true');
    btn.className = `mt-[0.25em] shrink-0 w-4 h-4 rounded-[4px] border flex items-center justify-center transition cursor-pointer select-none ${
      checked
        ? 'bg-sky-600 border-sky-600 text-white'
        : 'border-current/40 hover:border-current/75'
    }`;
    if (checked) btn.appendChild(createCheckSvg());

    const contentSpan = document.createElement('span');
    contentSpan.setAttribute('data-content', 'true');
    contentSpan.className = `flex-1 min-w-0 outline-none ${checked ? 'line-through opacity-60' : ''}`;
    if (contentNodes.length > 0) {
      contentNodes.forEach((n) => contentSpan.appendChild(n));
    } else {
      contentSpan.appendChild(document.createElement('br'));
    }

    blockEl.appendChild(btn);
    blockEl.appendChild(contentSpan);
    return;
  }

  if (type === 'bullet') {
    blockEl.className = 'flex items-start gap-2 leading-relaxed';
    blockEl.style.paddingLeft = indent > 0 ? `${indent * 12}px` : '';

    const dot = document.createElement('span');
    dot.setAttribute('contenteditable', 'false');
    dot.setAttribute('data-marker', 'true');
    dot.className =
      'mt-[0.65em] w-1.5 h-1.5 rounded-full bg-current opacity-70 shrink-0 select-none';

    const contentSpan = document.createElement('span');
    contentSpan.setAttribute('data-content', 'true');
    contentSpan.className = 'flex-1 min-w-0 outline-none';
    if (contentNodes.length > 0) {
      contentNodes.forEach((n) => contentSpan.appendChild(n));
    } else {
      contentSpan.appendChild(document.createElement('br'));
    }

    blockEl.appendChild(dot);
    blockEl.appendChild(contentSpan);
    return;
  }

  if (type === 'numbered') {
    const num = options?.num ?? 1;
    blockEl.className = 'flex items-start gap-2 leading-relaxed';
    blockEl.style.paddingLeft = indent > 0 ? `${indent * 12}px` : '';

    const marker = document.createElement('span');
    marker.setAttribute('contenteditable', 'false');
    marker.setAttribute('data-marker', 'true');
    marker.className =
      'mt-[0.05em] text-[0.9em] font-semibold opacity-70 tabular-nums shrink-0 select-none';
    marker.textContent = `${num}.`;

    const contentSpan = document.createElement('span');
    contentSpan.setAttribute('data-content', 'true');
    contentSpan.className = 'flex-1 min-w-0 outline-none';
    if (contentNodes.length > 0) {
      contentNodes.forEach((n) => contentSpan.appendChild(n));
    } else {
      contentSpan.appendChild(document.createElement('br'));
    }

    blockEl.appendChild(marker);
    blockEl.appendChild(contentSpan);
    return;
  }

  // Paragraph / Heading / Quote
  if (type === 'h1') {
    blockEl.className = 'text-lg font-bold leading-snug outline-none';
  } else if (type === 'h2') {
    blockEl.className = 'text-base font-bold leading-snug outline-none';
  } else if (type === 'h3') {
    blockEl.className = 'text-sm font-bold leading-snug outline-none';
  } else if (type === 'quote') {
    blockEl.className =
      'border-l-[3px] border-current/40 pl-2.5 py-0.5 italic opacity-85 leading-relaxed outline-none';
  } else {
    blockEl.className = 'leading-relaxed outline-none';
    blockEl.style.paddingLeft = indent > 0 ? `${indent * 12}px` : '';
  }

  if (contentNodes.length > 0) {
    contentNodes.forEach((n) => blockEl.appendChild(n));
  } else {
    blockEl.appendChild(document.createElement('br'));
  }
}

function buildBlockElement(parsed: ParsedLine): HTMLDivElement {
  const div = document.createElement('div');
  const frag = document.createDocumentFragment();
  if (parsed.type !== 'divider') {
    const temp = document.createElement('div');
    appendInlineDom(temp, parsed.body);
    while (temp.firstChild) frag.appendChild(temp.firstChild);
  }
  applyBlockMetaAndChrome(div, parsed.type, parsed.indent, {
    checked: parsed.checked,
    num: parsed.num,
    preserveContent: frag,
  });
  return div;
}

function getBlockContentEl(blockEl: HTMLElement): HTMLElement {
  return (blockEl.querySelector('[data-content="true"]') as HTMLElement) || blockEl;
}

function extractContentFragment(blockEl: HTMLElement): DocumentFragment {
  const contentEl = getBlockContentEl(blockEl);
  const frag = document.createDocumentFragment();
  while (contentEl.firstChild) {
    frag.appendChild(contentEl.firstChild);
  }
  return frag;
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || '').replace(/\u200B/g, '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  if (el.hasAttribute('data-marker')) return '';
  if (el.tagName === 'BR') return '';

  let inner = '';
  el.childNodes.forEach((child) => {
    inner += serializeInlineNode(child);
  });

  if (!inner) return '';

  const tag = el.tagName;
  if (tag === 'STRONG' || tag === 'B') return `**${inner}**`;
  if (tag === 'EM' || tag === 'I') return `*${inner}*`;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') return `~~${inner}~~`;
  if (tag === 'CODE') return `\`${inner}\``;
  if (tag === 'A') {
    const href = el.getAttribute('href') || '';
    if (href && href !== '#' && el.hasAttribute('data-md-link')) {
      return `[${inner}](${href})`;
    }
    return inner;
  }
  return inner;
}

function serializeDomToMarkdown(root: HTMLElement): string {
  const lines: string[] = [];
  Array.from(root.childNodes).forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const txt = (child.textContent || '').replace(/\u200B/g, '');
      if (txt) lines.push(txt);
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const blockEl = child as HTMLElement;
    const type = (blockEl.getAttribute('data-type') as NotionBlockType) || 'p';
    const indent = parseInt(blockEl.getAttribute('data-indent') || '0', 10) || 0;
    const indentStr = ' '.repeat(indent);

    if (type === 'divider') {
      lines.push('---');
      return;
    }

    const contentEl = getBlockContentEl(blockEl);
    let body = '';
    contentEl.childNodes.forEach((n) => {
      body += serializeInlineNode(n);
    });

    if (type === 'h1') lines.push(`# ${body}`);
    else if (type === 'h2') lines.push(`## ${body}`);
    else if (type === 'h3') lines.push(`### ${body}`);
    else if (type === 'quote') lines.push(`> ${body}`);
    else if (type === 'bullet') lines.push(`${indentStr}- ${body}`);
    else if (type === 'numbered') {
      const num = blockEl.getAttribute('data-num') || '1';
      lines.push(`${indentStr}${num}. ${body}`);
    } else if (type === 'todo') {
      const checked = blockEl.getAttribute('data-checked') === 'true';
      lines.push(`${indentStr}[${checked ? 'x' : ' '}] ${body}`);
    } else {
      lines.push(`${indentStr}${body}`);
    }
  });
  return lines.join('\n');
}

function getCaretTextOffsetIn(container: HTMLElement): number | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.startContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(container);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

function setCaretAtOffset(container: HTMLElement, offset: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  let remaining = Math.max(0, offset);
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const len = (node.textContent || '').length;
    if (remaining <= len) {
      range.setStart(node, remaining);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    remaining -= len;
    node = walker.nextNode();
  }
  range.selectNodeContents(container);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function getBlockOfNode(root: HTMLElement, node: Node | null): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (
      cur.nodeType === Node.ELEMENT_NODE &&
      (cur as HTMLElement).parentElement === root
    ) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

function getSelectedBlocks(root: HTMLElement): HTMLElement[] {
  const allBlocks = Array.from(root.children).filter(
    (c): c is HTMLElement => c.nodeType === Node.ELEMENT_NODE
  );
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return [];
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return [];

  const startBlock = getBlockOfNode(root, range.startContainer);
  const endBlock = getBlockOfNode(root, range.endContainer);
  if (!startBlock && !endBlock) {
    return allBlocks;
  }
  const sIdx = startBlock ? allBlocks.indexOf(startBlock) : 0;
  const eIdx = endBlock ? allBlocks.indexOf(endBlock) : allBlocks.length - 1;
  const lo = Math.max(0, Math.min(sIdx, eIdx));
  const hi = Math.min(allBlocks.length - 1, Math.max(sIdx, eIdx));
  return allBlocks.slice(lo, hi + 1);
}

function renumberContiguousLists(root: HTMLElement) {
  const blocks = Array.from(root.children) as HTMLElement[];
  const counters = new Map<number, number>();
  for (const b of blocks) {
    const type = b.getAttribute('data-type');
    const indent = parseInt(b.getAttribute('data-indent') || '0', 10) || 0;
    if (type === 'numbered') {
      const next = (counters.get(indent) || 0) + 1;
      counters.set(indent, next);
      // Reset deeper indents
      for (const k of Array.from(counters.keys())) {
        if (k > indent) counters.delete(k);
      }
      b.setAttribute('data-num', String(next));
      const marker = b.querySelector('[data-marker="true"]');
      if (marker) marker.textContent = `${next}.`;
    } else {
      counters.clear();
    }
  }
}

export const NotionLiveEditor: React.FC<NotionLiveEditorProps> = ({
  value,
  onChange,
  onBlur,
  onKeyDown,
  placeholder = '输入内容...',
  className = '',
  autoFocus = true,
  initialLineIndex = null,
  enableFormatBar = false,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const composingRef = useRef(false);
  const [isEmpty, setIsEmpty] = useState(!value);
  const [activeFormats, setActiveFormats] = useState<{
    block: NotionBlockType;
    bold: boolean;
    italic: boolean;
    strike: boolean;
    code: boolean;
  }>({ block: 'p', bold: false, italic: false, strike: false, code: false });

  const renderMarkdownToDom = useCallback((md: string) => {
    const root = editorRef.current;
    if (!root) return;
    root.innerHTML = '';
    const lines = md.split('\n');
    for (const line of lines) {
      root.appendChild(buildBlockElement(parseMarkdownLine(line)));
    }
    setIsEmpty(md.length === 0);
  }, []);

  // Sync external `value` changes (initial mount, undo/redo, external updates)
  useLayoutEffect(() => {
    if (lastEmittedRef.current === value) {
      setIsEmpty(value.length === 0);
      return;
    }
    renderMarkdownToDom(value);
    lastEmittedRef.current = value;
  }, [value, renderMarkdownToDom]);

  const updateToolbarState = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) return;

    const block = getBlockOfNode(root, sel.anchorNode);
    const blockType = (block?.getAttribute('data-type') as NotionBlockType) || 'p';

    let bold = false;
    let italic = false;
    let strike = false;
    let code = false;
    let cur: Node | null = sel.anchorNode;
    while (cur && cur !== root) {
      if (cur.nodeType === Node.ELEMENT_NODE) {
        const tag = (cur as HTMLElement).tagName;
        if (tag === 'STRONG' || tag === 'B') bold = true;
        if (tag === 'EM' || tag === 'I') italic = true;
        if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') strike = true;
        if (tag === 'CODE') code = true;
      }
      cur = cur.parentNode;
    }
    setActiveFormats({ block: blockType, bold, italic, strike, code });
  }, []);

  // Focus & place cursor on initial mount
  useEffect(() => {
    if (!autoFocus) return;
    const root = editorRef.current;
    if (!root) return;
    root.focus();
    const blocks = Array.from(root.children) as HTMLElement[];
    if (blocks.length === 0) return;

    const targetIdx =
      initialLineIndex !== null && initialLineIndex >= 0 && initialLineIndex < blocks.length
        ? initialLineIndex
        : blocks.length - 1;
    const targetBlock = blocks[targetIdx];
    const contentEl = getBlockContentEl(targetBlock);
    setCaretAtOffset(contentEl, contentEl.textContent?.length || 0);
    updateToolbarState();
  }, [autoFocus, initialLineIndex, updateToolbarState]);

  const emitChange = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const md = serializeDomToMarkdown(root);
    lastEmittedRef.current = md;
    setIsEmpty(md.length === 0);
    onChange(md);
    updateToolbarState();
  }, [onChange, updateToolbarState]);

  const ensureNormalizedBlocks = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    // Ensure root always has at least one block div
    if (root.childNodes.length === 0) {
      const empty = buildBlockElement({ type: 'p', indent: 0, body: '' });
      root.appendChild(empty);
      setCaretAtOffset(empty, 0);
      return;
    }
    // Wrap any stray top-level text nodes or <br> into a p block
    Array.from(root.childNodes).forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const div = document.createElement('div');
        applyBlockMetaAndChrome(div, 'p', 0);
        div.innerHTML = '';
        div.appendChild(document.createTextNode(child.textContent || ''));
        root.replaceChild(div, child);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!el.hasAttribute('data-block')) {
          const frag = document.createDocumentFragment();
          while (el.firstChild) frag.appendChild(el.firstChild);
          const div = document.createElement('div');
          applyBlockMetaAndChrome(div, 'p', 0, { preserveContent: frag });
          root.replaceChild(div, el);
        }
      }
    });
  }, []);

  const tryApplyLiveMarkdownRules = useCallback((): boolean => {
    const root = editorRef.current;
    if (!root) return false;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const block = getBlockOfNode(root, sel.anchorNode);
    if (!block) return false;

    const blockType = (block.getAttribute('data-type') as NotionBlockType) || 'p';
    const contentEl = getBlockContentEl(block);
    const caretOffset = getCaretTextOffsetIn(contentEl);
    if (caretOffset === null) return false;

    // 1. Block-level shortcut when block is plain paragraph `p`
    if (blockType === 'p') {
      const fullText = contentEl.textContent || '';
      const beforeCaret = fullText.slice(0, caretOffset);
      const afterCaretText = fullText.slice(caretOffset);

      let matchedType: NotionBlockType | null = null;
      let prefixLen = 0;
      let checked = false;
      let num = 1;

      if (/^###\s$/.test(beforeCaret)) {
        matchedType = 'h3';
        prefixLen = 4;
      } else if (/^##\s$/.test(beforeCaret)) {
        matchedType = 'h2';
        prefixLen = 3;
      } else if (/^#\s$/.test(beforeCaret)) {
        matchedType = 'h1';
        prefixLen = 2;
      } else if (/^[-*•]\s$/.test(beforeCaret)) {
        matchedType = 'bullet';
        prefixLen = 2;
      } else if (/^(\d+)\.\s$/.test(beforeCaret)) {
        const m = beforeCaret.match(/^(\d+)\.\s$/)!;
        matchedType = 'numbered';
        prefixLen = m[0].length;
        num = parseInt(m[1], 10) || 1;
      } else if (/^\[([ xX]?)\]\s$/.test(beforeCaret)) {
        const m = beforeCaret.match(/^\[([ xX]?)\]\s$/)!;
        matchedType = 'todo';
        prefixLen = m[0].length;
        checked = m[1].toLowerCase() === 'x';
      } else if (/^>\s$/.test(beforeCaret)) {
        matchedType = 'quote';
        prefixLen = 2;
      }

      if (matchedType) {
        // Remove prefixLen characters from the start of contentEl
        const r = document.createRange();
        let rem = prefixLen;
        const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);
        let endNode: Node | null = null;
        let endOff = 0;
        let n: Node | null = walker.nextNode();
        while (n) {
          const len = (n.textContent || '').length;
          if (rem <= len) {
            endNode = n;
            endOff = rem;
            break;
          }
          rem -= len;
          n = walker.nextNode();
        }
        if (endNode) {
          r.setStart(contentEl, 0);
          r.setEnd(endNode, endOff);
          r.deleteContents();
        } else if (afterCaretText === '') {
          contentEl.innerHTML = '';
        }

        const indent = parseInt(block.getAttribute('data-indent') || '0', 10) || 0;
        const frag = extractContentFragment(block);
        applyBlockMetaAndChrome(block, matchedType, indent, {
          checked,
          num,
          preserveContent: frag,
        });
        if (matchedType === 'numbered') {
          renumberContiguousLists(root);
        }
        const newContent = getBlockContentEl(block);
        setCaretAtOffset(newContent, 0);
        return true;
      }
    }

    // 2. Inline-level shortcuts in the active text node
    const anchor = sel.anchorNode;
    if (anchor && anchor.nodeType === Node.TEXT_NODE) {
      const txt = anchor.textContent || '';
      const off = sel.anchorOffset;
      const before = txt.slice(0, off);
      const after = txt.slice(off);

      const rules: Array<{
        re: RegExp;
        tag: 'strong' | 'em' | 's' | 'code';
        cls: string;
      }> = [
        { re: /\*\*([^*]+)\*\*$/, tag: 'strong', cls: 'font-semibold' },
        { re: /(?:^|[^*])\*([^*]+)\*$/, tag: 'em', cls: 'italic' },
        { re: /~~([^~]+)~~$/, tag: 's', cls: 'opacity-70' },
        {
          re: /`([^`]+)`$/,
          tag: 'code',
          cls: 'px-1 py-0.5 rounded bg-black/10 font-mono text-[0.9em]',
        },
      ];

      for (const rule of rules) {
        const m = before.match(rule.re);
        if (!m) continue;
        // For italic regex `(?:^|[^*])\*([^*]+)\*$`, full match might include 1 leading char
        const syntaxLen =
          rule.tag === 'em' ? m[1].length + 2 : m[0].length;
        const startIdx = before.length - syntaxLen;
        const prefixText = before.slice(0, startIdx);

        const parent = anchor.parentNode;
        if (!parent) break;

        const frag = document.createDocumentFragment();
        if (prefixText) frag.appendChild(document.createTextNode(prefixText));

        const el = document.createElement(rule.tag);
        el.className = rule.cls;
        el.textContent = m[1];
        frag.appendChild(el);

        // Ensure a text node after the formatted element so user can keep typing unformatted text
        const afterNode = document.createTextNode(after || '\u200B');
        frag.appendChild(afterNode);

        parent.replaceChild(frag, anchor);
        const range = document.createRange();
        range.setStart(afterNode, after ? 0 : 1);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return true;
      }
    }

    return false;
  }, []);

  const handleInput = useCallback(() => {
    if (composingRef.current) return;
    ensureNormalizedBlocks();
    tryApplyLiveMarkdownRules();
    emitChange();
  }, [ensureNormalizedBlocks, tryApplyLiveMarkdownRules, emitChange]);

  const handleCompositionStart = () => {
    composingRef.current = true;
  };

  const handleCompositionEnd = () => {
    composingRef.current = false;
    handleInput();
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const toggleBtn = target.closest('[data-todo-toggle="true"]') as HTMLElement | null;
    if (toggleBtn) {
      e.preventDefault();
      e.stopPropagation();
      const block = toggleBtn.closest('[data-block="true"]') as HTMLElement | null;
      if (block) {
        const wasChecked = block.getAttribute('data-checked') === 'true';
        const indent = parseInt(block.getAttribute('data-indent') || '0', 10) || 0;
        const frag = extractContentFragment(block);
        applyBlockMetaAndChrome(block, 'todo', indent, {
          checked: !wasChecked,
          preserveContent: frag,
        });
        emitChange();
      }
      return;
    }
    updateToolbarState();
  };

  const applyBlockFormat = (targetType: NotionBlockType) => {
    const root = editorRef.current;
    if (!root) return;
    root.focus();

    let blocks = getSelectedBlocks(root);
    if (blocks.length === 0) {
      blocks = Array.from(root.children).filter(
        (c): c is HTMLElement => c.nodeType === Node.ELEMENT_NODE
      );
    }
    if (blocks.length === 0) return;

    const allSame = blocks.every((b) => b.getAttribute('data-type') === targetType);
    const nextType: NotionBlockType =
      allSame && targetType !== 'p' ? 'p' : targetType;

    let numCounter = 1;
    for (const block of blocks) {
      const currentType = block.getAttribute('data-type') as NotionBlockType;
      if (currentType === 'divider') continue;
      const indent = parseInt(block.getAttribute('data-indent') || '0', 10) || 0;
      const checked = block.getAttribute('data-checked') === 'true';
      const frag = extractContentFragment(block);
      applyBlockMetaAndChrome(block, nextType, indent, {
        checked: nextType === 'todo' ? checked : undefined,
        num: nextType === 'numbered' ? numCounter++ : undefined,
        preserveContent: frag,
      });
    }

    renumberContiguousLists(root);

    // Restore selection spanning the formatted blocks
    const sel = window.getSelection();
    if (sel && blocks.length > 0) {
      const firstContent = getBlockContentEl(blocks[0]);
      const lastContent = getBlockContentEl(blocks[blocks.length - 1]);
      const range = document.createRange();
      if (blocks.length === 1) {
        range.selectNodeContents(firstContent);
        range.collapse(false);
      } else {
        range.setStart(firstContent, 0);
        range.setEnd(lastContent, lastContent.childNodes.length);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    }

    emitChange();
  };

  const toggleInlineFormat = (fmt: 'bold' | 'italic' | 'strike' | 'code') => {
    const root = editorRef.current;
    if (!root) return;
    root.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    if (fmt === 'bold') {
      document.execCommand('bold');
      // Normalize <b> -> <strong class="font-semibold">
      root.querySelectorAll('b').forEach((b) => {
        const strong = document.createElement('strong');
        strong.className = 'font-semibold';
        while (b.firstChild) strong.appendChild(b.firstChild);
        b.replaceWith(strong);
      });
      root.querySelectorAll('strong').forEach((s) => {
        s.className = 'font-semibold';
      });
    } else if (fmt === 'italic') {
      document.execCommand('italic');
      root.querySelectorAll('i').forEach((iEl) => {
        const em = document.createElement('em');
        em.className = 'italic';
        while (iEl.firstChild) em.appendChild(iEl.firstChild);
        iEl.replaceWith(em);
      });
      root.querySelectorAll('em').forEach((em) => {
        em.className = 'italic';
      });
    } else if (fmt === 'strike') {
      document.execCommand('strikeThrough');
      root.querySelectorAll('strike, del').forEach((el) => {
        const s = document.createElement('s');
        s.className = 'opacity-70';
        while (el.firstChild) s.appendChild(el.firstChild);
        el.replaceWith(s);
      });
      root.querySelectorAll('s').forEach((s) => {
        s.className = 'opacity-70';
      });
    } else if (fmt === 'code') {
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return;
      // Check if already inside <code>
      let codeAncestor: HTMLElement | null = null;
      let cur: Node | null = range.commonAncestorContainer;
      while (cur && cur !== root) {
        if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === 'CODE') {
          codeAncestor = cur as HTMLElement;
          break;
        }
        cur = cur.parentNode;
      }
      if (codeAncestor) {
        const txt = document.createTextNode(codeAncestor.textContent || '');
        codeAncestor.replaceWith(txt);
        const r = document.createRange();
        r.selectNodeContents(txt);
        sel.removeAllRanges();
        sel.addRange(r);
      } else if (!range.collapsed) {
        const selectedText = range.toString();
        const codeEl = document.createElement('code');
        codeEl.className = 'px-1 py-0.5 rounded bg-black/10 font-mono text-[0.9em]';
        codeEl.textContent = selectedText;
        range.deleteContents();
        range.insertNode(codeEl);
        const r = document.createRange();
        r.selectNodeContents(codeEl);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }

    emitChange();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (composingRef.current) return;
    const root = editorRef.current;
    if (!root) return;

    // Keyboard shortcuts for inline formatting
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') {
        e.preventDefault();
        toggleInlineFormat('bold');
        return;
      }
      if (k === 'i') {
        e.preventDefault();
        toggleInlineFormat('italic');
        return;
      }
      if (k === 'e') {
        e.preventDefault();
        toggleInlineFormat('code');
        return;
      }
    }

    // Tab / Shift+Tab multi-line indent & outdent
    if (e.key === 'Tab') {
      e.preventDefault();
      const blocks = getSelectedBlocks(root);
      if (blocks.length === 0) return;
      for (const b of blocks) {
        const type = (b.getAttribute('data-type') as NotionBlockType) || 'p';
        if (type === 'divider') continue;
        const curIndent = parseInt(b.getAttribute('data-indent') || '0', 10) || 0;
        const nextIndent = e.shiftKey
          ? Math.max(0, curIndent - 2)
          : Math.min(12, curIndent + 2);
        if (nextIndent === curIndent) continue;
        b.setAttribute('data-indent', String(nextIndent));
        if (type === 'p' || type === 'bullet' || type === 'numbered' || type === 'todo') {
          b.style.paddingLeft = nextIndent > 0 ? `${nextIndent * 12}px` : '';
        }
      }
      renumberContiguousLists(root);
      emitChange();
      return;
    }

    // Enter: deterministic block split & list continuation
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!range.collapsed) {
        range.deleteContents();
      }
      const block = getBlockOfNode(root, range.startContainer);
      if (!block) return;

      const type = (block.getAttribute('data-type') as NotionBlockType) || 'p';
      const indent = parseInt(block.getAttribute('data-indent') || '0', 10) || 0;
      const contentEl = getBlockContentEl(block);
      const textContent = (contentEl.textContent || '').replace(/\u200B/g, '');

      // Convert "---" + Enter into divider + new paragraph
      if (type === 'p' && /^---+$/.test(textContent.trim())) {
        applyBlockMetaAndChrome(block, 'divider', 0);
        const nextBlock = buildBlockElement({ type: 'p', indent: 0, body: '' });
        block.after(nextBlock);
        setCaretAtOffset(getBlockContentEl(nextBlock), 0);
        emitChange();
        return;
      }

      // Empty list/todo/quote item -> exit list back to plain paragraph
      if (
        (type === 'bullet' || type === 'numbered' || type === 'todo' || type === 'quote') &&
        textContent.trim() === ''
      ) {
        applyBlockMetaAndChrome(block, 'p', indent);
        renumberContiguousLists(root);
        setCaretAtOffset(getBlockContentEl(block), 0);
        emitChange();
        return;
      }

      // Split block at caret
      const tailRange = document.createRange();
      tailRange.setStart(range.startContainer, range.startOffset);
      tailRange.setEnd(contentEl, contentEl.childNodes.length);
      const tailFrag = tailRange.extractContents();
      if (!contentEl.textContent && !contentEl.querySelector('br')) {
        contentEl.appendChild(document.createElement('br'));
      }

      let nextType: NotionBlockType = 'p';
      let nextIndent = indent;
      let nextNum = 1;
      if (type === 'bullet') nextType = 'bullet';
      else if (type === 'todo') nextType = 'todo';
      else if (type === 'numbered') {
        nextType = 'numbered';
        nextNum = (parseInt(block.getAttribute('data-num') || '1', 10) || 1) + 1;
      } else if (type === 'h1' || type === 'h2' || type === 'h3' || type === 'quote') {
        nextType = 'p';
        nextIndent = 0;
      }

      const newBlock = document.createElement('div');
      applyBlockMetaAndChrome(newBlock, nextType, nextIndent, {
        checked: nextType === 'todo' ? false : undefined,
        num: nextType === 'numbered' ? nextNum : undefined,
        preserveContent: tailFrag,
      });
      block.after(newBlock);
      renumberContiguousLists(root);
      setCaretAtOffset(getBlockContentEl(newBlock), 0);
      emitChange();
      return;
    }

    // Backspace at offset 0 of a formatted block -> downgrade to `p` or merge cleanly
    if (e.key === 'Backspace') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const block = getBlockOfNode(root, sel.anchorNode);
        if (block) {
          const contentEl = getBlockContentEl(block);
          const off = getCaretTextOffsetIn(contentEl);
          if (off === 0) {
            const type = (block.getAttribute('data-type') as NotionBlockType) || 'p';
            const indent = parseInt(block.getAttribute('data-indent') || '0', 10) || 0;
            if (type !== 'p') {
              e.preventDefault();
              const frag = extractContentFragment(block);
              applyBlockMetaAndChrome(block, 'p', indent, { preserveContent: frag });
              renumberContiguousLists(root);
              setCaretAtOffset(getBlockContentEl(block), 0);
              emitChange();
              return;
            }
            if (indent > 0) {
              e.preventDefault();
              const nextIndent = Math.max(0, indent - 2);
              block.setAttribute('data-indent', String(nextIndent));
              block.style.paddingLeft = nextIndent > 0 ? `${nextIndent * 12}px` : '';
              emitChange();
              return;
            }
            const prev = block.previousElementSibling as HTMLElement | null;
            if (prev) {
              e.preventDefault();
              if (prev.getAttribute('data-type') === 'divider') {
                prev.remove();
                emitChange();
                return;
              }
              const prevContent = getBlockContentEl(prev);
              const prevLen = (prevContent.textContent || '').replace(/\u200B/g, '').length;
              // Remove placeholder <br> from prev if empty
              if (prevLen === 0) prevContent.innerHTML = '';
              const frag = extractContentFragment(block);
              Array.from(frag.childNodes).forEach((n) => {
                if (n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).tagName === 'BR') return;
                prevContent.appendChild(n);
              });
              if (prevContent.childNodes.length === 0) {
                prevContent.appendChild(document.createElement('br'));
              }
              block.remove();
              renumberContiguousLists(root);
              setCaretAtOffset(prevContent, prevLen);
              emitChange();
              return;
            }
          }
        }
      }
    }

    onKeyDown?.(e);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const root = editorRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const lines = text.replace(/\r\n/g, '\n').split('\n');
    if (lines.length === 1) {
      document.execCommand('insertText', false, lines[0]);
      emitChange();
      return;
    }

    const range = sel.getRangeAt(0);
    if (!range.collapsed) range.deleteContents();
    const block = getBlockOfNode(root, range.startContainer);
    if (!block) return;

    const contentEl = getBlockContentEl(block);
    const tailRange = document.createRange();
    tailRange.setStart(range.startContainer, range.startOffset);
    tailRange.setEnd(contentEl, contentEl.childNodes.length);
    const tailFrag = tailRange.extractContents();

    // Append first pasted line to current block
    const firstParsed = parseMarkdownLine(lines[0]);
    if (firstParsed.body) {
      appendInlineDom(contentEl, firstParsed.body);
    }

    let anchorBlock: HTMLElement = block;
    for (let i = 1; i < lines.length; i++) {
      const parsed = parseMarkdownLine(lines[i]);
      const newBlock = buildBlockElement(parsed);
      anchorBlock.after(newBlock);
      anchorBlock = newBlock;
    }

    // Re-attach original tail to last pasted block
    const lastContent = getBlockContentEl(anchorBlock);
    const tailOffset = (lastContent.textContent || '').length;
    if (lastContent.firstChild && (lastContent.firstChild as HTMLElement).tagName === 'BR') {
      lastContent.innerHTML = '';
    }
    Array.from(tailFrag.childNodes).forEach((n) => {
      if (n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).tagName === 'BR') return;
      lastContent.appendChild(n);
    });
    if (lastContent.childNodes.length === 0) {
      lastContent.appendChild(document.createElement('br'));
    }

    renumberContiguousLists(root);
    setCaretAtOffset(lastContent, tailOffset);
    emitChange();
  };

  const handleWrapperBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && wrapperRef.current?.contains(nextTarget)) {
      return;
    }
    onBlur?.();
  };

  const blockBtnClass = (active: boolean) =>
    `px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-0.5 transition cursor-pointer select-none ${
      active
        ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300'
        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/10'
    }`;

  return (
    <div
      ref={wrapperRef}
      className="relative w-full"
      onBlur={handleWrapperBlur}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {enableFormatBar && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 bottom-full mb-2 z-50 flex flex-wrap items-center gap-0.5 p-1 rounded-xl border border-slate-200/90 dark:border-zinc-700/80 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-lg text-xs max-w-[360px]"
        >
          <button
            type="button"
            title="正文"
            onClick={() => applyBlockFormat('p')}
            className={blockBtnClass(activeFormats.block === 'p')}
          >
            <Type className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="一级标题 (# )"
            onClick={() => applyBlockFormat('h1')}
            className={blockBtnClass(activeFormats.block === 'h1')}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="二级标题 (## )"
            onClick={() => applyBlockFormat('h2')}
            className={blockBtnClass(activeFormats.block === 'h2')}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="三级标题 (### )"
            onClick={() => applyBlockFormat('h3')}
            className={blockBtnClass(activeFormats.block === 'h3')}
          >
            <Heading3 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-200 dark:bg-zinc-700 mx-0.5" />

          <button
            type="button"
            title="无序列表 (- )"
            onClick={() => applyBlockFormat('bullet')}
            className={blockBtnClass(activeFormats.block === 'bullet')}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="有序列表 (1. )"
            onClick={() => applyBlockFormat('numbered')}
            className={blockBtnClass(activeFormats.block === 'numbered')}
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="待办清单 ([ ] )"
            onClick={() => applyBlockFormat('todo')}
            className={blockBtnClass(activeFormats.block === 'todo')}
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="引用 (> )"
            onClick={() => applyBlockFormat('quote')}
            className={blockBtnClass(activeFormats.block === 'quote')}
          >
            <Quote className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-200 dark:bg-zinc-700 mx-0.5" />

          <button
            type="button"
            title="加粗 (Ctrl+B)"
            onClick={() => toggleInlineFormat('bold')}
            className={blockBtnClass(activeFormats.bold)}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="斜体 (Ctrl+I)"
            onClick={() => toggleInlineFormat('italic')}
            className={blockBtnClass(activeFormats.italic)}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="删除线"
            onClick={() => toggleInlineFormat('strike')}
            className={blockBtnClass(activeFormats.strike)}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="行内代码 (Ctrl+E)"
            onClick={() => toggleInlineFormat('code')}
            className={blockBtnClass(activeFormats.code)}
          >
            <Code className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isEmpty && (
        <div className="pointer-events-none select-none absolute inset-0 opacity-45 leading-relaxed">
          {placeholder}
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={handleInput}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onKeyDown={handleEditorKeyDown}
        onKeyUp={updateToolbarState}
        onMouseUp={updateToolbarState}
        onClick={handleClick}
        onPaste={handlePaste}
        className={`w-full outline-none flex flex-col gap-1 break-words cursor-text ${className}`}
      />
    </div>
  );
};
