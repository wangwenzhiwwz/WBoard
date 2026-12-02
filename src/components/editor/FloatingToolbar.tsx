import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeftRight,
  Bold,
  CheckSquare,
  ChevronDown,
  Code,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  Minus,
  Pin,
  Plus,
  Smile,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Underline,
  User,
  Video,
} from 'lucide-react';
import type {
  Board,
  BoardItem,
  Connector,
  ListCardColor,
  MindMapNodeItem,
  NodeColor,
  StickyColor,
  TextItem,
} from '../../types/board';
import { autoLayoutMindMap, estimateNodeHeight } from '../../utils/mindmapLayout';
import {
  LIST_CARD_COLORS,
  NODE_COLORS,
  NODE_PRIORITIES,
  NODE_SHAPES,
  STICKY_COLORS,
} from '../../utils/theme';

interface FloatingToolbarProps {
  board: Board;
  selectedItem: BoardItem | null;
  selectedConnector: Connector | null;
  containerWidth: number;
  onUpdateBoard: (updated: Board) => void;
  onCommitChange: (nextItems: BoardItem[], nextConnectors?: Connector[]) => void;
  onAddMindMapChild: (parent: MindMapNodeItem) => void;
  onOpenMediaModal: (payload: { mode: 'image' | 'video'; targetNodeId?: string }) => void;
  onOpenLightbox: (url: string) => void;
  onDuplicateItem: (item: BoardItem) => void;
  onDeleteItem: (id: string) => void;
  onDeleteConnector: (id: string) => void;
}

const CONNECTOR_COLORS = ['#8B5CF6', '#0EA5E9', '#10B981', '#F59E0B', '#E11D48', '#64748B'];

interface InlinePromptConfig {
  title: string;
  placeholder?: string;
  value: string;
  hint?: string;
  onConfirm: (value: string) => void;
}

