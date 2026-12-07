import React, { useMemo, useState } from 'react';

/**
 * Lightweight rich-text renderer for sticky notes. It renders a small,
 * Notion-like subset of Markdown inline (bold, italic, strikethrough, inline
 * code, headings, bullet/ordered lists, task checkboxes and links), plus
 * auto-links bare URLs. Task checkboxes are interactive: toggling one rewrites
 * the underlying plain text via `onToggleCheckbox`, and a drag handle lets the
 * user reorder todo lines via `onReorderTodos`.
 */

interface StickyRichTextProps {
  text: string;
  className?: string;
  onToggleCheckbox?: (newText: string) => void;
  onReorderTodos?: (newText: string) => void;
  onDoubleClickBlock?: (lineIndex: number) => void;
}

interface InlineToken {
  type: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'link';
  text: string;
  url?: string;
}

const INLINE_RE = /(\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/g;

function parseInline(input: string): InlineToken[] {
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

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const tokens = parseInline(text);
  tokens.forEach((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.type === 'bold') {
      out.push(
        <strong key={key} className="font-semibold">
          {tok.text}
        </strong>
      );
    } else if (tok.type === 'italic') {
      out.push(
        <em key={key} className="italic">
          {tok.text}
        </em>
      );
    } else if (tok.type === 'strike') {
      out.push(
        <s key={key} className="opacity-70">
          {tok.text}
        </s>
      );
    } else if (tok.type === 'code') {
      out.push(
        <code
          key={key}
          className="px-[0.35em] py-[0.1em] rounded-[5px] bg-current/10 border border-current/10 font-mono text-[0.875em]"
        >
          {tok.text}
        </code>
      );
    } else if (tok.type === 'link') {
      out.push(
        <a
          key={key}
          href={tok.url}
          target="_blank"
          rel="noreferrer noopener"
          onPointerDown={(e) => e.stopPropagation()}
          className="underline decoration-current/45 hover:decoration-current underline-offset-[3px] hover:opacity-80 transition-opacity"
        >
          {tok.text}
        </a>
      );
    } else {
      // Auto-link bare URLs within plain text.
      const parts = tok.text.split(URL_RE);
      const urls = tok.text.match(URL_RE) || [];
      parts.forEach((part, j) => {
        if (j > 0 && urls[j - 1]) {
          out.push(
            <a
              key={`${key}-u${j}`}
              href={urls[j - 1]}
              target="_blank"
              rel="noreferrer noopener"
              onPointerDown={(e) => e.stopPropagation()}
              className="underline decoration-current underline-offset-2 hover:opacity-70 break-all"
            >
              {urls[j - 1]}
            </a>
          );
        }
        if (part) out.push(<React.Fragment key={`${key}-t${j}`}>{part}</React.Fragment>);
      });
    }
  });
  return out;
}

