import React, { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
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

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMdToHtml(text: string): string {
  // Parse inline markdown tokens safely after escaping HTML
  const INLINE_RE =
    /(\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_RE.exec(text)) !== null) {
    if (m.index > last) out += escapeHtml(text.slice(last, m.index));
    if (m[2] !== undefined) out += `<strong>${escapeHtml(m[2])}</strong>`;
    else if (m[3] !== undefined) out += `<em>${escapeHtml(m[3])}</em>`;
    else if (m[4] !== undefined) out += `<s>${escapeHtml(m[4])}</s>`;
    else if (m[5] !== undefined) out += `<code>${escapeHtml(m[5])}</code>`;
    else if (m[6] !== undefined)
      out += `<a href="${escapeHtml(m[7])}">${escapeHtml(m[6])}</a>`;
    last = INLINE_RE.lastIndex;
  }
  if (last < text.length) out += escapeHtml(text.slice(last));
  return out;
}

function markdownToHtml(md: string): string {
  if (!md) return '<p></p>';
  const lines = md.split('\n');
  const htmlParts: string[] = [];
  let listMode: 'bullet' | 'ordered' | 'task' | null = null;

  const closeList = () => {
    if (listMode === 'bullet' || listMode === 'task') htmlParts.push('</ul>');
    else if (listMode === 'ordered') htmlParts.push('</ol>');
    listMode = null;
  };

  for (const line of lines) {
    if (/^---+$/.test(line.trim())) {
      closeList();
      htmlParts.push('<hr>');
      continue;
    }

    const taskMatch = line.match(/^(\s*)\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      if (listMode !== 'task') {
        closeList();
        htmlParts.push('<ul data-type="taskList">');
        listMode = 'task';
      }
      const checked = taskMatch[2].toLowerCase() === 'x';
      htmlParts.push(
        `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><p>${inlineMdToHtml(
          taskMatch[3]
        )}</p></li>`
      );
      continue;
    }

    const bulletMatch = line.match(/^(\s*)[-•*]\s+(.*)$/);
    if (bulletMatch) {
      if (listMode !== 'bullet') {
        closeList();
        htmlParts.push('<ul>');
        listMode = 'bullet';
      }
      htmlParts.push(`<li><p>${inlineMdToHtml(bulletMatch[2])}</p></li>`);
      continue;
    }

    const numMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (numMatch) {
      if (listMode !== 'ordered') {
        closeList();
        htmlParts.push('<ol>');
        listMode = 'ordered';
      }
      htmlParts.push(`<li><p>${inlineMdToHtml(numMatch[3])}</p></li>`);
      continue;
    }

    closeList();

    const quoteMatch = line.match(/^>\s+(.*)$/);
    if (quoteMatch) {
      htmlParts.push(`<blockquote><p>${inlineMdToHtml(quoteMatch[1])}</p></blockquote>`);
      continue;
    }

    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      htmlParts.push(`<h${lvl}>${inlineMdToHtml(hMatch[2])}</h${lvl}>`);
      continue;
    }

    htmlParts.push(`<p>${inlineMdToHtml(line)}</p>`);
  }

  closeList();
  return htmlParts.join('') || '<p></p>';
}

function serializeInlineContent(node: ProseMirrorNode): string {
  let out = '';
  node.forEach((child) => {
    if (child.isText) {
      let text = child.text || '';
      const marks = child.marks;
      const codeMark = marks.find((m) => m.type.name === 'code');
      const boldMark = marks.find((m) => m.type.name === 'bold');
      const italicMark = marks.find((m) => m.type.name === 'italic');
      const strikeMark = marks.find((m) => m.type.name === 'strike');
      const linkMark = marks.find((m) => m.type.name === 'link');

      if (codeMark) text = `\`${text}\``;
      if (boldMark) text = `**${text}**`;
      if (italicMark) text = `*${text}*`;
      if (strikeMark) text = `~~${text}~~`;
      if (linkMark && linkMark.attrs.href) text = `[${text}](${linkMark.attrs.href})`;
      out += text;
    } else if (child.type.name === 'hardBreak') {
      out += '\n';
    }
  });
  return out;
}

function serializeBlockNode(node: ProseMirrorNode, indent = 0): string[] {
  const lines: string[] = [];
  const indentStr = '  '.repeat(indent);

  if (node.type.name === 'paragraph') {
    lines.push(`${indentStr}${serializeInlineContent(node)}`);
  } else if (node.type.name === 'heading') {
    const level = (node.attrs.level as number) || 1;
    lines.push(`${'#'.repeat(level)} ${serializeInlineContent(node)}`);
  } else if (node.type.name === 'horizontalRule') {
    lines.push('---');
  } else if (node.type.name === 'blockquote') {
    node.forEach((child) => {
      for (const sub of serializeBlockNode(child, 0)) {
        lines.push(`> ${sub}`);
      }
    });
  } else if (node.type.name === 'bulletList') {
    node.forEach((li) => {
      li.forEach((child, _, idx) => {
        if (idx === 0 && child.type.name === 'paragraph') {
          lines.push(`${indentStr}- ${serializeInlineContent(child)}`);
        } else {
          lines.push(...serializeBlockNode(child, indent + 1));
        }
      });
    });
  } else if (node.type.name === 'orderedList') {
    let num = (node.attrs.start as number) || 1;
    node.forEach((li) => {
      li.forEach((child, _, idx) => {
        if (idx === 0 && child.type.name === 'paragraph') {
          lines.push(`${indentStr}${num++}. ${serializeInlineContent(child)}`);
        } else {
          lines.push(...serializeBlockNode(child, indent + 1));
        }
      });
    });
  } else if (node.type.name === 'taskList') {
    node.forEach((ti) => {
      const checked = Boolean(ti.attrs.checked);
      ti.forEach((child, _, idx) => {
        if (idx === 0 && child.type.name === 'paragraph') {
          lines.push(
            `${indentStr}[${checked ? 'x' : ' '}] ${serializeInlineContent(child)}`
          );
        } else {
          lines.push(...serializeBlockNode(child, indent + 1));
        }
      });
    });
  } else {
    node.forEach((child) => {
      lines.push(...serializeBlockNode(child, indent));
    });
  }

  return lines;
}

