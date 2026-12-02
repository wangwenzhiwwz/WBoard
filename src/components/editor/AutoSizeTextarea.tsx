import React, { useEffect, useRef } from 'react';

interface AutoSizeTextareaProps {
  value: string;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  enableListContinue?: boolean;
  onChange: (val: string) => void;
  onBlur: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
}

export const AutoSizeTextarea: React.FC<AutoSizeTextareaProps> = ({
  value,
  placeholder,
  className = '',
  style,
  enableListContinue = false,
  onChange,
  onBlur,
  onKeyDown,
  onPaste,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const didInitRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      // Re-measure whenever the value changes from outside (undo, list
      // continuation, template edits), not just on mount.
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
      if (didInitRef.current) return;
      didInitRef.current = true;
      el.focus();
      if (value === '新分支节点' || value === '中心主题') {
        el.select();
      } else {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Markdown inline shortcuts: Ctrl/Cmd + B (**bold**) & Ctrl/Cmd + I (*italic*)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i') {
        e.preventDefault();
        const el = e.currentTarget;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const marker = k === 'b' ? '**' : '*';
        const selected = value.slice(start, end);
        const nextVal =
          value.slice(0, start) + marker + selected + marker + value.slice(end);
        onChange(nextVal);
        requestAnimationFrame(() => {
          const cursorStart = start + marker.length;
          const cursorEnd = end + marker.length;
          el.setSelectionRange(cursorStart, cursorEnd);
        });
        return;
      }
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
            // Clear empty prefix and exit list
            const nextVal = value.slice(0, lineStart) + value.slice(start);
            onChange(nextVal);
            requestAnimationFrame(() => {
              el.setSelectionRange(lineStart, lineStart);
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            });
          } else {
            const insert = `\n${prefixToInsert}`;
            const nextVal = value.slice(0, start) + insert + value.slice(end);
            onChange(nextVal);
            const nextPos = start + insert.length;
            requestAnimationFrame(() => {
              el.setSelectionRange(nextPos, nextPos);
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            });
          }
          return;
        }
      }
    }
    onKeyDown?.(e);
  };

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      placeholder={placeholder}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        const el = e.currentTarget;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
        onChange(el.value);
      }}
      onBlur={onBlur}
      onKeyDown={handleKeyDown}
      onPaste={onPaste}
      style={style}
      className={`block w-full resize-none overflow-hidden bg-transparent p-0 m-0 border-0 focus:outline-none ${className}`}
    />
  );
};
