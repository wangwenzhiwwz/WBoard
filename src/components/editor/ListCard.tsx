import React, { useEffect, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { ListEntry, ListItem } from '../../types/board';
import { LIST_CARD_COLORS } from '../../utils/theme';
import { generateId } from '../../utils/media';

interface ListCardProps {
  item: ListItem;
  isSelected: boolean;
  isConnSource: boolean;
  isDark: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onUpdateItem: (updated: ListItem, commit?: boolean) => void;
}

export const ListCard: React.FC<ListCardProps> = ({
  item,
  isSelected,
  isConnSource,
  isDark,
  onPointerDown,
  onResizePointerDown,
  onUpdateItem,
}) => {
  const theme = LIST_CARD_COLORS[item.color || 'purple'] || LIST_CARD_COLORS.purple;
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);
  const entryRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const titleDirtyRef = useRef(false);
  const entryDirtyRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!focusEntryId) return;
    const el = entryRefs.current.get(focusEntryId);
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
    setFocusEntryId(null);
  }, [focusEntryId, item.entries]);

  const totalCount = item.entries.length;
  const checkedCount = item.entries.filter((e) => e.checked).length;
  const allDone = item.listType === 'checklist' && totalCount > 0 && checkedCount === totalCount;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  const toggleEntry = (entryId: string) => {
    onUpdateItem(
      {
        ...item,
        entries: item.entries.map((e) =>
          e.id === entryId ? { ...e, checked: !e.checked } : e
        ),
      },
      true
    );
  };

  const updateEntryText = (entryId: string, text: string) => {
    entryDirtyRef.current.add(entryId);
    onUpdateItem(
      {
        ...item,
        entries: item.entries.map((e) => (e.id === entryId ? { ...e, text } : e)),
      },
      false
    );
  };

  const commitEntryBlur = (entryId: string) => {
    if (entryDirtyRef.current.has(entryId)) {
      entryDirtyRef.current.delete(entryId);
      onUpdateItem(item, true);
    }
  };

  const insertEntryAfter = (afterIndex: number) => {
    const newEntry: ListEntry = {
      id: generateId('le'),
      text: '',
      checked: false,
    };
    const nextEntries = [...item.entries];
    nextEntries.splice(afterIndex + 1, 0, newEntry);
    onUpdateItem({ ...item, entries: nextEntries }, true);
    setFocusEntryId(newEntry.id);
  };

  const removeEntry = (entryId: string, focusPrev = false) => {
    const idx = item.entries.findIndex((e) => e.id === entryId);
    const prevId = focusPrev && idx > 0 ? item.entries[idx - 1].id : null;
    const nextEntries = item.entries.filter((e) => e.id !== entryId);
    onUpdateItem({ ...item, entries: nextEntries }, true);
    if (prevId) setFocusEntryId(prevId);
  };

  return (
    <div
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
      }}
      onPointerDown={onPointerDown}
      className={`group absolute pointer-events-auto rounded-2xl border overflow-hidden transition-shadow ${
        isDark
          ? 'bg-slate-800/95 border-slate-700 text-slate-100 shadow-lg'
          : 'bg-white border-slate-200/90 text-slate-800 shadow-md'
      } ${
        isSelected
          ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]'
          : 'hover:shadow-lg'
      } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-slate-900' : ''}`}
    >
      {/* Top accent bar */}
      <div style={{ backgroundColor: theme.accent }} className="h-1.5 w-full" />

      {/* Header */}
      <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
        <input
          value={item.title}
          placeholder="列表标题..."
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            titleDirtyRef.current = true;
            onUpdateItem({ ...item, title: e.target.value }, false);
          }}
          onBlur={() => {
            if (titleDirtyRef.current) {
              titleDirtyRef.current = false;
              onUpdateItem(item, true);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (item.entries.length > 0) {
                setFocusEntryId(item.entries[0].id);
              } else {
                insertEntryAfter(-1);
              }
            }
          }}
          className="flex-1 min-w-0 bg-transparent font-bold text-sm leading-snug focus:outline-none placeholder:opacity-40"
        />

        {item.listType === 'checklist' && totalCount > 0 && (
          <span
            style={
              allDone
                ? undefined
                : { backgroundColor: theme.softBg, color: theme.accent }
            }
            className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
              allDone
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                : ''
            }`}
          >
            {allDone ? `✓ ${checkedCount}/${totalCount}` : `${checkedCount}/${totalCount}`}
          </span>
        )}
      </div>

      {/* Progress bar (checklist mode) */}
      {item.listType === 'checklist' && totalCount > 0 && (
        <div className="mx-4 mb-2 h-1 rounded-full bg-slate-100 dark:bg-slate-700/70 overflow-hidden">
          <div
            style={{
              width: `${progressPct}%`,
              backgroundColor: allDone ? '#10B981' : theme.accent,
            }}
            className="h-full rounded-full transition-all duration-200"
          />
        </div>
      )}

      {/* Entries */}
      <div className="px-3 pb-2 space-y-1">
        {item.entries.map((entry, idx) => (
          <div
            key={entry.id}
            onPointerDown={(e) => e.stopPropagation()}
            className="group/row flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors"
          >
            {item.listType === 'checklist' ? (
              <button
                type="button"
                onClick={() => toggleEntry(entry.id)}
                style={
                  entry.checked
                    ? { backgroundColor: theme.accent, borderColor: theme.accent }
                    : undefined
                }
                className={`w-4 h-4 rounded-[5px] border shrink-0 flex items-center justify-center transition cursor-pointer ${
                  entry.checked
                    ? 'text-white'
                    : 'border-slate-300 dark:border-slate-600 hover:border-slate-400'
                }`}
              >
                {entry.checked && <Check className="w-3 h-3 stroke-[2.75]" />}
              </button>
            ) : item.listType === 'numbered' ? (
              <span
                style={{ color: theme.accent }}
                className="w-4 text-right text-xs font-semibold tabular-nums shrink-0 opacity-85"
              >
                {idx + 1}.
              </span>
            ) : (
              <span
                style={{ backgroundColor: theme.accent }}
                className="w-1.5 h-1.5 rounded-full shrink-0 mx-1.5"
              />
            )}

            <input
              ref={(el) => {
                if (el) entryRefs.current.set(entry.id, el);
                else entryRefs.current.delete(entry.id);
              }}
              value={entry.text}
              placeholder="输入列表项..."
              onChange={(e) => updateEntryText(entry.id, e.target.value)}
              onBlur={() => commitEntryBlur(entry.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  insertEntryAfter(idx);
                } else if (e.key === 'Backspace' && entry.text === '' && item.entries.length > 1) {
                  e.preventDefault();
                  removeEntry(entry.id, true);
                }
              }}
              className={`flex-1 min-w-0 bg-transparent text-sm leading-snug focus:outline-none placeholder:opacity-35 ${
                item.listType === 'checklist' && entry.checked
                  ? 'line-through opacity-45'
                  : ''
              }`}
            />

            <button
              type="button"
              onClick={() => removeEntry(entry.id)}
              title="删除此项"
              className="opacity-0 group-hover/row:opacity-100 p-0.5 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Add item footer */}
      <div className="px-3 pb-3 pt-0.5 flex items-center justify-between">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => insertEntryAfter(item.entries.length - 1)}
          className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/50 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          添加一项
        </button>
      </div>

      {/* Resize width handle */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onResizePointerDown(e);
        }}
        title="拖拽调整列表宽度"
        className={`absolute bottom-1.5 right-1.5 w-5 h-5 cursor-ew-resize rounded-md bg-white/90 dark:bg-slate-700/90 border border-slate-300 dark:border-slate-600 shadow-xs flex items-center justify-center text-slate-500 dark:text-slate-300 transition ${
          isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3">
          <path
            d="M10 2L2 10M10 6L6 10"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
};