export const StickyRichText: React.FC<StickyRichTextProps> = ({
  text,
  className = '',
  onToggleCheckbox,
  onReorderTodos,
  onDoubleClickBlock,
}) => {
  const lines = useMemo(() => text.split('\n'), [text]);
  // Dragging source line index and the current drop target line index.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const dragEnabled = Boolean(onReorderTodos);

  // Reorder the todo line currently at `from` to sit at `to` (a todo line).
  const reorderTodos = (from: number, to: number) => {
    if (from === to || !onReorderTodos) return;
    const todoIdxs = lines
      .map((l, i) => (/^\[[ xX]\]\s+/.test(l) ? i : -1))
      .filter((i) => i >= 0);
    if (todoIdxs.length < 2) return;
    if (!todoIdxs.includes(from) || !todoIdxs.includes(to)) return;
    const reordered = [...todoIdxs];
    const fromPos = reordered.indexOf(from);
    const toPos = reordered.indexOf(to);
    reordered.splice(fromPos, 1);
    reordered.splice(toPos, 0, from);
    const next = [...lines];
    reordered.forEach((origIdx, order) => {
      next[todoIdxs[order]] = lines[origIdx];
    });
    onReorderTodos(next.join('\n'));
  };

  const handleDragStart = (idx: number) => {
    setDragIndex(idx);
  };
  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== idx) setOverIndex(idx);
  };
  const handleDrop = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== idx) reorderTodos(dragIndex, idx);
    setDragIndex(null);
    setOverIndex(null);
  };
  const handleDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <div className={`flex flex-col gap-[0.3rem] ${className}`}>
      {lines.map((rawLine, idx) => {
        const line = rawLine;
        const key = `l${idx}`;
        const clickHandler = onDoubleClickBlock
          ? (e: React.MouseEvent) => {
              e.stopPropagation();
              onDoubleClickBlock(idx);
            }
          : undefined;

        // Task checkbox: [ ] or [x]
        const checkMatch = line.match(/^(\s*)\[([ xX])\]\s+(.*)$/);
        if (checkMatch) {
          const checked = checkMatch[2].toLowerCase() === 'x';
          const indent = checkMatch[1];
          const body = checkMatch[3];
          const isDragging = dragIndex === idx;
          const isOver = overIndex === idx;
          return (
            <div
              key={key}
              onDoubleClick={clickHandler}
              className={`group/todo flex items-start gap-2 leading-relaxed rounded transition-colors ${
                isOver ? 'bg-black/10' : ''
              } ${isDragging ? 'opacity-40' : ''}`}
              style={{ paddingLeft: `${indent.length * 12}px` }}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={(e) => handleDrop(e, idx)}
            >
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!onToggleCheckbox) return;
                  const next = lines.map((l, i) => {
                    if (i !== idx) return l;
                    return checked
                      ? l.replace(/^(\s*)\[[ xX]\]/, `${indent}[ ]`)
                      : l.replace(/^(\s*)\[[ xX]\]/, `${indent}[x]`);
                  });
                  onToggleCheckbox(next.join('\n'));
                }}
                className={`mt-[0.26em] shrink-0 w-4 h-4 rounded-[5px] border-[1.5px] flex items-center justify-center transition cursor-pointer ${
                  checked
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'border-current/35 hover:border-current/70 hover:bg-current/5'
                }`}
                aria-label={checked ? '标记为未完成' : '标记为已完成'}
              >
                {checked && (
                  <svg viewBox="0 0 12 12" className="w-2.5 h-2.5" fill="none">
                    <path
                      d="M2.5 6.2L5 8.5L9.5 3.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
              <span className={`flex-1 min-w-0 ${checked ? 'line-through decoration-[1.5px] opacity-55' : ''}`}>
                {renderInline(body, key)}
              </span>
              {dragEnabled && (
                <button
                  draggable
                  onDragStart={() => handleDragStart(idx)}
                  onDragEnd={handleDragEnd}
                  onPointerDown={(e) => e.stopPropagation()}
                  title="拖拽排序"
                  className="shrink-0 mt-0.5 w-5 h-5 rounded flex items-center justify-center cursor-grab active:cursor-grabbing text-current opacity-0 group-hover/todo:opacity-60 hover:opacity-100 hover:bg-black/10 transition"
                  aria-label="拖拽排序"
                >
                  <svg viewBox="0 0 12 12" className="w-3 h-3" fill="currentColor">
                    <circle cx="3" cy="3" r="1.2" />
                    <circle cx="9" cy="3" r="1.2" />
                    <circle cx="3" cy="9" r="1.2" />
                    <circle cx="9" cy="9" r="1.2" />
                  </svg>
                </button>
              )}
            </div>
          );
        }

        // Bullet list
        const bulletMatch = line.match(/^(\s*)[-•]\s+(.*)$/);
        if (bulletMatch) {
          const indent = bulletMatch[1];
          const body = bulletMatch[2];
          return (
            <div
              key={key}
              onDoubleClick={clickHandler}
              className="flex items-start gap-2 leading-relaxed"
              style={{ paddingLeft: `${indent.length * 12}px` }}
            >
              <span className="mt-[0.65em] w-1.5 h-1.5 rounded-full bg-current opacity-70 shrink-0" />
              <span className="flex-1 min-w-0">{renderInline(body, key)}</span>
            </div>
          );
        }

        // Ordered list
        const numMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
        if (numMatch) {
          const indent = numMatch[1];
          const body = numMatch[3];
          return (
            <div
              key={key}
              onDoubleClick={clickHandler}
              className="flex items-start gap-2 leading-relaxed"
              style={{ paddingLeft: `${indent.length * 12}px` }}
            >
              <span className="mt-[0.05em] text-[0.9em] font-semibold opacity-70 tabular-nums shrink-0">
                {numMatch[2]}.
              </span>
              <span className="flex-1 min-w-0">{renderInline(body, key)}</span>
            </div>
          );
        }

        // Divider
        if (/^---+$/.test(line.trim())) {
          return (
            <div key={key} onDoubleClick={clickHandler} className="py-2 flex items-center">
              <div className="h-px w-full bg-current opacity-20" />
            </div>
          );
        }

        // Quote block
        const quoteMatch = line.match(/^>\s+(.*)$/);
        if (quoteMatch) {
          return (
            <div
              key={key}
              onDoubleClick={clickHandler}
              className="my-0.5 border-l-[3px] border-current/35 bg-current/[0.045] rounded-r-md px-2.5 py-1 italic opacity-90 leading-relaxed"
            >
              {renderInline(quoteMatch[1], key)}
            </div>
          );
        }

        // Headings
        const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
        if (hMatch) {
          const level = hMatch[1].length;
          const body = hMatch[2];
          const cls =
            level === 1
              ? 'text-[1.1875rem] font-bold tracking-[-0.015em] leading-[1.35] mt-1 first:mt-0 mb-0.5'
              : level === 2
              ? 'text-[1.03125rem] font-bold tracking-[-0.01em] leading-[1.375] mt-0.5 first:mt-0 mb-0.5'
              : 'text-[0.90625rem] font-bold leading-[1.4] mt-0.5 first:mt-0';
          return (
            <div key={key} onDoubleClick={clickHandler} className={cls}>
              {renderInline(body, key)}
            </div>
          );
        }

        // Empty line — match single-line textarea height so editing never shifts vertically
        if (!line.trim()) {
          return (
            <div key={key} onDoubleClick={clickHandler} className="leading-relaxed select-none">
              &nbsp;
            </div>
          );
        }

        // Plain paragraph
        return (
          <div key={key} onDoubleClick={clickHandler} className="leading-relaxed">
            {renderInline(line, key)}
          </div>
        );
      })}
    </div>
  );
};
