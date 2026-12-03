import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { TableItem } from '../../types/board';
import { LIST_CARD_COLORS } from '../../utils/theme';
import { parseTableFromClipboard } from '../../utils/whimsicalClipboard';

const CJK_OR_FULLWIDTH_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;
const NARROW_ASCII_RE = /[ilI1.,;:'"|!()\[\]{} ]/;

function estimateLineWidthPx(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (CJK_OR_FULLWIDTH_RE.test(ch)) {
      width += 12.5;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += 8;
    } else if (NARROW_ASCII_RE.test(ch)) {
      width += 4.5;
    } else {
      width += 6.8;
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
    const colW = Math.min(360, Math.max(72, Math.ceil(maxTextPx + 28)));
    widths.push(colW);
  }
  return widths;
}

export function computeAdaptiveTableWidth(rows: string[][]): number {
  const sum = computeAdaptiveColWidths(rows).reduce((acc, w) => acc + w, 0);
  return Math.min(1280, Math.max(240, sum + 2));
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

export const TableCard: React.FC<TableCardProps> = ({
  item,
  isSelected,
  isConnSource,
  isDark,
  onPointerDown,
  onResizePointerDown,
  onUpdateItem,
}) => {
  const theme = LIST_CARD_COLORS[item.color || 'purple'] || LIST_CARD_COLORS.purple;
  const hasHeader = item.hasHeaderRow !== false;
  const colCount = Math.max(1, item.rows[0]?.length || 1);

  const [focusCell, setFocusCell] = useState<{ r: number; c: number } | null>(null);
  const cellRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const dirtyRef = useRef(false);

  const cellKey = (r: number, c: number) => `${r}:${c}`;

  const syncTextareaHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(24, el.scrollHeight)}px`;
  };

  useEffect(() => {
    cellRefs.current.forEach((el) => syncTextareaHeight(el));
  }, [item.rows, item.width]);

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
      const adaptiveWidth = computeAdaptiveTableWidth(item.rows);
      const nextWidth = adaptiveWidth > item.width ? adaptiveWidth : item.width;
      onUpdateItem(nextWidth !== item.width ? { ...item, width: nextWidth } : item, true);
    }
  };

  const addRow = (afterIndex?: number) => {
    dirtyRef.current = false;
    const insertAt = afterIndex !== undefined ? afterIndex + 1 : item.rows.length;
    const newRow = Array.from({ length: colCount }, () => '');
    const nextRows = [...item.rows];
    nextRows.splice(insertAt, 0, newRow);
    onUpdateItem({ ...item, rows: nextRows }, true);
    setFocusCell({ r: insertAt, c: 0 });
  };

  const deleteRow = (rIdx: number) => {
    if (item.rows.length <= 1) return;
    dirtyRef.current = false;
    const nextRows = item.rows.filter((_, idx) => idx !== rIdx);
    onUpdateItem({ ...item, rows: nextRows }, true);
  };

  const addColumn = () => {
    dirtyRef.current = false;
    const nextColNum = colCount + 1;
    const nextRows = item.rows.map((row, rIdx) => [
      ...row,
      hasHeader && rIdx === 0 ? `列 ${nextColNum}` : '',
    ]);
    const nextWidth = Math.min(960, item.width + 110);
    onUpdateItem({ ...item, width: nextWidth, rows: nextRows }, true);
    setFocusCell({ r: 0, c: colCount });
  };

  const deleteColumn = (cIdx: number) => {
    if (colCount <= 1) return;
    dirtyRef.current = false;
    const nextRows = item.rows.map((row) => row.filter((_, idx) => idx !== cIdx));
    const nextWidth = Math.max(240, Math.round((item.width / colCount) * (colCount - 1)));
    onUpdateItem({ ...item, width: nextWidth, rows: nextRows }, true);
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
    onUpdateItem({ ...item, width: nextWidth, rows: nextRows }, true);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    rIdx: number,
    cIdx: number
  ) => {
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
          addRow(rIdx);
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
        addRow(rIdx);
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
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
      }}
      onPointerDown={onPointerDown}
      className={`group absolute pointer-events-auto rounded-2xl border overflow-visible transition-shadow ${
        isDark
          ? 'bg-slate-800/95 border-slate-700 text-slate-100 shadow-lg'
          : 'bg-white border-slate-200/90 text-slate-800 shadow-md'
      } ${
        isSelected
          ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]'
          : 'hover:shadow-lg'
      } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-slate-900' : ''}`}
    >
      <div className="rounded-2xl overflow-hidden">
        {/* Top accent bar */}
        <div style={{ backgroundColor: theme.accent }} className="h-1.5 w-full" />

        {/* Header bar (drag handle + optional title + dimensions badge) */}
        <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-700/70">
          <input
            value={item.title || ''}
            placeholder="表格标题..."
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              dirtyRef.current = true;
              onUpdateItem({ ...item, title: e.target.value }, false);
            }}
            onBlur={commitIfDirty}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitIfDirty();
                setFocusCell({ r: 0, c: 0 });
              }
            }}
            className="flex-1 min-w-0 bg-transparent font-bold text-xs leading-snug focus:outline-none placeholder:opacity-40"
          />
          <span
            style={{ backgroundColor: theme.softBg, color: theme.accent }}
            className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums"
          >
            {item.rows.length} × {colCount}
          </span>
        </div>

        {/* Table grid */}
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse table-fixed text-xs">
            <colgroup>
              {(() => {
                const colWidths = computeAdaptiveColWidths(item.rows);
                const total = colWidths.reduce((s, w) => s + w, 0) || 1;
                return colWidths.map((w, cIdx) => (
                  <col key={cIdx} style={{ width: `${((w / total) * 100).toFixed(2)}%` }} />
                ));
              })()}
            </colgroup>
            <tbody>
              {item.rows.map((row, rIdx) => {
                const isHeaderRow = hasHeader && rIdx === 0;
                const isStripedRow = Boolean(item.striped) && !isHeaderRow && rIdx % 2 === 0;
                return (
                  <tr
                    key={rIdx}
                    className={`group/row relative transition-colors ${
                      isHeaderRow
                        ? isDark
                          ? 'bg-slate-900/65 font-semibold text-slate-100'
                          : 'bg-slate-50/95 font-semibold text-slate-900'
                        : isStripedRow
                        ? isDark
                          ? 'bg-slate-900/30'
                          : 'bg-slate-50/50'
                        : ''
                    }`}
                  >
                    {Array.from({ length: colCount }, (_, cIdx) => {
                      const val = row[cIdx] ?? '';
                      return (
                        <td
                          key={cIdx}
                          className={`group/cell relative align-top border-b border-r last:border-r-0 ${
                            rIdx === item.rows.length - 1 ? 'border-b-0' : ''
                          } ${
                            isDark ? 'border-slate-700/80' : 'border-slate-200/80'
                          } p-0`}
                        >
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
                            onChange={(e) => {
                              syncTextareaHeight(e.currentTarget);
                              updateCell(rIdx, cIdx, e.target.value);
                            }}
                            onBlur={commitIfDirty}
                            onPaste={(e) => handleCellPaste(e, rIdx, cIdx)}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                            className={`w-full block resize-none overflow-hidden bg-transparent px-2.5 py-2 text-xs leading-snug focus:outline-none focus:bg-violet-500/5 dark:focus:bg-violet-400/10 placeholder:opacity-35 ${
                              isHeaderRow ? 'font-semibold' : ''
                            }`}
                          />

                          {/* Column delete button on header cells */}
                          {rIdx === 0 && colCount > 1 && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() => deleteColumn(cIdx)}
                              title="删除此列"
                              className="opacity-0 group-hover/cell:opacity-100 focus:opacity-100 absolute top-1 right-1 p-0.5 rounded bg-slate-200/80 dark:bg-slate-700/80 text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/20 transition cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}

                          {/* Row delete button on last column */}
                          {cIdx === colCount - 1 && item.rows.length > 1 && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() => deleteRow(rIdx)}
                              title="删除此行"
                              className="opacity-0 group-hover/row:opacity-100 focus:opacity-100 absolute bottom-1 right-1 p-0.5 rounded bg-slate-200/80 dark:bg-slate-700/80 text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/20 transition cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer "+ 添加行" bar */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => addRow()}
          className={`w-full flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium border-t transition cursor-pointer ${
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          } ${
            isDark
              ? 'border-slate-700/70 text-slate-400 hover:text-slate-200 hover:bg-slate-700/40'
              : 'border-slate-200/70 text-slate-400 hover:text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Plus className="w-3 h-3" />
          <span>添加行</span>
        </button>
      </div>

      {/* Right-side "+ 列" quick button */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={addColumn}
        title="添加列"
        className={`absolute -right-7 top-1/2 -translate-y-1/2 w-5 h-10 rounded-r-lg border flex items-center justify-center transition cursor-pointer ${
          isSelected ? 'opacity-90' : 'opacity-0 group-hover:opacity-90'
        } ${
          isDark
            ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
            : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 shadow-xs'
        }`}
      >
        <Plus className="w-3 h-3" />
      </button>

      {/* Right-edge resize handle */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          onResizePointerDown(e);
        }}
        title="拖拽调整宽度"
        className="opacity-0 group-hover:opacity-100 transition absolute right-0 top-3 bottom-3 w-1.5 cursor-ew-resize hover:bg-violet-400/50 rounded-r"
      />
    </div>
  );
};