function prosemirrorToMarkdown(doc: ProseMirrorNode): string {
  const lines: string[] = [];
  doc.forEach((child) => {
    lines.push(...serializeBlockNode(child, 0));
  });
  return lines.join('\n');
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
  const lastEmittedRef = useRef<string>(value);
  const [, setTick] = useState(0);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
    ],
    content: markdownToHtml(value),
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        class: `wb-tiptap w-full break-words ${className}`,
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Escape') {
          onKeyDown?.(event as unknown as React.KeyboardEvent<HTMLDivElement>);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const md = prosemirrorToMarkdown(ed.state.doc);
      lastEmittedRef.current = md;
      onChange(md);
      setTick((t) => t + 1);
    },
    onSelectionUpdate: () => {
      setTick((t) => t + 1);
    },
  });

  // Sync external `value` changes (e.g., undo/redo) without disrupting active typing
  useEffect(() => {
    if (!editor) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    editor.commands.setContent(markdownToHtml(value), { emitUpdate: false });
  }, [value, editor]);

  // Jump to clicked line index on initial mount if requested
  useEffect(() => {
    if (!editor || initialLineIndex === null || initialLineIndex < 0) return;
    const doc = editor.state.doc;
    let pos = 0;
    let currentLine = 0;
    let targetPos: number | null = null;
    doc.descendants((node, nodePos) => {
      if (targetPos !== null) return false;
      if (node.isTextblock) {
        if (currentLine === initialLineIndex) {
          targetPos = nodePos + 1 + node.content.size;
          return false;
        }
        currentLine++;
      }
      pos = nodePos;
      return true;
    });
    void pos;
    if (targetPos !== null) {
      editor.commands.focus(targetPos);
    }
  }, [editor, initialLineIndex]);

  const handleWrapperBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && wrapperRef.current?.contains(nextTarget)) {
      return;
    }
    onBlur?.();
  };

  const btnClass = (active: boolean) =>
    `w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer select-none ${
      active
        ? 'bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300 ring-1 ring-sky-500/25'
        : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-white/10'
    }`;

  return (
    <div
      ref={wrapperRef}
      className="relative w-full"
      onBlur={handleWrapperBlur}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      {enableFormatBar && editor && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 bottom-full mb-2.5 z-50 flex flex-wrap items-center gap-0.5 px-1.5 py-1 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-xl shadow-[0_10px_30px_-8px_rgba(15,23,42,0.2)] dark:shadow-[0_12px_32px_-6px_rgba(0,0,0,0.8)] text-xs max-w-[380px]"
        >
          <button
            type="button"
            title="正文"
            onClick={() => editor.chain().focus().setParagraph().run()}
            className={btnClass(
              editor.isActive('paragraph') &&
                !editor.isActive('bulletList') &&
                !editor.isActive('orderedList') &&
                !editor.isActive('taskList') &&
                !editor.isActive('blockquote')
            )}
          >
            <Type className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="一级标题 (# )"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={btnClass(editor.isActive('heading', { level: 1 }))}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="二级标题 (## )"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={btnClass(editor.isActive('heading', { level: 2 }))}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="三级标题 (### )"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={btnClass(editor.isActive('heading', { level: 3 }))}
          >
            <Heading3 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-200 dark:bg-neutral-700 mx-0.5" />

          <button
            type="button"
            title="无序列表 (- )"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={btnClass(editor.isActive('bulletList'))}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="有序列表 (1. )"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={btnClass(editor.isActive('orderedList'))}
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="待办清单 ([ ] )"
            onClick={() => editor.chain().focus().toggleTaskList().run()}
            className={btnClass(editor.isActive('taskList'))}
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="引用 (> )"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={btnClass(editor.isActive('blockquote'))}
          >
            <Quote className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-200 dark:bg-neutral-700 mx-0.5" />

          <button
            type="button"
            title="加粗 (Ctrl+B)"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={btnClass(editor.isActive('bold'))}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="斜体 (Ctrl+I)"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={btnClass(editor.isActive('italic'))}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="删除线"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={btnClass(editor.isActive('strike'))}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="行内代码 (Ctrl+E)"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={btnClass(editor.isActive('code'))}
          >
            <Code className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <EditorContent editor={editor} />
    </div>
  );
};
