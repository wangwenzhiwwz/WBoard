import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  GripHorizontal,
  GripVertical,
  Maximize2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TableItem } from '../../types/board';
import { parseTableFromClipboard } from '../../utils/whimsicalClipboard';

const CJK_OR_FULLWIDTH_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;
const NARROW_ASCII_RE = /[ilI1.,;:'"|!()\[\]{} ]/;

function estimateLineWidthPx(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (CJK_OR_FULLWIDTH_RE.test(ch)) {
      width += 13;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += 8.2;
    } else if (NARROW_ASCII_RE.test(ch)) {
      width += 4.6;
    } else {
      width += 7;
    }
  }
  return width;
}

export function computeAdaptiveColWidths(rows: string[][]): number[] {
  const colCount = Math.max(1, rows[0]?.length || 1);
  const widths: number[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxTextPx = 0;
    for (let r = 0; r < rows.length; r++) {
      const cell = rows[r]?.[c] ?? '';
      if (!cell) continue;
      const lines = cell.split('\n');
      for (const line of lines) {
        const w = estimateLineWidthPx(line);
        if (w > maxTextPx) maxTextPx = w;
      }
    }
    const colW = Math.min(360, Math.max(76, Math.ceil(maxTextPx + 26)));
    widths.push(colW);
  }
  return widths;
}

export function computeAdaptiveTableWidth(rows: string[][]): number {
  const sum = computeAdaptiveColWidths(rows).reduce((acc, w) => acc + w, 0);
  return Math.min(1280, Math.max(240, sum + 2));
}

const CELL_LINK_TOKEN_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

function hasCellLinks(text: string): boolean {
  if (!text) return false;
  CELL_LINK_TOKEN_RE.lastIndex = 0;
  return CELL_LINK_TOKEN_RE.test(text);
}

function renderCellWithLinks(text: string, isDark: boolean): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  CELL_LINK_TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = CELL_LINK_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    if (match[1] && match[2]) {
      const label = match[1];
      const href = match[2];
      nodes.push(
        <a
          key={keyIdx++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          title={href}
          className={`underline underline-offset-2 decoration-1 cursor-pointer transition-colors ${
            isDark
              ? 'text-[#529cca] decoration-[#529cca]/60 hover:text-[#7ab8df]'
              : 'text-[#2383e2] decoration-[#2383e2]/55 hover:text-[#1a6bc4]'
          }`}
        >
          {label}
        </a>
      );
    } else if (match[3]) {
      let rawUrl = match[3];
      let trailing = '';
      while (/[.,;:!?)\]]$/.test(rawUrl)) {
        const lastCh = rawUrl[rawUrl.length - 1];
        if (lastCh === ')' && (rawUrl.match(/\(/g)?.length || 0) >= (rawUrl.match(/\)/g)?.length || 0)) {
          break;
        }
        trailing = lastCh + trailing;
        rawUrl = rawUrl.slice(0, -1);
      }
      const href = rawUrl.startsWith('www.') ? `https://${rawUrl}` : rawUrl;
      nodes.push(
        <a
          key={keyIdx++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          title={href}
          className={`underline underline-offset-2 decoration-1 cursor-pointer transition-colors ${
            isDark
              ? 'text-[#529cca] decoration-[#529cca]/60 hover:text-[#7ab8df]'
              : 'text-[#2383e2] decoration-[#2383e2]/55 hover:text-[#1a6bc4]'
          }`}
        >
          {rawUrl}
        </a>
      );
      if (trailing) {
        nodes.push(trailing);
      }
    }

    lastIndex = CELL_LINK_TOKEN_RE.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface TableCardProps {
  item: TableItem;
  isSelected: boolean;
  isConnSource: boolean;
  isDark: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onUpdateItem: (updated: TableItem, commit?: boolean) => void;
}

type ActiveMenu =
  | { kind: 'row'; index: number }
  | { kind: 'col'; index: number }
  | null;

