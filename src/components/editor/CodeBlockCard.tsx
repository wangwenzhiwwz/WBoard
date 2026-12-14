import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, WrapText } from 'lucide-react';
import type { CodeBlockItem } from '../../types/board';

export const CODE_LANGUAGES = [
  { id: 'typescript', label: 'TypeScript' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'python', label: 'Python' },
  { id: 'bash', label: 'Bash / Shell' },
  { id: 'json', label: 'JSON' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'sql', label: 'SQL' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' },
  { id: 'java', label: 'Java' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'plaintext', label: 'Plain Text' },
] as const;

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|import|from|export|default|type|interface|class|extends|implements|new|async|await|try|catch|finally|throw|def|elif|pass|with|as|lambda|yield|pub|fn|struct|enum|impl|match|use|mod|package|func|go|defer|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|LEFT|RIGHT|INNER|ON|GROUP|BY|ORDER|LIMIT|CREATE|TABLE|ALTER|DROP|AND|OR|NOT|NULL|TRUE|FALSE|true|false|null|undefined|None|True|False)\b)/g;

function highlightCodeLine(line: string, isDark: boolean): React.ReactNode {
  if (!line) return '\u00A0';
  const nodes: React.ReactNode[] = [];
  TOKEN_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = TOKEN_RE.exec(line)) !== null) {
    if (m.index > last) {
      nodes.push(line.slice(last, m.index));
    }
    const tok = m[0];
    let cls = '';
    if (
      tok.startsWith('//') ||
      tok.startsWith('/*') ||
      tok.startsWith('#') ||
      tok.startsWith('--')
    ) {
      cls = isDark ? 'text-neutral-500 italic' : 'text-[#8c8a82] italic';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = isDark ? 'text-emerald-400' : 'text-[#2f7d5b]';
    } else if (/^\d/.test(tok)) {
      cls = isDark ? 'text-pink-400' : 'text-[#9b2c6b]';
    } else if (
      tok === 'true' ||
      tok === 'false' ||
      tok === 'null' ||
      tok === 'undefined' ||
      tok === 'None' ||
      tok === 'True' ||
      tok === 'False' ||
      tok === 'TRUE' ||
      tok === 'FALSE' ||
      tok === 'NULL'
    ) {
      cls = isDark ? 'text-amber-300' : 'text-[#8a5a19]';
    } else {
      cls = isDark ? 'text-violet-400' : 'text-[#9b2c6b]';
    }

    nodes.push(
      <span key={idx++} className={cls}>
        {tok}
      </span>
    );
    last = TOKEN_RE.lastIndex;
  }

  if (last < line.length) {
    nodes.push(line.slice(last));
  }
  return nodes;
}

interface CodeBlockCardProps {
  item: CodeBlockItem;
  isSelected: boolean;
  isConnSource: boolean;
  isDark: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onUpdateItem: (updated: CodeBlockItem, commit?: boolean) => void;
}

