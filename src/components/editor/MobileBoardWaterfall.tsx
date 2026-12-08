import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  ListTodo,
  MoreHorizontal,
  Play,
  Plus,
  Share2,
  StickyNote,
  Table2,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type {
  Board,
  BoardItem,
  CodeBlockItem,
  ImageItem,
  ListItem,
  MindMapNodeItem,
  StickyNoteItem,
  TableItem,
  TextItem,
} from '../../types/board';
import { STICKY_COLORS, LIST_CARD_COLORS, resolveNodeTheme, resolveNodeThemeDark } from '../../utils/theme';
import { generateId, getSiteHostname, normalizeSiteUrl, getYouTubeThumbnail } from '../../utils/media';
import { SiteFavicon } from '../SiteFavicon';

interface MobileBoardWaterfallProps {
  board: Board;
  isDark: boolean;
  onUpdateItem: (updated: BoardItem, commit?: boolean) => void;
  onDeleteItem: (id: string) => void;
  onQuickAdd: (kind: 'sticky' | 'text' | 'list' | 'table' | 'code' | 'image' | 'link') => void;
  onPreviewImage: (item: ImageItem) => void;
  onNotify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

type WaterfallCard =
  | {
      kind: 'mindmap-tree';
      id: string;
      x: number;
      maxX: number;
      y: number;
      root: MindMapNodeItem;
      nodes: MindMapNodeItem[];
    }
  | { kind: 'item'; id: string; x: number; maxX: number; y: number; item: BoardItem };

export const MobileBoardWaterfall: React.FC<MobileBoardWaterfallProps> = ({
  board,
  isDark,
  onUpdateItem,
  onDeleteItem,
  onQuickAdd,
  onPreviewImage,
  onNotify,
}) => {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [cardMenuId, setCardMenuId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cards = useMemo<WaterfallCard[]>(() => {
    const mindNodes = board.items.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
    const byParent = new Map<string, MindMapNodeItem[]>();
    for (const n of mindNodes) {
      if (!n.parentId) continue;
      const list = byParent.get(n.parentId) || [];
      list.push(n);
      byParent.set(n.parentId, list);
    }

    const roots = mindNodes.filter((n) => n.parentId === null);
    const result: WaterfallCard[] = [];

    for (const root of roots) {
      const collected: MindMapNodeItem[] = [];
      const visited = new Set<string>([root.id]);
      const walk = (node: MindMapNodeItem) => {
        if (node.collapsed) return;
        const children = (byParent.get(node.id) || []).slice().sort((a, b) => a.y - b.y);
        for (const c of children) {
          if (visited.has(c.id)) continue;
          visited.add(c.id);
          collected.push(c);
          walk(c);
        }
      };
      walk(root);
      const allTree = [root, ...collected];
      const treeMinX = Math.min(...allTree.map((n) => n.x));
      const treeMaxX = Math.max(...allTree.map((n) => n.x + n.width));
      const treeMinY = Math.min(...allTree.map((n) => n.y));
      result.push({
        kind: 'mindmap-tree',
        id: root.id,
        x: treeMinX,
        maxX: treeMaxX,
        y: treeMinY,
        root,
        nodes: collected,
      });
    }

    for (const item of board.items) {
      if (item.type === 'mindmap') continue;
      result.push({
        kind: 'item',
        id: item.id,
        x: item.x,
        maxX: item.x + item.width,
        y: item.y,
        item,
      });
    }

    // Group nearby multi-column images into image-grid units (read left-to-right, then top-to-bottom)
    type SortUnit = { x: number; maxX: number; y: number; cards: WaterfallCard[] };
    const imageCards = result.filter(
      (c): c is Extract<WaterfallCard, { kind: 'item' }> & { item: ImageItem } =>
        c.kind === 'item' && c.item.type === 'image'
    );
    const nonImageCards = result.filter(
      (c) => !(c.kind === 'item' && c.item.type === 'image')
    );

    const imgVisited = new Set<string>();
    const sortUnits: SortUnit[] = nonImageCards.map((c) => ({
      x: c.x,
      maxX: c.maxX,
      y: c.y,
      cards: [c],
    }));

    const imgBottom = (c: (typeof imageCards)[number]) => c.y + (c.item.height || 234);

    for (const seed of imageCards) {
      if (imgVisited.has(seed.id)) continue;
      imgVisited.add(seed.id);
      const cluster = [seed];
      const queue = [seed];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        const curBottom = imgBottom(cur);
        for (const cand of imageCards) {
          if (imgVisited.has(cand.id)) continue;
          const dxGap = Math.max(0, Math.max(cur.x, cand.x) - Math.min(cur.maxX, cand.maxX));
          const dyGap = Math.max(0, Math.max(cur.y, cand.y) - Math.min(curBottom, imgBottom(cand)));
          if (dxGap <= 120 && dyGap <= 120) {
            imgVisited.add(cand.id);
            cluster.push(cand);
            queue.push(cand);
          }
        }
      }

      const hasHorizontalPair = cluster.some((a) =>
        cluster.some((b) => a.id !== b.id && Math.max(a.x, b.x) >= Math.min(a.maxX, b.maxX) - 20)
      );

      if (cluster.length >= 2 && hasHorizontalPair) {
        const byY = cluster.slice().sort((a, b) => a.y - b.y);
        const imgRows: typeof cluster[] = [];
        let rowTop = 0;
        let rowBottom = 0;
        for (const img of byY) {
          const h = img.item.height || 234;
          if (imgRows.length === 0) {
            imgRows.push([img]);
            rowTop = img.y;
            rowBottom = img.y + h;
          } else if (img.y < rowBottom - 16 || Math.abs(img.y - rowTop) <= 60) {
            imgRows[imgRows.length - 1].push(img);
            rowBottom = Math.max(rowBottom, img.y + h);
          } else {
            imgRows.push([img]);
            rowTop = img.y;
            rowBottom = img.y + h;
          }
        }
        const orderedImages = imgRows.flatMap((r) => r.slice().sort((a, b) => a.x - b.x));
        sortUnits.push({
          x: Math.min(...cluster.map((c) => c.x)),
          maxX: Math.max(...cluster.map((c) => c.maxX)),
          y: Math.min(...cluster.map((c) => c.y)),
          cards: orderedImages,
        });
      } else {
        for (const img of cluster) {
          sortUnits.push({ x: img.x, maxX: img.maxX, y: img.y, cards: [img] });
        }
      }
    }

    const byLeft = sortUnits.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    const columns: { minX: number; maxX: number; units: SortUnit[] }[] = [];

    for (const unit of byLeft) {
      const unitW = Math.max(1, unit.maxX - unit.x);
      let matchedCol: (typeof columns)[number] | null = null;
      let bestOverlap = 0;

      for (const col of columns) {
        const colW = Math.max(1, col.maxX - col.minX);
        const overlap = Math.min(col.maxX, unit.maxX) - Math.max(col.minX, unit.x);
        const threshold = Math.min(colW, unitW) * 0.3;
        if (overlap >= threshold && overlap > bestOverlap) {
          bestOverlap = overlap;
          matchedCol = col;
        }
      }

      if (matchedCol) {
        matchedCol.units.push(unit);
        matchedCol.minX = Math.min(matchedCol.minX, unit.x);
        matchedCol.maxX = Math.max(matchedCol.maxX, unit.maxX);
      } else {
        columns.push({ minX: unit.x, maxX: unit.maxX, units: [unit] });
      }
    }

    columns.sort((a, b) => a.minX - b.minX);
    return columns.flatMap((col) =>
      col.units
        .slice()
        .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x))
        .flatMap((u) => u.cards)
    );
  }, [board.items]);

  const depthMap = useMemo(() => {
    const map = new Map<string, number>();
    const nodeById = new Map<string, MindMapNodeItem>();
    for (const item of board.items) {
      if (item.type === 'mindmap') nodeById.set(item.id, item);
    }
    for (const node of nodeById.values()) {
      let d = 0;
      let cur = node.parentId;
      const seen = new Set<string>([node.id]);
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        d += 1;
        cur = nodeById.get(cur)?.parentId ?? null;
      }
      map.set(node.id, d);
    }
    return map;
  }, [board.items]);

  const cardSurface = isDark
    ? 'bg-[#111114] border-zinc-800 text-zinc-100 shadow-md'
    : 'bg-white border-slate-200/90 text-slate-800 shadow-xs';

  const renderCardMenu = (itemId: string, overlay = false) => {
    const isOpen = cardMenuId === itemId;
    return (
      <div className={overlay ? 'absolute top-2 right-2 z-20' : 'relative shrink-0'}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setCardMenuId(isOpen ? null : itemId);
          }}
          aria-label="更多操作"
          className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
            overlay
              ? 'bg-black/45 text-white backdrop-blur-xs active:bg-black/65'
              : 'text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
        {isOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute right-0 top-full mt-1 w-32 rounded-xl border py-1 shadow-xl z-30 text-xs ${
              isDark
                ? 'bg-slate-800 border-slate-700 text-slate-200'
                : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setCardMenuId(null);
                onDeleteItem(itemId);
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-rose-500 hover:bg-rose-500/10 text-left"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除此卡片</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      onClick={() => {
        if (cardMenuId) setCardMenuId(null);
      }}
      className={`relative w-full h-full overflow-y-auto pt-20 pb-28 px-3 ${
        isDark ? 'bg-black' : 'bg-[#F8FAFC]'
      }`}
    >
      {cards.length === 0 ? (
        <div className="h-[60vh] flex flex-col items-center justify-center text-center px-6">
          <div className="w-12 h-12 rounded-2xl bg-violet-500/10 text-violet-500 flex items-center justify-center mb-3">
            <Plus className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-slate-600 dark:text-neutral-300">
            画板还是空的
          </p>
          <p className="text-xs text-slate-400 mt-1">
            点击右下角 + 添加便签、图片、清单或代码块
          </p>
        </div>
      ) : (
        <div className="columns-1 max-w-xl mx-auto">
          {cards.map((card) => {
            if (card.kind === 'mindmap-tree') {
              const theme = isDark
                ? resolveNodeThemeDark(board.mindmapTheme, card.root.color)
                : resolveNodeTheme(board.mindmapTheme, card.root.color);
              return (
                <div
                  key={card.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border p-3.5 ${cardSurface}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-500">
                      <Share2 className="w-3.5 h-3.5" />
                      思维导图
                    </span>
                  </div>
                  <div
                    style={{ borderLeftColor: theme.stroke }}
                    className="border-l-[3px] pl-2.5 mb-2"
                  >
                    <input
                      value={card.root.text}
                      placeholder="中心主题"
                      onChange={(e) =>
                        onUpdateItem({ ...card.root, text: e.target.value }, false)
                      }
                      onBlur={() => onUpdateItem(card.root, true)}
                      className="w-full bg-transparent font-semibold text-[15px] leading-snug focus:outline-none"
                    />
                  </div>
                  {card.nodes.length > 0 && (
                    <div className="space-y-1.5 mt-2">
                      {card.nodes.map((node) => {
                        const depth = Math.min(3, Math.max(1, depthMap.get(node.id) || 1));
                        return (
                          <div
                            key={node.id}
                            style={{ paddingLeft: `${(depth - 1) * 14}px` }}
                            className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-neutral-300"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                            <input
                              value={node.text}
                              placeholder="空白节点"
                              onChange={(e) =>
                                onUpdateItem({ ...node, text: e.target.value }, false)
                              }
                              onBlur={() => onUpdateItem(node, true)}
                              className="flex-1 min-w-0 bg-transparent py-0.5 text-[14px] leading-snug focus:outline-none focus:text-slate-900 dark:focus:text-white"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            const item = card.item;

            if (item.type === 'sticky') {
              const st = STICKY_COLORS[item.color] || STICKY_COLORS.yellow;
              return (
                <div
                  key={item.id}
                  style={{ backgroundColor: st.bg, borderColor: st.border, color: st.text }}
                  className="break-inside-avoid mb-3 rounded-2xl border p-3.5 shadow-xs relative"
                >
                  <div className="flex items-start gap-2">
                    <textarea
                      value={item.text}
                      placeholder="输入想法..."
                      rows={Math.min(12, Math.max(3, item.text.split('\n').length))}
                      onChange={(e) =>
                        onUpdateItem({ ...item, text: e.target.value } as StickyNoteItem, false)
                      }
                      onBlur={() => onUpdateItem(item, true)}
                      className="flex-1 min-w-0 bg-transparent resize-none text-[15px] leading-relaxed focus:outline-none placeholder:opacity-45"
                    />
                    {renderCardMenu(item.id)}
                  </div>
                </div>
              );
            }

            if (item.type === 'text') {
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border p-3.5 relative ${cardSurface}`}
                >
                  <div className="flex items-start gap-2">
                    <textarea
                      value={item.text}
                      placeholder="输入文字..."
                      rows={Math.min(12, Math.max(2, item.text.split('\n').length))}
                      onChange={(e) =>
                        onUpdateItem({ ...item, text: e.target.value } as TextItem, false)
                      }
                      onBlur={() => onUpdateItem(item, true)}
                      className={`flex-1 min-w-0 bg-transparent resize-none leading-relaxed focus:outline-none ${
                        item.bold ? 'font-bold text-base' : 'text-[15px]'
                      }`}
                    />
                    {renderCardMenu(item.id)}
                  </div>
                </div>
              );
            }

            if (item.type === 'image') {
              const crop = item.crop;
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border overflow-hidden relative ${cardSurface}`}
                >
                  {renderCardMenu(item.id, true)}
                  <div
                    onClick={() => onPreviewImage(item)}
                    className="w-full overflow-hidden cursor-pointer bg-slate-100 dark:bg-neutral-900"
                    style={
                      crop
                        ? {
                            aspectRatio: `${(item.width / Math.max(1, item.height)).toFixed(3)}`,
                            position: 'relative',
                          }
                        : undefined
                    }
                  >
                    <img
                      src={item.url}
                      alt={item.caption || '图片'}
                      className={crop ? 'absolute max-w-none' : 'w-full h-auto block object-cover'}
                      style={
                        crop
                          ? {
                              width: `${(100 / crop.w).toFixed(4)}%`,
                              height: `${(100 / crop.h).toFixed(4)}%`,
                              left: `${((-crop.x / crop.w) * 100).toFixed(4)}%`,
                              top: `${((-crop.y / crop.h) * 100).toFixed(4)}%`,
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              );
            }

            if (item.type === 'link') {
              const host = item.siteName || getSiteHostname(item.url);
              const href = normalizeSiteUrl(item.url) || item.url;
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border p-3 flex items-start gap-2.5 ${cardSurface}`}
                >
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start gap-2.5 min-w-0 flex-1"
                  >
                    <SiteFavicon url={item.url} className="w-9 h-9 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-semibold leading-snug line-clamp-2 break-words">
                        {item.title || host}
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">{host}</div>
                      {item.description && (
                        <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                    </div>
                    <ExternalLink className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                  </a>
                  {renderCardMenu(item.id)}
                </div>
              );
            }

            if (item.type === 'video') {
              const thumb = item.youtubeId ? getYouTubeThumbnail(item.youtubeId) : null;
              const href = normalizeSiteUrl(item.url) || item.url;
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border overflow-hidden relative ${cardSurface}`}
                >
                  {renderCardMenu(item.id, true)}
                  <a href={href} target="_blank" rel="noopener noreferrer" className="block">
                    <div className="relative aspect-video bg-slate-900 flex items-center justify-center">
                      {thumb && (
                        <img src={thumb} alt={item.title || '视频'} className="w-full h-full object-cover" />
                      )}
                      <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                        <span className="w-11 h-11 rounded-full bg-white/90 text-slate-900 flex items-center justify-center shadow-md">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                      </div>
                    </div>
                    <div className="px-3 py-2.5 text-sm font-medium truncate">
                      {item.title || item.url}
                    </div>
                  </a>
                </div>
              );
            }

            if (item.type === 'list') {
              const theme = LIST_CARD_COLORS[item.color || 'blue'] || LIST_CARD_COLORS.blue;
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-2xl border overflow-hidden ${cardSurface}`}
                >
                  <div style={{ backgroundColor: theme.accent }} className="h-1 w-full" />
                  <div className="p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <input
                        value={item.title}
                        placeholder="清单标题"
                        onChange={(e) =>
                          onUpdateItem({ ...item, title: e.target.value } as ListItem, false)
                        }
                        onBlur={() => onUpdateItem(item, true)}
                        className="flex-1 min-w-0 bg-transparent text-[15px] font-semibold focus:outline-none"
                      />
                      {renderCardMenu(item.id)}
                    </div>
                    <div className="space-y-1.5">
                      {item.entries.map((entry, idx) => (
                        <div key={entry.id} className="flex items-center gap-2.5 min-h-[34px]">
                          {item.listType === 'checklist' ? (
                            <button
                              type="button"
                              onClick={() => {
                                const nextEntries = item.entries.map((e) =>
                                  e.id === entry.id ? { ...e, checked: !e.checked } : e
                                );
                                onUpdateItem({ ...item, entries: nextEntries } as ListItem, true);
                              }}
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                entry.checked
                                  ? 'bg-sky-500 border-sky-500 text-white'
                                  : 'border-slate-300 dark:border-neutral-600'
                              }`}
                            >
                              {entry.checked && <Check className="w-3.5 h-3.5" />}
                            </button>
                          ) : (
                            <span className="text-slate-400 shrink-0 text-sm font-medium w-5 text-center">
                              {item.listType === 'numbered' ? `${idx + 1}.` : '•'}
                            </span>
                          )}
                          <input
                            value={entry.text}
                            placeholder="待办事项"
                            onChange={(e) => {
                              const nextEntries = item.entries.map((ent) =>
                                ent.id === entry.id ? { ...ent, text: e.target.value } : ent
                              );
                              onUpdateItem({ ...item, entries: nextEntries } as ListItem, false);
                            }}
                            onBlur={() => onUpdateItem(item, true)}
                            className={`flex-1 min-w-0 bg-transparent text-sm py-1 focus:outline-none ${
                              entry.checked ? 'line-through opacity-50' : ''
                            }`}
                          />
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextEntries = [
                          ...item.entries,
                          { id: generateId('le'), text: '', checked: false },
                        ];
                        onUpdateItem({ ...item, entries: nextEntries } as ListItem, true);
                      }}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 py-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加一项</span>
                    </button>
                  </div>
                </div>
              );
            }

            if (item.type === 'table') {
              const tbl = item as TableItem;
              const hasHdr = tbl.hasHeaderRow !== false;
              return (
                <div
                  key={tbl.id}
                  className={`break-inside-avoid mb-3 rounded-xl border overflow-hidden ${cardSurface}`}
                >
                  <div className="px-3 py-1.5 flex items-center justify-between border-b border-slate-200/70 dark:border-neutral-700/70">
                    <span className="text-xs font-semibold truncate">
                      {tbl.title || '表格'}
                    </span>
                    {renderCardMenu(tbl.id)}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[13px]">
                      <tbody>
                        {tbl.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              hasHdr && rIdx === 0
                                ? isDark
                                  ? 'bg-white/[0.06] font-medium'
                                  : 'bg-[#f7f6f3] font-medium'
                                : ''
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="p-0 border-b border-r last:border-r-0 border-slate-200/70 dark:border-neutral-700/70"
                              >
                                <input
                                  value={cell}
                                  onChange={(e) => {
                                    const nextRows = tbl.rows.map((r, ri) =>
                                      ri === rIdx
                                        ? r.map((c, ci) => (ci === cIdx ? e.target.value : c))
                                        : r
                                    );
                                    onUpdateItem({ ...tbl, rows: nextRows }, false);
                                  }}
                                  onBlur={() => onUpdateItem(tbl, true)}
                                  className="w-full min-w-[76px] px-2.5 py-2 bg-transparent text-[13px] focus:outline-none focus:bg-sky-500/5"
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            }

            if (item.type === 'code') {
              const codeItem = item as CodeBlockItem;
              const isCopied = copiedId === codeItem.id;
              return (
                <div
                  key={codeItem.id}
                  className={`break-inside-avoid mb-3 rounded-xl border overflow-hidden ${
                    isDark
                      ? 'bg-[#1e1e24] border-[#32323c] text-slate-200'
                      : 'bg-[#f7f6f3] border-[#e6e5e1] text-[#37352f]'
                  }`}
                >
                  <div className="px-3 py-1.5 flex items-center justify-between border-b border-black/5 dark:border-white/5 text-xs">
                    <span className="font-medium opacity-75 truncate">
                      {codeItem.title || codeItem.language}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(codeItem.code || '').then(() => {
                            setCopiedId(codeItem.id);
                            onNotify?.('已复制代码', 'success');
                            window.setTimeout(() => setCopiedId(null), 1500);
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg opacity-80 hover:opacity-100"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isCopied ? '已复制' : '复制'}</span>
                      </button>
                      {renderCardMenu(codeItem.id)}
                    </div>
                  </div>
                  <textarea
                    value={codeItem.code}
                    placeholder="// 输入代码..."
                    rows={Math.min(14, Math.max(3, (codeItem.code || '').split('\n').length))}
                    spellCheck={false}
                    onChange={(e) =>
                      onUpdateItem({ ...codeItem, code: e.target.value }, false)
                    }
                    onBlur={() => onUpdateItem(codeItem, true)}
                    className="w-full p-3 text-xs font-mono leading-relaxed bg-transparent resize-none focus:outline-none"
                  />
                </div>
              );
            }

            if (item.type === 'flow') {
              return (
                <div
                  key={item.id}
                  className={`break-inside-avoid mb-3 rounded-xl border px-3 py-2.5 text-sm font-medium text-center ${cardSurface}`}
                >
                  {item.text || '流程节点'}
                </div>
              );
            }

            return null;
          })}
        </div>
      )}

      {/* Mobile Floating "+" Quick-Add FAB */}
      <div className="fixed right-4 bottom-5 pb-[env(safe-area-inset-bottom)] z-30 flex flex-col items-end gap-2.5">
        {addMenuOpen && (
          <div className="glass-light rounded-2xl p-2.5 shadow-xl border border-slate-200/70 dark:border-white/15 grid grid-cols-2 gap-2 w-60">
            {(
              [
                { id: 'sticky', label: '便签', icon: StickyNote },
                { id: 'text', label: '文字', icon: Type },
                { id: 'list', label: '清单', icon: ListTodo },
                { id: 'table', label: '表格', icon: Table2 },
                { id: 'code', label: '代码块', icon: Code2 },
                { id: 'image', label: '图片', icon: ImageIcon },
                { id: 'link', label: '链接', icon: Link2 },
              ] as const
            ).map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onQuickAdd(btn.id);
                  }}
                  className="flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium text-slate-700 dark:text-neutral-200 active:bg-slate-900/10 hover:bg-slate-900/5 dark:hover:bg-white/10 transition"
                >
                  <Icon className="w-4 h-4 text-violet-500" />
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>
        )}
        <button
          type="button"
          onClick={() => setAddMenuOpen((v) => !v)}
          aria-label="添加内容"
          className="w-14 h-14 rounded-full bg-violet-600 hover:bg-violet-500 text-white shadow-lg flex items-center justify-center transition active:scale-95"
        >
          {addMenuOpen ? <X className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
        </button>
      </div>
    </div>
  );
};
