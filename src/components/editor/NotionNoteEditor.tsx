import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Minus,
  Quote,
  Type,
} from 'lucide-react';

export type NoteBlockType =
  | 'p'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'quote'
  | 'divider';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  text: string;
  checked?: boolean;
}

let blockSeq = 0;
const nextBlockId = () => `nb_${++blockSeq}_${Math.random().toString(36).slice(2, 6)}`;

export function parseMarkdownToBlocks(raw: string): NoteBlock[] {
  const lines = (raw ?? '').split('\n');
  if (lines.length === 0) return [{ id: nextBlockId(), type: 'p', text: '' }];
  return lines.map((line) => {
    if (/^---+$/.test(line.trim())) {
      return { id: nextBlockId(), type: 'divider', text: '' };
    }
    const h3 = line.match(/^###\s+(.*)$/);
    if (h3) return { id: nextBlockId(), type: 'h3', text: h3[1] };
    const h2 = line.match(/^##\s+(.*)$/);
    if (h2) return { id: nextBlockId(), type: 'h2', text: h2[1] };
    const h1 = line.match(/^#\s+(.*)$/);
    if (h1) return { id: nextBlockId(), type: 'h1', text: h1[1] };

    const todo = line.match(/^\[( |x|X)\]\s+(.*)$/);
    if (todo) {
      return {
        id: nextBlockId(),
        type: 'todo',
        text: todo[2],
        checked: todo[1].toLowerCase() === 'x',
      };
    }
    const todoDash = line.match(/^[-*•]\s+\[( |x|X)\]\s+(.*)$/);
    if (todoDash) {
      return {
        id: nextBlockId(),
        type: 'todo',
        text: todoDash[2],
        checked: todoDash[1].toLowerCase() === 'x',
      };
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) return { id: nextBlockId(), type: 'bullet', text: bullet[1] };

    const num = line.match(/^\d+\.\s+(.*)$/);
    if (num) return { id: nextBlockId(), type: 'numbered', text: num[1] };

    const quote = line.match(/^>\s+(.*)$/);
    if (quote) return { id: nextBlockId(), type: 'quote', text: quote[1] };

    return { id: nextBlockId(), type: 'p', text: line };
  });
}

export function serializeBlocksToMarkdown(blocks: NoteBlock[]): string {
  let numCounter = 0;
  return blocks
    .map((b) => {
      if (b.type === 'numbered') {
        numCounter += 1;
      } else {
        numCounter = 0;
      }
      switch (b.type) {
        case 'h1':
          return `# ${b.text}`;
        case 'h2':
          return `## ${b.text}`;
        case 'h3':
          return `### ${b.text}`;
        case 'bullet':
          return `• ${b.text}`;
        case 'numbered':
          return `${numCounter}. ${b.text}`;
        case 'todo':
          return `[${b.checked ? 'x' : ' '}] ${b.text}`;
        case 'quote':
          return `> ${b.text}`;
        case 'divider':
          return '---';
        default:
          return b.text;
      }
    })
    .join('\n');
}

const SLASH_COMMANDS: Array<{
  type: NoteBlockType;
  label: string;
  hint: string;
  keywords: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { type: 'p', label: '正文', hint: '普通文本段落', keywords: 'p text zhengwen', icon: Type },
  { type: 'h1', label: '一级标题', hint: '# + 空格', keywords: 'h1 title biaoti', icon: Heading1 },
  { type: 'h2', label: '二级标题', hint: '## + 空格', keywords: 'h2 subtitle', icon: Heading2 },
  { type: 'h3', label: '三级标题', hint: '### + 空格', keywords: 'h3', icon: Heading3 },
  { type: 'todo', label: '待办清单', hint: '[] + 空格', keywords: 'todo task check daiban', icon: CheckSquare },
  { type: 'bullet', label: '项目符号', hint: '- + 空格', keywords: 'bullet list ul', icon: List },
  { type: 'numbered', label: '编号列表', hint: '1. + 空格', keywords: 'numbered ol 1.', icon: ListOrdered },
  { type: 'quote', label: '引用块', hint: '> + 空格', keywords: 'quote yinyong', icon: Quote },
  { type: 'divider', label: '分割线', hint: '---', keywords: 'divider hr line', icon: Minus },
];

interface NotionNoteEditorProps {
  value: string;
  className?: string;
  initialBlockIndex?: number | null;
  onChange: (nextMarkdown: string) => void;
  onFinish: () => void;
}

export const NotionNoteEditor: React.FC<NotionNoteEditorProps> = ({
  value,
  className = '',
  initialBlockIndex = null,
  onChange,
  onFinish,
}) => {
  const [blocks, setBlocks] = useState<NoteBlock[]>(() => parseMarkdownToBlocks(value));
  const lastSerializedRef = useRef<string>(serializeBlocksToMarkdown(blocks));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const [focusReq, setFocusReq] = useState<{ id: string; pos?: number } | null>(null);
  const [slashState, setSlashState] = useState<{
    blockId: string;
    query: string;
    activeIdx: number;
  } | null>(null);

  // Sync external updates (e.g. undo/redo or toolbar toggling) without losing block IDs unnecessarily
  useEffect(() => {
    if (value !== lastSerializedRef.current) {
      const parsed = parseMarkdownToBlocks(value);
      lastSerializedRef.current = serializeBlocksToMarkdown(parsed);
      setBlocks(parsed);
    }
  }, [value]);

  // Auto-focus requested block (or first block) on mount
  useEffect(() => {
    const idx =
      initialBlockIndex !== null && initialBlockIndex !== undefined
        ? Math.min(Math.max(0, initialBlockIndex), blocks.length - 1)
        : 0;
    const target = blocks[idx] || blocks[0];
    if (target && target.type !== 'divider') {
      requestAnimationFrame(() => {
        const el = inputRefs.current.get(target.id);
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-size all block textareas & apply focus request
  useEffect(() => {
    for (const el of inputRefs.current.values()) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
    if (focusReq) {
      const el = inputRefs.current.get(focusReq.id);
      if (el) {
        el.focus();
        const pos = focusReq.pos ?? el.value.length;
        el.setSelectionRange(pos, pos);
      }
      setFocusReq(null);
    }
  }, [blocks, focusReq]);

  const commitBlocks = (next: NoteBlock[]) => {
    const safe = next.length > 0 ? next : [{ id: nextBlockId(), type: 'p' as const, text: '' }];
    const md = serializeBlocksToMarkdown(safe);
    lastSerializedRef.current = md;
    setBlocks(safe);
    onChange(md);
  };

  const handleContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && containerRef.current?.contains(nextTarget)) {
      return;
    }
    setSlashState(null);
    onFinish();
  };

  const applySlashCommand = (blockId: string, type: NoteBlockType) => {
    const idx = blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    if (type === 'divider') {
      const nextP: NoteBlock = { id: nextBlockId(), type: 'p', text: '' };
      const next = [...blocks];
      next[idx] = { ...next[idx], type: 'divider', text: '' };
      next.splice(idx + 1, 0, nextP);
      commitBlocks(next);
      setSlashState(null);
      setFocusReq({ id: nextP.id, pos: 0 });
      return;
    }
    const next = blocks.map((b) =>
      b.id === blockId
        ? { ...b, type, text: '', checked: type === 'todo' ? false : undefined }
        : b
    );
    commitBlocks(next);
    setSlashState(null);
    setFocusReq({ id: blockId, pos: 0 });
  };

  const handleBlockChange = (block: NoteBlock, rawVal: string) => {
    // Live Markdown block triggers (Notion-style: typing prefix + space transforms the block)
    if (block.type === 'p') {
      if (rawVal === '# ') {
        commitBlocks(blocks.map((b) => (b.id === block.id ? { ...b, type: 'h1', text: '' } : b)));
        setSlashState(null);
        return;
      }
      if (rawVal === '## ') {
        commitBlocks(blocks.map((b) => (b.id === block.id ? { ...b, type: 'h2', text: '' } : b)));
        setSlashState(null);
        return;
      }
      if (rawVal === '### ') {
        commitBlocks(blocks.map((b) => (b.id === block.id ? { ...b, type: 'h3', text: '' } : b)));
        setSlashState(null);
        return;
      }
      if (rawVal === '- ' || rawVal === '* ' || rawVal === '• ') {
        commitBlocks(
          blocks.map((b) => (b.id === block.id ? { ...b, type: 'bullet', text: '' } : b))
        );
        setSlashState(null);
        return;
      }
      if (/^1\.\s$/.test(rawVal)) {
        commitBlocks(
          blocks.map((b) => (b.id === block.id ? { ...b, type: 'numbered', text: '' } : b))
        );
        setSlashState(null);
        return;
      }
      if (rawVal === '[] ' || rawVal === '[ ] ') {
        commitBlocks(
          blocks.map((b) =>
            b.id === block.id ? { ...b, type: 'todo', text: '', checked: false } : b
          )
        );
        setSlashState(null);
        return;
      }
      if (rawVal === '> ') {
        commitBlocks(
          blocks.map((b) => (b.id === block.id ? { ...b, type: 'quote', text: '' } : b))
        );
        setSlashState(null);
        return;
      }
      if (rawVal === '---') {
        const idx = blocks.findIndex((b) => b.id === block.id);
        const nextP: NoteBlock = { id: nextBlockId(), type: 'p', text: '' };
        const next = [...blocks];
        next[idx] = { ...block, type: 'divider', text: '' };
        next.splice(idx + 1, 0, nextP);
        commitBlocks(next);
        setSlashState(null);
        setFocusReq({ id: nextP.id, pos: 0 });
        return;
      }
    }

    // Slash command menu trigger
    if (rawVal.startsWith('/') && !rawVal.includes(' ')) {
      setSlashState({ blockId: block.id, query: rawVal.slice(1).toLowerCase(), activeIdx: 0 });
    } else if (slashState?.blockId === block.id) {
      setSlashState(null);
    }

    commitBlocks(blocks.map((b) => (b.id === block.id ? { ...b, text: rawVal } : b)));
  };

  const filteredSlash = slashState
    ? SLASH_COMMANDS.filter(
        (c) =>
          !slashState.query ||
          c.label.toLowerCase().includes(slashState.query) ||
          c.keywords.includes(slashState.query)
      )
    : [];

  let numberedCounter = 0;

  return (
    <div
      ref={containerRef}
      onBlur={handleContainerBlur}
      onPointerDown={(e) => e.stopPropagation()}
      className={`w-full flex-1 min-h-0 flex flex-col gap-1 ${className}`}
    >
      {blocks.map((block, idx) => {
        if (block.type === 'numbered') numberedCounter += 1;
        else numberedCounter = 0;

        if (block.type === 'divider') {
          return (
            <div
              key={block.id}
              className="group/div relative py-2 flex items-center cursor-pointer"
              onClick={() => {
                const next = blocks.filter((b) => b.id !== block.id);
                commitBlocks(next);
                if (next[Math.max(0, idx - 1)]) {
                  setFocusReq({ id: next[Math.max(0, idx - 1)].id });
                }
              }}
              title="点击移除分割线"
            >
              <div className="w-full h-px bg-current opacity-20 group-hover/div:opacity-45 transition" />
            </div>
          );
        }

        const blockTextStyle =
          block.type === 'h1'
            ? 'text-lg font-bold leading-snug'
            : block.type === 'h2'
            ? 'text-base font-bold leading-snug'
            : block.type === 'h3'
            ? 'text-sm font-bold leading-snug'
            : block.type === 'quote'
            ? 'italic opacity-85'
            : block.type === 'todo' && block.checked
            ? 'line-through opacity-50'
            : '';

        const showSlashHere = slashState?.blockId === block.id && filteredSlash.length > 0;

        return (
          <div key={block.id} className="relative">
            <div
              className={`flex items-start gap-2 ${
                block.type === 'quote'
                  ? 'border-l-[3px] border-current/40 pl-2.5 py-0.5'
                  : ''
              }`}
            >
              {block.type === 'bullet' && (
                <span className="mt-[0.65em] w-1.5 h-1.5 rounded-full bg-current opacity-70 shrink-0" />
              )}
              {block.type === 'numbered' && (
                <span className="mt-[0.05em] text-[0.9em] font-semibold opacity-70 tabular-nums shrink-0 select-none">
                  {numberedCounter}.
                </span>
              )}
              {block.type === 'todo' && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    commitBlocks(
                      blocks.map((b) =>
                        b.id === block.id ? { ...b, checked: !b.checked } : b
                      )
                    )
                  }
                  className={`mt-[0.2em] w-4 h-4 rounded-[4px] border shrink-0 flex items-center justify-center transition cursor-pointer ${
                    block.checked
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'border-current/40 hover:border-current/75'
                  }`}
                >
                  {block.checked && <Check className="w-3 h-3 stroke-[2.75]" />}
                </button>
              )}

              <textarea
                ref={(el) => {
                  if (el) inputRefs.current.set(block.id, el);
                  else inputRefs.current.delete(block.id);
                }}
                rows={1}
                value={block.text}
                placeholder={
                  idx === 0 && blocks.length === 1
                    ? '输入内容，或输入 / 、# 、- 、[] ...'
                    : block.type === 'h1'
                    ? '一级标题'
                    : block.type === 'h2'
                    ? '二级标题'
                    : block.type === 'h3'
                    ? '三级标题'
                    : block.type === 'todo'
                    ? '待办事项'
                    : ''
                }
                onChange={(e) => handleBlockChange(block, e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;

                  // Slash menu keyboard navigation
                  if (showSlashHere && slashState) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSlashState({
                        ...slashState,
                        activeIdx: (slashState.activeIdx + 1) % filteredSlash.length,
                      });
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSlashState({
                        ...slashState,
                        activeIdx:
                          (slashState.activeIdx - 1 + filteredSlash.length) %
                          filteredSlash.length,
                      });
                      return;
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const chosen = filteredSlash[slashState.activeIdx] || filteredSlash[0];
                      if (chosen) applySlashCommand(block.id, chosen.type);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setSlashState(null);
                      return;
                    }
                  }

                  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                    e.preventDefault();
                    setSlashState(null);
                    onFinish();
                    return;
                  }

                  const el = e.currentTarget;

                  // Inline shortcuts Ctrl+B / Ctrl+I
                  if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
                    const k = e.key.toLowerCase();
                    if (k === 'b' || k === 'i') {
                      e.preventDefault();
                      const start = el.selectionStart;
                      const end = el.selectionEnd;
                      const marker = k === 'b' ? '**' : '*';
                      const nextText =
                        block.text.slice(0, start) +
                        marker +
                        block.text.slice(start, end) +
                        marker +
                        block.text.slice(end);
                      commitBlocks(
                        blocks.map((b) => (b.id === block.id ? { ...b, text: nextText } : b))
                      );
                      setFocusReq({ id: block.id, pos: end + marker.length });
                      return;
                    }
                  }

                  // Enter: split block / continue list / exit empty list
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const isList =
                      block.type === 'bullet' ||
                      block.type === 'numbered' ||
                      block.type === 'todo';
                    if (isList && block.text.trim() === '') {
                      // Exit list into plain paragraph
                      commitBlocks(
                        blocks.map((b) =>
                          b.id === block.id ? { ...b, type: 'p', checked: undefined } : b
                        )
                      );
                      return;
                    }
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const before = block.text.slice(0, start);
                    const after = block.text.slice(end);
                    const newBlock: NoteBlock = {
                      id: nextBlockId(),
                      type: isList ? block.type : 'p',
                      text: after,
                      checked: block.type === 'todo' ? false : undefined,
                    };
                    const next = [...blocks];
                    next[idx] = { ...block, text: before };
                    next.splice(idx + 1, 0, newBlock);
                    commitBlocks(next);
                    setFocusReq({ id: newBlock.id, pos: 0 });
                    return;
                  }

                  // Backspace at position 0: downgrade special block -> p, or merge into previous block
                  if (
                    e.key === 'Backspace' &&
                    el.selectionStart === 0 &&
                    el.selectionEnd === 0
                  ) {
                    if (block.type !== 'p') {
                      e.preventDefault();
                      commitBlocks(
                        blocks.map((b) =>
                          b.id === block.id ? { ...b, type: 'p', checked: undefined } : b
                        )
                      );
                      return;
                    }
                    if (idx > 0) {
                      e.preventDefault();
                      const prev = blocks[idx - 1];
                      if (prev.type === 'divider') {
                        const next = blocks.filter((b) => b.id !== prev.id);
                        commitBlocks(next);
                        setFocusReq({ id: block.id, pos: 0 });
                        return;
                      }
                      const joinPos = prev.text.length;
                      const merged: NoteBlock = { ...prev, text: prev.text + block.text };
                      const next = [...blocks];
                      next.splice(idx - 1, 2, merged);
                      commitBlocks(next);
                      setFocusReq({ id: merged.id, pos: joinPos });
                      return;
                    }
                  }

                  // ArrowUp / ArrowDown across blocks
                  if (e.key === 'ArrowUp' && el.selectionStart === 0 && idx > 0) {
                    const prev = blocks[idx - 1];
                    if (prev && prev.type !== 'divider') {
                      e.preventDefault();
                      setFocusReq({ id: prev.id, pos: prev.text.length });
                    }
                  } else if (
                    e.key === 'ArrowDown' &&
                    el.selectionStart === block.text.length &&
                    idx < blocks.length - 1
                  ) {
                    const nextB = blocks[idx + 1];
                    if (nextB && nextB.type !== 'divider') {
                      e.preventDefault();
                      setFocusReq({ id: nextB.id, pos: 0 });
                    }
                  }
                }}
                className={`w-full bg-transparent resize-none overflow-hidden focus:outline-none placeholder:opacity-40 ${
                  block.type === 'h1' || block.type === 'h2' || block.type === 'h3'
                    ? blockTextStyle
                    : `leading-relaxed ${blockTextStyle}`
                }`}
              />
            </div>

            {showSlashHere && slashState && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 top-full mt-1 z-50 w-52 rounded-xl bg-slate-900 text-slate-100 shadow-xl border border-white/10 py-1.5 text-xs"
              >
                <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  切换块类型
                </div>
                {filteredSlash.map((cmd, cIdx) => {
                  const Icon = cmd.icon;
                  const active = cIdx === slashState.activeIdx;
                  return (
                    <button
                      key={cmd.type}
                      type="button"
                      onClick={() => applySlashCommand(block.id, cmd.type)}
                      className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer transition ${
                        active ? 'bg-violet-600 text-white' : 'hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 opacity-85" />
                        <span className="font-medium">{cmd.label}</span>
                      </span>
                      <span className="text-[10px] opacity-55">{cmd.hint}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