export const CodeBlockCard: React.FC<CodeBlockCardProps> = ({
  item,
  isSelected,
  isConnSource,
  isDark,
  onPointerDown,
  onResizePointerDown,
  onUpdateItem,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dirtyRef = useRef(false);

  const showLineNumbers = item.showLineNumbers === true;
  const wrapLines = item.wrapLines !== false;
  const lines = (item.code || '').split('\n');

  const syncHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(76, el.scrollHeight)}px`;
  };

  useEffect(() => {
    syncHeight(textareaRef.current);
  }, [item.code, item.width, wrapLines, isEditing]);

  const commitIfDirty = () => {
    if (dirtyRef.current) {
      dirtyRef.current = false;
      onUpdateItem(item, true);
    }
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(item.code || '');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API might be restricted in some contexts
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const val = el.value;

      if (e.shiftKey) {
        // Outdent current line(s)
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const selectedSegment = val.slice(lineStart, end);
        const outdented = selectedSegment.replace(/^ {1,2}|\t/gm, '');
        const removedTotal = selectedSegment.length - outdented.length;
        const nextVal = val.slice(0, lineStart) + outdented + val.slice(end);
        dirtyRef.current = true;
        onUpdateItem({ ...item, code: nextVal }, false);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.setSelectionRange(
              Math.max(lineStart, start - Math.min(2, removedTotal)),
              Math.max(lineStart, end - removedTotal)
            );
          }
        });
      } else {
        const nextVal = val.slice(0, start) + '  ' + val.slice(end);
        dirtyRef.current = true;
        onUpdateItem({ ...item, code: nextVal }, false);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.setSelectionRange(start + 2, start + 2);
          }
        });
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      commitIfDirty();
      e.currentTarget.blur();
    }
  };

  return (
    <div
      style={{ left: item.x, top: item.y, width: item.width }}
      onPointerDown={onPointerDown}
      className={`group/code absolute pointer-events-auto rounded-lg border transition-shadow select-none cursor-grab active:cursor-grabbing ${
        isDark
          ? 'bg-[#161616] border-white/[0.07] text-neutral-200 shadow-[0_4px_18px_rgba(0,0,0,0.65)]'
          : 'bg-[#f7f6f3] border-black/[0.04] text-[#37352f]'
      } ${
        isSelected
          ? 'ring-[1.5px] ring-sky-500/80 shadow-[0_0_0_3px_rgba(14,165,233,0.12)]'
          : ''
      } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
    >
      {/* Hover-only Notion-style floating controls */}
      <div
        className={`absolute top-2 left-3 z-10 flex items-center gap-1 transition-opacity duration-150 ${
          isEditing ? 'opacity-100' : 'opacity-0 group-hover/code:opacity-100'
        }`}
      >
        <select
          value={item.language || 'plaintext'}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) =>
            onUpdateItem({ ...item, language: e.target.value }, true)
          }
          aria-label="编程语言"
          className={`px-1.5 py-0.5 rounded text-[11px] font-medium bg-transparent cursor-pointer focus:outline-none ${
            isDark
              ? 'text-neutral-400 hover:text-neutral-200 hover:bg-white/10'
              : 'text-[#787774] hover:text-[#37352f] hover:bg-black/5'
          }`}
        >
          {CODE_LANGUAGES.map((lang) => (
            <option
              key={lang.id}
              value={lang.id}
              className={isDark ? 'bg-neutral-900 text-neutral-200' : 'bg-white text-slate-800'}
            >
              {lang.label}
            </option>
          ))}
        </select>
      </div>

      <div
        className={`absolute top-2 right-2.5 z-10 flex items-center gap-1 transition-opacity duration-150 ${
          copied ? 'opacity-100' : 'opacity-0 group-hover/code:opacity-100'
        }`}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() =>
            onUpdateItem({ ...item, wrapLines: !wrapLines }, true)
          }
          title={wrapLines ? '取消自动换行' : '自动换行'}
          className={`p-1 rounded-md transition cursor-pointer ${
            isDark
              ? 'bg-neutral-800/80 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-700/80'
              : 'bg-black/[0.04] text-[#787774] hover:text-[#37352f] hover:bg-black/[0.08]'
          }`}
        >
          <WrapText className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={handleCopy}
          title="复制代码"
          className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition cursor-pointer ${
            copied
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : isDark
              ? 'bg-neutral-800/80 text-neutral-300 hover:text-white hover:bg-neutral-700/80'
              : 'bg-black/[0.04] text-[#55534e] hover:text-[#37352f] hover:bg-black/[0.08]'
          }`}
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>

      {/* Code editor / highlighted viewer */}
      <div
        onPointerDown={(e) => {
          if (isEditing) e.stopPropagation();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setIsEditing(true);
          requestAnimationFrame(() => textareaRef.current?.focus());
        }}
        className={`relative flex font-mono text-[13px] leading-[1.6] rounded-lg ${
          wrapLines ? '' : 'overflow-x-auto'
        }`}
      >
        {/* Optional line numbers gutter */}
        {showLineNumbers && (
          <div
            aria-hidden="true"
            className={`shrink-0 py-5 pl-4 pr-2 text-right select-none tabular-nums text-[11px] leading-[1.89] ${
              isDark ? 'text-neutral-600' : 'text-neutral-400'
            }`}
          >
            {lines.map((_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
        )}

        {/* Code content area */}
        <div className="relative flex-1 min-w-0">
          {!isEditing && (
            <pre
              className={`py-5 pr-5 ${showLineNumbers ? 'pl-1' : 'pl-5'} min-h-[72px] m-0 font-mono text-[13px] leading-[1.6] select-text ${
                wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
              }`}
            >
              {item.code ? (
                lines.map((line, i) => (
                  <div key={i}>{highlightCodeLine(line, isDark)}</div>
                ))
              ) : (
                <span className="opacity-35">// 双击输入代码...</span>
              )}
            </pre>
          )}

          <textarea
            ref={textareaRef}
            value={item.code}
            placeholder="// 输入代码..."
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onFocus={() => setIsEditing(true)}
            onChange={(e) => {
              syncHeight(e.currentTarget);
              dirtyRef.current = true;
              onUpdateItem({ ...item, code: e.target.value }, false);
            }}
            onBlur={() => {
              setIsEditing(false);
              commitIfDirty();
            }}
            onKeyDown={handleKeyDown}
            className={`w-full py-5 pr-5 ${
              showLineNumbers ? 'pl-1' : 'pl-5'
            } min-h-[72px] block resize-none overflow-hidden bg-transparent font-mono text-[13px] leading-[1.6] cursor-text focus:outline-none placeholder:opacity-35 ${
              wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
            } ${!isEditing ? 'absolute inset-0 opacity-0 pointer-events-none' : ''}`}
          />
        </div>
      </div>

      {/* Right-edge resize handle */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onResizePointerDown(e);
        }}
        title="拖拽调整宽度"
        className="opacity-0 group-hover/code:opacity-100 transition absolute right-0 top-2 bottom-2 w-1 cursor-ew-resize hover:bg-[#2383e2]/60 rounded-r"
      />
    </div>
  );
};