/** Inline popover input that replaces blocking window.prompt dialogs. */
const InlinePrompt: React.FC<{ config: InlinePromptConfig; onClose: () => void }> = ({
  config,
  onClose,
}) => {
  const [draft, setDraft] = useState(config.value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const commit = () => {
    config.onConfirm(draft);
    onClose();
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="glass-dark absolute right-0 top-full mt-2 z-[60] w-64 rounded-xl p-3 text-slate-200"
    >
      <div className="mb-2 text-[11px] font-semibold text-slate-300">{config.title}</div>
      <input
        ref={inputRef}
        value={draft}
        placeholder={config.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 text-white placeholder:text-slate-400 border border-white/15 focus:border-sky-400 focus:outline-none text-xs"
      />
      {config.hint && <div className="mt-1.5 text-[10px] text-slate-400">{config.hint}</div>}
      <div className="mt-2.5 flex items-center justify-end gap-2">
        <button
          onClick={onClose}
          className="px-2.5 py-1 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
        >
          取消
        </button>
        <button
          onClick={commit}
          className="px-2.5 py-1 rounded-lg bg-sky-500 text-white hover:bg-sky-400 cursor-pointer"
        >
          确定
        </button>
      </div>
    </div>
  );
};

export const FloatingToolbar: React.FC<FloatingToolbarProps> = ({
  board,
  selectedItem,
  selectedConnector,
  containerWidth,
  onUpdateBoard,
  onCommitChange,
  onAddMindMapChild,
  onOpenMediaModal,
  onOpenLightbox,
  onDuplicateItem,
  onDeleteItem,
  onDeleteConnector,
}) => {
  const [textFormatOpen, setTextFormatOpen] = useState(false);
  const [nodeStyleOpen, setNodeStyleOpen] = useState(false);
  const [inlinePrompt, setInlinePrompt] = useState<InlinePromptConfig | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  // Close any open popover when the pointer goes down outside the toolbar.
  // Capture phase is used because the toolbar stops propagation of its own
  // pointerdown events; clicks elsewhere must still dismiss the panel.
  useEffect(() => {
    if (!inlinePrompt && !nodeStyleOpen && !textFormatOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (!toolbarRef.current?.contains(e.target as Node)) {
        setInlinePrompt(null);
        setNodeStyleOpen(false);
        setTextFormatOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, [inlinePrompt, nodeStyleOpen, textFormatOpen]);

  // Only one popover panel is visible at a time so panels never overlap.
  const openPrompt = (config: InlinePromptConfig) => {
    setNodeStyleOpen(false);
    setTextFormatOpen(false);
    setInlinePrompt(config);
  };
  const toggleNodeStyle = () => {
    setInlinePrompt(null);
    setTextFormatOpen(false);
    setNodeStyleOpen((v) => !v);
  };
  const toggleTextFormat = () => {
    setInlinePrompt(null);
    setNodeStyleOpen(false);
    setTextFormatOpen((v) => !v);
  };

  // Connector Toolbar
  if (selectedConnector && !selectedItem) {
    const fromItem = board.items.find((i) => i.id === selectedConnector.fromId);
    const toItem = board.items.find((i) => i.id === selectedConnector.toId);
    if (!fromItem || !toItem) return null;

    const fh = fromItem.type === 'mindmap' ? estimateNodeHeight(fromItem) : fromItem.height || 40;
    const th = toItem.type === 'mindmap' ? estimateNodeHeight(toItem) : toItem.height || 40;
    const midWorldX = (fromItem.x + fromItem.width / 2 + toItem.x + toItem.width / 2) / 2;
    const midWorldY = (fromItem.y + fh / 2 + toItem.y + th / 2) / 2;
    const cx = board.viewport.x + midWorldX * board.viewport.zoom;
    const cy = board.viewport.y + midWorldY * board.viewport.zoom;
    const pad = Math.min(200, Math.max(24, containerWidth * 0.16));
    const clampedLeft = Math.max(pad, Math.min(containerWidth - pad, cx));
    const top = Math.max(76, cy - 64);

    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{ left: clampedLeft, top, transform: 'translateX(-50%)' }}
        className="glass-dark absolute z-40 flex items-center gap-2 text-slate-200 rounded-xl px-2.5 py-1.5 text-xs max-w-[calc(100vw-24px)] overflow-x-auto"
      >
        <div className="flex items-center gap-1 pr-2 border-r border-white/15">
          {CONNECTOR_COLORS.map((col) => (
            <button
              key={col}
              onClick={() =>
                onCommitChange(
                  board.items,
                  board.connectors.map((c) =>
                    c.id === selectedConnector.id ? { ...c, color: col } : c
                  )
                )
              }
              title={`连线颜色 ${col}`}
              className={`w-3.5 h-3.5 rounded-full border border-white/25 cursor-pointer ${
                (selectedConnector.color || '#8B5CF6') === col
                  ? 'ring-2 ring-offset-1 ring-offset-[#1E2028] ring-white scale-110'
                  : ''
              }`}
              style={{ backgroundColor: col }}
            />
          ))}
        </div>

        <button
          onClick={() =>
            onCommitChange(
              board.items,
              board.connectors.map((c) =>
                c.id === selectedConnector.id
                  ? { ...c, style: c.style === 'solid' ? 'dashed' : 'solid' }
                  : c
              )
            )
          }
          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
        >
          {selectedConnector.style === 'solid' ? '实线' : '虚线'}
        </button>

        <div className="flex items-center gap-0.5 px-1 border-x border-white/15">
          {(
            [
              { key: 'curve', label: '曲线' },
              { key: 'orthogonal', label: '折线' },
              { key: 'straight', label: '直线' },
            ] as const
          ).map((r) => (
            <button
              key={r.key}
              onClick={() =>
                onCommitChange(
                  board.items,
                  board.connectors.map((c) =>
                    c.id === selectedConnector.id ? { ...c, routing: r.key } : c
                  )
                )
              }
              className={`px-1.5 py-1 rounded text-[11px] transition cursor-pointer ${
                (selectedConnector.routing || 'curve') === r.key
                  ? 'bg-sky-500 text-white'
                  : 'hover:bg-white/10 text-slate-300'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={selectedConnector.label || ''}
          onChange={(e) =>
            onUpdateBoard({
              ...board,
              connectors: board.connectors.map((c) =>
                c.id === selectedConnector.id ? { ...c, label: e.target.value } : c
              ),
            })
          }
          placeholder="连线标签..."
          className="w-24 px-2 py-1 rounded-lg bg-white/10 text-white placeholder:text-slate-400 border border-transparent focus:border-violet-400 focus:outline-none text-xs"
        />

        <button
          onClick={() => onDeleteConnector(selectedConnector.id)}
          title="删除连线 (Delete)"
          className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (!selectedItem) return null;

  const cx =
    board.viewport.x +
    (selectedItem.x + selectedItem.width / 2) * board.viewport.zoom;
  const topY = board.viewport.y + selectedItem.y * board.viewport.zoom;
  const itemH =
    (selectedItem.type === 'mindmap'
      ? estimateNodeHeight(selectedItem)
      : selectedItem.height || 52) * board.viewport.zoom;
  const placeBelow = topY < 118;
  const toolbarTop = Math.max(72, placeBelow ? topY + itemH + 16 : topY - 56);
  const pad = Math.min(250, Math.max(24, containerWidth * 0.18));
  const clampedLeft = Math.max(pad, Math.min(containerWidth - pad, cx));

  return (
    <div
      ref={toolbarRef}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: clampedLeft,
        top: toolbarTop,
        transform: 'translateX(-50%)',
      }}
      className="glass-dark absolute z-40 flex items-center gap-1.5 text-slate-200 rounded-xl px-2.5 py-1.5 text-xs max-w-[calc(100vw-24px)]"
    >
      {selectedItem.type === 'mindmap' && (
        <>
          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            {(Object.keys(NODE_COLORS) as NodeColor[]).map((c) => (
              <button
                key={c}
                onClick={() => {
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'mindmap'
                        ? { ...i, color: c }
                        : i
                    )
                  );
                }}
                title={NODE_COLORS[c].label}
                className={`w-3.5 h-3.5 rounded-full transition cursor-pointer ${
                  selectedItem.color === c
                    ? 'ring-2 ring-offset-1 ring-offset-[#1E2028] ring-white scale-110'
                    : ''
                }`}
                style={{ backgroundColor: NODE_COLORS[c].stroke }}
              />
            ))}
          </div>
          <button
            onClick={() => onAddMindMapChild(selectedItem)}
            title="添加子节点 (Tab)"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-violet-300 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            子节点
          </button>
          {selectedItem.parentId !== null && (
            <button
              onClick={() => {
                const nextDir: 'left' | 'right' =
                  selectedItem.direction === 'left' ? 'right' : 'left';
                const subtreeIds = new Set<string>([selectedItem.id]);
                let added = true;
                while (added) {
                  added = false;
                  for (const c of board.items) {
                    if (
                      c.type === 'mindmap' &&
                      c.parentId &&
                      subtreeIds.has(c.parentId) &&
                      !subtreeIds.has(c.id)
                    ) {
                      subtreeIds.add(c.id);
                      added = true;
                    }
                  }
                }
                const updated = board.items.map((i) =>
                  i.type === 'mindmap' && subtreeIds.has(i.id)
                    ? { ...i, direction: nextDir }
                    : i
                );
                onCommitChange(autoLayoutMindMap(updated));
              }}
              title="切换节点到主节点左侧或右侧"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              {selectedItem.direction === 'left' ? '移至右侧' : '移至左侧'}
            </button>
          )}
          <button
            onClick={() => onOpenMediaModal({ mode: 'image', targetNodeId: selectedItem.id })}
            title="为节点添加图片"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            插图
          </button>
          <button
            onClick={() => onOpenMediaModal({ mode: 'video', targetNodeId: selectedItem.id })}
            title="为节点添加视频 / YouTube"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-rose-300 font-medium flex items-center gap-1 cursor-pointer pr-1.5 border-r border-white/15 whitespace-nowrap"
          >
            <Video className="w-3.5 h-3.5" />
            视频
          </button>
          <div className="relative">
            <button
              onClick={toggleNodeStyle}
              title="节点样式"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              样式
              <ChevronDown className="w-3 h-3" />
            </button>
            {nodeStyleOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="glass-dark absolute left-0 top-full mt-2 w-56 text-slate-200 rounded-xl py-2 z-50 text-xs"
              >
                {/* Shape */}
                <div className="px-3 pt-1 pb-1.5 text-[10px] text-slate-400">节点形状</div>
                <div className="flex items-center gap-1 px-3 pb-2">
                  {(Object.keys(NODE_SHAPES) as Array<'rounded' | 'capsule' | 'square'>).map(
                    (s) => (
                      <button
                        key={s}
                        onClick={() =>
                          onCommitChange(
                            board.items.map((i) =>
                              i.id === selectedItem.id && i.type === 'mindmap'
                                ? { ...i, shape: s }
                                : i
                            )
                          )
                        }
                        className={`px-2 py-1 rounded-md cursor-pointer ${
                          (selectedItem.shape || 'rounded') === s
                            ? 'bg-sky-500/30 text-white'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {NODE_SHAPES[s].label}
                      </button>
                    )
                  )}
                </div>

                {/* Font size */}
                <div className="px-3 pt-1 pb-1.5 text-[10px] text-slate-400">字号</div>
                <div className="flex items-center gap-1 px-3 pb-2">
                  <button
                    onClick={() =>
                      onCommitChange(
                        board.items.map((i) =>
                          i.id === selectedItem.id && i.type === 'mindmap'
                            ? { ...i, fontSize: Math.max(9, (i.fontSize || 14) - 1) }
                            : i
                        )
                      )
                    }
                    className="p-1 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1 text-[11px] font-bold text-white min-w-[22px] text-center">
                    {selectedItem.fontSize || 14}
                  </span>
                  <button
                    onClick={() =>
                      onCommitChange(
                        board.items.map((i) =>
                          i.id === selectedItem.id && i.type === 'mindmap'
                            ? { ...i, fontSize: Math.min(48, (i.fontSize || 14) + 1) }
                            : i
                        )
                      )
                    }
                    className="p-1 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onCommitChange(
                        board.items.map((i) =>
                          i.id === selectedItem.id && i.type === 'mindmap'
                            ? { ...i, bold: !i.bold }
                            : i
                        )
                      )
                    }
                    title="加粗"
                    className={`ml-1 p-1 rounded cursor-pointer ${
                      selectedItem.bold
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Priority */}
                <div className="px-3 pt-1 pb-1.5 text-[10px] text-slate-400">优先级</div>
                <div className="flex items-center gap-1 px-3 pb-2">
                  <button
                    onClick={() =>
                      onCommitChange(
                        board.items.map((i) =>
                          i.id === selectedItem.id && i.type === 'mindmap'
                            ? { ...i, priority: undefined }
                            : i
                        )
                      )
                    }
                    className="px-1.5 py-0.5 rounded cursor-pointer text-slate-300 hover:bg-white/10"
                  >
                    无
                  </button>
                  {(['high', 'medium', 'low'] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() =>
                        onCommitChange(
                          board.items.map((i) =>
                            i.id === selectedItem.id && i.type === 'mindmap'
                              ? { ...i, priority: p }
                              : i
                          )
                        )
                      }
                      className={`px-1.5 py-0.5 rounded cursor-pointer ${
                        selectedItem.priority === p ? 'ring-1 ring-white/40' : ''
                      }`}
                      title={NODE_PRIORITIES[p].label}
                      style={{
                        color: NODE_PRIORITIES[p].color,
                        backgroundColor: `${NODE_PRIORITIES[p].color}22`,
                      }}
                    >
                      {p === 'high' ? '▲' : p === 'medium' ? '■' : '▼'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="relative">
            <button
              onClick={() =>
                openPrompt({
                  title: '节点图标 (Emoji)',
                  placeholder: '例如 🚀 💡 ✅',
                  hint: '留空并确定可移除图标',
                  value: selectedItem.emoji || '',
                  onConfirm: (emoji) =>
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'mindmap'
                          ? { ...i, emoji: emoji.trim() || undefined }
                          : i
                      )
                    ),
                })
              }
              title="添加 Emoji 图标"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Smile className="w-3.5 h-3.5" />
              图标
            </button>
            {inlinePrompt && inlinePrompt.title === '节点图标 (Emoji)' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
          </div>
          <div className="relative">
            <button
              onClick={() =>
                openPrompt({
                  title: '节点备注',
                  placeholder: '补充说明文字…',
                  hint: '留空并确定可移除备注',
                  value: selectedItem.note || '',
                  onConfirm: (note) =>
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'mindmap'
                          ? { ...i, note: note.trim() || undefined }
                          : i
                      )
                    ),
                })
              }
              title="添加备注"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              备注
            </button>
            {inlinePrompt && inlinePrompt.title === '节点备注' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
          </div>
          <div className="relative">
            <button
              onClick={() =>
                openPrompt({
                  title: '节点标签',
                  placeholder: '标签1, 标签2, 标签3',
                  hint: '用逗号分隔，最多 12 个；留空并确定可清除',
                  value: (selectedItem.tags || []).join(', '),
                  onConfirm: (tags) => {
                    const list = tags
                      .split(/[,，]/)
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .slice(0, 12);
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'mindmap'
                          ? { ...i, tags: list.length > 0 ? list : undefined }
                          : i
                      )
                    );
                  },
                })
              }
              title="添加标签"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Tag className="w-3.5 h-3.5" />
              标签
            </button>
            {inlinePrompt && inlinePrompt.title === '节点标签' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
          </div>
          <div className="relative">
            <button
              onClick={() =>
                openPrompt({
                  title: '节点网页链接',
                  placeholder: 'example.com 或 https://…',
                  hint: '留空并确定可移除链接',
                  value: selectedItem.link || '',
                  onConfirm: (link) => {
                    const trimmed = link.trim();
                    const normalized =
                      trimmed && !/^https?:\/\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'mindmap'
                          ? { ...i, link: normalized || undefined }
                          : i
                      )
                    );
                  },
                })
              }
              title="添加链接"
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-sky-300 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              链接
            </button>
            {inlinePrompt && inlinePrompt.title === '节点网页链接' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
          </div>
        </>
      )}

      {selectedItem.type === 'sticky' && (
        <>
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            <button
              onClick={() => {
                const order: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
                const cur =
                  selectedItem.fontSize === 'auto' || !selectedItem.fontSize
                    ? 'md'
                    : selectedItem.fontSize;
                const prevSz = order[Math.max(0, order.indexOf(cur) - 1)];
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, fontSize: prevSz }
                      : i
                  )
                );
              }}
              title="减小字号"
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, fontSize: 'auto' }
                      : i
                  )
                )
              }
              title="自适应字号"
              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                !selectedItem.fontSize || selectedItem.fontSize === 'auto'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {!selectedItem.fontSize || selectedItem.fontSize === 'auto'
                ? 'Auto'
                : selectedItem.fontSize.toUpperCase()}
            </button>
            <button
              onClick={() => {
                const order: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
                const cur =
                  selectedItem.fontSize === 'auto' || !selectedItem.fontSize
                    ? 'md'
                    : selectedItem.fontSize;
                const nextSz = order[Math.min(order.length - 1, order.indexOf(cur) + 1)];
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, fontSize: nextSz }
                      : i
                  )
                );
              }}
              title="增大字号"
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, bold: !i.bold }
                      : i
                  )
                )
              }
              title="加粗"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.bold ? 'bg-sky-500 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, italic: !i.italic }
                      : i
                  )
                )
              }
              title="斜体"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.italic
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, underline: !i.underline }
                      : i
                  )
                )
              }
              title="下划线"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.underline
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, align: i.align === 'center' ? 'left' : 'center' }
                      : i
                  )
                )
              }
              title="切换居中对齐"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.align === 'center'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                const lines = (selectedItem.text || '').split('\n');
                const allBulleted = lines.every((l) => !l.trim() || l.startsWith('• '));
                const nextText = lines
                  .map((l) => {
                    if (!l.trim()) return l;
                    return allBulleted
                      ? l.replace(/^•\s+/, '')
                      : `• ${l.replace(/^(\d+\.\s+|•\s+)/, '')}`;
                  })
                  .join('\n');
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, text: nextText }
                      : i
                  )
                );
              }}
              title="无序列表"
              className="p-1 rounded text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                const lines = (selectedItem.text || '').split('\n');
                const allNumbered = lines.every((l) => !l.trim() || /^\d+\.\s+/.test(l));
                let num = 1;
                const nextText = lines
                  .map((l) => {
                    if (!l.trim()) return l;
                    return allNumbered
                      ? l.replace(/^\d+\.\s+/, '')
                      : `${num++}. ${l.replace(/^(\d+\.\s+|•\s+)/, '')}`;
                  })
                  .join('\n');
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, text: nextText }
                      : i
                  )
                );
              }}
              title="有序列表"
              className="p-1 rounded text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                const lines = (selectedItem.text || '').split('\n');
                const allCheck = lines.every((l) => !l.trim() || /^\[[ xX]\]\s+/.test(l));
                const nextText = lines
                  .map((l) => {
                    if (!l.trim()) return l;
                    return allCheck
                      ? l.replace(/^\[[ xX]\]\s+/, '')
                      : `[ ] ${l.replace(/^(\d+\.\s+|•\s+|\[[ xX]\]\s+)/, '')}`;
                  })
                  .join('\n');
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, text: nextText }
                      : i
                  )
                );
              }}
              title="待办清单"
              className="p-1 rounded text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            {(Object.keys(STICKY_COLORS) as StickyColor[]).map((c) => (
              <button
                key={c}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'sticky' ? { ...i, color: c } : i
                    )
                  )
                }
                title={STICKY_COLORS[c].label}
                className={`w-3.5 h-3.5 rounded-full border border-white/20 transition cursor-pointer ${
                  selectedItem.color === c
                    ? 'ring-2 ring-offset-1 ring-offset-[#1E2028] ring-white scale-110'
                    : ''
                }`}
                style={{ backgroundColor: STICKY_COLORS[c].swatch }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? {
                          ...i,
                          showAuthor: !(i.showAuthor ?? Boolean(i.author)),
                          author: i.author || 'WBoard 用户',
                        }
                      : i
                  )
                )
              }
              title="显示/隐藏署名"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.showAuthor ?? Boolean(selectedItem.author)
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <User className="w-3.5 h-3.5" />
            </button>
            {(selectedItem.showAuthor ?? Boolean(selectedItem.author)) && (
              <input
                type="text"
                value={selectedItem.author || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateBoard({
                    ...board,
                    items: board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'sticky'
                        ? { ...i, author: val, showAuthor: true }
                        : i
                    ),
                  });
                }}
                placeholder="署名..."
                className="w-20 px-1.5 py-0.5 text-xs rounded-md bg-white/10 text-white placeholder:text-slate-400 border border-transparent focus:border-sky-400 focus:outline-none"
              />
            )}
          </div>

          <div className="relative flex items-center gap-1 pr-1.5 border-r border-white/15">
            <button
              onClick={() =>
                openPrompt({
                  title: '便签标题',
                  placeholder: '输入标题…',
                  hint: '加粗显示在正文上方；留空并确定可移除',
                  value: selectedItem.title || '',
                  onConfirm: (title) =>
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'sticky'
                          ? { ...i, title: title.trim() || undefined }
                          : i
                      )
                    ),
                })
              }
              title="标题"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.title ? 'bg-sky-500 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
            </button>
            {inlinePrompt && inlinePrompt.title === '便签标题' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
            <button
              onClick={() =>
                openPrompt({
                  title: '便签标签',
                  placeholder: '标签1, 标签2',
                  hint: '用逗号分隔，最多 12 个；留空并确定可清除',
                  value: (selectedItem.tags || []).join(', '),
                  onConfirm: (tags) => {
                    const list = tags
                      .split(/[,，]/)
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .slice(0, 12);
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'sticky'
                          ? { ...i, tags: list.length > 0 ? list : undefined }
                          : i
                      )
                    );
                  },
                })
              }
              title="标签"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.tags && selectedItem.tags.length > 0
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
            </button>
            {inlinePrompt && inlinePrompt.title === '便签标签' && (
              <InlinePrompt config={inlinePrompt} onClose={() => setInlinePrompt(null)} />
            )}
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, starred: !i.starred }
                      : i
                  )
                )
              }
              title="收藏"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.starred
                  ? 'bg-amber-500/30 text-amber-300'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Star className="w-3.5 h-3.5" fill={selectedItem.starred ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'sticky'
                      ? { ...i, pinned: !i.pinned }
                      : i
                  )
                )
              }
              title="置顶"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.pinned
                  ? 'bg-amber-500/30 text-amber-300'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}

      {selectedItem.type === 'text' && (
        <>
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            <button
              onClick={() => {
                const order: TextItem['fontSize'][] = ['sm', 'md', 'lg', 'xl'];
                const prevSz = order[Math.max(0, order.indexOf(selectedItem.fontSize) - 1)];
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'text'
                      ? { ...i, fontSize: prevSz }
                      : i
                  )
                );
              }}
              title="减小字号"
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-bold uppercase text-white min-w-[26px] text-center">
              {selectedItem.fontSize}
            </span>
            <button
              onClick={() => {
                const order: TextItem['fontSize'][] = ['sm', 'md', 'lg', 'xl'];
                const nextSz =
                  order[Math.min(order.length - 1, order.indexOf(selectedItem.fontSize) + 1)];
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'text'
                      ? { ...i, fontSize: nextSz }
                      : i
                  )
                );
              }}
              title="增大字号"
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'text' ? { ...i, bold: !i.bold } : i
                  )
                )
              }
              title="加粗"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.bold ? 'bg-sky-500 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'text'
                      ? { ...i, italic: !i.italic }
                      : i
                  )
                )
              }
              title="斜体"
              className={`p-1 rounded cursor-pointer ${
                selectedItem.italic
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="relative pr-1.5 border-r border-white/15">
            <button
              onClick={toggleTextFormat}
              title="段落与列表格式"
              className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              格式
              <ChevronDown className="w-3 h-3" />
            </button>
            {textFormatOpen && (
              <div className="glass-dark absolute left-0 top-full mt-2 w-48 text-slate-200 rounded-xl py-1.5 z-50 text-xs">
                {[
                  {
                    label: '正文 (Paragraph)',
                    action: () => ({ fontSize: 'md' as const, bold: false, isCode: false }),
                  },
                  {
                    label: 'H1 大标题',
                    action: () => ({ fontSize: 'xl' as const, bold: true, isCode: false }),
                  },
                  {
                    label: 'H2 中标题',
                    action: () => ({ fontSize: 'lg' as const, bold: true, isCode: false }),
                  },
                  {
                    label: 'H3 小标题',
                    action: () => ({ fontSize: 'md' as const, bold: true, isCode: false }),
                  },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    onClick={() => {
                      onCommitChange(
                        board.items.map((i) =>
                          i.id === selectedItem.id && i.type === 'text'
                            ? { ...i, ...opt.action() }
                            : i
                        )
                      );
                      setTextFormatOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center justify-between cursor-pointer"
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
                <div className="my-1 border-t border-white/10" />
                <button
                  onClick={() => {
                    const lines = (selectedItem.text || '').split('\n');
                    const nextText = lines
                      .map((l) =>
                        !l.trim()
                          ? l
                          : `• ${l.replace(/^(\d+\.\s+|•\s+|\[[ xX]\]\s+)/, '')}`
                      )
                      .join('\n');
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'text'
                          ? { ...i, text: nextText, isCode: false }
                          : i
                      )
                    );
                    setTextFormatOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" />
                  无序列表
                </button>
                <button
                  onClick={() => {
                    let num = 1;
                    const lines = (selectedItem.text || '').split('\n');
                    const nextText = lines
                      .map((l) =>
                        !l.trim()
                          ? l
                          : `${num++}. ${l.replace(/^(\d+\.\s+|•\s+|\[[ xX]\]\s+)/, '')}`
                      )
                      .join('\n');
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'text'
                          ? { ...i, text: nextText, isCode: false }
                          : i
                      )
                    );
                    setTextFormatOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  有序列表
                </button>
                <button
                  onClick={() => {
                    const lines = (selectedItem.text || '').split('\n');
                    const nextText = lines
                      .map((l) =>
                        !l.trim()
                          ? l
                          : `[ ] ${l.replace(/^(\d+\.\s+|•\s+|\[[ xX]\]\s+)/, '')}`
                      )
                      .join('\n');
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'text'
                          ? { ...i, text: nextText, isCode: false }
                          : i
                      )
                    );
                    setTextFormatOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-sky-600 flex items-center gap-2 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  待办清单 (Checklist)
                </button>
                <button
                  onClick={() => {
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'text'
                          ? { ...i, isCode: !i.isCode }
                          : i
                      )
                    );
                    setTextFormatOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                >
                  <Code className="w-3.5 h-3.5" />
                  代码块 (Code)
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            {(
              [
                { id: 'left', icon: AlignLeft, title: '左对齐' },
                { id: 'center', icon: AlignCenter, title: '居中' },
                { id: 'right', icon: AlignRight, title: '右对齐' },
              ] as const
            ).map((al) => {
              const Icon = al.icon;
              return (
                <button
                  key={al.id}
                  onClick={() =>
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'text'
                          ? { ...i, align: al.id }
                          : i
                      )
                    )
                  }
                  title={al.title}
                  className={`p-1 rounded cursor-pointer ${
                    (selectedItem.align || 'left') === al.id
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            {['#1E293B', '#7C3AED', '#0284C7', '#059669', '#E11D48', '#D97706'].map((col) => (
              <button
                key={col}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'text' ? { ...i, color: col } : i
                    )
                  )
                }
                className={`w-3.5 h-3.5 rounded-full border border-white/30 cursor-pointer ${
                  selectedItem.color === col
                    ? 'ring-2 ring-offset-1 ring-offset-[#1E2028] ring-white'
                    : ''
                }`}
                style={{ backgroundColor: col }}
              />
            ))}
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) =>
                    i.id === selectedItem.id && i.type === 'text'
                      ? { ...i, hasBg: !i.hasBg }
                      : i
                  )
                )
              }
              title={selectedItem.hasBg ? '切换透明背景' : '添加白色卡片背景'}
              className={`ml-1 px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                selectedItem.hasBg
                  ? 'bg-white text-slate-900'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              {selectedItem.hasBg ? '白底' : '透明'}
            </button>
          </div>
        </>
      )}

      {selectedItem.type === 'image' && (
        <>
          <input
            type="text"
            value={selectedItem.caption || ''}
            onChange={(e) =>
              onUpdateBoard({
                ...board,
                items: board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'image'
                    ? { ...i, caption: e.target.value }
                    : i
                ),
              })
            }
            placeholder="图片说明..."
            className="w-32 px-2 py-1 rounded-lg bg-white/10 text-white placeholder:text-slate-400 border border-transparent focus:border-violet-400 focus:outline-none text-xs"
          />
          <button
            onClick={() => onOpenLightbox(selectedItem.url)}
            title="查看大图"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            预览
          </button>
        </>
      )}

      {selectedItem.type === 'video' && (
        <>
          <input
            type="text"
            value={selectedItem.title || ''}
            onChange={(e) =>
              onUpdateBoard({
                ...board,
                items: board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'video'
                    ? { ...i, title: e.target.value }
                    : i
                ),
              })
            }
            placeholder="视频标题..."
            className="w-32 px-2 py-1 rounded-lg bg-white/10 text-white placeholder:text-slate-400 border border-transparent focus:border-violet-400 focus:outline-none text-xs"
          />
          <a
            href={selectedItem.url}
            target="_blank"
            rel="noreferrer"
            title="新标签页打开链接"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开
          </a>
        </>
      )}

      {selectedItem.type === 'link' && (
        <>
          <input
            type="text"
            value={selectedItem.title || ''}
            onChange={(e) =>
              onUpdateBoard({
                ...board,
                items: board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'link'
                    ? { ...i, title: e.target.value }
                    : i
                ),
              })
            }
            onBlur={() => onCommitChange(board.items)}
            placeholder="链接标题..."
            className="w-32 px-2 py-1 rounded-lg bg-white/10 text-white placeholder:text-slate-400 border border-transparent focus:border-sky-400 focus:outline-none text-xs"
          />
          <button
            onClick={() =>
              openPrompt({
                title: '修改书签网址',
                placeholder: 'https://example.com',
                value: selectedItem.url,
                onConfirm: (nextUrl: string) => {
                  const trimmed = nextUrl.trim();
                  if (!trimmed) return;
                  const normalized = /^https?:\/\//i.test(trimmed)
                    ? trimmed
                    : `https://${trimmed}`;
                  let host = selectedItem.siteName;
                  try {
                    host = new URL(normalized).hostname.replace(/^www\./i, '');
                  } catch {
                    return;
                  }
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'link'
                        ? { ...i, url: normalized, siteName: host }
                        : i
                    )
                  );
                },
              })
            }
            title="修改书签网址"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 text-xs whitespace-nowrap cursor-pointer"
          >
            改网址
          </button>
          <a
            href={selectedItem.url}
            target="_blank"
            rel="noreferrer noopener"
            title={selectedItem.url}
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开
          </a>
        </>
      )}

      {selectedItem.type === 'list' && (
        <>
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            {(
              [
                { key: 'checklist', icon: CheckSquare, label: '待办清单' },
                { key: 'bullet', icon: List, label: '项目符号' },
                { key: 'numbered', icon: ListOrdered, label: '编号列表' },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = selectedItem.listType === opt.key;
              return (
                <button
                  key={opt.key}
                  onClick={() =>
                    onCommitChange(
                      board.items.map((i) =>
                        i.id === selectedItem.id && i.type === 'list'
                          ? { ...i, listType: opt.key }
                          : i
                      )
                    )
                  }
                  title={opt.label}
                  className={`p-1 rounded transition cursor-pointer ${
                    active ? 'bg-sky-500 text-white' : 'hover:bg-white/10 text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 px-1.5 border-r border-white/15">
            {(Object.keys(LIST_CARD_COLORS) as ListCardColor[]).map((c) => (
              <button
                key={c}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'list' ? { ...i, color: c } : i
                    )
                  )
                }
                title={LIST_CARD_COLORS[c].label}
                style={{ backgroundColor: LIST_CARD_COLORS[c].accent }}
                className={`w-4 h-4 rounded-full transition cursor-pointer ${
                  (selectedItem.color || 'purple') === c
                    ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110'
                    : 'hover:scale-110 opacity-85'
                }`}
              />
            ))}
          </div>

          {selectedItem.listType === 'checklist' &&
            selectedItem.entries.some((e) => e.checked) && (
              <button
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'list'
                        ? { ...i, entries: i.entries.filter((e) => !e.checked) }
                        : i
                    )
                  )
                }
                title="清除已完成项"
                className="px-2 py-1 rounded-lg hover:bg-white/10 text-emerald-300 text-xs whitespace-nowrap cursor-pointer"
              >
                清除已完成
              </button>
            )}
        </>
      )}

      {selectedItem.type === 'table' && (
        <>
          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            {(Object.keys(LIST_CARD_COLORS) as ListCardColor[]).map((c) => (
              <button
                key={c}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'table' ? { ...i, color: c } : i
                    )
                  )
                }
                title={LIST_CARD_COLORS[c].label}
                style={{ backgroundColor: LIST_CARD_COLORS[c].accent }}
                className={`w-4 h-4 rounded-full transition cursor-pointer ${
                  (selectedItem.color || 'purple') === c
                    ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110'
                    : 'hover:scale-110 opacity-85'
                }`}
              />
            ))}
          </div>

          <button
            onClick={() =>
              onCommitChange(
                board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'table'
                    ? { ...i, hasHeaderRow: i.hasHeaderRow === false }
                    : i
                )
              )
            }
            title="切换表头行"
            className={`px-2 py-1 rounded text-xs whitespace-nowrap transition cursor-pointer ${
              selectedItem.hasHeaderRow !== false
                ? 'bg-sky-500 text-white'
                : 'hover:bg-white/10 text-slate-200'
            }`}
          >
            表头
          </button>

          <button
            onClick={() =>
              onCommitChange(
                board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'table'
                    ? { ...i, striped: !i.striped }
                    : i
                )
              )
            }
            title="切换斑马纹"
            className={`px-2 py-1 rounded text-xs whitespace-nowrap transition cursor-pointer ${
              selectedItem.striped
                ? 'bg-sky-500 text-white'
                : 'hover:bg-white/10 text-slate-200'
            }`}
          >
            斑马纹
          </button>

          <div className="flex items-center gap-1 pl-1 border-l border-white/15">
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) => {
                    if (i.id !== selectedItem.id || i.type !== 'table') return i;
                    const cols = Math.max(1, i.rows[0]?.length || 1);
                    return { ...i, rows: [...i.rows, Array.from({ length: cols }, () => '')] };
                  })
                )
              }
              title="添加一行"
              className="px-2 py-1 rounded hover:bg-white/10 text-slate-200 text-xs whitespace-nowrap cursor-pointer"
            >
              + 行
            </button>
            <button
              onClick={() =>
                onCommitChange(
                  board.items.map((i) => {
                    if (i.id !== selectedItem.id || i.type !== 'table') return i;
                    const cols = Math.max(1, i.rows[0]?.length || 1);
                    const hasHdr = i.hasHeaderRow !== false;
                    return {
                      ...i,
                      width: Math.min(960, i.width + 110),
                      rows: i.rows.map((r, rIdx) => [
                        ...r,
                        hasHdr && rIdx === 0 ? `列 ${cols + 1}` : '',
                      ]),
                    };
                  })
                )
              }
              title="添加一列"
              className="px-2 py-1 rounded hover:bg-white/10 text-slate-200 text-xs whitespace-nowrap cursor-pointer"
            >
              + 列
            </button>
          </div>
        </>
      )}

      {selectedItem.type === 'flow' && (
        <>
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            {(
              [
                { key: 'rounded', label: '圆角' },
                { key: 'rect', label: '矩形' },
                { key: 'pill', label: '起止' },
                { key: 'diamond', label: '判断' },
                { key: 'parallelogram', label: '输入' },
                { key: 'database', label: '数据' },
                { key: 'circle', label: '圆形' },
              ] as const
            ).map((s) => (
              <button
                key={s.key}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) => {
                      if (i.id !== selectedItem.id || i.type !== 'flow') return i;
                      const nextSize =
                        s.key === 'circle'
                          ? { width: 88, height: 88 }
                          : s.key === 'diamond'
                          ? { width: Math.max(130, i.width), height: Math.max(82, i.height) }
                          : {};
                      return { ...i, shape: s.key, ...nextSize };
                    })
                  )
                }
                className={`px-1.5 py-1 rounded text-[11px] whitespace-nowrap transition cursor-pointer ${
                  selectedItem.shape === s.key
                    ? 'bg-sky-500 text-white'
                    : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 px-1.5 border-r border-white/15">
            {(Object.keys(NODE_COLORS) as NodeColor[]).map((c) => (
              <button
                key={c}
                onClick={() =>
                  onCommitChange(
                    board.items.map((i) =>
                      i.id === selectedItem.id && i.type === 'flow' ? { ...i, color: c } : i
                    )
                  )
                }
                title={NODE_COLORS[c].label}
                style={{ backgroundColor: NODE_COLORS[c].bg }}
                className={`w-4 h-4 rounded-full transition cursor-pointer ${
                  selectedItem.color === c
                    ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110'
                    : 'hover:scale-110 opacity-85'
                }`}
              />
            ))}
          </div>

          <button
            onClick={() =>
              onCommitChange(
                board.items.map((i) =>
                  i.id === selectedItem.id && i.type === 'flow'
                    ? { ...i, filled: !i.filled }
                    : i
                )
              )
            }
            title="切换实心/浅色填充"
            className={`px-2 py-1 rounded text-xs whitespace-nowrap transition cursor-pointer ${
              selectedItem.filled
                ? 'bg-sky-500 text-white'
                : 'hover:bg-white/10 text-slate-200'
            }`}
          >
            {selectedItem.filled ? '实心' : '浅色'}
          </button>
        </>
      )}

      <button
        onClick={() => onDuplicateItem(selectedItem)}
        title="复制 (Ctrl+D)"
        className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onDeleteItem(selectedItem.id)}
        title="删除 (Delete)"
        className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
