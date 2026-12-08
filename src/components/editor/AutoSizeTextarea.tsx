import React, { useEffect, useLayoutEffect, useRef } from 'react';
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

interface AutoSizeTextareaProps {
  value: string;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  enableListContinue?: boolean;
  enableFormatBar?: boolean;
  initialLineIndex?: number | null;
  onChange: (val: string) => void;
  onBlur: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
}

type LineFormat = 'p' | 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'todo' | 'quote';

const LINE_PREFIX_RE = /^(\s*)(#{1,3}\s+|\[[ xX]\]\s+|[-*•]\s+|\d+\.\s+|>\s+)/;

function applyLineFormat(
  value: string,
  selStart: number,
  selEnd: number,
  fmt: LineFormat
): { nextValue: string; nextStart: number; nextEnd: number } {
  const blockStart = value.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const afterEnd = value.indexOf('\n', selEnd);
  const blockEnd = afterEnd === -1 ? value.length : afterEnd;

  const segment = value.slice(blockStart, blockEnd);
  const lines = segment.split('\n');

  // Check if all selected lines already share this format (if so, toggle back to 'p')
  const matchesFmt = (line: string): boolean => {
    const t = line.trimStart();
    if (fmt === 'h1') return /^#\s+/.test(t);
    if (fmt === 'h2') return /^##\s+/.test(t);
    if (fmt === 'h3') return /^###\s+/.test(t);
    if (fmt === 'bullet') return /^[-*•]\s+/.test(t) && !/^[-*•]\s+\[[ xX]\]\s+/.test(t);
    if (fmt === 'numbered') return /^\d+\.\s+/.test(t);
    if (fmt === 'todo') return /^\[[ xX]\]\s+/.test(t);
    if (fmt === 'quote') return /^>\s+/.test(t);
    return false;
  };
  const targetFmt: LineFormat =
    fmt !== 'p' && lines.every((l) => !l.trim() || matchesFmt(l)) ? 'p' : fmt;

  const formattedLines = lines.map((line, idx) => {
    const indentMatch = line.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : '';
    const stripped = line.replace(LINE_PREFIX_RE, '$1').slice(indent.length);

    if (targetFmt === 'p') return indent + stripped;
    if (targetFmt === 'h1') return `${indent}# ${stripped}`;
    if (targetFmt === 'h2') return `${indent}## ${stripped}`;
    if (targetFmt === 'h3') return `${indent}### ${stripped}`;
    if (targetFmt === 'bullet') return `${indent}• ${stripped}`;
    if (targetFmt === 'numbered') return `${indent}${idx + 1}. ${stripped}`;
    if (targetFmt === 'todo') return `${indent}[ ] ${stripped}`;
    if (targetFmt === 'quote') return `${indent}> ${stripped}`;
    return line;
  });

  const nextSegment = formattedLines.join('\n');
  const nextValue = value.slice(0, blockStart) + nextSegment + value.slice(blockEnd);
  return {
    nextValue,
    nextStart: blockStart,
    nextEnd: blockStart + nextSegment.length,
  };
}

function toggleInlineWrap(
  value: string,
  selStart: number,
  selEnd: number,
  marker: string
): { nextValue: string; nextStart: number; nextEnd: number } {
  const selected = value.slice(selStart, selEnd);
  const mLen = marker.length;

  // Unwrap if already wrapped outside or inside selection
  if (
    selStart >= mLen &&
    value.slice(selStart - mLen, selStart) === marker &&
    value.slice(selEnd, selEnd + mLen) === marker
  ) {
    const nextValue =
      value.slice(0, selStart - mLen) + selected + value.slice(selEnd + mLen);
    return { nextValue, nextStart: selStart - mLen, nextEnd: selEnd - mLen };
  }
  if (
    selected.length >= mLen * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const inner = selected.slice(mLen, -mLen);
    const nextValue = value.slice(0, selStart) + inner + value.slice(selEnd);
    return { nextValue, nextStart: selStart, nextEnd: selStart + inner.length };
  }

  const nextValue = value.slice(0, selStart) + marker + selected + marker + value.slice(selEnd);
  return {
    nextValue,
    nextStart: selStart + mLen,
    nextEnd: selEnd + mLen,
  };
}

export const AutoSizeTextarea: React.FC<AutoSizeTextareaProps> = ({
  value,
  placeholder,
  className = '',
  style,
  enableListContinue = false,
  enableFormatBar = false,
  initialLineIndex = null,
  onChange,
  onBlur,
  onKeyDown,
  onPaste,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const didInitRef = useRef(false);

  const syncHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  // Synchronous layout measurement prevents 1-frame height jump on mount or value updates
  useLayoutEffect(() => {
    syncHeight(ref.current);
  }, [value]);

  useEffect(() => {
    const el = ref.current;
    if (!el || didInitRef.current) return;
    didInitRef.current = true;
    el.focus({ preventScroll: true });
    if (value === '新分支节点' || value === '中心主题') {
      el.select();
    } else if (initialLineIndex !== null && initialLineIndex !== undefined && initialLineIndex >= 0) {
      const lines = el.value.split('\n');
      const clamped = Math.min(initialLineIndex, Math.max(0, lines.length - 1));
      let offset = 0;
      for (let i = 0; i < clamped; i += 1) {
        offset += lines[i].length + 1;
      }
      const pos = offset + lines[clamped].length;
      el.setSelectionRange(pos, pos);
    } else {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [value, initialLineIndex]);

  const applyFormatAndRestore = (
    compute: (s: number, e: number) => { nextValue: string; nextStart: number; nextEnd: number }
  ) => {
    const el = ref.current;
    if (!el) return;
    const s = el.selectionStart ?? 0;
    const e = el.selectionEnd ?? 0;
    const { nextValue, nextStart, nextEnd } = compute(s, e);
    onChange(nextValue);
    requestAnimationFrame(() => {
      if (!ref.current) return;
      ref.current.focus({ preventScroll: true });
      ref.current.setSelectionRange(nextStart, nextEnd);
      syncHeight(ref.current);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Markdown inline shortcuts: Ctrl/Cmd + B (**bold**) & Ctrl/Cmd + I (*italic*)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i') {
        e.preventDefault();
        const marker = k === 'b' ? '**' : '*';
        applyFormatAndRestore((s, end) => toggleInlineWrap(value, s, end, marker));
        return;
      }
    }

    // Tab / Shift+Tab multi-line indent/outdent when format bar is enabled
    if (enableFormatBar && e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const afterEnd = value.indexOf('\n', end);
      const blockEnd = afterEnd === -1 ? value.length : afterEnd;
      const seg = value.slice(lineStart, blockEnd);
      const nextSeg = e.shiftKey
        ? seg.replace(/^ {1,2}/gm, '')
        : seg.replace(/^/gm, '  ');
      const nextVal = value.slice(0, lineStart) + nextSeg + value.slice(blockEnd);
      onChange(nextVal);
      requestAnimationFrame(() => {
        if (!ref.current) return;
        ref.current.setSelectionRange(lineStart, lineStart + nextSeg.length);
        syncHeight(ref.current);
      });
      return;
    }

    if (enableListContinue && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start === end) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const currentLine = value.slice(lineStart, start);
        const bulletMatch = currentLine.match(/^(\s*)(• |- |\* )(.*)$/);
        const numMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
        const checkMatch = currentLine.match(/^(\s*)(\[[ xX]\]\s+)(.*)$/);

        let prefixToInsert: string | null = null;
        let isEmptyItem = false;

        if (bulletMatch) {
          isEmptyItem = bulletMatch[3].trim() === '';
          prefixToInsert = `${bulletMatch[1]}${bulletMatch[2]}`;
        } else if (numMatch) {
          isEmptyItem = numMatch[3].trim() === '';
          prefixToInsert = `${numMatch[1]}${Number(numMatch[2]) + 1}. `;
        } else if (checkMatch) {
          isEmptyItem = checkMatch[3].trim() === '';
          prefixToInsert = `${checkMatch[1]}[ ] `;
        }

        if (prefixToInsert !== null) {
          e.preventDefault();
          if (isEmptyItem) {
            const nextVal = value.slice(0, lineStart) + value.slice(start);
            onChange(nextVal);
            requestAnimationFrame(() => {
              el.setSelectionRange(lineStart, lineStart);
              syncHeight(el);
            });
          } else {
            const insert = `\n${prefixToInsert}`;
            const nextVal = value.slice(0, start) + insert + value.slice(end);
            onChange(nextVal);
            const nextPos = start + insert.length;
            requestAnimationFrame(() => {
              el.setSelectionRange(nextPos, nextPos);
              syncHeight(el);
            });
          }
          return;
        }
      }
    }
    onKeyDown?.(e);
  };

  return (
    <div className="relative w-full">
      {enableFormatBar && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.stopPropagation()}
          className="glass-light absolute -top-11 left-0 z-50 flex items-center gap-0.5 rounded-xl px-1.5 py-1 shadow-lg text-slate-700 dark:text-neutral-200 max-w-[min(92vw,420px)] overflow-x-auto"
        >
          {(
            [
              { fmt: 'p', icon: Type, title: '正文' },
              { fmt: 'h1', icon: Heading1, title: '一级标题 (选中多行可批量设置)' },
              { fmt: 'h2', icon: Heading2, title: '二级标题' },
              { fmt: 'h3', icon: Heading3, title: '三级标题' },
              { fmt: 'bullet', icon: List, title: '无序列表 (支持多行)' },
              { fmt: 'numbered', icon: ListOrdered, title: '编号列表 (支持多行)' },
              { fmt: 'todo', icon: CheckSquare, title: '待办清单 (支持多行)' },
              { fmt: 'quote', icon: Quote, title: '引用块 (支持多行)' },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.fmt}
                type="button"
                title={btn.title}
                onClick={() =>
                  applyFormatAndRestore((s, e) => applyLineFormat(value, s, e, btn.fmt))
                }
                className="p-1.5 rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10 transition cursor-pointer shrink-0"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
          <div className="h-4 w-px bg-slate-300/70 dark:bg-white/15 mx-0.5 shrink-0" />
          {(
            [
              { marker: '**', icon: Bold, title: '加粗 (Ctrl+B)' },
              { marker: '*', icon: Italic, title: '斜体 (Ctrl+I)' },
              { marker: '~~', icon: Strikethrough, title: '删除线' },
              { marker: '`', icon: Code, title: '行内代码' },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.marker}
                type="button"
                title={btn.title}
                onClick={() =>
                  applyFormatAndRestore((s, e) => toggleInlineWrap(value, s, e, btn.marker))
                }
                className="p-1.5 rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10 transition cursor-pointer shrink-0"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      )}

      <textarea
        ref={ref}
        rows={1}
        value={value}
        placeholder={placeholder}
        style={style}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          syncHeight(e.currentTarget);
          onChange(e.target.value);
        }}
        onBlur={onBlur}
        onKeyDown={handleKeyDown}
        onPaste={onPaste}
        className={`w-full block bg-transparent resize-none overflow-hidden focus:outline-none ${className}`}
      />
    </div>
  );
};