export const TableCard: React.FC<TableCardProps> = ({
  item,
  isSelected,
  isConnSource,
  isDark,
  onPointerDown,
  onResizePointerDown,
  onUpdateItem,
}) => {
  const hasHeader = item.hasHeaderRow !== false;
  const colCount = Math.max(1, item.rows[0]?.length || 1);

  const [focusCell, setFocusCell] = useState<{ r: number; c: number } | null>(null);
  const [activeCell, setActiveCell] = useState<{ r: number; c: number } | null>(null);
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(null);
  const [resizingColIdx, setResizingColIdx] = useState<number | null>(null);
  const [hoverColDivider, setHoverColDivider] = useState<number | null>(null);
  const [rowDrag, setRowDrag] = useState<{ from: number; target: number } | null>(null);
  const [colDrag, setColDrag] = useState<{ from: number; target: number } | null>(null);

  const cellRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  const headerCellRefs = useRef<(HTMLTableCellElement | null)[]>([]);
  const suppressNextMenuClickRef = useRef(false);
  const dirtyRef = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRef = useRef(item);
  itemRef.current = item;

  const cellKey = (r: number, c: number) => `${r}:${c}`;

  const effectiveColWidths = React.useMemo(() => {
    if (item.colWidths && item.colWidths.length === colCount) {
      return item.colWidths;
    }
    return computeAdaptiveColWidths(item.rows);
  }, [item.colWidths, item.rows, colCount]);

  const totalColWidth = effectiveColWidths.reduce((s, w) => s + w, 0) || 1;

  const syncTextareaHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(22, el.scrollHeight)}px`;
  };

  useEffect(() => {
    cellRefs.current.forEach((el) => syncTextareaHeight(el));
  }, [item.rows, item.width, item.colWidths, activeCell]);

  useEffect(() => {
    if (!focusCell) return;
    const el = cellRefs.current.get(cellKey(focusCell.r, focusCell.c));
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
    setFocusCell(null);
  }, [focusCell, item.rows.length, colCount]);

  useEffect(() => {
    if (!activeMenu) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [activeMenu]);

  const updateCell = (rIdx: number, cIdx: number, value: string) => {
    dirtyRef.current = true;
    const nextRows = item.rows.map((row, r) =>
      r === rIdx ? row.map((cell, c) => (c === cIdx ? value : cell)) : row
    );
    onUpdateItem({ ...item, rows: nextRows }, false);
  };

  const commitIfDirty = () => {
    if (dirtyRef.current) {
      dirtyRef.current = false;
      if (!item.colWidths) {
        const adaptiveWidth = computeAdaptiveTableWidth(item.rows);
        const nextWidth = adaptiveWidth > item.width ? adaptiveWidth : item.width;
        onUpdateItem(nextWidth !== item.width ? { ...item, width: nextWidth } : item, true);
      } else {
        onUpdateItem(item, true);
      }
    }
  };

  const insertRowAt = (rIdx: number, position: 'before' | 'after') => {
    dirtyRef.current = false;
    setActiveMenu(null);
    const insertAt = position === 'before' ? rIdx : rIdx + 1;
    const newRow = Array.from({ length: colCount }, () => '');
    const nextRows = [...item.rows];
    nextRows.splice(insertAt, 0, newRow);
    onUpdateItem({ ...item, rows: nextRows }, true);
    setFocusCell({ r: insertAt, c: 0 });
  };

  const duplicateRow = (rIdx: number) => {
    dirtyRef.current = false;
    setActiveMenu(null);
    const copy = [...(item.rows[rIdx] || Array.from({ length: colCount }, () => ''))];
    const nextRows = [...item.rows];
    nextRows.splice(rIdx + 1, 0, copy);
    onUpdateItem({ ...item, rows: nextRows }, true);
    setFocusCell({ r: rIdx + 1, c: 0 });
  };

  const deleteRow = (rIdx: number) => {
    if (item.rows.length <= 1) return;
    dirtyRef.current = false;
    setActiveMenu(null);
    const nextRows = item.rows.filter((_, idx) => idx !== rIdx);
    onUpdateItem({ ...item, rows: nextRows }, true);
  };

  const insertColumnAt = (cIdx: number, position: 'before' | 'after') => {
    dirtyRef.current = false;
    setActiveMenu(null);
    const insertAt = position === 'before' ? cIdx : cIdx + 1;
    const nextRows = item.rows.map((row, rIdx) => {
      const next = [...row];
      next.splice(insertAt, 0, hasHeader && rIdx === 0 ? `列 ${colCount + 1}` : '');
      return next;
    });
    const nextColWidths = item.colWidths
      ? (() => {
          const cw = [...item.colWidths];
          cw.splice(insertAt, 0, 120);
          return cw;
        })()
      : undefined;
    const nextWidth = Math.min(1280, item.width + 120);
    onUpdateItem(
      { ...item, width: nextWidth, rows: nextRows, ...(nextColWidths ? { colWidths: nextColWidths } : {}) },
      true
    );
    setFocusCell({ r: 0, c: insertAt });
  };

  const deleteColumn = (cIdx: number) => {
    if (colCount <= 1) return;
    dirtyRef.current = false;
    setActiveMenu(null);
    const nextRows = item.rows.map((row) => row.filter((_, idx) => idx !== cIdx));
    const nextColWidths = item.colWidths ? item.colWidths.filter((_, idx) => idx !== cIdx) : undefined;
    const removedW = effectiveColWidths[cIdx] || 110;
    const nextWidth = Math.max(240, Math.round(item.width - removedW));
    onUpdateItem(
      { ...item, width: nextWidth, rows: nextRows, ...(nextColWidths ? { colWidths: nextColWidths } : {}) },
      true
    );
  };

  const autoFitColumn = (cIdx: number) => {
    setActiveMenu(null);
    const idealCols = computeAdaptiveColWidths(item.rows);
    const baseCols = [...effectiveColWidths];
    const scaledCurrentCols = baseCols.map((w) => (w / totalColWidth) * item.width);
    scaledCurrentCols[cIdx] = idealCols[cIdx];
    const nextWidth = Math.min(1280, Math.max(240, Math.round(scaledCurrentCols.reduce((s, w) => s + w, 0) + 2)));
    onUpdateItem(
      {
        ...item,
        width: nextWidth,
        colWidths: scaledCurrentCols.map((w) => Math.round(w)),
      },
      true
    );
  };

  const handleColResizeStart = (e: React.PointerEvent, cIdx: number) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    // Current rendered pixel widths for each column
    const renderedCols = effectiveColWidths.map((w) => Math.max(60, Math.round((w / totalColWidth) * item.width)));
    const origColW = renderedCols[cIdx];
    const origTableW = item.width;
    setResizingColIdx(cIdx);

    let latestCols = renderedCols;
    let latestTableW = origTableW;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const nextColW = Math.min(600, Math.max(60, Math.round(origColW + dx)));
      const delta = nextColW - origColW;
      latestCols = renderedCols.map((w, idx) => (idx === cIdx ? nextColW : w));
      latestTableW = Math.min(1400, Math.max(240, origTableW + delta));
      onUpdateItem(
        {
          ...itemRef.current,
          width: latestTableW,
          colWidths: latestCols,
        },
        false
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizingColIdx(null);
      onUpdateItem(
        {
          ...itemRef.current,
          width: latestTableW,
          colWidths: latestCols,
        },
        true
      );
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleRowDragStart = (e: React.PointerEvent, rIdx: number) => {
    e.stopPropagation();
    if (e.button !== 0 || item.rows.length <= 1) return;
    const startY = e.clientY;
    let dragging = false;
    let latestTarget = rIdx;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 4) return;
        dragging = true;
        setActiveMenu(null);
        suppressNextMenuClickRef.current = true;
      }
      const rowsLen = itemRef.current.rows.length;
      let target = rowsLen;
      for (let i = 0; i < rowsLen; i++) {
        const rect = rowRefs.current[i]?.getBoundingClientRect();
        if (rect && ev.clientY < rect.top + rect.height / 2) {
          target = i;
          break;
        }
      }
      latestTarget = target;
      setRowDrag({ from: rIdx, target });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setRowDrag(null);
      if (!dragging) return;
      const rows = [...itemRef.current.rows];
      const [moved] = rows.splice(rIdx, 1);
      const insertIdx = latestTarget > rIdx ? latestTarget - 1 : latestTarget;
      if (insertIdx !== rIdx && moved) {
        rows.splice(insertIdx, 0, moved);
        onUpdateItem({ ...itemRef.current, rows }, true);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleColDragStart = (e: React.PointerEvent, cIdx: number) => {
    e.stopPropagation();
    if (e.button !== 0 || colCount <= 1) return;
    const startX = e.clientX;
    let dragging = false;
    let latestTarget = cIdx;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < 4) return;
        dragging = true;
        setActiveMenu(null);
        suppressNextMenuClickRef.current = true;
      }
      const cols = Math.max(1, itemRef.current.rows[0]?.length || 1);
      let target = cols;
      for (let i = 0; i < cols; i++) {
        const rect = headerCellRefs.current[i]?.getBoundingClientRect();
        if (rect && ev.clientX < rect.left + rect.width / 2) {
          target = i;
          break;
        }
      }
      latestTarget = target;
      setColDrag({ from: cIdx, target });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setColDrag(null);
      if (!dragging) return;
      const insertIdx = latestTarget > cIdx ? latestTarget - 1 : latestTarget;
      if (insertIdx !== cIdx) {
        const nextRows = itemRef.current.rows.map((row) => {
          const next = [...row];
          const [cell] = next.splice(cIdx, 1);
          next.splice(insertIdx, 0, cell ?? '');
          return next;
        });
        const nextColWidths =
          itemRef.current.colWidths && itemRef.current.colWidths.length === colCount
            ? (() => {
                const cw = [...itemRef.current.colWidths];
                const [w] = cw.splice(cIdx, 1);
                cw.splice(insertIdx, 0, w);
                return cw;
              })()
            : undefined;
        onUpdateItem(
          {
            ...itemRef.current,
            rows: nextRows,
            ...(nextColWidths ? { colWidths: nextColWidths } : {}),
          },
          true
        );
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCellPaste = (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    startR: number,
    startC: number
  ) => {
    const raw = e.clipboardData.getData('text/plain');
    const html = e.clipboardData.getData('text/html');
    const parsedTable = parseTableFromClipboard(raw, html);
    const grid = parsedTable
      ? parsedTable.rows
      : (() => {
          if (!raw || (!raw.includes('\t') && !raw.includes('\n'))) return null;
          const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
          if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
          const g = lines.map((line) => line.split('\t'));
          return g.length <= 1 && g[0].length <= 1 ? null : g;
        })();

    if (!grid || grid.length === 0) return;

    e.preventDefault();
    dirtyRef.current = false;

    const neededRows = Math.max(item.rows.length, startR + grid.length);
    const neededCols = Math.max(
      colCount,
      startC + grid.reduce((m, r) => Math.max(m, r.length), 0)
    );

    const nextRows = Array.from({ length: neededRows }, (_, r) => {
      const existing = item.rows[r] || [];
      return Array.from({ length: neededCols }, (__, c) => existing[c] ?? '');
    });

    grid.forEach((pRow, dr) => {
      pRow.forEach((val, dc) => {
        nextRows[startR + dr][startC + dc] = val;
      });
    });

    const adaptiveWidth = computeAdaptiveTableWidth(nextRows);
    const nextWidth = Math.max(item.width, adaptiveWidth);
    onUpdateItem({ ...item, width: nextWidth, colWidths: undefined, rows: nextRows }, true);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    rIdx: number,
    cIdx: number
  ) => {
    const el = e.currentTarget;
    const val = el.value;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? 0;
    const hasSelection = selStart !== selEnd;

    if (e.key === 'Tab') {
      e.preventDefault();
      commitIfDirty();
      if (e.shiftKey) {
        if (cIdx > 0) {
          setFocusCell({ r: rIdx, c: cIdx - 1 });
        } else if (rIdx > 0) {
          setFocusCell({ r: rIdx - 1, c: colCount - 1 });
        }
      } else {
        if (cIdx + 1 < colCount) {
          setFocusCell({ r: rIdx, c: cIdx + 1 });
        } else if (rIdx + 1 < item.rows.length) {
          setFocusCell({ r: rIdx + 1, c: 0 });
        } else {
          insertRowAt(rIdx, 'after');
        }
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitIfDirty();
      if (rIdx + 1 < item.rows.length) {
        setFocusCell({ r: rIdx + 1, c: cIdx });
      } else {
        insertRowAt(rIdx, 'after');
      }
      return;
    }

    if (e.key === 'ArrowUp' && !hasSelection) {
      const textBefore = val.slice(0, selStart);
      if (!textBefore.includes('\n') && rIdx > 0) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx - 1, c: cIdx });
      }
      return;
    }

    if (e.key === 'ArrowDown' && !hasSelection) {
      const textAfter = val.slice(selEnd);
      if (!textAfter.includes('\n') && rIdx + 1 < item.rows.length) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx + 1, c: cIdx });
      }
      return;
    }

    if (e.key === 'ArrowLeft' && !hasSelection && selStart === 0) {
      if (cIdx > 0) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx, c: cIdx - 1 });
      } else if (rIdx > 0) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx - 1, c: colCount - 1 });
      }
      return;
    }

    if (e.key === 'ArrowRight' && !hasSelection && selEnd === val.length) {
      if (cIdx + 1 < colCount) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx, c: cIdx + 1 });
      } else if (rIdx + 1 < item.rows.length) {
        e.preventDefault();
        commitIfDirty();
        setFocusCell({ r: rIdx + 1, c: 0 });
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      commitIfDirty();
      el.blur();
    }
  };

  const borderColorClass = isDark ? 'border-[#27272a]' : 'border-[#e9e9e7]';

  return (
    <div
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
      }}
      onPointerDown={onPointerDown}
      className={`group/table absolute pointer-events-auto rounded-lg transition-shadow select-none ${
        isDark
          ? 'bg-[#0c0c0e] text-[#ebebeb] shadow-[0_2px_12px_rgba(0,0,0,0.65)]'
          : 'bg-white text-[#37352f] shadow-[0_1px_4px_rgba(15,15,15,0.08)]'
      } ${
        isSelected
          ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]'
          : ''
      } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
    >
      {/* Top Notion-style subtle drag grip pill (appears on hover/select) */}
      <div
        title="拖拽移动表格"
        className={`absolute -top-3 left-2 z-20 flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-grab active:cursor-grabbing transition-opacity ${
          isSelected ? 'opacity-100' : 'opacity-0 group-hover/table:opacity-100'
        } ${
          isDark
            ? 'bg-[#252525] border-[#373737] text-neutral-400'
            : 'bg-white border-[#e9e9e7] text-neutral-400 shadow-xs'
        }`}
      >
        <GripHorizontal className="w-3 h-3" />
      </div>

      {/* Optional clean title (only rendered if table has a title) */}
      {Boolean(item.title) && (
        <div className={`px-3 py-1.5 border border-b-0 rounded-t-lg ${borderColorClass}`}>
          <input
            value={item.title || ''}
            placeholder="无标题表格"
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              dirtyRef.current = true;
              onUpdateItem({ ...item, title: e.target.value }, false);
            }}
            onBlur={commitIfDirty}
            className="w-full bg-transparent font-semibold text-[13px] leading-snug focus:outline-none placeholder:opacity-40"
          />
        </div>
      )}

      {/* Main Notion Table Frame */}
      <div
        className={`relative border overflow-visible ${borderColorClass} ${
          item.title ? 'rounded-b-lg' : 'rounded-lg'
        }`}
      >
        <table className="w-full border-collapse table-fixed text-[13px]">
          <colgroup>
            {effectiveColWidths.map((w, cIdx) => (
              <col key={cIdx} style={{ width: `${((w / totalColWidth) * 100).toFixed(2)}%` }} />
            ))}
          </colgroup>
          <tbody>
            {item.rows.map((row, rIdx) => {
              const isHeaderRow = hasHeader && rIdx === 0;
              const isStripedRow = Boolean(item.striped) && !isHeaderRow && rIdx % 2 === 0;
              return (
                <tr
                  key={rIdx}
                  ref={(el) => {
                    rowRefs.current[rIdx] = el;
                  }}
                  className={`group/row relative transition-colors ${
                    rowDrag?.from === rIdx ? 'opacity-45' : ''
                  } ${
                    isHeaderRow
                      ? isDark
                        ? 'bg-white/[0.055] font-medium text-[#f1f1ef]'
                        : 'bg-[#f7f6f3] font-medium text-[#37352f]'
                      : isStripedRow
                      ? isDark
                        ? 'bg-white/[0.02]'
                        : 'bg-[#fbfbfa]'
                      : ''
                  }`}
                >
                  {Array.from({ length: colCount }, (_, cIdx) => {
                    const val = row[cIdx] ?? '';
                    const isFocused = activeCell?.r === rIdx && activeCell?.c === cIdx;
                    const isColDividerActive =
                      resizingColIdx === cIdx || hoverColDivider === cIdx;
                    const isFirstRow = rIdx === 0;
                    const isFirstCol = cIdx === 0;
                    const isLastRow = rIdx === item.rows.length - 1;
                    const isLastCol = cIdx === colCount - 1;

                    const dropShadows: string[] = [];
                    if (rowDrag) {
                      if (rowDrag.target === rIdx) {
                        dropShadows.push('inset 0 2px 0 0 #2383e2');
                      } else if (rowDrag.target === item.rows.length && isLastRow) {
                        dropShadows.push('inset 0 -2px 0 0 #2383e2');
                      }
                    }
                    if (colDrag) {
                      if (colDrag.target === cIdx) {
                        dropShadows.push('inset 2px 0 0 0 #2383e2');
                      } else if (colDrag.target === colCount && isLastCol) {
                        dropShadows.push('inset -2px 0 0 0 #2383e2');
                      }
                    }

                    return (
                      <td
                        key={cIdx}
                        ref={
                          isFirstRow
                            ? (el) => {
                                headerCellRefs.current[cIdx] = el;
                              }
                            : undefined
                        }
                        style={dropShadows.length > 0 ? { boxShadow: dropShadows.join(', ') } : undefined}
                        className={`group/cell relative align-top border-b border-r ${borderColorClass} ${
                          colDrag?.from === cIdx ? 'opacity-45' : ''
                        } ${
                          isLastRow ? 'border-b-0' : ''
                        } ${isLastCol ? 'border-r-0' : ''} p-0 ${
                          isFirstRow && isFirstCol && !item.title ? 'rounded-tl-[7px]' : ''
                        } ${isFirstRow && isLastCol && !item.title ? 'rounded-tr-[7px]' : ''} ${
                          isLastRow && isFirstCol ? 'rounded-bl-[7px]' : ''
                        } ${isLastRow && isLastCol ? 'rounded-br-[7px]' : ''}`}
                      >
                        {!isFocused && hasCellLinks(val) && (
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => setFocusCell({ r: rIdx, c: cIdx })}
                            className={`w-full min-h-[32px] px-2.5 py-[6px] text-[13px] leading-[1.45] whitespace-pre-wrap break-words cursor-text ${
                              isHeaderRow ? 'font-medium' : 'font-normal'
                            }`}
                          >
                            {renderCellWithLinks(val, isDark)}
                          </div>
                        )}

                        <textarea
                          ref={(el) => {
                            const k = cellKey(rIdx, cIdx);
                            if (el) cellRefs.current.set(k, el);
                            else cellRefs.current.delete(k);
                          }}
                          rows={1}
                          value={val}
                          placeholder={isHeaderRow ? `列 ${cIdx + 1}` : ''}
                          onPointerDown={(e) => e.stopPropagation()}
                          onFocus={() => setActiveCell({ r: rIdx, c: cIdx })}
                          onChange={(e) => {
                            syncTextareaHeight(e.currentTarget);
                            updateCell(rIdx, cIdx, e.target.value);
                          }}
                          onBlur={() => {
                            setActiveCell((prev) =>
                              prev?.r === rIdx && prev?.c === cIdx ? null : prev
                            );
                            commitIfDirty();
                          }}
                          onPaste={(e) => handleCellPaste(e, rIdx, cIdx)}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                          style={
                            isFocused
                              ? {
                                  boxShadow: 'inset 0 0 0 1.5px rgba(35, 131, 226, 0.7)',
                                }
                              : undefined
                          }
                          className={`w-full min-h-[32px] block resize-none overflow-hidden bg-transparent px-2.5 py-[6px] text-[13px] leading-[1.45] focus:outline-none placeholder:opacity-35 ${
                            !isFocused && hasCellLinks(val)
                              ? 'absolute inset-0 opacity-0 pointer-events-none'
                              : ''
                          } ${
                            isFocused
                              ? isDark
                                ? 'bg-[#2383e2]/[0.08]'
                                : 'bg-[#2383e2]/[0.04]'
                              : ''
                          } ${isHeaderRow ? 'font-medium' : 'font-normal'}`}
                        />

                        {/* Row handle on first column */}
                        {isFirstCol && (
                          <button
                            type="button"
                            onPointerDown={(e) => handleRowDragStart(e, rIdx)}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (suppressNextMenuClickRef.current) {
                                suppressNextMenuClickRef.current = false;
                                return;
                              }
                              setActiveMenu((prev) =>
                                prev?.kind === 'row' && prev.index === rIdx
                                  ? null
                                  : { kind: 'row', index: rIdx }
                              );
                            }}
                            title="拖拽排序或点击打开行菜单"
                            className={`absolute -left-3.5 top-1/2 -translate-y-1/2 z-20 w-3 h-5 rounded-sm flex items-center justify-center transition-opacity cursor-grab active:cursor-grabbing ${
                              activeMenu?.kind === 'row' && activeMenu.index === rIdx
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/row:opacity-100'
                            } ${
                              isDark
                                ? 'bg-[#2a2a2a] text-neutral-400 hover:text-white border border-[#3c3c3c]'
                                : 'bg-white text-neutral-400 hover:text-neutral-700 border border-[#e5e5e3] shadow-xs'
                            }`}
                          >
                            <GripVertical className="w-2.5 h-2.5" />
                          </button>
                        )}

                        {/* Row context menu */}
                        {isFirstCol && activeMenu?.kind === 'row' && activeMenu.index === rIdx && (
                          <div
                            ref={menuRef}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`absolute left-0 top-full mt-1 z-40 w-36 rounded-lg border py-1 text-xs shadow-lg ${
                              isDark
                                ? 'bg-[#252525] border-[#3a3a3a] text-neutral-200'
                                : 'bg-white border-[#e6e6e4] text-[#37352f]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => insertRowAt(rIdx, 'before')}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5 opacity-70" />
                              <span>上方插入行</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => insertRowAt(rIdx, 'after')}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5 opacity-70" />
                              <span>下方插入行</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateRow(rIdx)}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5 opacity-70" />
                              <span>复制行</span>
                            </button>
                            {item.rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => deleteRow(rIdx)}
                                className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-rose-500/10 text-rose-500 text-left cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>删除行</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Column handle on top row */}
                        {isFirstRow && (
                          <button
                            type="button"
                            onPointerDown={(e) => handleColDragStart(e, cIdx)}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (suppressNextMenuClickRef.current) {
                                suppressNextMenuClickRef.current = false;
                                return;
                              }
                              setActiveMenu((prev) =>
                                prev?.kind === 'col' && prev.index === cIdx
                                  ? null
                                  : { kind: 'col', index: cIdx }
                              );
                            }}
                            title="拖拽排序或点击打开列菜单"
                            className={`absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 h-3 w-5 rounded-sm flex items-center justify-center transition-opacity cursor-grab active:cursor-grabbing ${
                              activeMenu?.kind === 'col' && activeMenu.index === cIdx
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/cell:opacity-100'
                            } ${
                              isDark
                                ? 'bg-[#2a2a2a] text-neutral-400 hover:text-white border border-[#3c3c3c]'
                                : 'bg-white text-neutral-400 hover:text-neutral-700 border border-[#e5e5e3] shadow-xs'
                            }`}
                          >
                            <GripHorizontal className="w-2.5 h-2.5" />
                          </button>
                        )}

                        {/* Column context menu */}
                        {isFirstRow && activeMenu?.kind === 'col' && activeMenu.index === cIdx && (
                          <div
                            ref={menuRef}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`absolute left-1/2 -translate-x-1/2 top-2 z-40 w-40 rounded-lg border py-1 text-xs shadow-lg ${
                              isDark
                                ? 'bg-[#252525] border-[#3a3a3a] text-neutral-200'
                                : 'bg-white border-[#e6e6e4] text-[#37352f]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => insertColumnAt(cIdx, 'before')}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5 opacity-70" />
                              <span>左侧插入列</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => insertColumnAt(cIdx, 'after')}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5 opacity-70" />
                              <span>右侧插入列</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => autoFitColumn(cIdx)}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-500/10 text-left cursor-pointer"
                            >
                              <Maximize2 className="w-3.5 h-3.5 opacity-70" />
                              <span>自适应此列宽</span>
                            </button>
                            {colCount > 1 && (
                              <button
                                type="button"
                                onClick={() => deleteColumn(cIdx)}
                                className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-rose-500/10 text-rose-500 text-left cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>删除列</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Notion-style column divider resize handle */}
                        <div
                          onPointerDown={(e) => handleColResizeStart(e, cIdx)}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            autoFitColumn(cIdx);
                          }}
                          onMouseEnter={() => setHoverColDivider(cIdx)}
                          onMouseLeave={() =>
                            setHoverColDivider((prev) => (prev === cIdx ? null : prev))
                          }
                          title="拖拽调整列宽，双击自适应"
                          className="absolute top-0 bottom-0 -right-[3px] w-[7px] z-10 cursor-col-resize flex justify-center"
                        >
                          <div
                            className={`w-[2px] h-full transition-colors ${
                              isColDividerActive ? 'bg-[#2383e2]' : 'bg-transparent'
                            }`}
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Notion-style right-edge "+" add column strip */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => insertColumnAt(colCount - 1, 'after')}
          title="添加列"
          className={`absolute top-0 bottom-0 -right-5 w-4 rounded flex items-center justify-center transition-opacity cursor-pointer ${
            isSelected ? 'opacity-80' : 'opacity-0 group-hover/table:opacity-80'
          } ${
            isDark
              ? 'text-neutral-400 hover:text-white hover:bg-white/10'
              : 'text-neutral-400 hover:text-neutral-700 hover:bg-black/[0.05]'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {/* Notion-style bottom-edge "+" add row strip */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => insertRowAt(item.rows.length - 1, 'after')}
          title="添加行"
          className={`absolute left-0 right-0 -bottom-5 h-4 rounded flex items-center justify-center transition-opacity cursor-pointer ${
            isSelected ? 'opacity-80' : 'opacity-0 group-hover/table:opacity-80'
          } ${
            isDark
              ? 'text-neutral-400 hover:text-white hover:bg-white/10'
              : 'text-neutral-400 hover:text-neutral-700 hover:bg-black/[0.05]'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right-edge overall table resize handle */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onResizePointerDown(e);
        }}
        title="拖拽调整表格总宽"
        className="opacity-0 group-hover/table:opacity-100 transition absolute right-0 top-2 bottom-2 w-1 cursor-ew-resize hover:bg-[#2383e2]/60 rounded-r"
      />
    </div>
  );
};
