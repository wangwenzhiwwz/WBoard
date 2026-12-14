import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  MousePointer2,
  Hand,
  GitBranch,
  StickyNote,
  Type,
  Image as ImageIcon,
  Video,
  Globe,
  Share2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
  Trash2,
  Plus,
  Download,
  HelpCircle,
  X,
  ChevronLeft,
  ChevronRight,
  Star,
  AlignLeft,
  AlignCenterHorizontal,
  AlignVerticalJustifyStart,
  AlignCenterVertical,
  LayoutGrid,
  ThumbsUp,
  FileImage,
  FileCode2,
  FileText,
  FileJson,
  ExternalLink,
  ListTodo,
  Table2,
  Workflow,
  Code2,
  Copy,
  Map as MapIcon,
  GripHorizontal,
  Link2,
  Check,
  Palette,
  MoreHorizontal,
} from 'lucide-react';
import { copyTextToClipboard, createShareLink } from '../utils/share';
import type {
  Board,
  BoardItem,
  CodeBlockItem,
  Connector,
  FlowItem,
  ListCardColor,
  ListItem,
  MindMapNodeItem,
  NodeColor,
  StickyColor,
  StickyNoteItem,
  TableItem,
  TextItem,
  ToolType,
} from '../types/board';
import {
  autoLayoutMindMap,
  estimateNodeHeight,
  estimateNodeWidth,
  getHiddenMindMapNodeIds,
} from '../utils/mindmapLayout';
import {
  buildMindMapHtmlOutline,
  buildMindMapNodesFromOutline,
  buildMindMapPlainOutline,
  parseOutlineItems,
  parseTableFromClipboard,
} from '../utils/whimsicalClipboard';
import {
  BRANCH_PALETTE,
  BRANCH_STYLES,
  NODE_COLORS,
  NODE_PRIORITIES,
  NODE_SHAPES,
  STICKY_COLORS,
  MINDMAP_THEMES,
  MINDMAP_THEME_KEYS,
  resolveNodeTheme,
  resolveNodeThemeDark,
  ensureLightText,
} from '../utils/theme';
import { useIsDark } from '../utils/themeMode';
import {
  compressImageFile,
  extractYouTubeId,
  generateId,
  getSiteHostname,
  isDirectVideoUrl,
  isImageUrl,
  normalizeSiteUrl,
} from '../utils/media';
import { SiteFavicon } from './SiteFavicon';
import {
  buildConnectorPath,
  exportBoardAsJson,
  exportBoardAsMarkdown,
  exportBoardAsPng,
  exportBoardAsSvg,
  getConnectorEndpoints,
} from '../utils/exportBoard';
import { MediaModal } from './MediaModal';
import type { MediaKind, MediaPayload } from './MediaModal';
import { YouTubeCard } from './YouTubeCard';
import { BrandLogo } from './BrandLogo';
import { AutoSizeTextarea } from './editor/AutoSizeTextarea';
import { NotionLiveEditor } from './editor/NotionLiveEditor';
import { TableCard, computeAdaptiveTableWidth } from './editor/TableCard';
import { CodeBlockCard } from './editor/CodeBlockCard';
import { MobileBoardWaterfall } from './editor/MobileBoardWaterfall';
import { FlowNode } from './editor/FlowNode';
import type { FlowDirection } from './editor/FlowNode';
import { ImageCropOverlay } from './editor/ImageCropOverlay';
import { StickyRichText } from './editor/StickyRichText';
import { FloatingToolbar } from './editor/FloatingToolbar';
import { ListCard } from './editor/ListCard';
import { Minimap } from './editor/Minimap';
import { HelpModal } from './editor/HelpModal';
import { ThemeToggle } from './ThemeToggle';

interface BoardEditorProps {
  board: Board;
  isTemplateMode?: boolean;
  readOnly?: boolean;
  onSaveSharedCopy?: () => void;
  onUpdateBoard: (updated: Board) => void;
  onBack: () => void;
  onNotify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  themeMode: import('../utils/themeMode').ThemeMode;
  onThemeModeChange: (mode: import('../utils/themeMode').ThemeMode) => void;
}

interface HistorySnapshot {
  items: BoardItem[];
  connectors: Connector[];
}

const FONT_SIZE_CLASS: Record<TextItem['fontSize'], string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-xl',
  xl: 'text-2xl',
};

/**
 * Builds the SVG path for a mind map branch edge given a style. Returns the `d`
 * string and any dash pattern. `elbow` uses right-angle corners, `straight` a
 * single line, `dashed` a curve with dashes, and `curve` a smooth bezier.
 */
function buildBranchPath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  style: 'curve' | 'dashed' | 'elbow' | 'straight'
): { d: string; dash?: string } {
  const midX = (startX + endX) / 2;
  if (style === 'elbow') {
    return { d: `M ${startX} ${startY} H ${midX} V ${endY} H ${endX}` };
  }
  if (style === 'straight') {
    return { d: `M ${startX} ${startY} L ${endX} ${endY}` };
  }
  return {
    d: `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`,
    dash: style === 'dashed' ? '6 5' : undefined,
  };
}

/**
 * A drag ends with a `click` on whatever sits under the pointer, and a fast
 * double drag reads as a dblclick — which used to pop the inline editor exactly
 * where the user had just dropped the node. Editing is suppressed briefly after
 * a drag that actually moved something.
 */
const DRAG_EDIT_GRACE_MS = 350;

/**
 * A press only becomes a drag after the pointer travels this far. Without it a
 * normal click with a millimetre of hand jitter rewrote the board, pushed an
 * undo snapshot and swallowed the click on link cards.
 */
const DRAG_START_THRESHOLD_PX = 4;

interface GhostBox {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
  fontSize: number;
  fontWeight: number;
  emoji?: string;
  text: string;
  stroke: string;
}

interface GhostPreviewBase {
  direction: 'left' | 'right';
  ghostX: number;
  ghostY: number;
  ghostWidth: number;
  ghostHeight: number;
  borderRadius: number;
  fontSize: number;
  fontWeight: number;
  emoji?: string;
  text: string;
  stroke: string;
  mergeCount?: number;
  extraGhosts?: GhostBox[];
  layoutOverrides?: Record<string, { x: number; y: number }>;
}

/** An in-flight "reorder / insert among siblings" gesture. */
interface SiblingDrop extends GhostPreviewBase {
  parentId: string | null;
  isSameParent: boolean;
  /** Insertion index within the target sibling list (excluding the dragged node). */
  index: number;
}

/** Shortest Euclidean distance from a point to an axis-aligned rectangle. */
function pointToRectDistance(
  px: number,
  py: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): number {
  const dx = Math.max(rx - px, 0, px - (rx + rw));
  const dy = Math.max(ry - py, 0, py - (ry + rh));
  return Math.hypot(dx, dy);
}

/**
 * Whimsical-style same-level column detection:
 * Uses the branch's *connection anchor* edge (left edge for right-growing
 * trees, right edge for left-growing trees) plus the live pointer position,
 * so dragging a wide node below a short peer never falsely looks like
 * "pulled right into child zone".
 */
function computeSiblingDrop(
  items: BoardItem[],
  preSnapItems: BoardItem[] | undefined,
  dragged: MindMapNodeItem,
  mergeTopIds: string[] | undefined,
  curX: number,
  dragCy: number,
  pointerX: number,
  pointerY: number,
  hidden: Set<string>,
  exclude: Set<string> | undefined
): SiblingDrop | null {
  const topIds = mergeTopIds && mergeTopIds.length > 0 ? mergeTopIds : [dragged.id];
  const topSet = new Set(topIds);
  const isMulti = topIds.length > 1;
  const groups = new Map<
    string,
    { parentId: string; direction: 'left' | 'right'; siblings: MindMapNodeItem[] }
  >();

  for (const item of items) {
    if (
      item.type !== 'mindmap' ||
      !item.parentId ||
      item.id === dragged.id ||
      topSet.has(item.id) ||
      hidden.has(item.id) ||
      (exclude?.has(item.id) ?? false)
    ) {
      continue;
    }
    const dir: 'left' | 'right' = item.direction || 'right';
    const key = `${item.parentId}:${dir}`;
    let grp = groups.get(key);
    if (!grp) {
      grp = { parentId: item.parentId, direction: dir, siblings: [] };
      groups.set(key, grp);
    }
    grp.siblings.push(item);
  }

  let bestCandidate: { plan: SiblingDrop; score: number } | null = null;

  for (const grp of groups.values()) {
    const parentNode = items.find(
      (i): i is MindMapNodeItem => i.type === 'mindmap' && i.id === grp.parentId
    );
    if (!parentNode) continue;

    const isSameParent =
      !isMulti &&
      grp.parentId === dragged.parentId &&
      (parentNode.parentId !== null || grp.direction === (dragged.direction || 'right'));

    const siblings = grp.siblings.sort((a, b) => a.y - b.y);
    const heights = siblings.map((s) => estimateNodeHeight(s));
    const colLeft = Math.min(...siblings.map((s) => s.x));
    const colRight = Math.max(...siblings.map((s) => s.x + s.width));
    const dir = grp.direction;

    // Anchor alignment: right-growing trees align on the left edge; left-growing on the right edge
    const colAnchorX = dir === 'right' ? colLeft : colRight;
    const dragAnchorX = dir === 'right' ? curX : curX + dragged.width;
    const anchorDist = Math.abs(dragAnchorX - colAnchorX);
    const pointerInCol = pointerX >= colLeft - 48 && pointerX <= colRight + 16;

    if (anchorDist > 80 && !pointerInCol) continue;

    // Exit same-level ONLY when the pointer itself clearly enters a sibling's
    // child-expansion port (outward side of that node, aligned with its row)
    let pointerInChildPort = false;
    for (let i = 0; i < siblings.length; i++) {
      const s = siblings[i];
      const sh = heights[i];
      if (pointerY >= s.y - 10 && pointerY <= s.y + sh + 10) {
        if (dir === 'right' && pointerX > s.x + s.width - 6 && dragAnchorX > colAnchorX + 32) {
          pointerInChildPort = true;
          break;
        }
        if (dir === 'left' && pointerX < s.x + 6 && dragAnchorX < colAnchorX - 32) {
          pointerInChildPort = true;
          break;
        }
      }
    }
    if (pointerInChildPort) continue;

    const firstTop = siblings[0].y;
    const lastIdx = siblings.length - 1;
    const lastBottom = siblings[lastIdx].y + heights[lastIdx];

    // Blend node center and live pointer Y so dense adjacent branch groups
    // respond accurately to where the user is aiming.
    const aimY = (dragCy + pointerY) / 2;

    const topSlack = 60;
    const bottomSlack = 85;
    if (aimY < firstTop - topSlack || aimY > lastBottom + bottomSlack) continue;

    // For a single peer from another branch, hovering directly on its center
    // allows nesting under it; dragging above or below means same-level peer.
    if (siblings.length === 1 && !isSameParent) {
      const s0 = siblings[0];
      const h0 = heights[0];
      if (pointerY >= s0.y + 4 && pointerY <= s0.y + h0 - 4 && aimY >= s0.y && aimY <= s0.y + h0) {
        continue;
      }
    }

    const centers = siblings.map((s, i) => s.y + heights[i] / 2);
    let index = centers.findIndex((c) => aimY < c);
    if (index === -1) index = siblings.length;

    if (isSameParent) {
      // IMPORTANT: Use the pre-drag snapshot to look up dragged's original index;
      // `items` already contains dragged's live pointer y, which would otherwise
      // make origIndex always equal `index` and suppress same-side feedback!
      const refItems = preSnapItems || items;
      const allSameGroup = refItems
        .filter(
          (i): i is MindMapNodeItem =>
            i.type === 'mindmap' &&
            i.parentId === grp.parentId &&
            (parentNode.parentId !== null || (i.direction || 'right') === dir) &&
            !hidden.has(i.id)
        )
        .sort((a, b) => a.y - b.y);
      const origIndex = allSameGroup.findIndex((i) => i.id === dragged.id);
      if (origIndex !== -1 && index === origIndex) {
        continue;
      }
    }

    const lineY =
      index === 0
        ? siblings[0].y - 8
        : index === siblings.length
        ? lastBottom + 8
        : (siblings[index - 1].y + heights[index - 1] + siblings[index].y) / 2;

    // Vertical distance outside this group's [firstTop, lastBottom] envelope:
    // ensures adjacent upper/lower parent branches never steal drops inside
    // each other's sibling band, and cleanly split the gap at the midpoint.
    const distToGroupY =
      aimY < firstTop ? firstTop - aimY : aimY > lastBottom ? aimY - lastBottom : 0;

    const score =
      distToGroupY * 2.5 +
      anchorDist * 1.1 +
      Math.abs(aimY - lineY) * 0.25 -
      (isSameParent ? 4 : 0);

    const shapeRadius = NODE_SHAPES[dragged.shape || 'rounded'].radius;
    const isLevel1 = parentNode.parentId === null;
    if (!bestCandidate || score < bestCandidate.score) {
      bestCandidate = {
        plan: {
          parentId: grp.parentId,
          direction: dir,
          isSameParent,
          index,
          ghostX: colLeft,
          ghostY: lineY,
          ghostWidth: dragged.width,
          ghostHeight: estimateNodeHeight(dragged),
          borderRadius: shapeRadius,
          fontSize: dragged.fontSize || 14,
          fontWeight: dragged.bold ? 700 : isLevel1 ? 600 : 500,
          emoji: dragged.emoji,
          text: dragged.text || '节点',
          stroke:
            NODE_COLORS[
              parentNode.parentId === null ? dragged.color : parentNode.color
            ]?.stroke || '#8B5CF6',
        },
        score,
      };
    }
  }

  if (!bestCandidate) return null;

  // Simulate exact post-drop landing position & surrounding sibling reflow
  const cand = bestCandidate.plan;
  const targetParent = cand.parentId
    ? items.find((i): i is MindMapNodeItem => i.type === 'mindmap' && i.id === cand.parentId)
    : undefined;
  const nextColor: NodeColor =
    !targetParent || targetParent.parentId === null ? dragged.color : targetParent.color;
  const updatedItems = items.map((item) => {
    if (item.type !== 'mindmap') return item;
    if (topSet.has(item.id)) {
      return {
        ...item,
        parentId: cand.parentId,
        direction: cand.direction,
        color: !targetParent || targetParent.parentId === null ? item.color : nextColor,
      };
    }
    if (exclude?.has(item.id)) {
      return {
        ...item,
        direction: cand.direction,
        color: !targetParent || targetParent.parentId === null ? item.color : nextColor,
      };
    }
    return item;
  });
  const movingTopNodes = updatedItems
    .filter((i): i is MindMapNodeItem => i.type === 'mindmap' && topSet.has(i.id))
    .sort((a, b) => a.y - b.y);
  const peers = updatedItems
    .filter(
      (i): i is MindMapNodeItem =>
        i.type === 'mindmap' &&
        i.parentId === cand.parentId &&
        !topSet.has(i.id) &&
        (!targetParent || targetParent.parentId !== null || (i.direction || 'right') === cand.direction)
    )
    .sort((a, b) => a.y - b.y);
  const ordered = [...peers];
  ordered.splice(Math.max(0, Math.min(cand.index, ordered.length)), 0, ...movingTopNodes);
  const orderedIds = new Set(ordered.map((n) => n.id));
  const withoutOrdered = updatedItems.filter((item) => !orderedIds.has(item.id));
  const anchorIdx = withoutOrdered.findIndex((item) => item.id === cand.parentId);
  const simInput = [...withoutOrdered];
  simInput.splice(anchorIdx !== -1 ? anchorIdx + 1 : withoutOrdered.length, 0, ...ordered);
  const simulated = keepMindMapWidths(updatedItems, autoLayoutMindMap(simInput));

  const layoutOverrides: Record<string, { x: number; y: number }> = {};
  for (const it of simulated) {
    if (it.type === 'mindmap' && !topSet.has(it.id) && !(exclude?.has(it.id) ?? false)) {
      layoutOverrides[it.id] = { x: it.x, y: it.y };
    }
  }

  const placed = simulated.find(
    (it): it is MindMapNodeItem => it.id === dragged.id && it.type === 'mindmap'
  );
  if (placed) {
    const extraGhosts: GhostBox[] = simulated
      .filter(
        (it): it is MindMapNodeItem =>
          it.type === 'mindmap' && topSet.has(it.id) && it.id !== dragged.id
      )
      .map((it) => {
        const orig = items.find((o): o is MindMapNodeItem => o.id === it.id && o.type === 'mindmap') || it;
        const isLevel1 = targetParent?.parentId === null;
        return {
          x: it.x,
          y: it.y,
          width: it.width,
          height: estimateNodeHeight(it),
          borderRadius: NODE_SHAPES[orig.shape || 'rounded'].radius,
          fontSize: orig.fontSize || 14,
          fontWeight: orig.bold ? 700 : isLevel1 ? 600 : 500,
          emoji: orig.emoji,
          text: orig.text || '节点',
          stroke:
            NODE_COLORS[
              !targetParent || targetParent.parentId === null ? orig.color : targetParent.color
            ]?.stroke || '#8B5CF6',
        };
      });
    return {
      ...cand,
      ghostX: placed.x,
      ghostY: placed.y,
      ghostWidth: placed.width,
      ghostHeight: estimateNodeHeight(placed),
      mergeCount: topIds.length > 1 ? topIds.length : undefined,
      extraGhosts: extraGhosts.length > 0 ? extraGhosts : undefined,
      layoutOverrides,
    };
  }
  return {
    ...cand,
    mergeCount: topIds.length > 1 ? topIds.length : undefined,
  };
}

function estimateItemHeight(item: BoardItem): number {
  if (item.type === 'mindmap') return estimateNodeHeight(item);
  if (item.type === 'list') return Math.max(100, 82 + item.entries.length * 32);
  if (item.type === 'table') return Math.max(120, 68 + item.rows.length * 36);
  if (item.type === 'code') return Math.max(120, 56 + (item.code || '').split('\n').length * 20);
  return item.height || 48;
}

const MINDMAP_LINK_RE = /(\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+))/g;

function renderMindMapRichText(text: string, isDarkBg: boolean): React.ReactNode {
  if (!text) return '空白节点';
  const linkClass = isDarkBg
    ? 'underline underline-offset-2 text-sky-200 hover:text-white cursor-pointer break-all'
    : 'underline underline-offset-2 text-blue-600 dark:text-sky-400 hover:text-blue-700 dark:hover:text-sky-300 cursor-pointer break-all';
  const nodes: React.ReactNode[] = [];
  let last = 0;
  MINDMAP_LINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = MINDMAP_LINK_RE.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(<React.Fragment key={`t-${idx++}`}>{text.slice(last, m.index)}</React.Fragment>);
    }
    if (m[2] !== undefined && m[3] !== undefined) {
      nodes.push(
        <a
          key={`a-${idx++}`}
          href={m[3]}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          title={m[3]}
          className={linkClass}
        >
          {m[2]}
        </a>
      );
    } else if (m[4] !== undefined) {
      const href = normalizeSiteUrl(m[4]) || m[4];
      nodes.push(
        <a
          key={`u-${idx++}`}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          title={href}
          className={linkClass}
        >
          {m[4]}
        </a>
      );
    }
    last = MINDMAP_LINK_RE.lastIndex;
  }
  if (last === 0) return text;
  if (last < text.length) {
    nodes.push(<React.Fragment key={`t-${idx++}`}>{text.slice(last)}</React.Fragment>);
  }
  return nodes;
}

/**
 * `autoLayoutMindMap` re-derives every node width from its text. During a pure
 * reorder that makes nodes visibly resize for no reason, so restore the widths
 * the user was looking at while keeping the freshly computed positions.
 */
function keepMindMapWidths(before: BoardItem[], after: BoardItem[]): BoardItem[] {
  const prevNodes = new Map<string, MindMapNodeItem>();
  for (const item of before) {
    if (item.type === 'mindmap') prevNodes.set(item.id, item);
  }
  return after.map((item) => {
    if (item.type !== 'mindmap') return item;
    const prev = prevNodes.get(item.id);
    // Only preserve width if the node kept its root vs. branch role; if a root
    // merged into a branch (or vice versa), keep the newly computed width so
    // connectors and node edges stay aligned.
    if (prev && (prev.parentId === null) === (item.parentId === null)) {
      return { ...item, width: prev.width };
    }
    return item;
  });
}

export const BoardEditor: React.FC<BoardEditorProps> = ({
  board,
  isTemplateMode = false,
  readOnly = false,
  onSaveSharedCopy,
  onUpdateBoard,
  onBack,
  onNotify,
  themeMode,
  onThemeModeChange,
}) => {
  const isDark = useIsDark(themeMode);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasBgRef = useRef<HTMLDivElement | null>(null);
  const worldLayerRef = useRef<HTMLDivElement | null>(null);
  const liveViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const panRafRef = useRef<number | null>(null);
  const [containerSize, setContainerSize] = useState(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 800 }
  );
  const isMobile = containerSize.width > 0 && containerSize.width < 768;
  const [mobileViewMode, setMobileViewMode] = useState<'waterfall' | 'canvas'>('waterfall');
  const showMobileWaterfall = isMobile && mobileViewMode === 'waterfall';
  const pinchRef = useRef<{
    dist: number;
    zoom: number;
    vpX: number;
    vpY: number;
    midX: number;
    midY: number;
  } | null>(null);

  const [tool, setTool] = useState<ToolType>(readOnly ? 'hand' : 'select');
  const [spacePressed, setSpacePressed] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBlockIndex, setEditingBlockIndex] = useState<number | null>(null);
  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);
  const naturalImageDimsRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const [connectorSourceId, setConnectorSourceId] = useState<string | null>(null);
  const [selectionBox, setSelectionBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [snapTarget, setSnapTarget] = useState<
    (GhostPreviewBase & { targetId: string }) | null
  >(null);
  const snapTargetRef = useRef<{
    targetId: string;
    direction: 'left' | 'right';
  } | null>(null);
  const [alignGuides, setAlignGuides] = useState<{
    x?: { pos: number; from: number; to: number };
    y?: { pos: number; from: number; to: number };
  } | null>(null);
  const editStartedAtRef = useRef<number>(0);
  const titleEditCancelledRef = useRef(false);

  const [mediaModal, setMediaModal] = useState<{
    mode: MediaKind;
    targetNodeId?: string;
    canvasPos?: { x: number; y: number };
  } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const lightboxImages = useMemo(() => {
    const sorted = board.items
      .slice()
      .sort((a, b) => {
        const bandA = Math.round(a.y / 140);
        const bandB = Math.round(b.y / 140);
        return bandA !== bandB ? bandA - bandB : a.x - b.x;
      });
    const urls: string[] = [];
    const seen = new Set<string>();
    const pushUrl = (url: string) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      urls.push(url);
    };
    for (const it of sorted) {
      if (it.type === 'image') {
        pushUrl(it.url);
      } else if (it.type === 'mindmap' && it.media) {
        for (const m of it.media) {
          if (m.kind === 'image') pushUrl(m.url);
        }
      }
    }
    return urls;
  }, [board.items]);

  useEffect(() => {
    if (!lightboxUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setLightboxUrl(null);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (lightboxImages.length <= 1) return;
        const curIdx = lightboxImages.indexOf(lightboxUrl);
        if (curIdx === -1) return;
        e.preventDefault();
        e.stopPropagation();
        const nextIdx =
          e.key === 'ArrowLeft'
            ? (curIdx - 1 + lightboxImages.length) % lightboxImages.length
            : (curIdx + 1) % lightboxImages.length;
        setLightboxUrl(lightboxImages[nextIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxUrl, lightboxImages]);
  const [showHelp, setShowHelp] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [headerToolsExpanded, setHeaderToolsExpanded] = useState(false);
  const headerHoverTimerRef = useRef<number | null>(null);
  const openHeaderTools = () => {
    if (headerHoverTimerRef.current) {
      window.clearTimeout(headerHoverTimerRef.current);
      headerHoverTimerRef.current = null;
    }
    setHeaderToolsExpanded(true);
  };
  const closeHeaderToolsSoon = () => {
    if (headerHoverTimerRef.current) window.clearTimeout(headerHoverTimerRef.current);
    headerHoverTimerRef.current = window.setTimeout(() => {
      setHeaderToolsExpanded(false);
      setThemeMenuOpen(false);
      setExportMenuOpen(false);
    }, 220);
  };
  const isHeaderExpanded =
    isMobile || headerToolsExpanded || themeMenuOpen || exportMenuOpen || shareMenuOpen;
  const headerMenusRef = useRef<HTMLDivElement>(null);
  const [hoverCanvasPos, setHoverCanvasPos] = useState<{ x: number; y: number } | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(board.title);

  // Undo / Redo stacks
  const [history, setHistory] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const preDragSnapshotRef = useRef<HistorySnapshot | null>(null);
  const preEditSnapshotRef = useRef<{ id: string; text: string; snapshot: HistorySnapshot } | null>(
    null
  );

  // Unified clipboard for all board items (mindmap subtrees, stickies, text, images, videos, links, connectors).
  // Synced to localStorage for cross-board paste and paired with plain-text summary in the OS clipboard.
  const WBOARD_CLIPBOARD_KEY = 'wboard_clipboard_v1';
  interface BoardClipboardData {
    items: BoardItem[];
    topMindMapIds: string[];
    connectors: Connector[];
    pasteCount: number;
    plainSummary: string;
    copiedAt: number;
  }
  const clipboardRef = useRef<BoardClipboardData | null>(null);

  // Dragging / Panning / Resizing / Marquee state
  const dragRef = useRef<{
    kind: 'pan' | 'item' | 'resize' | 'marquee';
    itemId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW?: number;
    origH?: number;
    moved?: boolean;
    /** Crossed the activation threshold — only then is anything committed. */
    activated?: boolean;
    subtreeOrigPositions?: Map<string, { x: number; y: number }>;
    excludeSnapIds?: Set<string>;
    isMindMapMerge?: boolean;
    mergeTopIds?: string[];
  } | null>(null);

  // Remember the last indicator values so an unchanged drop target costs no
  // extra re-render on every pointermove frame.
  const lastGuideKeyRef = useRef('');
  const lastPlanKeyRef = useRef('');
  const lastSnapKeyRef = useRef('');

  /** True while an item is being dragged — used to hide floating chrome. */
  const [isDragging, setIsDragging] = useState(false);
  /** Global cursor lock during active pan / item drag / resize / marquee. */
  const [cursorLock, setCursorLock] = useState<'grabbing' | 'nwse-resize' | 'ew-resize' | 'crosshair' | null>(null);
  /** Timestamp of the last drag that actually moved something. */
  const lastDragEndAtRef = useRef(0);
  /** Reorder-among-siblings indicator, active only during a branch drag. */
  const [siblingDrop, setSiblingDrop] = useState<SiblingDrop | null>(null);
  const siblingDropRef = useRef<SiblingDrop | null>(null);

  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSelectedId = useCallback((id: string | null) => {
    setSelectedIds(id ? [id] : []);
  }, []);

  const boardRef = useRef(board);
  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  // Ensure existing mindmap nodes on opened boards have sufficient width for the
  // current font metrics so single-line labels don't wrap unexpectedly.
  useEffect(() => {
    const needsRefit = board.items.some(
      (i) => i.type === 'mindmap' && Math.abs(i.width - estimateNodeWidth(i)) > 8
    );
    if (needsRefit) {
      onUpdateBoard({ ...board, items: autoLayoutMindMap(board.items) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id]);

  const startEditing = useCallback(
    (id: string | null) => {
      if (readOnly) return;
      // The click/dblclick tail of a drag is not a request to edit.
      if (id && Date.now() - lastDragEndAtRef.current < DRAG_EDIT_GRACE_MS) return;
      editStartedAtRef.current = Date.now();
      if (id) {
        const curBoard = boardRef.current;
        const target = curBoard.items.find((i) => i.id === id);
        if (target && 'text' in target) {
          preEditSnapshotRef.current = {
            id,
            text: target.text,
            snapshot: { items: curBoard.items, connectors: curBoard.connectors },
          };
        }
      } else {
        preEditSnapshotRef.current = null;
      }
      setEditingId(id);
    },
    []
  );

  const finishEditing = useCallback(
    (id: string, applyMindMapLayout = false) => {
      setEditingId(null);
      setEditingBlockIndex(null);
      const cur = boardRef.current;
      const pre = preEditSnapshotRef.current;
      preEditSnapshotRef.current = null;
      const item = cur.items.find((i) => i.id === id);
      const changedText = pre && pre.id === id && item && 'text' in item && item.text !== pre.text;

      if (changedText && pre) {
        setHistory((prev) => [...prev.slice(-39), pre.snapshot]);
        setRedoStack([]);
      }
      if (applyMindMapLayout || item?.type === 'mindmap') {
        const syncedItems = cur.items.map((it) => {
          if (it.id !== id || it.type !== 'mindmap') return it;
          const trimmed = it.text.trim();
          let updated: MindMapNodeItem = it;
          const ytId = extractYouTubeId(trimmed);
          if (ytId) {
            const already = (it.media || []).some((m) => m.url === trimmed);
            updated = {
              ...it,
              text: 'YouTube 视频',
              media: already
                ? it.media
                : [
                    ...(it.media || []),
                    {
                      id: generateId('med'),
                      kind: 'video',
                      url: trimmed,
                      youtubeId: ytId,
                      title: 'YouTube 视频',
                    },
                  ],
            };
          } else if (isDirectVideoUrl(trimmed)) {
            const already = (it.media || []).some((m) => m.url === trimmed);
            updated = {
              ...it,
              text: '视频',
              media: already
                ? it.media
                : [
                    ...(it.media || []),
                    { id: generateId('med'), kind: 'video', url: trimmed, youtubeId: null, title: '视频' },
                  ],
            };
          } else if (isImageUrl(trimmed)) {
            const already = (it.media || []).some((m) => m.url === trimmed);
            updated = {
              ...it,
              text: '图片',
              media: already
                ? it.media
                : [...(it.media || []), { id: generateId('med'), kind: 'image', url: trimmed }],
            };
          } else {
            const mdMatch = trimmed.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
            if (mdMatch) {
              updated = { ...it, text: mdMatch[1].trim(), link: mdMatch[2].trim() };
            } else {
              const siteUrl = normalizeSiteUrl(trimmed);
              if (siteUrl) {
                updated = { ...it, link: siteUrl };
              }
            }
          }
          return { ...updated, width: estimateNodeWidth(updated) };
        });
        onUpdateBoard({
          ...cur,
          items: autoLayoutMindMap(syncedItems),
          updatedAt: Date.now(),
        });
      } else if (changedText) {
        onUpdateBoard({ ...cur, updatedAt: Date.now() });
      }
    },
    [onUpdateBoard]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dismiss the header dropdowns when clicking anywhere outside them.
  useEffect(() => {
    if (!exportMenuOpen && !themeMenuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (!headerMenusRef.current?.contains(e.target as Node)) {
        setExportMenuOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, [exportMenuOpen, themeMenuOpen]);

  const pushSnapshot = useCallback((snapshot: HistorySnapshot) => {
    setHistory((prev) => [...prev.slice(-39), snapshot]);
    setRedoStack([]);
  }, []);

  const commitChange = useCallback(
    (
      nextItems: BoardItem[],
      nextConnectors: Connector[] = boardRef.current.connectors,
      recordHistory = true,
      explicitSnapshot?: HistorySnapshot
    ) => {
      const cur = boardRef.current;
      if (recordHistory) {
        pushSnapshot(explicitSnapshot || { items: cur.items, connectors: cur.connectors });
      }
      onUpdateBoard({
        ...cur,
        items: nextItems,
        connectors: nextConnectors,
        updatedAt: Date.now(),
      });
    },
    [onUpdateBoard, pushSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const cur = boardRef.current;
    const prev = history[history.length - 1];
    setRedoStack((r) => [...r, { items: cur.items, connectors: cur.connectors }]);
    setHistory((h) => h.slice(0, -1));
    onUpdateBoard({
      ...cur,
      items: prev.items,
      connectors: prev.connectors,
      updatedAt: Date.now(),
    });
  }, [history, onUpdateBoard]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const cur = boardRef.current;
    const next = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, { items: cur.items, connectors: cur.connectors }]);
    setRedoStack((r) => r.slice(0, -1));
    onUpdateBoard({
      ...cur,
      items: next.items,
      connectors: next.connectors,
      updatedAt: Date.now(),
    });
  }, [redoStack, onUpdateBoard]);

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const { x, y, zoom } = boardRef.current.viewport;
      return {
        x: (clientX - rect.left - x) / zoom,
        y: (clientY - rect.top - y) / zoom,
      };
    },
    []
  );

  const getCanvasCenter = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 300, y: 260 };
    return screenToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }, [screenToCanvas]);

  const hiddenNodeIds = useMemo(
    () => getHiddenMindMapNodeIds(board.items),
    [board.items]
  );

  const childCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of board.items) {
      if (item.type === 'mindmap' && item.parentId) {
        map.set(item.parentId, (map.get(item.parentId) || 0) + 1);
      }
    }
    return map;
  }, [board.items]);

  const selectedItem = useMemo(
    () => board.items.find((i) => i.id === selectedId) || null,
    [board.items, selectedId]
  );

  const selectedConnector = useMemo(
    () => board.connectors.find((c) => c.id === selectedConnectorId) || null,
    [board.connectors, selectedConnectorId]
  );

  // Zoom controls (declared before keyboard shortcut useEffect)
  const setZoomAt = useCallback(
    (newZoom: number, pivotClientX?: number, pivotClientY?: number) => {
      const clamped = Math.round(Math.min(2.4, Math.max(0.25, newZoom)) * 100) / 100;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const px = pivotClientX ?? rect.left + rect.width / 2;
      const py = pivotClientY ?? rect.top + rect.height / 2;

      const cur = boardRef.current;
      const { x, y, zoom } = cur.viewport;
      if (Math.abs(clamped - zoom) < 0.001) return;
      const canvasX = (px - rect.left - x) / zoom;
      const canvasY = (py - rect.top - y) / zoom;

      const nextX = px - rect.left - canvasX * clamped;
      const nextY = py - rect.top - canvasY * clamped;

      onUpdateBoard({
        ...cur,
        viewport: { x: nextX, y: nextY, zoom: clamped },
      });
    },
    [onUpdateBoard]
  );

  const handleFitScreen = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cur = boardRef.current;
    const visible = cur.items.filter((i) => !hiddenNodeIds.has(i.id));
    if (!rect || visible.length === 0) {
      onUpdateBoard({ ...cur, viewport: { x: 100, y: 80, zoom: 1 } });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of visible) {
      const h = estimateItemHeight(item);
      minX = Math.min(minX, item.x);
      minY = Math.min(minY, item.y);
      maxX = Math.max(maxX, item.x + item.width);
      maxY = Math.max(maxY, item.y + h);
    }
    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(200, maxY - minY);
    const pad = 100;
    const availW = Math.max(80, rect.width - pad * 2);
    const availH = Math.max(80, rect.height - pad * 2);
    const zoom = Math.min(
      1.2,
      Math.max(0.25, Math.min(availW / contentW, availH / contentH))
    );
    const x = (rect.width - contentW * zoom) / 2 - minX * zoom;
    const y = (rect.height - contentH * zoom) / 2 - minY * zoom;

    onUpdateBoard({ ...cur, viewport: { x, y, zoom } });
  }, [hiddenNodeIds, onUpdateBoard]);

  // Mind map node creation helpers
  const addMindMapChild = useCallback(
    (
      parent: MindMapNodeItem,
      forcedDirection?: 'left' | 'right',
      insertAfterNodeId?: string
    ) => {
      const cur = boardRef.current;
      const dir = forcedDirection ?? parent.direction ?? 'right';
      const existingChildren = cur.items.filter(
        (i): i is MindMapNodeItem => i.type === 'mindmap' && i.parentId === parent.id
      );
      const isRoot = parent.parentId === null;
      const color: NodeColor = isRoot
        ? BRANCH_PALETTE[existingChildren.length % BRANCH_PALETTE.length]
        : parent.color;

      const newNode: MindMapNodeItem = {
        id: generateId('mm'),
        type: 'mindmap',
        parentId: parent.id,
        x: dir === 'left' ? parent.x - 257 : parent.x + parent.width + 72,
        y: parent.y + existingChildren.length * 64,
        width: 185,
        text: '新分支节点',
        color,
        direction: dir,
      };

      const uncollapsed = cur.items.map((item) =>
        item.id === parent.id && item.type === 'mindmap'
          ? { ...item, collapsed: false }
          : item
      );

      let nextList: BoardItem[];
      if (insertAfterNodeId) {
        const idx = uncollapsed.findIndex((i) => i.id === insertAfterNodeId);
        if (idx >= 0) {
          nextList = [
            ...uncollapsed.slice(0, idx + 1),
            newNode,
            ...uncollapsed.slice(idx + 1),
          ];
        } else {
          nextList = [...uncollapsed, newNode];
        }
      } else {
        nextList = [...uncollapsed, newNode];
      }

      const laidOut = autoLayoutMindMap(nextList);
      commitChange(laidOut);
      setSelectedId(newNode.id);
      preEditSnapshotRef.current = null;
      editStartedAtRef.current = Date.now();
      setEditingId(newNode.id);
    },
    [commitChange, setSelectedId]
  );

  const addMindMapSibling = useCallback(
    (node: MindMapNodeItem) => {
      if (!node.parentId) {
        addMindMapChild(node);
        return;
      }
      const parent = boardRef.current.items.find(
        (i): i is MindMapNodeItem => i.id === node.parentId && i.type === 'mindmap'
      );
      if (!parent) return;
      addMindMapChild(parent, node.direction, node.id);
    },
    [addMindMapChild]
  );

  const deleteItems = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const cur = boardRef.current;
      const toDelete = new Set<string>(ids);
      let added = true;
      while (added) {
        added = false;
        for (const item of cur.items) {
          if (
            item.type === 'mindmap' &&
            item.parentId &&
            toDelete.has(item.parentId) &&
            !toDelete.has(item.id)
          ) {
            toDelete.add(item.id);
            added = true;
          }
        }
      }
      const hadMindMap = cur.items.some((i) => toDelete.has(i.id) && i.type === 'mindmap');
      const filteredItems = cur.items.filter((i) => !toDelete.has(i.id));
      const nextItems = hadMindMap
        ? keepMindMapWidths(filteredItems, autoLayoutMindMap(filteredItems))
        : filteredItems;
      const nextConnectors = cur.connectors.filter(
        (c) => !toDelete.has(c.fromId) && !toDelete.has(c.toId)
      );
      commitChange(nextItems, nextConnectors);
      setSelectedIds((prev) => prev.filter((id) => !toDelete.has(id)));
    },
    [commitChange]
  );

  const deleteItem = useCallback(
    (id: string) => {
      deleteItems([id]);
    },
    [deleteItems]
  );

  const selectedItemsList = useMemo(
    () => board.items.filter((i) => selectedIds.includes(i.id)),
    [board.items, selectedIds]
  );

  const isSelectedSameType = useMemo(() => {
    if (selectedItemsList.length < 2) return false;
    const firstType = selectedItemsList[0].type;
    return selectedItemsList.every((i) => i.type === firstType);
  }, [selectedItemsList]);

  const alignSelectedItems = useCallback(
    (mode: 'left' | 'centerX' | 'top' | 'centerY' | 'tidy' | 'grid16x9') => {
      if (selectedItemsList.length < 2) return;
      const selSet = new Set(selectedIds);
      const getH = (item: BoardItem) => estimateItemHeight(item);

      const posMap = new Map<string, { x: number; y: number; width?: number; height?: number }>();

      if (mode === 'left') {
        const minX = Math.min(...selectedItemsList.map((i) => i.x));
        for (const item of selectedItemsList) {
          posMap.set(item.id, { x: Math.round(minX), y: item.y });
        }
      } else if (mode === 'centerX') {
        const avgCx =
          selectedItemsList.reduce((s, i) => s + i.x + i.width / 2, 0) /
          selectedItemsList.length;
        for (const item of selectedItemsList) {
          posMap.set(item.id, {
            x: Math.round(avgCx - item.width / 2),
            y: item.y,
          });
        }
      } else if (mode === 'top') {
        const minY = Math.min(...selectedItemsList.map((i) => i.y));
        for (const item of selectedItemsList) {
          posMap.set(item.id, { x: item.x, y: Math.round(minY) });
        }
      } else if (mode === 'centerY') {
        const avgCy =
          selectedItemsList.reduce((s, i) => s + i.y + getH(i) / 2, 0) /
          selectedItemsList.length;
        for (const item of selectedItemsList) {
          posMap.set(item.id, {
            x: item.x,
            y: Math.round(avgCy - getH(item) / 2),
          });
        }
      } else if (mode === 'tidy' || mode === 'grid16x9') {
        const byTop = [...selectedItemsList].sort((a, b) => a.y - b.y);
        const startX = Math.min(...byTop.map((i) => i.x));
        const startY = Math.min(...byTop.map((i) => i.y));
        const gap = 20;
        const allImages = byTop.every((i) => i.type === 'image');
        const uniformImgW =
          mode === 'grid16x9'
            ? 416
            : allImages
            ? Math.round(byTop.reduce((s, i) => s + i.width, 0) / byTop.length)
            : 0;

        // Preserve each existing row's item count by grouping vertically overlapping items
        const rows: BoardItem[][] = [];
        let rowTop = 0;
        let rowBottom = 0;
        for (const item of byTop) {
          const itemH = getH(item);
          if (rows.length === 0) {
            rows.push([item]);
            rowTop = item.y;
            rowBottom = item.y + itemH;
          } else if (item.y < rowBottom - 16 || Math.abs(item.y - rowTop) <= 60) {
            rows[rows.length - 1].push(item);
            rowBottom = Math.max(rowBottom, item.y + itemH);
          } else {
            rows.push([item]);
            rowTop = item.y;
            rowBottom = item.y + itemH;
          }
        }

        let curY = startY;
        for (const row of rows) {
          row.sort((a, b) => a.x - b.x);
          let curX = startX;
          let rowMaxH = 0;
          for (const item of row) {
            let nextW = item.width;
            let nextH = getH(item);
            if (allImages && item.type === 'image') {
              nextW = uniformImgW;
              nextH =
                mode === 'grid16x9'
                  ? 234
                  : Math.max(48, Math.round((item.height / Math.max(1, item.width)) * nextW));
            }
            posMap.set(item.id, {
              x: Math.round(curX),
              y: Math.round(curY),
              ...(allImages ? { width: nextW, height: nextH } : {}),
            });
            curX += nextW + gap;
            rowMaxH = Math.max(rowMaxH, nextH);
          }
          curY += rowMaxH + gap;
        }
      }

      commitChange(
        boardRef.current.items.map((item) => {
          if (selSet.has(item.id) && posMap.has(item.id)) {
            const p = posMap.get(item.id)!;
            if (p.width !== undefined && p.height !== undefined && item.type === 'image') {
              return { ...item, x: p.x, y: p.y, width: p.width, height: p.height };
            }
            return { ...item, x: p.x, y: p.y };
          }
          return item;
        })
      );
    },
    [selectedItemsList, selectedIds, commitChange]
  );

  const duplicateItems = useCallback(
    (itemsToCopy: BoardItem[]) => {
      if (itemsToCopy.length === 0) return;
      const copies: BoardItem[] = itemsToCopy.map((item) => {
        const copy: BoardItem = {
          ...JSON.parse(JSON.stringify(item)),
          id: generateId(item.type),
          x: item.x + 32,
          y: item.y + 32,
        };
        if (copy.type === 'mindmap') {
          copy.parentId = null;
          copy.width = estimateNodeWidth(copy);
        } else if (copy.type === 'list') {
          copy.entries = copy.entries.map((entry) => ({
            ...entry,
            id: generateId('le'),
          }));
        }
        return copy;
      });
      commitChange([...boardRef.current.items, ...copies]);
      setSelectedIds(copies.map((c) => c.id));
    },
    [commitChange]
  );

  const duplicateItem = useCallback(
    (item: BoardItem) => {
      duplicateItems([item]);
    },
    [duplicateItems]
  );

  const readBoardClipboard = useCallback((): BoardClipboardData | null => {
    if (clipboardRef.current) return clipboardRef.current;
    try {
      const raw = localStorage.getItem(WBOARD_CLIPBOARD_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as BoardClipboardData;
      if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
        clipboardRef.current = parsed;
        return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }, []);

  const writeBoardClipboard = useCallback((data: BoardClipboardData) => {
    clipboardRef.current = data;
    try {
      localStorage.setItem(WBOARD_CLIPBOARD_KEY, JSON.stringify(data));
    } catch {
      // ignore storage quota errors (e.g. large images)
    }
  }, []);

  /**
   * Copies (or cuts) all currently selected items — mind map nodes with their
   * entire subtrees, stickies, text, images, videos, links, and internal
   * connectors — into the board clipboard + OS plain-text clipboard.
   */
  const copySelection = useCallback(
    (isCut = false, clipboardData?: DataTransfer | null): boolean => {
      const cur = boardRef.current;
      if (selectedIds.length === 0) return false;

      const selectedSet = new Set(selectedIds);
      const selectedItems = cur.items.filter((i) => selectedSet.has(i.id));
      if (selectedItems.length === 0) return false;

      // Build parent -> children map for mind map subtree collection
      const byParent = new Map<string, MindMapNodeItem[]>();
      for (const n of cur.items) {
        if (n.type !== 'mindmap' || !n.parentId) continue;
        const list = byParent.get(n.parentId) || [];
        list.push(n);
        byParent.set(n.parentId, list);
      }

      const collectedIds = new Set<string>();
      const collectSubtree = (id: string) => {
        if (collectedIds.has(id)) return;
        collectedIds.add(id);
        for (const c of byParent.get(id) || []) collectSubtree(c.id);
      };

      const selectedMindNodes = selectedItems.filter(
        (i): i is MindMapNodeItem => i.type === 'mindmap'
      );
      for (const n of selectedMindNodes) collectSubtree(n.id);
      for (const item of selectedItems) {
        if (item.type !== 'mindmap') collectedIds.add(item.id);
      }

      // Top mindmap roots within selection (exclude nodes whose ancestor is also selected)
      const topMindMapIds = selectedMindNodes
        .filter((n) => !n.parentId || !collectedIds.has(n.parentId) || !selectedSet.has(n.parentId))
        .map((n) => n.id);
      // Refine: a node is a top root if none of its ancestors is in selectedSet
      const mindMapById = new Map(
        cur.items
          .filter((i): i is MindMapNodeItem => i.type === 'mindmap')
          .map((n) => [n.id, n])
      );
      const topIds = selectedMindNodes
        .filter((n) => {
          let p = n.parentId;
          const seen = new Set<string>([n.id]);
          while (p && !seen.has(p)) {
            if (selectedSet.has(p)) return false;
            seen.add(p);
            p = mindMapById.get(p)?.parentId ?? null;
          }
          return true;
        })
        .map((n) => n.id);

      const copiedItems = cur.items
        .filter((i) => collectedIds.has(i.id))
        .map((i) => JSON.parse(JSON.stringify(i)) as BoardItem);

      const copiedConnectors = cur.connectors
        .filter((c) => collectedIds.has(c.fromId) && collectedIds.has(c.toId))
        .map((c) => JSON.parse(JSON.stringify(c)) as Connector);

      // Build Tab-indented plain-text + nested HTML <ul><li> outline for Whimsical interoperability
      const effectiveTopIds = topIds.length > 0 ? topIds : topMindMapIds;
      const summaryLines: string[] = [];
      const mindPlainOutline =
        effectiveTopIds.length > 0
          ? buildMindMapPlainOutline(effectiveTopIds, mindMapById, byParent, collectedIds)
          : '';
      if (mindPlainOutline) summaryLines.push(mindPlainOutline);
      const htmlOutline =
        effectiveTopIds.length > 0
          ? buildMindMapHtmlOutline(effectiveTopIds, mindMapById, byParent, collectedIds)
          : '';

      for (const item of copiedItems) {
        if (item.type === 'sticky' || item.type === 'text' || item.type === 'flow') {
          if (item.text.trim()) summaryLines.push(item.text.trim());
        } else if (item.type === 'list') {
          if (item.title.trim()) summaryLines.push(item.title.trim());
          item.entries.forEach((entry, idx) => {
            const prefix =
              item.listType === 'checklist'
                ? `- [${entry.checked ? 'x' : ' '}] `
                : item.listType === 'numbered'
                ? `${idx + 1}. `
                : '- ';
            summaryLines.push(`${prefix}${entry.text}`);
          });
        } else if (item.type === 'table') {
          if (item.title?.trim()) summaryLines.push(item.title.trim());
          item.rows.forEach((row, rIdx) => {
            summaryLines.push(`| ${row.join(' | ')} |`);
            if (rIdx === 0 && item.hasHeaderRow !== false) {
              summaryLines.push(`| ${row.map(() => '---').join(' | ')} |`);
            }
          });
        } else if (item.type === 'code') {
          summaryLines.push(`\`\`\`${item.language || ''}\n${item.code}\n\`\`\``);
        } else if (item.type === 'link' || item.type === 'video') {
          summaryLines.push(item.url);
        } else if (item.type === 'image') {
          summaryLines.push(item.caption || '[图片]');
        }
      }
      const plainSummary = summaryLines.join('\n').trim() || '[WBoard 元素]';

      writeBoardClipboard({
        items: copiedItems,
        topMindMapIds: effectiveTopIds,
        connectors: copiedConnectors,
        pasteCount: 0,
        plainSummary,
        copiedAt: Date.now(),
      });

      // Synchronously populate OS clipboardData when invoked from native copy/cut event
      if (clipboardData) {
        try {
          clipboardData.setData('text/plain', plainSummary);
          if (htmlOutline) clipboardData.setData('text/html', htmlOutline);
          clipboardData.setData('application/x-wboard', '1');
        } catch {
          // ignore
        }
      } else if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(plainSummary).catch(() => {});
      }

      if (isCut) {
        const nextItems = cur.items.filter((i) => !collectedIds.has(i.id));
        const nextConnectors = cur.connectors.filter(
          (c) => !collectedIds.has(c.fromId) && !collectedIds.has(c.toId)
        );
        commitChange(nextItems, nextConnectors);
        setSelectedIds([]);
        onNotify?.(`已剪切 ${copiedItems.length} 个元素`, 'info');
      } else {
        onNotify?.(`已复制 ${copiedItems.length} 个元素`, 'info');
      }

      return true;
    },
    [selectedIds, commitChange, onNotify, writeBoardClipboard]
  );

  /**
   * Pastes the WBoard clipboard:
   * - Mind map subtrees attach as children if a single mind map node is selected
   *   (auto-expanding it and inheriting direction/color), otherwise paste as new
   *   roots near the viewport center.
   * - Free items (sticky/text/image/video/link) paste with incremental offset or
   *   near viewport center if copied from far away / another board.
   */
  const pasteBoardClipboard = useCallback((): boolean => {
    const clip = readBoardClipboard();
    if (!clip || clip.items.length === 0) return false;

    const cur = boardRef.current;
    const nextPasteCount = clip.pasteCount + 1;
    writeBoardClipboard({ ...clip, pasteCount: nextPasteCount });

    const idMap = new Map<string, string>();
    const prefixFor = (t: BoardItem['type']) =>
      t === 'mindmap'
        ? 'mm'
        : t === 'sticky'
        ? 'stk'
        : t === 'text'
        ? 'txt'
        : t === 'list'
        ? 'lst'
        : t === 'table'
        ? 'tbl'
        : t === 'flow'
        ? 'flw'
        : t === 'code'
        ? 'code'
        : t === 'image'
        ? 'img'
        : t === 'video'
        ? 'vid'
        : 'link';

    for (const item of clip.items) {
      idMap.set(item.id, generateId(prefixFor(item.type)));
    }

    const topMindSet = new Set(clip.topMindMapIds);
    const targetMind =
      selectedIds.length === 1
        ? cur.items.find((i): i is MindMapNodeItem => i.id === selectedIds[0] && i.type === 'mindmap')
        : undefined;

    const stepOffset = nextPasteCount * 28;
    const center = getCanvasCenter();

    // Compute delta for free items (and unattached mindmap roots) if off-screen
    const freeOrTopItems = clip.items.filter(
      (i) => i.type !== 'mindmap' || (!targetMind && topMindSet.has(i.id))
    );
    let shiftX = stepOffset;
    let shiftY = stepOffset;
    if (freeOrTopItems.length > 0 && !targetMind) {
      const minX = Math.min(...freeOrTopItems.map((i) => i.x));
      const minY = Math.min(...freeOrTopItems.map((i) => i.y));
      const maxX = Math.max(...freeOrTopItems.map((i) => i.x + (i.width || 180)));
      const maxY = Math.max(...freeOrTopItems.map((i) => i.y + (i.height || 52)));
      const boxCx = (minX + maxX) / 2;
      const boxCy = (minY + maxY) / 2;
      // If source items are far outside current viewport (e.g. cross-board paste),
      // bring them cleanly to the current viewport center
      const distFromCenter = Math.hypot(boxCx - center.x, boxCy - center.y);
      if (distFromCenter > 560) {
        shiftX = Math.round(center.x - boxCx + (nextPasteCount - 1) * 24);
        shiftY = Math.round(center.y - boxCy + (nextPasteCount - 1) * 24);
      }
    }

    const newSelectionIds: string[] = [];
    let hasMindMap = false;

    const pastedItems: BoardItem[] = clip.items.map((item) => {
      const newId = idMap.get(item.id)!;
      if (item.type === 'mindmap') {
        hasMindMap = true;
        const isTop = topMindSet.has(item.id);
        const mappedParent =
          item.parentId && idMap.has(item.parentId) ? idMap.get(item.parentId)! : null;
        const effectiveParent = isTop && targetMind ? targetMind.id : mappedParent;

        const nextNode: MindMapNodeItem = {
          ...item,
          id: newId,
          parentId: effectiveParent,
          x: Math.round(item.x + shiftX),
          y: Math.round(item.y + shiftY),
          collapsed: isTop ? false : item.collapsed,
        };

        if (targetMind) {
          const targetDir =
            targetMind.parentId === null
              ? targetMind.direction || 'right'
              : targetMind.direction || 'right';
          nextNode.direction = targetDir;
          if (targetMind.parentId !== null) {
            nextNode.color = targetMind.color;
          }
        } else if (isTop) {
          // Ensure pasted unattached root stays a clean root
          nextNode.parentId = null;
        }

        if (isTop) newSelectionIds.push(newId);
        return nextNode;
      }

      newSelectionIds.push(newId);
      if (item.type === 'list') {
        return {
          ...item,
          id: newId,
          x: Math.round(item.x + shiftX),
          y: Math.round(item.y + shiftY),
          entries: item.entries.map((entry) => ({
            ...entry,
            id: generateId('le'),
          })),
        };
      }
      return {
        ...item,
        id: newId,
        x: Math.round(item.x + shiftX),
        y: Math.round(item.y + shiftY),
      };
    });

    const pastedConnectors: Connector[] = clip.connectors.map((c) => ({
      ...c,
      id: generateId('conn'),
      fromId: idMap.get(c.fromId) || c.fromId,
      toId: idMap.get(c.toId) || c.toId,
    }));

    // Auto-expand target mind map node if attaching under a collapsed parent
    const baseItems = targetMind
      ? cur.items.map((i) =>
          i.id === targetMind.id && i.type === 'mindmap' ? { ...i, collapsed: false } : i
        )
      : cur.items;

    const mergedItems = [...baseItems, ...pastedItems];
    const finalItems = hasMindMap
      ? keepMindMapWidths(mergedItems, autoLayoutMindMap(mergedItems))
      : mergedItems;

    commitChange(finalItems, [...cur.connectors, ...pastedConnectors]);
    setSelectedIds(newSelectionIds);
    return true;
  }, [selectedIds, commitChange, getCanvasCenter, readBoardClipboard, writeBoardClipboard]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.code === 'Space' && !isInput) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      // Shortcuts below must never steal keys from an input/textarea, including
      // browser zoom (Ctrl+0 / +/-) and native copy/paste/undo.
      if (isInput) return;

      if (e.ctrlKey || e.metaKey) {
        if (e.key === '0' || e.code === 'Digit0') {
          e.preventDefault();
          setZoomAt(1);
          return;
        }
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          setZoomAt(boardRef.current.viewport.zoom + 0.15);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          setZoomAt(boardRef.current.viewport.zoom - 0.15);
          return;
        }
      }

      const cur = boardRef.current;

      // Undo / Redo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      // Duplicate selected items (Ctrl/Cmd + D)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (selectedItemsList.length > 0) {
          duplicateItems(selectedItemsList);
        }
        return;
      }

      // Ctrl/Cmd + C / X / V are handled by native `copy`, `cut`, and `paste`
      // events below so `e.clipboardData` works synchronously with custom MIME types.

      // Select all visible items (Ctrl/Cmd + A)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(
          cur.items.filter((i) => !hiddenNodeIds.has(i.id)).map((i) => i.id)
        );
        setSelectedConnectorId(null);
        return;
      }

      if (e.key === 'Escape') {
        setSelectedId(null);
        setSelectedConnectorId(null);
        setConnectorSourceId(null);
        setEditingId(null);
        setExportMenuOpen(false);
        setTool('select');
        return;
      }

      // Tool shortcuts
      if (!e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') setTool('select');
        else if (k === 'h') setTool('hand');
        else if (k === 'm') setTool('mindmap');
        else if (k === 's') setTool('sticky');
        else if (k === 'k') setTool('list');
        else if (k === 'g') setTool('table');
        else if (k === 'r') setTool('flow');
        else if (k === 'd') setTool('code');
        else if (k === 't') setTool('text');
        else if (k === 'l') setTool('link');
        else if (k === 'c') setTool('connector');
        else if (k === 'f') handleFitScreen();
        else if (k === '?') setShowHelp((v) => !v);
      }

      // Arrow keys: Mindmap navigation OR nudge selected non-mindmap items
      if (
        selectedIds.length > 0 &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        if (selectedIds.length === 1) {
          const item = cur.items.find((i) => i.id === selectedIds[0]);
          if (item?.type === 'mindmap') {
            e.preventDefault();
            const visibleNodes = cur.items.filter(
              (i): i is MindMapNodeItem => i.type === 'mindmap' && !hiddenNodeIds.has(i.id)
            );
            const children = visibleNodes.filter((n) => n.parentId === item.id);
            const siblings = item.parentId
              ? visibleNodes.filter(
                  (n) => n.parentId === item.parentId && n.direction === item.direction
                )
              : [];

            if (e.key === 'ArrowRight') {
              if (item.parentId === null) {
                const rightChild = children.find((c) => c.direction !== 'left');
                if (rightChild) setSelectedId(rightChild.id);
              } else if (item.direction === 'left') {
                setSelectedId(item.parentId);
              } else if (children.length > 0) {
                setSelectedId(children[0].id);
              }
            } else if (e.key === 'ArrowLeft') {
              if (item.parentId === null) {
                const leftChild = children.find((c) => c.direction === 'left');
                if (leftChild) setSelectedId(leftChild.id);
              } else if (item.direction !== 'left') {
                setSelectedId(item.parentId);
              } else if (children.length > 0) {
                setSelectedId(children[0].id);
              }
            } else if (e.key === 'ArrowUp' && siblings.length > 1) {
              const idx = siblings.findIndex((s) => s.id === item.id);
              if (idx > 0) setSelectedId(siblings[idx - 1].id);
            } else if (e.key === 'ArrowDown' && siblings.length > 1) {
              const idx = siblings.findIndex((s) => s.id === item.id);
              if (idx >= 0 && idx < siblings.length - 1) setSelectedId(siblings[idx + 1].id);
            }
            return;
          }
        }

        // Nudge selected free items
        const hasNonMindMap = selectedItemsList.some((i) => i.type !== 'mindmap');
        if (hasNonMindMap) {
          e.preventDefault();
          const step = e.shiftKey ? 16 : 4;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const selSet = new Set(selectedIds);
          commitChange(
            cur.items.map((i) =>
              selSet.has(i.id) && i.type !== 'mindmap'
                ? { ...i, x: i.x + dx, y: i.y + dy }
                : i
            )
          );
          return;
        }
      }

      // MindMap & Item shortcuts
      if (selectedIds.length > 0) {
        if (selectedIds.length === 1) {
          const item = cur.items.find((i) => i.id === selectedIds[0]);
          if (item?.type === 'mindmap') {
            if (e.key === 'Tab') {
              e.preventDefault();
              addMindMapChild(item);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              addMindMapSibling(item);
              return;
            }
          }
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          deleteItems(selectedIds);
        }
      } else if (selectedConnectorId && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        commitChange(
          cur.items,
          cur.connectors.filter((c) => c.id !== selectedConnectorId)
        );
        setSelectedConnectorId(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    // A lost keyup (Alt+Tab, window blur, tab hidden) must not leave the canvas
    // stuck in pan mode forever.
    const releaseSpace = () => setSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseSpace);
    document.addEventListener('visibilitychange', releaseSpace);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseSpace);
      document.removeEventListener('visibilitychange', releaseSpace);
    };
  }, [
    selectedIds,
    selectedItemsList,
    selectedConnectorId,
    hiddenNodeIds,
    handleUndo,
    handleRedo,
    handleFitScreen,
    setZoomAt,
    setSelectedId,
    addMindMapChild,
    addMindMapSibling,
    duplicateItems,
    deleteItems,
    commitChange,
    onNotify,
  ]);

  // Global Copy / Cut / Paste handlers (synchronous ClipboardEvent with custom MIME + OS fallback)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      );
    };

    const onCopy = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (copySelection(false, e.clipboardData)) {
        e.preventDefault();
      }
    };

    const onCut = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (copySelection(true, e.clipboardData)) {
        e.preventDefault();
      }
    };

    const onPaste = async (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;

      const boardClip = readBoardClipboard();
      const hasWBoardMime = Boolean(e.clipboardData?.types?.includes('application/x-wboard'));
      if (hasWBoardMime && boardClip) {
        e.preventDefault();
        pasteBoardClipboard();
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      const curBoardForPaste = boardRef.current;
      const selectedMindForPaste =
        selectedIds.length === 1
          ? curBoardForPaste.items.find(
              (i): i is MindMapNodeItem => i.id === selectedIds[0] && i.type === 'mindmap'
            )
          : undefined;

      for (const clipItem of Array.from(items)) {
        if (clipItem.type.startsWith('image/')) {
          const file = clipItem.getAsFile();
          if (file) {
            try {
              const { dataUrl } = await compressImageFile(file);
              if (selectedMindForPaste) {
                const next = boardRef.current.items.map((i) =>
                  i.id === selectedMindForPaste.id && i.type === 'mindmap'
                    ? {
                        ...i,
                        media: [
                          ...(i.media || []),
                          { id: generateId('med'), kind: 'image' as const, url: dataUrl, title: '粘贴的图片' },
                        ],
                      }
                    : i
                );
                commitChange(autoLayoutMindMap(next));
                onNotify?.('已粘贴图片到思维导图节点', 'success');
                return;
              }
              const targetW = 416;
              const targetH = 234;
              const center = getCanvasCenter();
              const imgItem: BoardItem = {
                id: generateId('img'),
                type: 'image',
                x: Math.round(center.x - targetW / 2),
                y: Math.round(center.y - targetH / 2),
                width: targetW,
                height: targetH,
                url: dataUrl,
                caption: '粘贴的图片',
              };
              commitChange([...boardRef.current.items, imgItem]);
              setSelectedId(imgItem.id);
            } catch {
              onNotify?.('图片读取失败，请重试或换一张图片', 'error');
            }
            return;
          }
        }
      }

      const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();
      const rawText = e.clipboardData?.getData('text/plain') || '';
      const text = norm(rawText);

      // Fallback match if custom MIME was stripped (normalize CRLF vs LF for multi-node outlines)
      if (boardClip && (!text || text === norm(boardClip.plainSummary))) {
        e.preventDefault();
        pasteBoardClipboard();
        return;
      }

      if (!text) return;

      const ytId = extractYouTubeId(text);
      if (ytId) {
        if (selectedMindForPaste) {
          const next = boardRef.current.items.map((i) =>
            i.id === selectedMindForPaste.id && i.type === 'mindmap'
              ? {
                  ...i,
                  media: [
                    ...(i.media || []),
                    {
                      id: generateId('med'),
                      kind: 'video' as const,
                      url: text,
                      youtubeId: ytId,
                      title: 'YouTube 视频',
                    },
                  ],
                }
              : i
          );
          commitChange(autoLayoutMindMap(next));
          onNotify?.('已识别并添加 YouTube 视频到节点', 'success');
          return;
        }
        const center = getCanvasCenter();
        const vidItem: BoardItem = {
          id: generateId('vid'),
          type: 'video',
          x: Math.round(center.x - 220),
          y: Math.round(center.y - 136),
          width: 440,
          height: 272,
          url: text,
          youtubeId: ytId,
          title: 'YouTube 视频',
        };
        commitChange([...boardRef.current.items, vidItem]);
        setSelectedId(vidItem.id);
        return;
      }

      if (isImageUrl(text)) {
        if (selectedMindForPaste) {
          const next = boardRef.current.items.map((i) =>
            i.id === selectedMindForPaste.id && i.type === 'mindmap'
              ? {
                  ...i,
                  media: [...(i.media || []), { id: generateId('med'), kind: 'image' as const, url: text }],
                }
              : i
          );
          commitChange(autoLayoutMindMap(next));
          onNotify?.('已识别并添加图片到节点', 'success');
          return;
        }
        const center = getCanvasCenter();
        const imgItem: BoardItem = {
          id: generateId('img'),
          type: 'image',
          x: Math.round(center.x - 208),
          y: Math.round(center.y - 117),
          width: 416,
          height: 234,
          url: text,
        };
        commitChange([...boardRef.current.items, imgItem]);
        setSelectedId(imgItem.id);
        return;
      }

      if (isDirectVideoUrl(text)) {
        if (selectedMindForPaste) {
          const next = boardRef.current.items.map((i) =>
            i.id === selectedMindForPaste.id && i.type === 'mindmap'
              ? {
                  ...i,
                  media: [
                    ...(i.media || []),
                    { id: generateId('med'), kind: 'video' as const, url: text, youtubeId: null, title: '视频' },
                  ],
                }
              : i
          );
          commitChange(autoLayoutMindMap(next));
          onNotify?.('已识别并添加视频到节点', 'success');
          return;
        }
        const center = getCanvasCenter();
        const vidItem: BoardItem = {
          id: generateId('vid'),
          type: 'video',
          x: Math.round(center.x - 220),
          y: Math.round(center.y - 136),
          width: 440,
          height: 272,
          url: text,
          youtubeId: null,
          title: '视频链接',
        };
        commitChange([...boardRef.current.items, vidItem]);
        setSelectedId(vidItem.id);
        return;
      }

      // A plain web address (not a YouTube / image / direct-video URL) becomes
      // a clickable bookmark card, or attaches as a clickable link on a selected mindmap node.
      const siteUrl = normalizeSiteUrl(text);
      if (siteUrl) {
        if (selectedMindForPaste) {
          const isDefaultLabel = ['中心主题', '分支主题', '新分支节点', '空白节点', ''].includes(
            selectedMindForPaste.text.trim()
          );
          const next = boardRef.current.items.map((i) =>
            i.id === selectedMindForPaste.id && i.type === 'mindmap'
              ? {
                  ...i,
                  link: siteUrl,
                  text: isDefaultLabel ? getSiteHostname(siteUrl) : i.text,
                }
              : i
          );
          commitChange(autoLayoutMindMap(next));
          onNotify?.('已为思维导图节点添加网站链接', 'success');
          return;
        }
        const center = getCanvasCenter();
        const linkItem: BoardItem = {
          id: generateId('link'),
          type: 'link',
          x: Math.round(center.x - 140),
          y: Math.round(center.y - 34),
          width: 280,
          height: 68,
          url: siteUrl,
          title: getSiteHostname(siteUrl),
          siteName: getSiteHostname(siteUrl),
        };
        commitChange([...boardRef.current.items, linkItem]);
        setSelectedId(linkItem.id);
        return;
      }

      const htmlText = e.clipboardData?.getData('text/html') || '';
      const parsedTable = parseTableFromClipboard(text, htmlText);
      if (parsedTable && parsedTable.rows.length > 0) {
        e.preventDefault();
        const colCount = parsedTable.rows[0].length;
        const width = computeAdaptiveTableWidth(parsedTable.rows);
        const center = getCanvasCenter();
        const newTable: BoardItem = {
          id: generateId('tbl'),
          type: 'table',
          x: Math.round(center.x - width / 2),
          y: Math.round(center.y - 80),
          width,
          title: '',
          color: 'purple',
          hasHeaderRow: parsedTable.hasHeaderRow,
          striped: false,
          rows: parsedTable.rows,
        };
        commitChange([...boardRef.current.items, newTable]);
        setSelectedId(newTable.id);
        onNotify?.(`已粘贴 ${parsedTable.rows.length}×${colCount} 表格`, 'success');
        return;
      }

      // Paste one or multiple fenced Markdown code blocks (```lang ... ```)
      const trimmedPaste = text.trim();
      const fencedRe = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)\r?\n```/g;
      const fencedMatches = Array.from(trimmedPaste.matchAll(fencedRe));
      const onlyFencedContent =
        fencedMatches.length > 0 &&
        trimmedPaste.replace(fencedRe, '').trim().length === 0;
      if (onlyFencedContent) {
        e.preventDefault();
        const center = getCanvasCenter();
        const normalizeLang = (rawLang: string) => {
          const l = (rawLang || 'typescript').toLowerCase();
          if (l === 'ts') return 'typescript';
          if (l === 'js') return 'javascript';
          if (l === 'py') return 'python';
          if (l === 'sh' || l === 'shell') return 'bash';
          return l;
        };
        let cursorY = Math.round(center.y - 90);
        const createdCodes: CodeBlockItem[] = fencedMatches.map((m) => {
          const codeText = m[2];
          const item: CodeBlockItem = {
            id: generateId('code'),
            type: 'code',
            x: Math.round(center.x - 240),
            y: cursorY,
            width: 480,
            code: codeText,
            language: normalizeLang(m[1]),
            showLineNumbers: true,
            wrapLines: false,
          };
          cursorY += Math.max(140, 72 + codeText.split('\n').length * 20);
          return item;
        });
        commitChange([...boardRef.current.items, ...createdCodes]);
        setSelectedIds(createdCodes.map((c) => c.id));
        onNotify?.(
          createdCodes.length > 1
            ? `已粘贴 ${createdCodes.length} 个代码块`
            : '已粘贴代码块',
          'success'
        );
        return;
      }

      const curBoard = boardRef.current;
      const targetMind =
        selectedIds.length === 1
          ? curBoard.items.find(
              (i): i is MindMapNodeItem => i.id === selectedIds[0] && i.type === 'mindmap'
            )
          : undefined;
      const parsedOutline = parseOutlineItems(text, htmlText, Boolean(targetMind));
      if (parsedOutline && parsedOutline.length > 0) {
        e.preventDefault();
        const center = getCanvasCenter();
        let originX = targetMind ? targetMind.x + targetMind.width + 60 : center.x - 90;
        let originY = targetMind ? targetMind.y : center.y - 40;
        if (!targetMind) {
          const nearbyRoot = curBoard.items.some(
            (i) =>
              i.type === 'mindmap' &&
              i.parentId === null &&
              Math.abs(i.x - originX) < 180 &&
              Math.abs(i.y - originY) < 100
          );
          if (nearbyRoot) originY += 180;
        }
        const { nodes: newNodes, topIds } = buildMindMapNodesFromOutline(
          parsedOutline,
          originX,
          originY,
          targetMind
        );
        const baseItems = targetMind
          ? curBoard.items.map((i) =>
              i.id === targetMind.id && i.type === 'mindmap' ? { ...i, collapsed: false } : i
            )
          : curBoard.items;
        const merged = [...baseItems, ...newNodes];
        const next = keepMindMapWidths(merged, autoLayoutMindMap(merged));
        commitChange(next);
        setSelectedIds(topIds);
        onNotify?.(`已粘贴 ${newNodes.length} 个导图节点`, 'info');
        return;
      }

      const center = getCanvasCenter();
      const lines = text.split('\n');
      const maxLen = Math.max(...lines.map((l) => l.length), 10);
      const estWidth = Math.min(540, Math.max(240, maxLen * 13 + 32));
      const txtItem: TextItem = {
        id: generateId('txt'),
        type: 'text',
        x: Math.round(center.x - estWidth / 2),
        y: Math.round(center.y - 30),
        width: estWidth,
        text,
        fontSize: 'md',
        bold: false,
        color: '#1E293B',
      };
      commitChange([...boardRef.current.items, txtItem]);
      setSelectedId(txtItem.id);
    };

    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
    };
  }, [commitChange, getCanvasCenter, onNotify, setSelectedId, copySelection, readBoardClipboard, pasteBoardClipboard, selectedIds]);

  // Keep latest callbacks in refs for passive: false wheel and window drag listeners
  const handlersRef = useRef({
    onUpdateBoard,
    setZoomAt,
    screenToCanvas,
    commitChange,
    pushSnapshot,
    hiddenNodeIds,
  });
  useEffect(() => {
    handlersRef.current = {
      onUpdateBoard,
      setZoomAt,
      screenToCanvas,
      commitChange,
      pushSnapshot,
      hiddenNodeIds,
    };
  }, [onUpdateBoard, setZoomAt, screenToCanvas, commitChange, pushSnapshot, hiddenNodeIds]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = boardRef.current;
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        handlersRef.current.setZoomAt(b.viewport.zoom * factor, e.clientX, e.clientY);
      } else {
        handlersRef.current.onUpdateBoard({
          ...b,
          viewport: {
            ...b.viewport,
            x: b.viewport.x - e.deltaX,
            y: b.viewport.y - e.deltaY,
          },
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Canvas pointer down
  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    setExportMenuOpen(false);
    if (
      e.button === 1 ||
      spacePressed ||
      tool === 'hand' ||
      (e.pointerType === 'touch' && tool === 'select')
    ) {
      e.preventDefault();
      if (e.pointerType === 'touch' && tool === 'select') {
        setSelectedIds([]);
        setSelectedConnectorId(null);
        setEditingId(null);
      }
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: board.viewport.x,
        origY: board.viewport.y,
      };
      setCursorLock('grabbing');
      return;
    }

    if (e.button !== 0) return;

    const pos = screenToCanvas(e.clientX, e.clientY);

    if (tool === 'mindmap') {
      e.preventDefault();
      const baseRoot: MindMapNodeItem = {
        id: generateId('mm'),
        type: 'mindmap',
        parentId: null,
        x: 0,
        y: Math.round(pos.y - 24),
        width: 120,
        text: '中心主题',
        color: 'purple',
      };
      const rootW = estimateNodeWidth(baseRoot);
      const newRoot: MindMapNodeItem = {
        ...baseRoot,
        x: Math.round(pos.x - rootW / 2),
        width: rootW,
      };
      commitChange([...board.items, newRoot]);
      setSelectedId(newRoot.id);
      preEditSnapshotRef.current = null;
      editStartedAtRef.current = Date.now();
      setEditingId(newRoot.id);
      setTool('select');
      return;
    }

    if (tool === 'sticky') {
      e.preventDefault();
      const colors: StickyColor[] = ['yellow', 'pink', 'blue', 'green', 'purple', 'orange'];
      const stickyCount = board.items.filter((i) => i.type === 'sticky').length;
      const newSticky: StickyNoteItem = {
        id: generateId('stk'),
        type: 'sticky',
        x: Math.round(pos.x - 140),
        y: Math.round(pos.y - 105),
        width: 280,
        height: 210,
        text: '',
        color: colors[stickyCount % colors.length],
        fontSize: 'auto',
      };
      commitChange([...board.items, newSticky]);
      setSelectedId(newSticky.id);
      preEditSnapshotRef.current = null;
      editStartedAtRef.current = Date.now();
      setEditingId(newSticky.id);
      setTool('select');
      return;
    }

    if (tool === 'list') {
      e.preventDefault();
      const colors: ListCardColor[] = ['purple', 'blue', 'green', 'amber', 'rose', 'slate'];
      const listCount = board.items.filter((i) => i.type === 'list').length;
      const newList: ListItem = {
        id: generateId('lst'),
        type: 'list',
        x: Math.round(pos.x - 140),
        y: Math.round(pos.y - 60),
        width: 280,
        title: '待办清单',
        listType: 'checklist',
        color: colors[listCount % colors.length],
        entries: [
          { id: generateId('le'), text: '第一项任务', checked: false },
          { id: generateId('le'), text: '第二项任务', checked: false },
          { id: generateId('le'), text: '', checked: false },
        ],
      };
      commitChange([...board.items, newList]);
      setSelectedId(newList.id);
      setTool('select');
      return;
    }

    if (tool === 'table') {
      e.preventDefault();
      const colors: ListCardColor[] = ['purple', 'blue', 'green', 'amber', 'rose', 'slate'];
      const tableCount = board.items.filter((i) => i.type === 'table').length;
      const newTable: TableItem = {
        id: generateId('tbl'),
        type: 'table',
        x: Math.round(pos.x - 210),
        y: Math.round(pos.y - 80),
        width: 420,
        title: '',
        color: colors[tableCount % colors.length],
        hasHeaderRow: true,
        striped: false,
        rows: [
          ['列 1', '列 2', '列 3'],
          ['', '', ''],
          ['', '', ''],
        ],
      };
      commitChange([...board.items, newTable]);
      setSelectedId(newTable.id);
      setTool('select');
      return;
    }

    if (tool === 'flow') {
      e.preventDefault();
      const newFlow: FlowItem = {
        id: generateId('flw'),
        type: 'flow',
        x: Math.round(pos.x - 80),
        y: Math.round(pos.y - 32),
        width: 160,
        height: 64,
        shape: 'rounded',
        text: '流程节点',
        color: 'blue',
        filled: false,
      };
      commitChange([...board.items, newFlow]);
      setSelectedId(newFlow.id);
      setTool('select');
      return;
    }

    if (tool === 'code') {
      e.preventDefault();
      const newCode: CodeBlockItem = {
        id: generateId('code'),
        type: 'code',
        x: Math.round(pos.x - 240),
        y: Math.round(pos.y - 80),
        width: 480,
        code: '',
        language: 'typescript',
        showLineNumbers: true,
        wrapLines: false,
      };
      commitChange([...board.items, newCode]);
      setSelectedId(newCode.id);
      setTool('select');
      return;
    }

    if (tool === 'text') {
      e.preventDefault();
      const newText: TextItem = {
        id: generateId('txt'),
        type: 'text',
        x: Math.round(pos.x - 10),
        y: Math.round(pos.y - 16),
        width: 260,
        text: '',
        fontSize: 'lg',
        bold: false,
        color: '#1E293B',
      };
      commitChange([...board.items, newText]);
      setSelectedId(newText.id);
      preEditSnapshotRef.current = null;
      editStartedAtRef.current = Date.now();
      setEditingId(newText.id);
      setTool('select');
      return;
    }

    if (tool === 'image' || tool === 'video' || tool === 'link') {
      setMediaModal({ mode: tool, canvasPos: pos });
      setTool('select');
      return;
    }

    setSelectedIds([]);
    setSelectedConnectorId(null);
    setConnectorSourceId(null);
    setEditingId(null);
    if (tool === 'select') {
      dragRef.current = {
        kind: 'marquee',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pos.x,
        origY: pos.y,
      };
      setSelectionBox({ startX: pos.x, startY: pos.y, curX: pos.x, curY: pos.y });
    }
  };

  // Double-click empty canvas -> Quick insert text
  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    if (readOnly) return;
    if (e.target !== e.currentTarget) return;
    if (tool !== 'select') return;
    const pos = screenToCanvas(e.clientX, e.clientY);
    const newText: TextItem = {
      id: generateId('txt'),
      type: 'text',
      x: Math.round(pos.x - 10),
      y: Math.round(pos.y - 16),
      width: 260,
      text: '',
      fontSize: 'lg',
      bold: false,
      color: '#1E293B',
    };
    commitChange([...board.items, newText]);
    setSelectedId(newText.id);
    preEditSnapshotRef.current = null;
    editStartedAtRef.current = Date.now();
    setEditingId(newText.id);
  };

  // Window pointermove / pointerup registered ONCE — zero listener churn during drag
  useEffect(() => {
    /** Only touch React state when an indicator actually changed. */
    const setGuide = (
      x: { pos: number; from: number; to: number } | undefined,
      y: { pos: number; from: number; to: number } | undefined
    ) => {
      const key =
        !x && !y
          ? ''
          : `${x ? `${x.pos}:${x.from}:${x.to}` : ''}|${y ? `${y.pos}:${y.from}:${y.to}` : ''}`;
      if (key === lastGuideKeyRef.current) return;
      lastGuideKeyRef.current = key;
      setAlignGuides(key ? { x, y } : null);
    };
    const setPlan = (plan: SiblingDrop | null) => {
      const key = plan
        ? `${plan.parentId}:${plan.direction}:${plan.index}:${Math.round(plan.ghostX)}:${Math.round(plan.ghostY)}`
        : '';
      if (key === lastPlanKeyRef.current) return;
      lastPlanKeyRef.current = key;
      setSiblingDrop(plan);
    };
    const setSnap = (snap: typeof snapTarget) => {
      const key = snap
        ? `${snap.targetId}:${snap.direction}:${Math.round(snap.ghostX)}:${Math.round(snap.ghostY)}`
        : '';
      if (key === lastSnapKeyRef.current) return;
      lastSnapKeyRef.current = key;
      setSnapTarget(snap);
    };

    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;

      const cur = boardRef.current;
      const { onUpdateBoard: update, screenToCanvas: toCanvas, hiddenNodeIds: hidden } =
        handlersRef.current;

      // A press is not a drag until the pointer has travelled far enough.
      // Panning activates immediately (zero dead-zone lag) for 1:1 tracking.
      if (!d.activated) {
        const totalDx = e.clientX - d.startClientX;
        const totalDy = e.clientY - d.startClientY;
        if (d.kind !== 'pan' && Math.hypot(totalDx, totalDy) < DRAG_START_THRESHOLD_PX) return;
        d.activated = true;
        d.moved = true;
        if (d.kind === 'item' || d.kind === 'resize') setIsDragging(true);
        if (d.kind === 'item' || d.kind === 'pan') {
          setCursorLock('grabbing');
        } else if (d.kind === 'resize') {
          const targetItem = cur.items.find((i) => i.id === d.itemId);
          const isWidthOnly =
            targetItem?.type === 'text' ||
            targetItem?.type === 'list' ||
            targetItem?.type === 'table' ||
            targetItem?.type === 'code';
          setCursorLock(isWidthOnly ? 'ew-resize' : 'nwse-resize');
        } else if (d.kind === 'marquee') {
          setCursorLock('crosshair');
        }
      }

      const panDx = e.clientX - d.startClientX;
      const panDy = e.clientY - d.startClientY;
      let dx = panDx / cur.viewport.zoom;
      let dy = panDy / cur.viewport.zoom;

      if (d.kind === 'pan') {
        const nextVp = {
          x: d.origX + panDx,
          y: d.origY + panDy,
          zoom: cur.viewport.zoom,
        };
        liveViewportRef.current = nextVp;
        if (panRafRef.current === null) {
          panRafRef.current = window.requestAnimationFrame(() => {
            panRafRef.current = null;
            const vp = liveViewportRef.current;
            if (!vp) return;
            if (worldLayerRef.current) {
              worldLayerRef.current.style.transform = `translate3d(${vp.x}px, ${vp.y}px, 0) scale(${vp.zoom})`;
            }
            if (canvasBgRef.current) {
              const gs = 24 * vp.zoom;
              canvasBgRef.current.style.backgroundSize = `${gs}px ${gs}px`;
              canvasBgRef.current.style.backgroundPosition = `${vp.x}px ${vp.y}px`;
            }
          });
        }
      } else if (d.kind === 'item' && d.itemId) {
        const draggedItem = cur.items.find((i) => i.id === d.itemId);

        if (draggedItem && draggedItem.type !== 'mindmap' && !d.subtreeOrigPositions) {
          let nextX = Math.round(d.origX + dx);
          let nextY = Math.round(d.origY + dy);
          const dragW = draggedItem.width || 180;
          const dragH = estimateItemHeight(draggedItem);
          const threshold = 7;

          let bestDx = threshold + 1;
          let guideX: { pos: number; from: number; to: number } | undefined;
          let bestDy = threshold + 1;
          let guideY: { pos: number; from: number; to: number } | undefined;

          for (const other of cur.items) {
            if (other.id === draggedItem.id || other.type === 'mindmap') continue;
            const otherW = other.width || 180;
            const otherH = estimateItemHeight(other);

            // X-axis: left, center, right alignment
            const xPairs: [number, number][] = [
              [nextX, other.x],
              [nextX + dragW / 2, other.x + otherW / 2],
              [nextX + dragW, other.x + otherW],
            ];
            for (const [dragAnchor, targetPos] of xPairs) {
              const diff = Math.abs(dragAnchor - targetPos);
              if (diff <= threshold && diff < bestDx) {
                bestDx = diff;
                nextX = Math.round(nextX + (targetPos - dragAnchor));
                guideX = {
                  pos: Math.round(targetPos),
                  from: Math.min(nextY, other.y) - 16,
                  to: Math.max(nextY + dragH, other.y + otherH) + 16,
                };
              }
            }

            // Y-axis: top, middle, bottom alignment
            const yPairs: [number, number][] = [
              [nextY, other.y],
              [nextY + dragH / 2, other.y + otherH / 2],
              [nextY + dragH, other.y + otherH],
            ];
            for (const [dragAnchor, targetPos] of yPairs) {
              const diff = Math.abs(dragAnchor - targetPos);
              if (diff <= threshold && diff < bestDy) {
                bestDy = diff;
                nextY = Math.round(nextY + (targetPos - dragAnchor));
                guideY = {
                  pos: Math.round(targetPos),
                  from: Math.min(nextX, other.x) - 16,
                  to: Math.max(nextX + dragW, other.x + otherW) + 16,
                };
              }
            }
          }
          dx = nextX - d.origX;
          dy = nextY - d.origY;
          setGuide(guideX, guideY);
        } else {
          setGuide(undefined, undefined);
        }

        if (d.isMindMapMerge && draggedItem && draggedItem.type === 'mindmap') {
          const curX = Math.round(d.origX + dx);
          const curY = Math.round(d.origY + dy);
          const dragH = estimateNodeHeight(draggedItem);
          const dragCy = curY + dragH / 2;
          const ptr = toCanvas(e.clientX, e.clientY);

          // Same-level insertion/sorting takes precedence over re-parenting.
          const plan = computeSiblingDrop(
            cur.items,
            preDragSnapshotRef.current?.items,
            draggedItem,
            d.mergeTopIds,
            curX,
            dragCy,
            ptr.x,
            ptr.y,
            hidden,
            d.excludeSnapIds
          );

          if (plan) {
            siblingDropRef.current = plan;
            setPlan(plan);
            snapTargetRef.current = null;
            setSnap(null);
          } else {
            siblingDropRef.current = null;
            setPlan(null);

            let bestId: string | null = null;
            let bestDist = Infinity;
            let bestDir: 'left' | 'right' = 'right';

            for (const candidate of cur.items) {
              if (
                candidate.type !== 'mindmap' ||
                hidden.has(candidate.id) ||
                d.excludeSnapIds?.has(candidate.id)
              ) {
                continue;
              }
              const candH = estimateNodeHeight(candidate);
              const candCx = candidate.x + candidate.width / 2;
              const candRight = candidate.x + candidate.width;
              const candDir: 'left' | 'right' =
                candidate.parentId === null
                  ? ptr.x < candCx
                    ? 'left'
                    : 'right'
                  : candidate.direction || 'right';

              const isSameParentSameSide =
                candidate.id === draggedItem.parentId &&
                candDir === (draggedItem.direction || 'right');
              if (isSameParentSameSide) continue;

              // Strict Whimsical-style trigger: only nest under a node when the
              // pointer hovers on it OR the dragged node's anchor enters its
              // outward child-expansion port (never randomly below/above it!).
              const pointerOnNode =
                ptr.x >= candidate.x - 10 &&
                ptr.x <= candRight + 10 &&
                ptr.y >= candidate.y - 10 &&
                ptr.y <= candidate.y + candH + 10;

              let inChildPort = false;
              if (candidate.parentId === null) {
                // Root allows left or right side within 150px
                const distToRoot = pointToRectDistance(
                  ptr.x,
                  ptr.y,
                  candidate.x,
                  candidate.y,
                  candidate.width,
                  candH
                );
                inChildPort = distToRoot <= 150;
              } else {
                const rowAligned =
                  (dragCy >= candidate.y - 22 && dragCy <= candidate.y + candH + 22) ||
                  (ptr.y >= candidate.y - 18 && ptr.y <= candidate.y + candH + 18);
                if (rowAligned) {
                  if (candDir === 'right') {
                    inChildPort =
                      (curX >= candRight - 16 && curX <= candRight + 125) ||
                      (ptr.x >= candRight - 10 && ptr.x <= candRight + 120);
                  } else {
                    const dragRight = curX + draggedItem.width;
                    inChildPort =
                      (dragRight <= candidate.x + 16 && dragRight >= candidate.x - 125) ||
                      (ptr.x <= candidate.x + 10 && ptr.x >= candidate.x - 120);
                  }
                }
              }

              if (!pointerOnNode && !inChildPort) continue;

              const dist = pointToRectDistance(
                ptr.x,
                ptr.y,
                candidate.x,
                candidate.y,
                candidate.width,
                candH
              );
              const score = pointerOnNode ? dist * 0.6 : dist;
              if (score < bestDist) {
                bestDist = score;
                bestId = candidate.id;
                bestDir = candDir;
              }
            }

          let nextSnap: typeof snapTarget = null;
          if (bestId) {
            const targetNode = cur.items.find(
              (i): i is MindMapNodeItem => i.id === bestId && i.type === 'mindmap'
            );
            if (targetNode) {
              const topIds = d.mergeTopIds && d.mergeTopIds.length > 0 ? d.mergeTopIds : [draggedItem.id];
              const topSet = new Set(topIds);
              const nextColor: NodeColor =
                targetNode.parentId === null ? draggedItem.color : targetNode.color;
              const simInput = cur.items.map((it) => {
                if (it.id === targetNode.id && it.type === 'mindmap') {
                  return { ...it, collapsed: false };
                }
                if (it.type === 'mindmap' && topSet.has(it.id)) {
                  return {
                    ...it,
                    parentId: targetNode.id,
                    direction: bestDir,
                    color: targetNode.parentId === null ? it.color : nextColor,
                  };
                }
                if (it.type === 'mindmap' && d.excludeSnapIds?.has(it.id)) {
                  return {
                    ...it,
                    direction: bestDir,
                    color: targetNode.parentId === null ? it.color : nextColor,
                  };
                }
                return it;
              });
              const simulated = keepMindMapWidths(cur.items, autoLayoutMindMap(simInput));
              const layoutOverrides: Record<string, { x: number; y: number }> = {};
              for (const it of simulated) {
                if (
                  it.type === 'mindmap' &&
                  !topSet.has(it.id) &&
                  !(d.excludeSnapIds?.has(it.id) ?? false)
                ) {
                  layoutOverrides[it.id] = { x: it.x, y: it.y };
                }
              }
              const placed = simulated.find(
                (it): it is MindMapNodeItem =>
                  it.id === draggedItem.id && it.type === 'mindmap'
              );
              if (placed) {
                const isLevel1 = targetNode.parentId === null;
                const extraGhosts: GhostBox[] = simulated
                  .filter(
                    (it): it is MindMapNodeItem =>
                      it.type === 'mindmap' && topSet.has(it.id) && it.id !== draggedItem.id
                  )
                  .map((it) => {
                    const orig =
                      cur.items.find((o): o is MindMapNodeItem => o.id === it.id && o.type === 'mindmap') ||
                      it;
                    return {
                      x: it.x,
                      y: it.y,
                      width: it.width,
                      height: estimateNodeHeight(it),
                      borderRadius: NODE_SHAPES[orig.shape || 'rounded'].radius,
                      fontSize: orig.fontSize || 14,
                      fontWeight: orig.bold ? 700 : isLevel1 ? 600 : 500,
                      emoji: orig.emoji,
                      text: orig.text || '节点',
                      stroke:
                        NODE_COLORS[
                          targetNode.parentId === null ? orig.color : targetNode.color
                        ]?.stroke || '#8B5CF6',
                    };
                  });
                nextSnap = {
                  targetId: bestId,
                  direction: bestDir,
                  ghostX: placed.x,
                  ghostY: placed.y,
                  ghostWidth: placed.width,
                  ghostHeight: estimateNodeHeight(placed),
                  borderRadius: NODE_SHAPES[draggedItem.shape || 'rounded'].radius,
                  fontSize: draggedItem.fontSize || 14,
                  fontWeight: draggedItem.bold ? 700 : isLevel1 ? 600 : 500,
                  emoji: draggedItem.emoji,
                  text: draggedItem.text || '节点',
                  stroke:
                    NODE_COLORS[
                      targetNode.parentId === null ? draggedItem.color : targetNode.color
                    ]?.stroke || '#8B5CF6',
                  mergeCount: topIds.length > 1 ? topIds.length : undefined,
                  extraGhosts: extraGhosts.length > 0 ? extraGhosts : undefined,
                  layoutOverrides,
                };
              }
            }
          }
          snapTargetRef.current = nextSnap
            ? { targetId: nextSnap.targetId, direction: nextSnap.direction }
            : null;
          setSnap(nextSnap);
          }
        }

        update({
          ...cur,
          items: cur.items.map((item) => {
            if (d.subtreeOrigPositions && d.subtreeOrigPositions.has(item.id)) {
              const orig = d.subtreeOrigPositions.get(item.id)!;
              return { ...item, x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) };
            }
            if (item.id === d.itemId) {
              return { ...item, x: Math.round(d.origX + dx), y: Math.round(d.origY + dy) };
            }
            return item;
          }),
        });
      } else if (d.kind === 'marquee') {
        const curPos = toCanvas(e.clientX, e.clientY);
        const minX = Math.min(d.origX, curPos.x);
        const minY = Math.min(d.origY, curPos.y);
        const maxX = Math.max(d.origX, curPos.x);
        const maxY = Math.max(d.origY, curPos.y);
        setSelectionBox({ startX: d.origX, startY: d.origY, curX: curPos.x, curY: curPos.y });

        if (maxX - minX > 4 || maxY - minY > 4) {
          const hitIds: string[] = [];
          for (const item of cur.items) {
            if (hidden.has(item.id)) continue;
            const h = estimateItemHeight(item);
            const intersects =
              item.x <= maxX &&
              item.x + item.width >= minX &&
              item.y <= maxY &&
              item.y + h >= minY;
            if (intersects) hitIds.push(item.id);
          }
          setSelectedIds(hitIds);
        }
      } else if (d.kind === 'resize' && d.itemId) {
        update({
          ...cur,
          items: cur.items.map((item) => {
            if (item.id !== d.itemId) return item;
            if (item.type === 'video') {
              const nextW = Math.max(240, Math.round((d.origW || 440) + dx));
              // Maintain 16:9 aspect ratio by default; hold Shift for free resize
              const nextH = e.shiftKey
                ? Math.max(135, Math.round((d.origH || 248) + dy))
                : Math.round(nextW * (9 / 16));
              return { ...item, width: nextW, height: nextH };
            }
            const minW =
              item.type === 'code'
                ? 260
                : item.type === 'table'
                ? 240
                : item.type === 'flow' || item.type === 'image'
                ? 80
                : 150;
            const nextW = Math.max(minW, Math.round((d.origW || 200) + dx));
            if ('height' in item && typeof item.height === 'number') {
              const minH = item.type === 'flow' || item.type === 'image' ? 48 : 110;
              const nextH = Math.max(minH, Math.round((d.origH || 150) + dy));
              return { ...item, width: nextW, height: nextH };
            }
            return { ...item, width: nextW };
          }),
        });
      }
    };

    const finishDrag = (cancelled: boolean) => {
      const d = dragRef.current;
      const snap = snapTargetRef.current;
      const preSnap = preDragSnapshotRef.current;
      const cur = boardRef.current;
      const { commitChange: commit, pushSnapshot: push, onUpdateBoard: update } =
        handlersRef.current;

      if (cancelled) {
        // Touch scrolling, alt-tab or a lost pointer can end a gesture without
        // pointerup. Put everything back instead of leaving a half-moved board.
        if (preSnap) {
          update({ ...cur, items: preSnap.items, connectors: preSnap.connectors });
        }
      } else if (d?.kind === 'item' && d.isMindMapMerge && d.itemId && d.moved) {
        const draggedNode = cur.items.find(
          (i): i is MindMapNodeItem => i.id === d.itemId && i.type === 'mindmap'
        );
        const topIds =
          d.mergeTopIds && d.mergeTopIds.length > 0 ? d.mergeTopIds : d.itemId ? [d.itemId] : [];
        const topSet = new Set(topIds);
        const plan = siblingDropRef.current;

        if (plan && draggedNode) {
          const targetPid = plan.parentId;
          const targetParent = targetPid
            ? cur.items.find(
                (i): i is MindMapNodeItem => i.type === 'mindmap' && i.id === targetPid
              )
            : undefined;
          const subtreeIds = d.excludeSnapIds || topSet;
          const nextColor: NodeColor =
            !targetParent || targetParent.parentId === null
              ? draggedNode.color
              : targetParent.color;

          const updatedItems = cur.items.map((item) => {
            if (item.type !== 'mindmap') return item;
            if (topSet.has(item.id)) {
              return {
                ...item,
                parentId: targetPid,
                direction: plan.direction,
                color: !targetParent || targetParent.parentId === null ? item.color : nextColor,
              };
            }
            if (subtreeIds.has(item.id)) {
              return {
                ...item,
                direction: plan.direction,
                color: !targetParent || targetParent.parentId === null ? item.color : nextColor,
              };
            }
            return item;
          });

          const movingTopNodes = updatedItems
            .filter((i): i is MindMapNodeItem => i.type === 'mindmap' && topSet.has(i.id))
            .sort((a, b) => a.y - b.y);

          const sameDirPeers = updatedItems
            .filter(
              (i): i is MindMapNodeItem =>
                i.type === 'mindmap' &&
                i.parentId === targetPid &&
                !topSet.has(i.id) &&
                (!targetParent || targetParent.parentId !== null || (i.direction || 'right') === plan.direction)
            )
            .sort((a, b) => a.y - b.y);

          const ordered = [...sameDirPeers];
          ordered.splice(Math.max(0, Math.min(plan.index, ordered.length)), 0, ...movingTopNodes);

          const orderedIds = new Set(ordered.map((n) => n.id));
          const withoutOrdered = updatedItems.filter((item) => !orderedIds.has(item.id));
          const anchorIdx = withoutOrdered.findIndex((item) => item.id === targetPid);
          const finalItems = [...withoutOrdered];
          const spliceAt = anchorIdx !== -1 ? anchorIdx + 1 : withoutOrdered.length;
          finalItems.splice(spliceAt, 0, ...ordered);

          commit(
            keepMindMapWidths(cur.items, autoLayoutMindMap(finalItems)),
            cur.connectors,
            true,
            preSnap || undefined
          );
        } else if (snap && draggedNode) {
          const targetNode = cur.items.find(
            (i): i is MindMapNodeItem => i.id === snap.targetId && i.type === 'mindmap'
          );
          if (targetNode) {
            const subtreeIds = d.excludeSnapIds || topSet;
            const nextColor: NodeColor =
              targetNode.parentId === null ? draggedNode.color : targetNode.color;

            const updated = cur.items.map((item) => {
              if (item.id === targetNode.id && item.type === 'mindmap') {
                return { ...item, collapsed: false };
              }
              if (item.type === 'mindmap' && topSet.has(item.id)) {
                return {
                  ...item,
                  parentId: targetNode.id,
                  direction: snap.direction,
                  color: targetNode.parentId === null ? item.color : nextColor,
                };
              }
              if (subtreeIds.has(item.id) && item.type === 'mindmap') {
                return {
                  ...item,
                  direction: snap.direction,
                  color: targetNode.parentId === null ? item.color : nextColor,
                };
              }
              return item;
            });
            commit(
              keepMindMapWidths(cur.items, autoLayoutMindMap(updated)),
              cur.connectors,
              true,
              preSnap || undefined
            );
          }
        } else if (topIds.length === 1 && draggedNode && draggedNode.parentId) {
          const parentId = draggedNode.parentId;
          const parentNode = cur.items.find(
            (i): i is MindMapNodeItem => i.id === parentId && i.type === 'mindmap'
          );
          const subtreeIds = d.excludeSnapIds || new Set([draggedNode.id]);
          let nextDir = draggedNode.direction || 'right';
          if (parentNode && parentNode.parentId === null) {
            const dragCx = draggedNode.x + draggedNode.width / 2;
            const rootCx = parentNode.x + parentNode.width / 2;
            nextDir = dragCx < rootCx ? 'left' : 'right';
          }

          const updatedDirItems = cur.items.map((item) => {
            if (item.type === 'mindmap' && subtreeIds.has(item.id)) {
              return { ...item, direction: nextDir };
            }
            return item;
          });

          const siblings = updatedDirItems
            .filter(
              (i): i is MindMapNodeItem => i.type === 'mindmap' && i.parentId === parentId
            )
            .sort((a, b) => a.y - b.y);

          let sibIdx = 0;
          const reordered = updatedDirItems.map((item) => {
            if (item.type === 'mindmap' && item.parentId === parentId) {
              return siblings[sibIdx++];
            }
            return item;
          });
          commit(
            keepMindMapWidths(cur.items, autoLayoutMindMap(reordered)),
            cur.connectors,
            true,
            preSnap || undefined
          );
        } else if (preSnap) {
          push(preSnap);
          update({ ...cur, updatedAt: Date.now() });
        }
      } else if ((d?.kind === 'item' || d?.kind === 'resize') && d.moved && preSnap) {
        push(preSnap);
        update({ ...cur, updatedAt: Date.now() });
      }

      if (panRafRef.current !== null) {
        window.cancelAnimationFrame(panRafRef.current);
        panRafRef.current = null;
      }
      if (d?.kind === 'pan' && liveViewportRef.current) {
        const finalVp = liveViewportRef.current;
        liveViewportRef.current = null;
        if (cancelled) {
          if (worldLayerRef.current) {
            worldLayerRef.current.style.transform = `translate3d(${cur.viewport.x}px, ${cur.viewport.y}px, 0) scale(${cur.viewport.zoom})`;
          }
          if (canvasBgRef.current) {
            const gs = 24 * cur.viewport.zoom;
            canvasBgRef.current.style.backgroundSize = `${gs}px ${gs}px`;
            canvasBgRef.current.style.backgroundPosition = `${cur.viewport.x}px ${cur.viewport.y}px`;
          }
        } else {
          update({ ...cur, viewport: finalVp });
        }
      }

      if (d?.moved && !cancelled) lastDragEndAtRef.current = Date.now();
      dragRef.current = null;
      preDragSnapshotRef.current = null;
      snapTargetRef.current = null;
      siblingDropRef.current = null;
      setPlan(null);
      setSnap(null);
      setGuide(undefined, undefined);
      setSelectionBox(null);
      setIsDragging(false);
      setCursorLock(null);
    };

    const onPointerUp = () => finishDrag(false);
    const onPointerCancel = () => finishDrag(true);
    const onWindowBlur = () => {
      // Alt-tab or dragging outside the browser can swallow pointerup. Without
      // this, dragRef stays set: the toolbar never comes back and the next
      // gesture does nothing at all.
      if (dragRef.current) finishDrag(true);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  // Drag & Drop multiple local images onto canvas (with automatic compression)
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length === 0) return;

    const dropPos = screenToCanvas(e.clientX, e.clientY);
    const loaded = await Promise.all(
      files.map(async (file): Promise<BoardItem | null> => {
        try {
          const { dataUrl } = await compressImageFile(file);
          const targetW = 416;
          const targetH = 234;
          return {
            id: generateId('img'),
            type: 'image',
            x: 0,
            y: 0,
            width: targetW,
            height: targetH,
            url: dataUrl,
            caption: file.name.replace(/\.[^.]+$/, ''),
          };
        } catch {
          return null;
        }
      })
    );

    const valid = loaded.filter((x): x is BoardItem => x !== null);
    if (valid.length === 0) return;

    const cols = valid.length <= 2 ? valid.length : Math.ceil(Math.sqrt(valid.length));
    const gap = 24;
    let curX = Math.round(dropPos.x - 210);
    let curY = Math.round(dropPos.y - 150);
    let rowMaxH = 0;

    const positioned = valid.map((item, idx) => {
      if (idx > 0 && idx % cols === 0) {
        curX = Math.round(dropPos.x - 210);
        curY += rowMaxH + gap;
        rowMaxH = 0;
      }
      const placed = { ...item, x: curX, y: curY };
      curX += item.width + gap;
      rowMaxH = Math.max(rowMaxH, item.height || 300);
      return placed;
    });

    commitChange([...boardRef.current.items, ...positioned]);
    setSelectedIds(positioned.map((i) => i.id));
  };

  // Handle item click (including Connector mode)
  const handleItemPointerDown = (e: React.PointerEvent, item: BoardItem) => {
    if (readOnly || spacePressed || tool === 'hand' || e.button === 1) return;
    e.stopPropagation();

    if (tool === 'connector') {
      if (!connectorSourceId) {
        setConnectorSourceId(item.id);
      } else if (connectorSourceId !== item.id) {
        const newConn: Connector = {
          id: generateId('conn'),
          fromId: connectorSourceId,
          toId: item.id,
          color: '#8B5CF6',
          style: 'dashed',
        };
        commitChange(board.items, [...board.connectors, newConn]);
        setConnectorSourceId(null);
        setSelectedConnectorId(newConn.id);
        setSelectedId(null);
        setTool('select');
      }
      return;
    }

    if (e.shiftKey) {
      setSelectedIds((prev) =>
        prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
      );
      setSelectedConnectorId(null);
      return;
    }

    const activeSelection = selectedIds.includes(item.id) ? selectedIds : [item.id];
    if (!selectedIds.includes(item.id)) {
      setSelectedIds([item.id]);
    }
    setSelectedConnectorId(null);

    if (editingId === item.id) return;
    // Editing another item while starting a drag: commit that edit first so the
    // inline editor does not float over the node being dragged.
    if (editingId) finishEditing(editingId);

    const groupIds = new Set<string>(activeSelection);
    const activeItems = board.items.filter((i) => groupIds.has(i.id));
    const allMindMapSelected =
      activeItems.length >= 1 && activeItems.every((i) => i.type === 'mindmap');

    // Top-level selected mindmap nodes (exclude descendants whose ancestor is also selected)
    const mindMapById = new Map(
      board.items
        .filter((i): i is MindMapNodeItem => i.type === 'mindmap')
        .map((n) => [n.id, n])
    );
    const mergeTopIds = allMindMapSelected
      ? (activeItems as MindMapNodeItem[])
          .filter((n) => {
            let p = n.parentId;
            const seen = new Set<string>([n.id]);
            while (p && !seen.has(p)) {
              if (groupIds.has(p)) return false;
              seen.add(p);
              p = mindMapById.get(p)?.parentId ?? null;
            }
            return true;
          })
          .sort((a, b) => a.y - b.y)
          .map((n) => n.id)
      : [];
    const isMindMapMerge = mergeTopIds.length > 0;

    for (const selId of activeSelection) {
      const selItem = board.items.find((i) => i.id === selId);
      if (selItem?.type === 'mindmap') {
        let added = true;
        while (added) {
          added = false;
          for (const candidate of board.items) {
            if (
              candidate.type === 'mindmap' &&
              candidate.parentId &&
              groupIds.has(candidate.parentId) &&
              !groupIds.has(candidate.id)
            ) {
              groupIds.add(candidate.id);
              added = true;
            }
          }
        }
      }
    }

    let subtreeOrigPositions: Map<string, { x: number; y: number }> | undefined;
    if (groupIds.size > 1) {
      subtreeOrigPositions = new Map();
      for (const candidate of board.items) {
        if (groupIds.has(candidate.id)) {
          subtreeOrigPositions.set(candidate.id, { x: candidate.x, y: candidate.y });
        }
      }
    }

    preDragSnapshotRef.current = { items: board.items, connectors: board.connectors };
    // `isDragging` is deliberately NOT set here: a plain click must not make
    // the floating toolbar flicker out. It flips on only after the drag
    // threshold is crossed in onPointerMove.
    lastGuideKeyRef.current = '';
    lastPlanKeyRef.current = '';
    lastSnapKeyRef.current = '';
    siblingDropRef.current = null;
    setSiblingDrop(null);
    dragRef.current = {
      kind: 'item',
      itemId: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.x,
      origY: item.y,
      moved: false,
      subtreeOrigPositions,
      excludeSnapIds: isMindMapMerge ? groupIds : undefined,
      isMindMapMerge,
      mergeTopIds: isMindMapMerge ? mergeTopIds : undefined,
    };
  };

  const handleMediaConfirm = (payload: MediaPayload) => {
    if (!mediaModal) return;

    // A node attachment only models image/video (`MediaAttachment`), so a link
    // picked while a node is targeted lands as a standalone bookmark card right
    // next to that node instead of being silently dropped.
    const targetId = mediaModal.targetNodeId;
    const targetNode =
      targetId && payload.kind !== 'link'
        ? board.items.find((i) => i.id === targetId && i.type === 'mindmap')
        : undefined;

    if (targetNode) {
      const nextItems = board.items.map((item) => {
        if (item.id === mediaModal.targetNodeId && item.type === 'mindmap') {
          const media = [
            ...(item.media || []),
            {
              id: generateId('med'),
              kind: payload.kind as 'image' | 'video',
              url: payload.url,
              youtubeId: payload.youtubeId,
              title: payload.title,
            },
          ];
          return {
            ...item,
            width: Math.max(item.width, 230),
            media,
          };
        }
        return item;
      });
      commitChange(autoLayoutMindMap(nextItems));
    } else {
      const anchor = targetId ? board.items.find((i) => i.id === targetId) : undefined;
      const pos =
        mediaModal.canvasPos ||
        (anchor
          ? { x: anchor.x + anchor.width + 180, y: anchor.y }
          : getCanvasCenter());

      if (payload.kind === 'image') {
        const imgItem: BoardItem = {
          id: generateId('img'),
          type: 'image',
          x: Math.round(pos.x - 208),
          y: Math.round(pos.y - 117),
          width: 416,
          height: 234,
          url: payload.url,
          caption: payload.title,
        };
        commitChange([...board.items, imgItem]);
        setSelectedId(imgItem.id);
      } else if (payload.kind === 'video') {
        const vidItem: BoardItem = {
          id: generateId('vid'),
          type: 'video',
          x: Math.round(pos.x - 220),
          y: Math.round(pos.y - 136),
          width: 440,
          height: 272,
          url: payload.url,
          youtubeId: payload.youtubeId,
          title: payload.title || (payload.youtubeId ? 'YouTube 视频' : '视频链接'),
        };
        commitChange([...board.items, vidItem]);
        setSelectedId(vidItem.id);
      } else {
        const linkItem: BoardItem = {
          id: generateId('link'),
          type: 'link',
          x: Math.round(pos.x - 140),
          y: Math.round(pos.y - 40),
          width: 280,
          height: payload.description ? 112 : 68,
          url: payload.url,
          title: payload.title,
          description: payload.description,
          siteName: payload.siteName,
        };
        commitChange([...board.items, linkItem]);
        setSelectedId(linkItem.id);
      }
    }
    setMediaModal(null);
  };

  const mindNodes = useMemo(
    () =>
      board.items.filter(
        (i): i is MindMapNodeItem => i.type === 'mindmap' && !hiddenNodeIds.has(i.id)
      ),
    [board.items, hiddenNodeIds]
  );
  const mindNodeMap = useMemo(
    () => new Map(mindNodes.map((n) => [n.id, n])),
    [mindNodes]
  );
  const itemMap = useMemo(() => new Map(board.items.map((i) => [i.id, i])), [board.items]);

  const connectorPalette = useMemo(() => {
    const set = new Set<string>(['#8B5CF6', '#E11D48']);
    for (const c of board.connectors) {
      if (c.color) set.add(c.color);
    }
    return Array.from(set);
  }, [board.connectors]);

  const gridSpacing = 24 * board.viewport.zoom;
  const gridBgStyle: React.CSSProperties = {
    backgroundColor: 'var(--wb-canvas-bg)',
    backgroundImage: 'radial-gradient(var(--wb-canvas-dot) 1.25px, transparent 1.25px)',
    backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
    backgroundPosition: `${board.viewport.x}px ${board.viewport.y}px`,
    // Without this, touch drags are stolen by the browser's scroll/zoom and
    // arrive as pointercancel — the item never moves on a tablet or trackpad.
    touchAction: 'none',
  };

  const cursorClass = isDragging
    ? 'cursor-grabbing'
    : spacePressed || tool === 'hand'
    ? 'cursor-grab active:cursor-grabbing'
    : tool === 'select'
    ? 'cursor-default'
    : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      data-cursor-lock={cursorLock ?? undefined}
      className="relative h-screen w-screen overflow-hidden select-none"
    >
      {/* Top Floating Header */}
      <header className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 z-30 flex items-center justify-between gap-2 pointer-events-none">
        {/* Left: Back + Brand + Title */}
        <div className="pointer-events-auto h-9 flex items-center gap-1 sm:gap-1.5 glass-light rounded-xl px-1.5 sm:px-2 min-w-0">
          <button
            onClick={onBack}
            title={isTemplateMode ? '保存并返回模板中心' : '返回画板管理'}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>

          <span className="hidden sm:inline-flex">
            <BrandLogo size={22} />
          </span>

          <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-neutral-700 shrink-0" />

          {isTemplateMode && (
            <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:text-violet-200 text-[11px] font-semibold shrink-0">
              模板编辑中
            </span>
          )}

          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                setEditingTitle(false);
                if (titleEditCancelledRef.current) {
                  titleEditCancelledRef.current = false;
                  setTitleDraft(board.title);
                  return;
                }
                if (titleDraft.trim() && titleDraft.trim() !== board.title) {
                  onUpdateBoard({ ...board, title: titleDraft.trim(), updatedAt: Date.now() });
                } else {
                  setTitleDraft(board.title);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  (e.currentTarget as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  titleEditCancelledRef.current = true;
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              className="px-2 py-1 text-sm font-semibold text-slate-900 dark:text-neutral-50 border border-violet-400 rounded-lg focus:outline-none max-w-[180px]"
            />
          ) : (
            <button
              onClick={() => {
                setTitleDraft(board.title);
                titleEditCancelledRef.current = false;
                setEditingTitle(true);
              }}
              className="h-8 px-2 rounded-lg hover:bg-slate-100 dark:bg-neutral-800 text-sm font-semibold text-slate-800 dark:text-neutral-100 max-w-[130px] sm:max-w-[200px] truncate cursor-pointer flex items-center"
            >
              {board.title}
            </button>
          )}

          {!isTemplateMode && (
            <button
              onClick={() =>
                onUpdateBoard({ ...board, starred: !board.starred, updatedAt: Date.now() })
              }
              title={board.starred ? '取消星标' : '加星标'}
              className={`w-8 h-8 flex items-center justify-center rounded-xl transition cursor-pointer shrink-0 ${
                board.starred
                  ? 'text-amber-500 bg-amber-50'
                  : 'text-slate-400 dark:text-neutral-500 hover:text-amber-500 hover:bg-slate-100 dark:bg-neutral-800'
              }`}
            >
              <Star className="w-4 h-4" fill={board.starred ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>

        {/* Center: Contextual Multi-Selection Bar */}
        {selectedIds.length > 1 && (
          <div className="pointer-events-auto flex items-center gap-1.5 glass-light rounded-2xl px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-neutral-200">
            <span className="pr-1.5 border-r border-slate-200 dark:border-neutral-700">
              已选中 {selectedIds.length} 个
            </span>

            {isSelectedSameType && (
              <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-neutral-700">
                <button
                  onClick={() => alignSelectedItems('left')}
                  title="左对齐"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => alignSelectedItems('centerX')}
                  title="水平居中对齐"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
                >
                  <AlignCenterHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => alignSelectedItems('top')}
                  title="顶部对齐"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
                >
                  <AlignVerticalJustifyStart className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => alignSelectedItems('centerY')}
                  title="垂直居中对齐"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
                >
                  <AlignCenterVertical className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => alignSelectedItems('tidy')}
                  title="同类模块整齐排列"
                  className="px-2 py-1 rounded-lg bg-violet-50 dark:bg-violet-500/20 hover:bg-violet-100 dark:hover:bg-violet-500/30 text-violet-700 dark:text-violet-200 flex items-center gap-1 cursor-pointer ml-0.5"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  整理对齐
                </button>
                {selectedItemsList.every((i) => i.type === 'image') && (
                  <button
                    onClick={() => alignSelectedItems('grid16x9')}
                    title="统一为 16:9 尺寸并规整网格排列"
                    className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-500/20 hover:bg-sky-100 dark:hover:bg-sky-500/30 text-sky-700 dark:text-sky-200 flex items-center gap-1 cursor-pointer ml-0.5"
                  >
                    16:9 规整
                  </button>
                )}
              </div>
            )}

            {selectedIds.length === 2 && (
              <button
                onClick={() => {
                  const [fromId, toId] = selectedIds;
                  const exists = board.connectors.some(
                    (c) =>
                      (c.fromId === fromId && c.toId === toId) ||
                      (c.fromId === toId && c.toId === fromId)
                  );
                  if (!exists) {
                    const newConn: Connector = {
                      id: generateId('conn'),
                      fromId,
                      toId,
                      color: '#8B5CF6',
                      style: 'dashed',
                    };
                    commitChange(board.items, [...board.connectors, newConn]);
                  }
                }}
                title="在选中的两个节点间快速连线"
                className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-500/20 hover:bg-sky-100 dark:hover:bg-sky-500/30 text-sky-700 dark:text-sky-200 flex items-center gap-1 cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5" />
                快速连线
              </button>
            )}

            <button
              onClick={() => copySelection(false)}
              title="复制选中的全部元素 (Ctrl+C)"
              className="px-2 py-1 rounded-lg text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              复制
            </button>

            {(() => {
              const selectedCodeItems = board.items
                .filter((i): i is CodeBlockItem => i.type === 'code' && selectedIds.includes(i.id))
                .sort((a, b) => (Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x));
              if (selectedCodeItems.length < 2) return null;
              return (
                <button
                  onClick={() => {
                    const combined = selectedCodeItems
                      .map((c) => (c.title?.trim() ? `// ${c.title.trim()}\n${c.code}` : c.code))
                      .join('\n\n');
                    navigator.clipboard?.writeText(combined).then(
                      () => onNotify?.(`已合并复制 ${selectedCodeItems.length} 个代码块内容`, 'success'),
                      () => onNotify?.('剪贴板写入失败，请使用 Ctrl+C', 'info')
                    );
                  }}
                  title="将选中的多个代码块内容合并复制到剪贴板"
                  className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/20 hover:bg-emerald-100 dark:hover:bg-emerald-500/30 text-emerald-700 dark:text-emerald-200 flex items-center gap-1 cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  复制全部代码 ({selectedCodeItems.length})
                </button>
              );
            })()}

            <button
              onClick={() => deleteItems(selectedIds)}
              title="删除选中的全部元素 (Delete)"
              className="px-2 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/20 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除全部
            </button>
          </div>
        )}

        {/* Right: Actions + Export Menu (hover to auto-expand collapsed tools) */}
        <div
          ref={headerMenusRef}
          onMouseEnter={openHeaderTools}
          onMouseLeave={closeHeaderToolsSoon}
          className="pointer-events-auto relative h-9 flex items-center gap-0.5 sm:gap-1 glass-light rounded-xl px-1.5 shrink-0 transition-all duration-200"
        >
          {readOnly ? (
            <>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-slate-900/5 dark:bg-white/10 text-[11px] font-medium text-slate-600 dark:text-neutral-300">
                只读分享
              </span>
              {onSaveSharedCopy && (
                <button
                  onClick={onSaveSharedCopy}
                  className="h-7 px-2.5 rounded-lg wb-brand-gradient-strong text-white text-[11px] font-medium flex items-center gap-1 shadow-sm hover:brightness-110 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>保存到我的画板</span>
                </button>
              )}
            </>
          ) : (
            <>
          <div
            className={`flex items-center gap-0.5 sm:gap-1 transition-all duration-200 ${
              isHeaderExpanded
                ? 'max-w-[260px] opacity-100 overflow-visible'
                : 'max-w-0 opacity-0 overflow-hidden pointer-events-none'
            }`}
          >
          <button
            onClick={handleUndo}
            disabled={history.length === 0}
            title="撤销 (Ctrl+Z)"
            className={`${showMobileWaterfall ? 'hidden sm:inline-flex' : 'inline-flex'} w-7 h-7 items-center justify-center rounded-lg text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer transition shrink-0`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="重做 (Ctrl+Shift+Z)"
            className={`${showMobileWaterfall ? 'hidden sm:inline-flex' : 'inline-flex'} w-7 h-7 items-center justify-center rounded-lg text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-30 cursor-pointer transition shrink-0`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-neutral-700 mx-0.5 shrink-0" />
          <button
            onClick={() => commitChange(autoLayoutMindMap(board.items))}
            title="一键自动对齐思维导图"
            className="hidden sm:flex w-7 h-7 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-500/20 text-violet-600 dark:text-violet-300 items-center justify-center transition cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          <div
            className="relative hidden sm:block shrink-0"
            onMouseEnter={() => {
              setExportMenuOpen(false);
              setShareMenuOpen(false);
              setThemeMenuOpen(true);
            }}
          >
            <button
              onClick={() => {
                setExportMenuOpen(false);
                setShareMenuOpen(false);
                setThemeMenuOpen((v) => !v);
              }}
              title="导图主题与分支样式"
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                themeMenuOpen
                  ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300'
                  : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
            {themeMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-60 bg-white dark:bg-neutral-800 rounded-xl shadow-xl border border-slate-200 dark:border-neutral-700 py-2 z-50 text-xs text-slate-700 dark:text-neutral-200">
                <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold text-slate-400 dark:text-neutral-500 uppercase tracking-wide">
                  导图主题
                </div>
                <div className="grid grid-cols-2 gap-1 px-2 pb-2">
                  {MINDMAP_THEME_KEYS.map((key) => {
                    const def = MINDMAP_THEMES[key];
                    return (
                      <button
                        key={key}
                        onClick={() => {
                          onUpdateBoard({ ...board, mindmapTheme: key });
                          setThemeMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-lg text-left cursor-pointer transition ${
                          (board.mindmapTheme || 'default') === key
                            ? 'bg-violet-50 text-violet-700 ring-1 ring-violet-300 dark:bg-violet-500/20 dark:ring-violet-500/50'
                            : 'hover:bg-slate-50 dark:hover:bg-neutral-700/60'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="flex -space-x-0.5">
                            {(['purple', 'blue', 'teal', 'amber'] as const).map((c) => (
                              <span
                                key={c}
                                className="w-2.5 h-2.5 rounded-full border border-white"
                                style={{ backgroundColor: def.colors[c].stroke }}
                              />
                            ))}
                          </span>
                          {def.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="px-3 pt-1 pb-1.5 text-[10px] font-semibold text-slate-400 dark:text-neutral-500 uppercase tracking-wide border-t border-slate-100 dark:border-neutral-700">
                  分支线条
                </div>
                <div className="flex flex-wrap gap-1 px-3 pb-1">
                  {BRANCH_STYLES.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => onUpdateBoard({ ...board, branchStyle: s.key })}
                      className={`px-2 py-1 rounded-md cursor-pointer ${
                        (board.branchStyle || 'curve') === s.key
                          ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-300 dark:bg-sky-500/20 dark:ring-sky-500/50'
                          : 'hover:bg-slate-50 dark:hover:bg-neutral-700/60'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          </div>
            </>
          )}

          {!readOnly && !isTemplateMode && (
            <div className="relative">
              <button
                onClick={async () => {
                  setExportMenuOpen(false);
                  setThemeMenuOpen(false);
                  if (shareMenuOpen) {
                    setShareMenuOpen(false);
                    return;
                  }
                  setShareMenuOpen(true);
                  setShareLoading(true);
                  setShareCopied(false);
                  try {
                    const res = await createShareLink(board);
                    setShareUrl(res.url);
                    setShareCopied(res.copied);
                    onNotify?.(
                      res.copied ? '已生成并复制分享链接' : '已生成分享链接，请点击复制',
                      'success'
                    );
                  } catch (err) {
                    onNotify?.(
                      err instanceof Error ? err.message : '生成分享链接失败',
                      'error'
                    );
                    setShareMenuOpen(false);
                  } finally {
                    setShareLoading(false);
                  }
                }}
                title="生成直接分享链接"
                className="h-7 px-2 rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] font-medium flex items-center gap-1 transition cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">分享</span>
              </button>
              {shareMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 bg-white dark:bg-neutral-900 rounded-2xl shadow-xl border border-slate-200 dark:border-neutral-800 p-3.5 z-50 text-xs text-slate-700 dark:text-neutral-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-neutral-100">
                      分享链接
                    </span>
                    <button
                      onClick={() => setShareMenuOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {shareLoading ? (
                    <div className="py-3 text-center text-slate-400 dark:text-neutral-500">
                      正在生成分享链接...
                    </div>
                  ) : shareUrl ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <input
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-[11px] text-slate-700 dark:text-neutral-200 focus:outline-none"
                        />
                        <button
                          onClick={async () => {
                            const ok = await copyTextToClipboard(shareUrl);
                            setShareCopied(ok);
                            if (ok) onNotify?.('已复制分享链接', 'success');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {shareCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              已复制
                            </>
                          ) : (
                            '复制'
                          )}
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-neutral-500">
                        <span>任何拥有链接的人均可只读查看</span>
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          新窗口打开
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {isMobile && (
            <div className="h-8 inline-flex items-center rounded-xl bg-slate-900/5 dark:bg-white/10 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileViewMode('waterfall')}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap flex items-center transition ${
                  mobileViewMode === 'waterfall'
                    ? 'bg-white dark:bg-neutral-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-neutral-400'
                }`}
              >
                瀑布流
              </button>
              <button
                type="button"
                onClick={() => setMobileViewMode('canvas')}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap flex items-center transition ${
                  mobileViewMode === 'canvas'
                    ? 'bg-white dark:bg-neutral-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-neutral-400'
                }`}
              >
                画布
              </button>
            </div>
          )}

          <div
            className={`flex items-center gap-0.5 sm:gap-1 transition-all duration-200 ${
              isHeaderExpanded
                ? 'max-w-[140px] opacity-100 overflow-visible'
                : 'max-w-0 opacity-0 overflow-hidden pointer-events-none'
            }`}
          >
          <div
            className="relative shrink-0"
            onMouseEnter={() => {
              setThemeMenuOpen(false);
              setShareMenuOpen(false);
              setExportMenuOpen(true);
            }}
          >
            <button
              onClick={() => {
                setThemeMenuOpen(false);
                setShareMenuOpen(false);
                setExportMenuOpen((v) => !v);
              }}
              title="导出画板"
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                exportMenuOpen
                  ? 'bg-slate-100 dark:bg-neutral-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            {exportMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-48 bg-white dark:bg-neutral-800 rounded-xl shadow-xl border border-slate-200 dark:border-neutral-700 py-1.5 z-50 text-xs text-slate-700 dark:text-neutral-200">
                <button
                  onClick={async () => {
                    setExportMenuOpen(false);
                    let ok = false;
                    try {
                      ok = await exportBoardAsPng(board);
                    } catch {
                      ok = false;
                    }
                    onNotify?.(
                      ok ? '已导出高清 PNG 图片' : '导出 PNG 失败，请尝试导出 SVG 或 JSON 备份',
                      ok ? 'success' : 'error'
                    );
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-700/60 flex items-center gap-2 cursor-pointer"
                >
                  <FileImage className="w-3.5 h-3.5 text-violet-600" />
                  导出高清 PNG 图片
                </button>
                <button
                  onClick={() => {
                    setExportMenuOpen(false);
                    const ok = exportBoardAsSvg(board);
                    onNotify?.(
                      ok ? '已导出矢量 SVG 文件' : '导出 SVG 失败，请尝试导出 JSON 备份',
                      ok ? 'success' : 'error'
                    );
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-700/60 flex items-center gap-2 cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-sky-600" />
                  导出矢量 SVG
                </button>
                <button
                  onClick={() => {
                    setExportMenuOpen(false);
                    exportBoardAsMarkdown(board);
                    onNotify?.('已导出 Markdown 大纲', 'success');
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-700/60 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  导出 Markdown 大纲
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-neutral-700" />
                <button
                  onClick={() => {
                    setExportMenuOpen(false);
                    exportBoardAsJson(board);
                    onNotify?.('已导出 JSON 备份', 'success');
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-700/60 flex items-center gap-2 cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-slate-500 dark:text-neutral-400" />
                  导出 JSON 备份
                </button>
              </div>
            )}
          </div>

          <button
            onClick={() => setShowHelp(true)}
            title="快捷键说明 (?)"
            className="hidden sm:inline-flex w-7 h-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer dark:text-neutral-300 transition shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
          <ThemeToggle mode={themeMode} onChange={onThemeModeChange} surface="light" compact />
          </div>

          {!isHeaderExpanded && (
            <button
              type="button"
              onClick={openHeaderTools}
              title="展开工具栏"
              className="hidden sm:inline-flex w-6 h-7 items-center justify-center rounded-lg text-slate-400 dark:text-neutral-500 hover:text-slate-700 dark:hover:text-neutral-200 cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Floating Follower Toolbar — hidden while dragging, cropping, or
          inline-editing sticky/text items (which show their own format bar). */}
      {!readOnly &&
        !isDragging &&
        !croppingImageId &&
        !(
          editingId &&
          selectedItem &&
          editingId === selectedItem.id &&
          (selectedItem.type === 'sticky' || selectedItem.type === 'text')
        ) && (
        <FloatingToolbar
          board={board}
          selectedItem={selectedItem}
          selectedConnector={selectedConnector}
          containerWidth={containerSize.width}
          onUpdateBoard={onUpdateBoard}
          onCommitChange={(nextItems, nextConnectors) =>
            commitChange(nextItems, nextConnectors)
          }
          onAddMindMapChild={(parent) => addMindMapChild(parent)}
          onOpenMediaModal={(payload) => setMediaModal(payload)}
          onOpenLightbox={setLightboxUrl}
          onStartCropImage={(id) => {
            setEditingId(null);
            setCroppingImageId(id);
          }}
          onFitImageAspect={(imgItem) => {
            const dims = naturalImageDimsRef.current.get(imgItem.id);
            const applyFit = (natW: number, natH: number) => {
              const nextH = Math.max(48, Math.round(imgItem.width * (natH / natW)));
              commitChange(
                boardRef.current.items.map((i) =>
                  i.id === imgItem.id && i.type === 'image'
                    ? { ...i, crop: undefined, height: nextH }
                    : i
                )
              );
            };
            if (dims && dims.w > 0 && dims.h > 0) {
              applyFit(dims.w, dims.h);
            } else {
              const probe = new Image();
              probe.onload = () => {
                if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
                  naturalImageDimsRef.current.set(imgItem.id, {
                    w: probe.naturalWidth,
                    h: probe.naturalHeight,
                  });
                  applyFit(probe.naturalWidth, probe.naturalHeight);
                }
              };
              probe.src = imgItem.url;
            }
          }}
          onDuplicateItem={duplicateItem}
          onDeleteItem={deleteItem}
          onDeleteConnector={(connId) => {
            commitChange(
              board.items,
              board.connectors.filter((c) => c.id !== connId)
            );
            setSelectedConnectorId(null);
          }}
        />
      )}

      {/* Left Floating Tool Dock (bottom horizontal bar on mobile, left vertical dock on md+) */}
      {!readOnly && !showMobileWaterfall && (
      <aside className="glass-dark absolute left-3 right-3 bottom-3 md:left-3 md:right-auto md:bottom-auto md:top-1/2 md:-translate-y-1/2 z-30 rounded-2xl md:rounded-xl p-1.5 md:p-1 flex flex-row md:flex-col gap-1 md:gap-0.5 overflow-x-auto md:overflow-visible justify-between md:justify-start">
        {(
          [
            { id: 'select', icon: MousePointer2, label: '选择 (V)' },
            { id: 'hand', icon: Hand, label: '抓手移动 (H / 空格)' },
            { id: 'mindmap', icon: Share2, label: '思维导图 (M)' },
            { id: 'sticky', icon: StickyNote, label: '彩色便签 (S)' },
            { id: 'list', icon: ListTodo, label: '列表清单 (K)' },
            { id: 'table', icon: Table2, label: '表格 (G)' },
            { id: 'flow', icon: Workflow, label: '流程图 (R)' },
            { id: 'code', icon: Code2, label: '代码块 (D)' },
            { id: 'text', icon: Type, label: '快速文字 (T / 双击画布)' },
            { id: 'image', icon: ImageIcon, label: '插入图片 (支持拖入/粘贴)' },
            { id: 'video', icon: Video, label: '插入视频 / YouTube' },
            { id: 'link', icon: Globe, label: '添加网站链接 (L)' },
            { id: 'connector', icon: GitBranch, label: '自由连线 (C)' },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                if (t.id === 'image' || t.id === 'video' || t.id === 'link') {
                  setMediaModal({ mode: t.id, canvasPos: getCanvasCenter() });
                  setTool('select');
                } else {
                  setTool(t.id);
                  setConnectorSourceId(null);
                }
              }}
              title={t.label}
              className={`p-2.5 md:p-2 shrink-0 rounded-xl md:rounded-lg transition cursor-pointer relative group ${
                active
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}
      </aside>
      )}

      {/* Tool Banner Hint */}
      {tool !== 'select' && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 bg-slate-900/85 text-white text-xs px-4 py-2 rounded-full shadow-lg backdrop-blur-xs pointer-events-none">
          {tool === 'mindmap' && '点击画布任意位置创建中心思维导图'}
          {tool === 'sticky' && '点击画布任意位置贴上一张便签'}
          {tool === 'list' && '点击画布任意位置创建列表清单'}
          {tool === 'table' && '点击画布任意位置创建表格'}
          {tool === 'flow' && '点击画布任意位置创建流程图节点'}
          {tool === 'code' && '点击画布任意位置创建代码块'}
          {tool === 'text' && '点击画布任意位置快速输入文字'}
          {tool === 'hand' && '按住拖拽以平移画布'}
          {tool === 'connector' &&
            (connectorSourceId
              ? '请点击目标元素完成连线 (Esc 取消)'
              : '请先点击连线的起点元素')}
        </div>
      )}

      {/* Bottom-Right Minimap & Zoom Controls (hidden in mobile waterfall mode) */}
      {!showMobileWaterfall && (
        <>
          <Minimap
            items={board.items}
            hiddenNodeIds={hiddenNodeIds}
            viewport={board.viewport}
            canvasWidth={containerSize.width}
            canvasHeight={containerSize.height}
            open={showMinimap}
            onToggle={() => setShowMinimap((v) => !v)}
            onFitScreen={handleFitScreen}
            onPanTo={(nextX, nextY) =>
              onUpdateBoard({
                ...board,
                viewport: { ...board.viewport, x: nextX, y: nextY },
              })
            }
          />

          {/* Bottom-Right Zoom & Navigation Controls */}
          <div className="absolute bottom-16 right-3 md:bottom-4 md:right-4 z-30 flex items-center gap-0.5 glass-light rounded-2xl px-1.5 py-1 text-xs font-medium text-slate-700 dark:text-neutral-200">
        <button
          onClick={() => setZoomAt(board.viewport.zoom - 0.15)}
          disabled={board.viewport.zoom <= 0.25}
          title="缩小"
          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={() => setZoomAt(1)}
          title="重置为 100% (Ctrl+0)"
          className="px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 min-w-[48px] text-center tabular-nums cursor-pointer transition"
        >
          {Math.round(board.viewport.zoom * 100)}%
        </button>
        <button
          onClick={() => setZoomAt(board.viewport.zoom + 0.15)}
          disabled={board.viewport.zoom >= 2.4}
          title="放大"
          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <div className="h-4 w-px bg-slate-200 dark:bg-neutral-700 mx-0.5" />
        <button
          onClick={handleFitScreen}
          title="适应画布 / 归位 (F)"
          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer transition"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            if (!showMinimap) handleFitScreen();
            setShowMinimap((v) => !v);
          }}
          title={showMinimap ? '收起画布导航' : '画布导航并归位'}
          className={`p-1.5 rounded-lg cursor-pointer transition ${
            showMinimap
              ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
              : 'hover:bg-slate-100 dark:hover:bg-neutral-800'
          }`}
        >
          <MapIcon className="w-4 h-4" />
        </button>
      </div>
        </>
      )}

      {showMobileWaterfall ? (
        <MobileBoardWaterfall
          board={board}
          isDark={isDark}
          onUpdateItem={(updated, commit) => {
            const nextItems = board.items.map((i) => (i.id === updated.id ? updated : i));
            if (commit) commitChange(nextItems);
            else onUpdateBoard({ ...board, items: nextItems });
          }}
          onDeleteItem={(id) => deleteItems([id])}
          onPreviewImage={(img) => setLightboxUrl(img.url)}
          onNotify={onNotify}
          onQuickAdd={(kind) => {
            if (kind === 'image' || kind === 'link') {
              setMediaModal({ mode: kind, canvasPos: getCanvasCenter() });
              return;
            }
            const maxY = board.items.reduce(
              (m, it) => Math.max(m, it.y + estimateItemHeight(it)),
              120
            );
            const x = 160;
            const y = maxY + 32;
            let newItem: BoardItem;
            if (kind === 'sticky') {
              newItem = {
                id: generateId('stk'),
                type: 'sticky',
                x,
                y,
                width: 220,
                height: 160,
                text: '',
                color: 'yellow',
              };
            } else if (kind === 'text') {
              newItem = {
                id: generateId('txt'),
                type: 'text',
                x,
                y,
                width: 280,
                text: '',
                fontSize: 'md',
                color: '#1E293B',
              };
            } else if (kind === 'list') {
              newItem = {
                id: generateId('lst'),
                type: 'list',
                x,
                y,
                width: 260,
                title: '新清单',
                listType: 'checklist',
                color: 'blue',
                entries: [{ id: generateId('le'), text: '待办事项', checked: false }],
              };
            } else if (kind === 'table') {
              newItem = {
                id: generateId('tbl'),
                type: 'table',
                x,
                y,
                width: 420,
                hasHeaderRow: true,
                rows: [
                  ['列 1', '列 2'],
                  ['', ''],
                ],
              };
            } else {
              newItem = {
                id: generateId('code'),
                type: 'code',
                x,
                y,
                width: 480,
                code: '',
                language: 'typescript',
                showLineNumbers: true,
              };
            }
            commitChange([...board.items, newItem]);
          }}
        />
      ) : (
      /* Infinite Canvas */
      <div
        ref={canvasBgRef}
        data-canvas-tool={
          spacePressed || tool === 'hand'
            ? 'hand'
            : tool !== 'select'
            ? 'crosshair'
            : undefined
        }
        style={{ ...gridBgStyle, touchAction: 'none' }}
        className={`w-full h-full relative overflow-hidden ${cursorClass}`}
        onPointerDown={handleCanvasPointerDown}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const [t1, t2] = [e.touches[0], e.touches[1]];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            dragRef.current = null;
            setCursorLock(null);
            pinchRef.current = {
              dist: Math.max(1, dist),
              zoom: board.viewport.zoom,
              vpX: board.viewport.x,
              vpY: board.viewport.y,
              midX,
              midY,
            };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const [t1, t2] = [e.touches[0], e.touches[1]];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            const p = pinchRef.current;
            if (Math.abs(dist - p.dist) < 8) return;
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            const nextZoom = Math.min(2.4, Math.max(0.25, p.zoom * (dist / p.dist)));
            const worldX = (p.midX - p.vpX) / p.zoom;
            const worldY = (p.midY - p.vpY) / p.zoom;
            const nextVp = {
              zoom: nextZoom,
              x: Math.round(midX - worldX * nextZoom),
              y: Math.round(midY - worldY * nextZoom),
            };
            liveViewportRef.current = nextVp;
            if (worldLayerRef.current) {
              worldLayerRef.current.style.transform = `translate3d(${nextVp.x}px, ${nextVp.y}px, 0) scale(${nextVp.zoom})`;
            }
            if (canvasBgRef.current) {
              const gs = 24 * nextVp.zoom;
              canvasBgRef.current.style.backgroundSize = `${gs}px ${gs}px`;
              canvasBgRef.current.style.backgroundPosition = `${nextVp.x}px ${nextVp.y}px`;
            }
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) {
            pinchRef.current = null;
            if (liveViewportRef.current) {
              const finalVp = liveViewportRef.current;
              liveViewportRef.current = null;
              onUpdateBoard({ ...boardRef.current, viewport: finalVp });
            }
          }
        }}
        onPointerMove={(e) => {
          if (
            tool === 'mindmap' ||
            tool === 'sticky' ||
            tool === 'list' ||
            tool === 'table' ||
            tool === 'flow' ||
            tool === 'text' ||
            (tool === 'connector' && connectorSourceId)
          ) {
            setHoverCanvasPos(screenToCanvas(e.clientX, e.clientY));
          } else if (hoverCanvasPos) {
            setHoverCanvasPos(null);
          }
        }}
        onPointerLeave={() => setHoverCanvasPos(null)}
        onDoubleClick={handleCanvasDoubleClick}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      >
        {/* Transformed World Layer */}
        <div
          ref={worldLayerRef}
          style={{
            transform: `translate3d(${board.viewport.x}px, ${board.viewport.y}px, 0) scale(${board.viewport.zoom})`,
            transformOrigin: '0 0',
            willChange: 'transform',
          }}
          className="absolute inset-0 pointer-events-none"
        >
          {/* SVG Layer for Mind Map Edges & Free Connectors */}
          <svg
            className="overflow-visible absolute top-0 left-0 pointer-events-none"
            width="1"
            height="1"
          >
            <defs>
              {connectorPalette.map((col) => (
                <marker
                  key={col}
                  id={`arrow-${col.replace('#', '')}`}
                  markerWidth="7"
                  markerHeight="6"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <polygon points="0 0.5, 7 3, 0 5.5" fill={col} />
                </marker>
              ))}
            </defs>

            {/* Mind Map Branch Connectors */}
            {mindNodes.map((node) => {
              if (!node.parentId) return null;
              const parent = mindNodeMap.get(node.parentId);
              if (!parent) return null;

              const activeGhost = siblingDrop || snapTarget;
              // Hide the old dangling connector from the previous parent while a
              // clean merge preview connector is active, avoiding crossed lines.
              if (
                isDragging &&
                activeGhost &&
                dragRef.current?.excludeSnapIds?.has(node.id) &&
                !dragRef.current?.excludeSnapIds?.has(parent.id)
              ) {
                return null;
              }

              const overrides = activeGhost?.layoutOverrides;
              const pPos = overrides?.[parent.id] || parent;
              const nPos = overrides?.[node.id] || node;

              const pH = estimateNodeHeight(parent);
              const nH = estimateNodeHeight(node);
              const pY = pPos.y + pH / 2;
              const nY = nPos.y + nH / 2;

              const isLeft = nPos.x + node.width / 2 < pPos.x + parent.width / 2;
              const gap = parent.parentId === null ? 0 : 2;
              const startX = isLeft ? pPos.x - gap : pPos.x + parent.width + gap;
              const endX = isLeft ? nPos.x + node.width + 2 : nPos.x - 2;
              const themeStyle = isDark
                ? resolveNodeThemeDark(board.mindmapTheme, node.color)
                : resolveNodeTheme(board.mindmapTheme, node.color);
              const stroke = node.borderColor || themeStyle.stroke;
              const branchStyle = board.branchStyle || 'curve';
              const branchWidth = board.branchWidth || 2;
              const { d, dash } = buildBranchPath(startX, pY, endX, nY, branchStyle);

              return (
                <path
                  key={`mm-edge-${node.id}`}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={branchWidth}
                  strokeLinecap="round"
                  strokeDasharray={dash}
                  strokeOpacity={0.85}
                />
              );
            })}

            {/* Mind Map Merge Preview Connectors (matches board branchStyle & exact port gaps) */}
            {(siblingDrop || snapTarget) &&
              (() => {
                const preview = siblingDrop || snapTarget!;
                const targetPid = siblingDrop ? siblingDrop.parentId : snapTarget!.targetId;
                if (!targetPid) return null;
                const parent = mindNodeMap.get(targetPid);
                if (!parent) return null;
                const pPos = preview.layoutOverrides?.[parent.id] || parent;
                const pH = estimateNodeHeight(parent);
                const pY = pPos.y + pH / 2;
                const isLeft = preview.direction === 'left';
                const gap = parent.parentId === null ? 0 : 2;
                const startX = isLeft ? pPos.x - gap : pPos.x + parent.width + gap;
                const branchStyle = board.branchStyle || 'curve';
                const branchWidth = board.branchWidth || 2;

                const boxes = [
                  {
                    x: preview.ghostX,
                    y: preview.ghostY,
                    width: preview.ghostWidth,
                    height: preview.ghostHeight,
                    stroke: preview.stroke,
                  },
                  ...(preview.extraGhosts || []),
                ];

                return boxes.map((box, idx) => {
                  const nY = box.y + box.height / 2;
                  const endX = isLeft ? box.x + box.width + 2 : box.x - 2;
                  const { d } = buildBranchPath(startX, pY, endX, nY, branchStyle);
                  return (
                    <path
                      key={`merge-preview-edge-${idx}`}
                      d={d}
                      fill="none"
                      stroke={box.stroke}
                      strokeWidth={branchWidth}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeOpacity={0.85}
                    />
                  );
                });
              })()}

            {/* Live Connector Preview while connecting */}
            {tool === 'connector' &&
              connectorSourceId &&
              hoverCanvasPos &&
              (() => {
                const src = itemMap.get(connectorSourceId);
                if (!src) return null;
                const h = estimateItemHeight(src);
                const x1 = src.x + src.width / 2;
                const y1 = src.y + h / 2;
                const x2 = hoverCanvasPos.x;
                const y2 = hoverCanvasPos.y;
                const dx = Math.abs(x2 - x1) * 0.45;
                const path = `M ${x1} ${y1} C ${x1 + (x2 >= x1 ? dx : -dx)} ${y1}, ${
                  x2 - (x2 >= x1 ? dx : -dx)
                } ${y2}, ${x2} ${y2}`;
                return (
                  <path
                    d={path}
                    fill="none"
                    stroke="#8B5CF6"
                    strokeWidth={2}
                    strokeDasharray="6 5"
                    strokeOpacity={0.65}
                    markerEnd="url(#arrow-8B5CF6)"
                  />
                );
              })()}

            {/* Free Connectors (Edge-Anchored with Colored Arrows & Labels) */}
            {board.connectors.map((conn) => {
              const from = itemMap.get(conn.fromId);
              const to = itemMap.get(conn.toId);
              if (!from || !to) return null;
              if (hiddenNodeIds.has(from.id) || hiddenNodeIds.has(to.id)) return null;

              const { x1, y1, x2, y2, axis } = getConnectorEndpoints(from, to);
              const path = buildConnectorPath(x1, y1, x2, y2, conn.routing || 'curve', axis);
              const isSelected = selectedConnectorId === conn.id;
              const strokeCol = isSelected ? '#E11D48' : conn.color || '#8B5CF6';
              const markerId = `arrow-${strokeCol.replace('#', '')}`;
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;

              return (
                <g
                  key={conn.id}
                  className="pointer-events-auto cursor-pointer"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedConnectorId(conn.id);
                    setSelectedId(null);
                  }}
                >
                  <path d={path} fill="none" stroke="transparent" strokeWidth={16} />
                  <path
                    d={path}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={isSelected ? 3 : 2}
                    strokeDasharray={conn.style === 'dashed' ? '6 5' : undefined}
                    markerEnd={`url(#${markerId})`}
                  />
                  {conn.label && (
                    <g transform={`translate(${mx}, ${my})`}>
                      <rect
                        x={-Math.max(24, conn.label.length * 6.5 + 10)}
                        y={-12}
                        width={Math.max(48, conn.label.length * 13 + 20)}
                        height={24}
                        rx={12}
                        fill={isDark ? '#171717' : '#FFFFFF'}
                        stroke={strokeCol}
                        strokeWidth={1.5}
                      />
                      <text
                        x={0}
                        y={4}
                        textAnchor="middle"
                        fill={isDark ? '#E5E5E5' : '#1E293B'}
                        fontSize={12}
                        fontWeight={500}
                      >
                        {conn.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Board Items Layer */}
          {board.items.map((item) => {
            if (item.type === 'mindmap' && hiddenNodeIds.has(item.id)) {
              return null;
            }

            const isSelected = selectedIds.includes(item.id);
            const isEditing = editingId === item.id;
            const isConnSource = connectorSourceId === item.id;

            // 1. MIND MAP NODE
            if (item.type === 'mindmap') {
              const legacy = NODE_COLORS[item.color] || NODE_COLORS.purple;
              const themeStyle = isDark
                ? resolveNodeThemeDark(board.mindmapTheme, item.color)
                : resolveNodeTheme(board.mindmapTheme, item.color);
              const isRoot = item.parentId === null;
              const isLevel1 = !isRoot && mindNodeMap.get(item.parentId!)?.parentId === null;
              const isLeftBranch = item.direction === 'left';
              const childrenCount = childCountMap.get(item.id) || 0;
              const isSnapTarget = snapTarget?.targetId === item.id;

              // Node shape override (or theme default: rounded).
              const shape = item.shape || 'rounded';
              const shapeRadius = NODE_SHAPES[shape].radius;
              const fontSizePx = isRoot ? 17 : item.fontSize || 15;
              const fontWeight = item.bold ? 700 : isRoot ? 600 : isLevel1 ? 600 : 500;
              // Effective background/border: per-node override wins, else theme.
              const bgHex = item.bgColor || (isRoot ? themeStyle.rootBg : themeStyle.bg);
              const textHex = isRoot ? themeStyle.rootText : themeStyle.text;
              const borderHex = item.borderColor || themeStyle.stroke;

              const activeOverrides = (siblingDrop || snapTarget)?.layoutOverrides;
              const overridePos = activeOverrides?.[item.id];
              const renderX = overridePos ? overridePos.x : item.x;
              const renderY = overridePos ? overridePos.y : item.y;
              const isInDraggedGroup =
                isDragging &&
                (dragRef.current?.itemId === item.id ||
                  Boolean(dragRef.current?.subtreeOrigPositions?.has(item.id)));

              return (
                <div
                  key={item.id}
                  style={{
                    left: renderX,
                    top: renderY,
                    width: item.width,
                    backgroundColor: isRoot ? bgHex : item.bgColor ? bgHex : 'transparent',
                    color: textHex,
                    borderRadius: isRoot ? 12 : shapeRadius,
                    borderColor: isRoot ? borderHex : item.borderColor || 'transparent',
                    borderWidth: isRoot ? 1.5 : item.borderColor ? 1.5 : 0,
                    transition:
                      !isInDraggedGroup && isDragging && Boolean(siblingDrop || snapTarget)
                        ? 'left 150ms cubic-bezier(0.2, 0.8, 0.2, 1), top 150ms cubic-bezier(0.2, 0.8, 0.2, 1)'
                        : undefined,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEditing(item.id);
                  }}
                  className={`group absolute pointer-events-auto transition-shadow ${
                    !isEditing && tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isRoot
                      ? 'border shadow-sm dark:ring-offset-neutral-900'
                      : `hover:bg-white/80 dark:hover:bg-white/10`
                  } ${
                    isInDraggedGroup && (snapTarget || siblingDrop)
                      ? 'opacity-60'
                      : ''
                  } ${
                    isSnapTarget
                      ? 'ring-2 ring-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.16)] bg-emerald-50/50 dark:bg-emerald-500/15'
                      : isSelected
                      ? `ring-[1.5px] ${legacy.ring} ${
                          isRoot
                            ? 'shadow-[0_0_0_3px_rgba(139,92,246,0.14)]'
                            : 'bg-white/95 dark:bg-neutral-800/95 shadow-[0_0_0_2px_rgba(139,92,246,0.1)]'
                        }`
                      : isRoot
                      ? 'hover:shadow-md'
                      : ''
                  } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
                >
                  <div className={isRoot ? 'px-5 py-2.5' : 'px-2.5 py-1'}>
                    {isEditing ? (
                      <AutoSizeTextarea
                        value={item.text}
                        onChange={(val) => {
                          onUpdateBoard({
                            ...board,
                            items: board.items.map((i) =>
                              i.id === item.id && i.type === 'mindmap'
                                ? {
                                    ...i,
                                    text: val,
                                    width: estimateNodeWidth({ ...i, text: val }),
                                  }
                                : i
                            ),
                          });
                        }}
                        onPaste={async (e) => {
                          const clipItems = e.clipboardData?.items;
                          if (clipItems) {
                            for (const clipItem of Array.from(clipItems)) {
                              if (clipItem.type.startsWith('image/')) {
                                const file = clipItem.getAsFile();
                                if (file) {
                                  e.preventDefault();
                                  try {
                                    const { dataUrl } = await compressImageFile(file);
                                    const next = boardRef.current.items.map((i) =>
                                      i.id === item.id && i.type === 'mindmap'
                                        ? {
                                            ...i,
                                            media: [
                                              ...(i.media || []),
                                              {
                                                id: generateId('med'),
                                                kind: 'image' as const,
                                                url: dataUrl,
                                                title: '粘贴的图片',
                                              },
                                            ],
                                          }
                                        : i
                                    );
                                    commitChange(autoLayoutMindMap(next));
                                    onNotify?.('已粘贴图片到思维导图节点', 'success');
                                  } catch {
                                    onNotify?.('图片读取失败，请重试', 'error');
                                  }
                                  return;
                                }
                              }
                            }
                          }
                        }}
                        onBlur={() => finishEditing(item.id, true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            finishEditing(item.id, true);
                          } else if (e.key === 'Tab') {
                            e.preventDefault();
                            finishEditing(item.id, true);
                            const updated = boardRef.current.items.find(
                              (i): i is MindMapNodeItem =>
                                i.id === item.id && i.type === 'mindmap'
                            );
                            if (updated) addMindMapChild(updated);
                          } else if (e.key === 'Escape') {
                            finishEditing(item.id, false);
                          }
                        }}
                        style={{ fontSize: fontSizePx, fontWeight }}
                        className={`leading-snug ${
                          isRoot
                            ? 'text-center'
                            : `${isLeftBranch ? 'text-right' : 'text-left'}`
                        }`}
                      />
                    ) : (
                      <div
                        style={{ fontSize: fontSizePx, fontWeight }}
                        className={`leading-snug whitespace-pre-wrap break-words ${
                          isRoot
                            ? 'text-center'
                            : `${isLeftBranch ? 'text-right' : 'text-left'}`
                        }`}
                      >
                        {item.emoji && <span className="mr-1">{item.emoji}</span>}
                        {item.link ? (
                          <a
                            href={normalizeSiteUrl(item.link) || item.link}
                            target="_blank"
                            rel="noreferrer noopener"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            title={item.link}
                            className={`underline underline-offset-2 cursor-pointer break-all ${
                              isRoot || Boolean(item.bgColor)
                                ? 'text-sky-200 hover:text-white'
                                : 'text-blue-600 dark:text-sky-400 hover:text-blue-700 dark:hover:text-sky-300'
                            }`}
                          >
                            {item.text || getSiteHostname(item.link)}
                          </a>
                        ) : (
                          renderMindMapRichText(
                            item.text || '空白节点',
                            isRoot || Boolean(item.bgColor)
                          )
                        )}
                      </div>
                    )}

                    {/* Tags & Priority */}
                    {(item.tags && item.tags.length > 0) || item.priority ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {item.priority && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 h-4 rounded-full text-[9px] font-bold text-white"
                            style={{ backgroundColor: NODE_PRIORITIES[item.priority].color }}
                          >
                            {item.priority === 'high' ? '▲' : item.priority === 'medium' ? '■' : '▼'}
                          </span>
                        )}
                        {item.tags?.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center px-1.5 h-4 rounded-full text-[9px] font-medium"
                            style={{
                              backgroundColor: `${themeStyle.stroke}18`,
                              color: themeStyle.stroke,
                            }}
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {/* Note indicator */}
                    {item.note && !isEditing && (
                      <div
                        title={item.note}
                        className="mt-1 text-[10px] leading-snug opacity-60 break-words"
                        style={{ color: textHex }}
                      >
                        📝 {item.note.length > 40 ? item.note.slice(0, 40) + '…' : item.note}
                      </div>
                    )}

                    {/* Attached Media inside MindMap Node */}
                    {item.media && item.media.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {item.media.map((m) => (
                          <div key={m.id} className="relative group/med">
                            {m.kind === 'image' ? (
                              <img
                                src={m.url}
                                alt={m.title || '节点图片'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxUrl(m.url);
                                }}
                                className="w-full max-h-36 object-contain rounded-lg border border-black/10 cursor-zoom-in"
                                draggable={false}
                              />
                            ) : (
                              <YouTubeCard
                                url={m.url}
                                youtubeId={m.youtubeId}
                                title={m.title}
                                compact
                              />
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                const next = board.items.map((i) =>
                                  i.id === item.id && i.type === 'mindmap'
                                    ? {
                                        ...i,
                                        media: (i.media || []).filter((x) => x.id !== m.id),
                                      }
                                    : i
                                );
                                commitChange(autoLayoutMindMap(next));
                              }}
                              title="移除媒体"
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center opacity-0 group-hover/med:opacity-100 transition cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Add Child Left */}
                  {!isEditing && (isRoot || isLeftBranch) && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        addMindMapChild(item, 'left');
                      }}
                      title="向左侧添加子节点"
                      className={`group/add absolute -left-4 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center cursor-pointer transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 group-hover/add:w-4 group-hover/add:h-4 rounded-full bg-violet-500/75 group-hover/add:bg-violet-600 text-white shadow-xs flex items-center justify-center transition-all duration-150">
                        <Plus className="w-2.5 h-2.5 opacity-0 group-hover/add:opacity-100 transition-opacity duration-150" strokeWidth={2.75} />
                      </span>
                    </button>
                  )}

                  {/* Quick Add Child Right */}
                  {!isEditing && (isRoot || !isLeftBranch) && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        addMindMapChild(item, 'right');
                      }}
                      title="向右侧添加子节点 (Tab)"
                      className={`group/add absolute -right-4 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center cursor-pointer transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 group-hover/add:w-4 group-hover/add:h-4 rounded-full bg-violet-500/75 group-hover/add:bg-violet-600 text-white shadow-xs flex items-center justify-center transition-all duration-150">
                        <Plus className="w-2.5 h-2.5 opacity-0 group-hover/add:opacity-100 transition-opacity duration-150" strokeWidth={2.75} />
                      </span>
                    </button>
                  )}

                  {/* Quick Add Sibling Branch */}
                  {!isEditing && !isRoot && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        addMindMapSibling(item);
                      }}
                      title="添加并排分支 (Enter)"
                      className={`group/add absolute -bottom-4 left-1/2 -translate-x-1/2 w-5 h-5 flex items-center justify-center cursor-pointer transition-opacity ${
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 group-hover/add:w-4 group-hover/add:h-4 rounded-full bg-sky-500/75 group-hover/add:bg-sky-600 text-white shadow-xs flex items-center justify-center transition-all duration-150">
                        <Plus className="w-2.5 h-2.5 opacity-0 group-hover/add:opacity-100 transition-opacity duration-150" strokeWidth={2.75} />
                      </span>
                    </button>
                  )}

                  {/* Collapse / Expand Badge */}
                  {!isEditing && childrenCount > 0 && (
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        const toggled = board.items.map((i) =>
                          i.id === item.id && i.type === 'mindmap'
                            ? { ...i, collapsed: !i.collapsed }
                            : i
                        );
                        commitChange(autoLayoutMindMap(toggled));
                      }}
                      title={item.collapsed ? '展开分支' : '折叠分支'}
                      className={`absolute -top-2.5 right-3 px-1.5 h-5 rounded-full text-[10px] font-bold border shadow-xs flex items-center gap-0.5 transition cursor-pointer ${
                        item.collapsed
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-white dark:bg-neutral-700 text-slate-500 dark:text-neutral-300 border-slate-200 dark:border-neutral-600 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {item.collapsed ? (
                        <>
                          <span>+{childrenCount}</span>
                          <ChevronRight className="w-3 h-3" />
                        </>
                      ) : (
                        <span>收起</span>
                      )}
                    </button>
                  )}
                </div>
              );
            }

            // 2. STICKY NOTE
            if (item.type === 'sticky') {
              const st = STICKY_COLORS[item.color] || STICKY_COLORS.yellow;
              const stickyBg = isDark ? st.darkBg : st.bg;
              const stickyBorder = isDark ? st.darkBorder : st.border;
              const stickyText = isDark ? st.darkText : st.text;
              const autoTextClass = 'text-sm leading-relaxed';
              const stickyTextClass =
                item.fontSize === 'lg'
                  ? 'text-base leading-relaxed'
                  : item.fontSize === 'sm'
                  ? 'text-xs leading-relaxed'
                  : item.fontSize === 'md'
                  ? 'text-sm leading-relaxed'
                  : autoTextClass;
              const stickyAlignClass =
                item.align === 'center' ? 'text-center' : 'text-left';
              const stickyStyleClass = `${item.bold ? 'font-bold' : 'font-normal'} ${
                item.italic ? 'italic' : ''
              } ${item.underline ? 'underline decoration-current underline-offset-2' : ''}`;
              const showAuthor = item.showAuthor ?? Boolean(item.author);

              return (
                <div
                  key={item.id}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    minHeight: item.height,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onMouseDown={(e) => {
                    if (isEditing) e.preventDefault();
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingBlockIndex(null);
                    startEditing(item.id);
                  }}
                  className={`group absolute pointer-events-auto rounded-xl border ${stickyBg} ${stickyBorder} ${stickyText} shadow-sm dark:shadow-[0_10px_28px_rgba(0,0,0,0.65)] p-4 flex flex-col justify-between transition-shadow ${
                    !isEditing && tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isSelected
                      ? 'ring-[1.5px] ring-sky-500/80 shadow-[0_0_0_3px_rgba(14,165,233,0.12),0_4px_12px_rgba(0,0,0,0.06)]'
                      : item.pinned
                      ? 'ring-1 ring-amber-400/70 shadow-md'
                      : 'hover:shadow-md'
                  } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
                >
                  {/* Subtle top paper sheen */}
                  <div className="absolute inset-x-0 top-0 h-1 rounded-t-xl bg-white/40 dark:bg-white/10 pointer-events-none" />
                  {(item.starred || item.pinned) && !isEditing && (
                    <div className="absolute -top-2 left-3 flex items-center gap-1">
                      {item.pinned && (
                        <span className="px-1.5 py-px rounded-full bg-amber-400 text-amber-950 text-[9px] font-bold shadow-sm">
                          置顶
                        </span>
                      )}
                      {item.starred && (
                        <span className="w-4 h-4 rounded-full bg-white shadow-sm flex items-center justify-center">
                          <Star className="w-2.5 h-2.5 text-amber-500" fill="currentColor" />
                        </span>
                      )}
                    </div>
                  )}
                  {isEditing ? (
                    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
                      {item.title && (
                        <div
                          className={`font-bold leading-snug break-words ${stickyTextClass} ${stickyAlignClass}`}
                        >
                          {item.title}
                        </div>
                      )}
                      <NotionLiveEditor
                        value={item.text}
                        placeholder="输入内容...（支持 # 标题、- 列表、[ ] 待办、**加粗**）"
                        enableFormatBar
                        initialLineIndex={editingBlockIndex}
                        className={`${stickyTextClass} ${stickyAlignClass} ${stickyStyleClass}`}
                        onChange={(val) => {
                          onUpdateBoard({
                            ...board,
                            items: board.items.map((i) =>
                              i.id === item.id && i.type === 'sticky' ? { ...i, text: val } : i
                            ),
                          });
                        }}
                        onBlur={() => finishEditing(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') finishEditing(item.id);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto">
                      {item.title && (
                        <div
                          className={`font-bold leading-snug break-words ${stickyTextClass} ${stickyAlignClass}`}
                        >
                          {item.title}
                        </div>
                      )}
                      <div
                        className={`break-words ${stickyTextClass} ${stickyAlignClass} ${stickyStyleClass}`}
                      >
                        {item.text ? (
                          <StickyRichText
                            text={item.text}
                            onDoubleClickBlock={(lineIdx) => {
                              if (tool !== 'select') return;
                              setEditingBlockIndex(lineIdx);
                              startEditing(item.id);
                            }}
                            onToggleCheckbox={(nextText) =>
                              commitChange(
                                board.items.map((i) =>
                                  i.id === item.id && i.type === 'sticky'
                                    ? { ...i, text: nextText }
                                    : i
                                )
                              )
                            }
                            onReorderTodos={(nextText) =>
                              commitChange(
                                board.items.map((i) =>
                                  i.id === item.id && i.type === 'sticky'
                                    ? { ...i, text: nextText }
                                    : i
                                )
                              )
                            }
                          />
                        ) : (
                          <span
                            onClick={() => {
                              if (tool !== 'select') return;
                              setEditingBlockIndex(0);
                              startEditing(item.id);
                            }}
                            className="block opacity-45 italic"
                          >
                            点击输入便签内容...
                          </span>
                        )}
                      </div>
                      {item.tags && item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {item.tags.map((t) => (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-black/10"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 mt-1">
                    {showAuthor && item.author ? (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <BrandLogo size={16} className="rounded-full" />
                        <span className="text-xs font-medium opacity-75 truncate">
                          {item.author}
                        </span>
                      </div>
                    ) : (
                      <span />
                    )}

                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        commitChange(
                          board.items.map((i) =>
                            i.id === item.id && i.type === 'sticky'
                              ? { ...i, votes: (i.votes || 0) + 1 }
                              : i
                          )
                        );
                      }}
                      title="点赞投票"
                      className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                        (item.votes || 0) > 0
                          ? 'bg-black/10 text-current opacity-85 hover:bg-black/15'
                          : 'opacity-0 group-hover:opacity-65 hover:bg-black/10'
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      {(item.votes || 0) > 0 && <span>{item.votes}</span>}
                    </button>
                  </div>

                  {isSelected && (
                    <>
                      <span className="absolute -top-1 -left-1 w-2 h-2 bg-white border border-sky-500 rounded-[1px] pointer-events-none" />
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-white border border-sky-500 rounded-[1px] pointer-events-none" />
                      <span className="absolute -bottom-1 -left-1 w-2 h-2 bg-white border border-sky-500 rounded-[1px] pointer-events-none" />
                    </>
                  )}

                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      preDragSnapshotRef.current = {
                        items: board.items,
                        connectors: board.connectors,
                      };
                      dragRef.current = {
                        kind: 'resize',
                        itemId: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: item.x,
                        origY: item.y,
                        origW: item.width,
                        origH: item.height,
                      };
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    title="拖拽调整便签大小"
                    className="absolute -bottom-1 -right-1 w-4 h-4 cursor-nwse-resize"
                  />
                </div>
              );
            }

            // 3. QUICK TEXT
            if (item.type === 'text') {
              const textAlignClass =
                item.align === 'center'
                  ? 'text-center'
                  : item.align === 'right'
                  ? 'text-right'
                  : 'text-left';
              const textStyleClass = `${FONT_SIZE_CLASS[item.fontSize]} ${
                item.bold ? 'font-bold' : 'font-normal'
              } ${item.italic ? 'italic' : ''} ${
                item.isCode
                  ? 'font-mono bg-slate-900/5 dark:bg-white/10 rounded-lg p-2 text-[13px]'
                  : ''
              }`;
              const quickTextColor = isDark ? ensureLightText(item.color) : item.color;

              return (
                <div
                  key={item.id}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    color: quickTextColor,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onMouseDown={(e) => {
                    if (isEditing) e.preventDefault();
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingBlockIndex(null);
                    startEditing(item.id);
                  }}
                  className={`group absolute pointer-events-auto rounded-xl px-3 py-2 transition-shadow ${
                    !isEditing && tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    item.hasBg
                      ? 'bg-white dark:bg-neutral-900 border border-slate-200/90 dark:border-neutral-800 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.6)]'
                      : 'hover:bg-white/40 dark:hover:bg-white/10'
                  } ${isSelected ? 'ring-[1.5px] ring-sky-500/75 bg-white/80 dark:bg-neutral-900/90 shadow-[0_0_0_3px_rgba(14,165,233,0.1)]' : ''} ${
                    isConnSource ? 'ring-2 ring-violet-500' : ''
                  }`}
                >
                  {isEditing ? (
                    <NotionLiveEditor
                      value={item.text}
                      placeholder="输入文字...（支持 # 标题、- 列表、[ ] 待办、**加粗**）"
                      enableFormatBar
                      initialLineIndex={editingBlockIndex}
                      onChange={(val) => {
                        onUpdateBoard({
                          ...board,
                          items: board.items.map((i) =>
                            i.id === item.id && i.type === 'text' ? { ...i, text: val } : i
                          ),
                        });
                      }}
                      onBlur={() => {
                        if (
                          !item.text.trim() &&
                          Date.now() - editStartedAtRef.current > 200
                        ) {
                          setEditingId(null);
                          preEditSnapshotRef.current = null;
                          deleteItem(item.id);
                        } else {
                          finishEditing(item.id);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') finishEditing(item.id);
                      }}
                      className={`leading-relaxed ${textStyleClass} ${textAlignClass}`}
                    />
                  ) : (
                    <div
                      className={`leading-relaxed break-words ${textStyleClass} ${textAlignClass}`}
                    >
                      {item.text ? (
                        <StickyRichText
                          text={item.text}
                          onDoubleClickBlock={(lineIdx) => {
                            if (tool !== 'select') return;
                            setEditingBlockIndex(lineIdx);
                            startEditing(item.id);
                          }}
                          onToggleCheckbox={(nextText) =>
                            commitChange(
                              board.items.map((i) =>
                                i.id === item.id && i.type === 'text'
                                  ? { ...i, text: nextText }
                                  : i
                              )
                            )
                          }
                          onReorderTodos={(nextText) =>
                            commitChange(
                              board.items.map((i) =>
                                i.id === item.id && i.type === 'text'
                                  ? { ...i, text: nextText }
                                  : i
                              )
                            )
                          }
                        />
                      ) : (
                        <span className="opacity-40">双击输入文字（支持 Markdown）</span>
                      )}
                    </div>
                  )}

                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      preDragSnapshotRef.current = {
                        items: board.items,
                        connectors: board.connectors,
                      };
                      dragRef.current = {
                        kind: 'resize',
                        itemId: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: item.x,
                        origY: item.y,
                        origW: item.width,
                      };
                    }}
                    title="拖拽调整文本框宽度"
                    className={`absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-5 cursor-ew-resize rounded-full bg-sky-500 transition ${
                      isSelected ? 'opacity-80' : 'opacity-0 group-hover:opacity-60'
                    }`}
                  />
                </div>
              );
            }

            // 4. IMAGE CARD
            if (item.type === 'image') {
              if (croppingImageId === item.id) {
                return (
                  <ImageCropOverlay
                    key={item.id}
                    item={item}
                    zoom={board.viewport.zoom}
                    onApply={(crop, nextHeight) => {
                      commitChange(
                        board.items.map((i) =>
                          i.id === item.id && i.type === 'image'
                            ? { ...i, crop, height: nextHeight }
                            : i
                        )
                      );
                      setCroppingImageId(null);
                    }}
                    onCancel={() => setCroppingImageId(null)}
                  />
                );
              }

              return (
                <div
                  key={item.id}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    height: item.height,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setLightboxUrl(item.url);
                  }}
                  className={`group absolute pointer-events-auto bg-transparent rounded-2xl overflow-hidden ${
                    tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isSelected ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]' : 'shadow-md hover:shadow-lg'
                  } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
                >
                  {item.crop ? (
                    <div className="relative w-full h-full overflow-hidden">
                      <img
                        src={item.url}
                        alt={item.caption || '图片'}
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                            naturalImageDimsRef.current.set(item.id, {
                              w: img.naturalWidth,
                              h: img.naturalHeight,
                            });
                          }
                        }}
                        style={{
                          position: 'absolute',
                          maxWidth: 'none',
                          maxHeight: 'none',
                          width: `${100 / item.crop.w}%`,
                          height: `${100 / item.crop.h}%`,
                          left: `${(-item.crop.x / item.crop.w) * 100}%`,
                          top: `${(-item.crop.y / item.crop.h) * 100}%`,
                        }}
                        className="object-fill pointer-events-none"
                        draggable={false}
                      />
                    </div>
                  ) : (
                    <img
                      src={item.url}
                      alt={item.caption || '图片'}
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          naturalImageDimsRef.current.set(item.id, {
                            w: img.naturalWidth,
                            h: img.naturalHeight,
                          });
                          if (!item.caption && item.width === 420 && item.height === 300) {
                            const idealH = Math.max(
                              80,
                              Math.round(item.width * (img.naturalHeight / img.naturalWidth))
                            );
                            if (Math.abs(idealH - item.height) > 4) {
                              onUpdateBoard({
                                ...boardRef.current,
                                items: boardRef.current.items.map((i) =>
                                  i.id === item.id && i.type === 'image'
                                    ? { ...i, height: idealH }
                                    : i
                                ),
                              });
                            }
                          }
                        }
                      }}
                      className="w-full h-full object-cover"
                      draggable={false}
                    />
                  )}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      preDragSnapshotRef.current = {
                        items: board.items,
                        connectors: board.connectors,
                      };
                      dragRef.current = {
                        kind: 'resize',
                        itemId: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: item.x,
                        origY: item.y,
                        origW: item.width,
                        origH: item.height,
                      };
                    }}
                    title="拖拽调整图片大小"
                    className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize"
                  />
                </div>
              );
            }

            // 5. BOOKMARK / WEB LINK CARD
            if (item.type === 'link') {
              const host = item.siteName || getSiteHostname(item.url);
              return (
                <div
                  key={item.id}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEditing(item.id);
                  }}
                  className={`group absolute pointer-events-auto bg-white dark:bg-neutral-800 rounded-2xl border border-slate-200 dark:border-neutral-700 shadow-md hover:shadow-lg hover:border-sky-300 transition overflow-hidden ${
                    !isEditing && tool === 'select' ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isSelected ? 'ring-[1.5px] ring-sky-500/85 shadow-[0_0_0_3px_rgba(14,165,233,0.12)]' : ''
                  } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
                >
                  {isEditing ? (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="p-3.5 space-y-2 text-xs"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={item.title || ''}
                        placeholder="书签标题..."
                        onChange={(e) =>
                          onUpdateBoard({
                            ...board,
                            items: board.items.map((i) =>
                              i.id === item.id && i.type === 'link'
                                ? { ...i, title: e.target.value }
                                : i
                            ),
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            e.preventDefault();
                            finishEditing(item.id);
                          }
                        }}
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-600 bg-slate-50 dark:bg-neutral-900 text-slate-800 dark:text-neutral-100 font-semibold focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="text"
                        value={item.url}
                        placeholder="https://example.com"
                        onChange={(e) => {
                          const rawUrl = e.target.value;
                          const normalized = normalizeSiteUrl(rawUrl);
                          onUpdateBoard({
                            ...board,
                            items: board.items.map((i) =>
                              i.id === item.id && i.type === 'link'
                                ? {
                                    ...i,
                                    url: rawUrl,
                                    siteName: normalized ? getSiteHostname(normalized) : i.siteName,
                                  }
                                : i
                            ),
                          });
                        }}
                        onBlur={() => {
                          const normalized = normalizeSiteUrl(item.url);
                          if (normalized && normalized !== item.url) {
                            onUpdateBoard({
                              ...board,
                              items: board.items.map((i) =>
                                i.id === item.id && i.type === 'link'
                                  ? {
                                      ...i,
                                      url: normalized,
                                      siteName: getSiteHostname(normalized),
                                    }
                                  : i
                              ),
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            e.preventDefault();
                            const normalized = normalizeSiteUrl(item.url);
                            if (normalized) {
                              commitChange(
                                board.items.map((i) =>
                                  i.id === item.id && i.type === 'link'
                                    ? {
                                        ...i,
                                        url: normalized,
                                        siteName: getSiteHostname(normalized),
                                      }
                                    : i
                                )
                              );
                            }
                            setEditingId(null);
                          }
                        }}
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-600 bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 focus:outline-none focus:border-sky-400"
                      />
                      <textarea
                        rows={2}
                        value={item.description || ''}
                        placeholder="备注说明（可选）..."
                        onChange={(e) =>
                          onUpdateBoard({
                            ...board,
                            items: board.items.map((i) =>
                              i.id === item.id && i.type === 'link'
                                ? { ...i, description: e.target.value }
                                : i
                            ),
                          })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-600 bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 resize-none focus:outline-none focus:border-sky-400"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const normalized = normalizeSiteUrl(item.url) || item.url;
                            commitChange(
                              board.items.map((i) =>
                                i.id === item.id && i.type === 'link'
                                  ? {
                                      ...i,
                                      url: normalized,
                                      siteName: getSiteHostname(normalized),
                                    }
                                  : i
                              )
                            );
                            setEditingId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-medium cursor-pointer"
                        >
                          完成
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={(e) => {
                        if (tool !== 'select') return;
                        if (e.shiftKey || e.ctrlKey || e.metaKey) return;
                        if (Date.now() - lastDragEndAtRef.current < DRAG_EDIT_GRACE_MS) return;
                        const targetUrl = normalizeSiteUrl(item.url) || item.url;
                        if (targetUrl) {
                          window.open(targetUrl, '_blank', 'noopener,noreferrer');
                        }
                      }}
                      title={`点击打开 ${item.url}`}
                      className="flex w-full flex-col gap-1.5 p-3 select-none cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5">
                        <SiteFavicon url={item.url} className="w-8 h-8 rounded-lg" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-800 dark:text-neutral-100 leading-snug line-clamp-2 break-words">
                            {item.title || host}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400 dark:text-neutral-500 min-w-0">
                            <span className="truncate">{host}</span>
                          </div>
                        </div>
                        <a
                          href={normalizeSiteUrl(item.url) || item.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          title={`打开 ${item.url}`}
                          draggable={false}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-500/15 transition cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      {item.description && (
                        <p className="text-xs text-slate-500 dark:text-neutral-400 leading-relaxed line-clamp-3 break-words">
                          {item.description}
                        </p>
                      )}
                    </div>
                  )}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      preDragSnapshotRef.current = {
                        items: board.items,
                        connectors: board.connectors,
                      };
                      dragRef.current = {
                        kind: 'resize',
                        itemId: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: item.x,
                        origY: item.y,
                        origW: item.width,
                        origH: item.height,
                      };
                    }}
                    title="拖拽调整链接卡片大小"
                    className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize"
                  />
                </div>
              );
            }

            // 6. VIDEO / YOUTUBE CARD
            if (item.type === 'video') {
              return (
                <div
                  key={item.id}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    height: item.height,
                  }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  className={`group absolute pointer-events-auto bg-neutral-950 rounded-2xl border border-slate-200/80 dark:border-neutral-700 shadow-md overflow-hidden cursor-grab active:cursor-grabbing ${
                    isSelected ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]' : 'hover:shadow-lg'
                  } ${isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-neutral-900' : ''}`}
                >
                  {/* Frosted-glass drag pill so video can always be dragged even while playing */}
                  <div
                    title="拖拽移动视频位置"
                    className={`absolute top-2 left-1/2 -translate-x-1/2 z-20 px-2.5 py-0.5 rounded-full bg-slate-900/45 hover:bg-slate-900/65 text-white backdrop-blur-md border border-white/20 shadow-sm cursor-grab active:cursor-grabbing flex items-center justify-center transition-opacity ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <GripHorizontal className="w-3.5 h-3.5" />
                  </div>
                  <div className="w-full h-full">
                    <YouTubeCard
                      url={item.url}
                      youtubeId={item.youtubeId}
                      title={item.title}
                      isDragging={isDragging}
                      fill
                    />
                  </div>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      preDragSnapshotRef.current = {
                        items: board.items,
                        connectors: board.connectors,
                      };
                      dragRef.current = {
                        kind: 'resize',
                        itemId: item.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: item.x,
                        origY: item.y,
                        origW: item.width,
                        origH: item.height,
                      };
                    }}
                    title="拖拽等比调整大小（按住 Shift 可自由调整）"
                    className="absolute bottom-0 right-0 z-20 w-4 h-4 cursor-nwse-resize"
                  />
                </div>
              );
            }

            // 7. LIST / CHECKLIST CARD
            if (item.type === 'list') {
              return (
                <ListCard
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  isConnSource={isConnSource}
                  isDark={isDark}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onResizePointerDown={(e) => {
                    preDragSnapshotRef.current = {
                      items: board.items,
                      connectors: board.connectors,
                    };
                    dragRef.current = {
                      kind: 'resize',
                      itemId: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: item.x,
                      origY: item.y,
                      origW: item.width,
                    };
                  }}
                  onUpdateItem={(updated, commit) => {
                    const nextItems = board.items.map((i) =>
                      i.id === item.id ? updated : i
                    );
                    if (commit) commitChange(nextItems);
                    else onUpdateBoard({ ...board, items: nextItems });
                  }}
                />
              );
            }

            // 9. FLOWCHART NODE
            if (item.type === 'flow') {
              const handleQuickAddFlow = (dir: FlowDirection) => {
                const nextX =
                  dir === 'right'
                    ? item.x + item.width + 64
                    : dir === 'left'
                    ? item.x - item.width - 64
                    : item.x;
                const nextY =
                  dir === 'bottom'
                    ? item.y + item.height + 56
                    : dir === 'top'
                    ? item.y - item.height - 56
                    : item.y;
                const nextNode: FlowItem = {
                  id: generateId('flw'),
                  type: 'flow',
                  x: Math.round(nextX),
                  y: Math.round(nextY),
                  width: 160,
                  height: 64,
                  shape: item.shape === 'pill' ? 'rounded' : item.shape,
                  text: '下一步',
                  color: item.color,
                  filled: item.filled,
                };
                const nextConn: Connector = {
                  id: generateId('conn'),
                  fromId: item.id,
                  toId: nextNode.id,
                  color: '#8B5CF6',
                  style: 'solid',
                  routing: 'orthogonal',
                };
                commitChange([...board.items, nextNode], [...board.connectors, nextConn]);
                setSelectedId(nextNode.id);
              };

              return (
                <FlowNode
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  isEditing={isEditing}
                  isConnSource={isConnSource}
                  isDark={isDark}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    editStartedAtRef.current = Date.now();
                    setEditingId(item.id);
                    setSelectedId(item.id);
                  }}
                  onResizePointerDown={(e) => {
                    preDragSnapshotRef.current = {
                      items: board.items,
                      connectors: board.connectors,
                    };
                    dragRef.current = {
                      kind: 'resize',
                      itemId: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: item.x,
                      origY: item.y,
                      origW: item.width,
                      origH: item.height,
                    };
                  }}
                  onQuickAdd={handleQuickAddFlow}
                  onUpdateText={(text, commit) => {
                    const nextItems = board.items.map((i) =>
                      i.id === item.id && i.type === 'flow' ? { ...i, text } : i
                    );
                    if (commit) commitChange(nextItems);
                    else onUpdateBoard({ ...board, items: nextItems });
                  }}
                  onStopEdit={() => setEditingId(null)}
                />
              );
            }

            // 8. TABLE CARD
            if (item.type === 'table') {
              return (
                <TableCard
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  isConnSource={isConnSource}
                  isDark={isDark}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onResizePointerDown={(e) => {
                    preDragSnapshotRef.current = {
                      items: board.items,
                      connectors: board.connectors,
                    };
                    dragRef.current = {
                      kind: 'resize',
                      itemId: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: item.x,
                      origY: item.y,
                      origW: item.width,
                    };
                  }}
                  onUpdateItem={(updated, commit) => {
                    const nextItems = board.items.map((i) =>
                      i.id === item.id ? updated : i
                    );
                    if (commit) commitChange(nextItems);
                    else onUpdateBoard({ ...board, items: nextItems });
                  }}
                />
              );
            }

            // 9. CODE BLOCK CARD
            if (item.type === 'code') {
              return (
                <CodeBlockCard
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  isConnSource={isConnSource}
                  isDark={isDark}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onResizePointerDown={(e) => {
                    preDragSnapshotRef.current = {
                      items: board.items,
                      connectors: board.connectors,
                    };
                    dragRef.current = {
                      kind: 'resize',
                      itemId: item.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: item.x,
                      origY: item.y,
                      origW: item.width,
                    };
                  }}
                  onUpdateItem={(updated, commit) => {
                    const nextItems = board.items.map((i) =>
                      i.id === item.id ? updated : i
                    );
                    if (commit) commitChange(nextItems);
                    else onUpdateBoard({ ...board, items: nextItems });
                  }}
                />
              );
            }

            return null;
          })}

          {/* Unified Ghost Module Preview (matches exact shape, font, padding & wrapping of dragged node(s)) */}
          {(siblingDrop || snapTarget) &&
            (() => {
              const ghost = siblingDrop || snapTarget!;
              const isLeftGhost = ghost.direction === 'left';
              const allBoxes: Array<GhostBox & { showBadge?: boolean }> = [
                {
                  x: ghost.ghostX,
                  y: ghost.ghostY,
                  width: ghost.ghostWidth,
                  height: ghost.ghostHeight,
                  borderRadius: ghost.borderRadius,
                  fontSize: ghost.fontSize,
                  fontWeight: ghost.fontWeight,
                  emoji: ghost.emoji,
                  text: ghost.text,
                  stroke: ghost.stroke,
                  showBadge: Boolean(ghost.mergeCount && ghost.mergeCount > 1),
                },
                ...(ghost.extraGhosts || []),
              ];
              return allBoxes.map((box, idx) => (
                <div
                  key={`ghost-box-${idx}`}
                  style={{
                    left: box.x,
                    top: box.y,
                    width: box.width,
                    minHeight: box.height,
                    borderRadius: box.borderRadius,
                    outline: `2px dashed ${box.stroke}`,
                    outlineOffset: '-1px',
                    backgroundColor: `${box.stroke}14`,
                  }}
                  className="absolute pointer-events-none px-2 py-0.5 shadow-sm transition-all duration-75"
                >
                  <div
                    style={{
                      color: box.stroke,
                      fontSize: box.fontSize,
                      fontWeight: box.fontWeight,
                    }}
                    className={`leading-snug whitespace-pre-wrap break-words opacity-85 ${
                      isLeftGhost ? 'text-right' : 'text-left'
                    }`}
                  >
                    {box.emoji && <span className="mr-1">{box.emoji}</span>}
                    {box.text}
                  </div>
                  {box.showBadge && ghost.mergeCount && (
                    <span
                      style={{ backgroundColor: box.stroke }}
                      className="absolute -top-2.5 -right-2 px-1.5 py-0.5 rounded-full text-white text-[10px] font-semibold leading-none shadow-xs"
                    >
                      +{ghost.mergeCount - 1}
                    </span>
                  )}
                </div>
              ));
            })()}

          {/* Cursor-Following Placement Preview */}
          {hoverCanvasPos && tool === 'mindmap' && (
            <div
              style={{
                left: Math.round(hoverCanvasPos.x - 58),
                top: Math.round(hoverCanvasPos.y - 24),
                width: 116,
              }}
              className="absolute pointer-events-none rounded-xl bg-white/85 dark:bg-neutral-900/90 border-2 border-dashed border-violet-400 shadow-sm px-5 py-2.5 opacity-75"
            >
              <div className="font-semibold text-center text-[15px] text-slate-800 dark:text-neutral-100">
                中心主题
              </div>
            </div>
          )}

          {hoverCanvasPos &&
            tool === 'sticky' &&
            (() => {
              const colors: StickyColor[] = [
                'yellow',
                'pink',
                'blue',
                'green',
                'purple',
                'orange',
              ];
              const stickyCount = board.items.filter((i) => i.type === 'sticky').length;
              const st = STICKY_COLORS[colors[stickyCount % colors.length]];
              return (
                <div
                  style={{
                    left: Math.round(hoverCanvasPos.x - 140),
                    top: Math.round(hoverCanvasPos.y - 105),
                    width: 280,
                    height: 210,
                  }}
                  className={`absolute pointer-events-none rounded-lg border-2 border-dashed ${isDark ? `${st.darkBg} ${st.darkBorder} ${st.darkText}` : `${st.bg} ${st.border} ${st.text}`} shadow-sm p-4 opacity-75`}
                >
                  <span className="text-sm opacity-60 italic">点击放置便签...</span>
                </div>
              );
            })()}

          {hoverCanvasPos && tool === 'list' && (
            <div
              style={{
                left: Math.round(hoverCanvasPos.x - 140),
                top: Math.round(hoverCanvasPos.y - 60),
                width: 280,
              }}
              className="absolute pointer-events-none rounded-2xl border-2 border-dashed border-violet-400 bg-white/85 dark:bg-neutral-900/90 shadow-sm overflow-hidden opacity-80"
            >
              <div className="h-1.5 w-full bg-violet-500" />
              <div className="p-3.5 space-y-2">
                <div className="text-sm font-bold text-slate-800 dark:text-neutral-100">待办清单</div>
                <div className="space-y-1.5 text-xs text-slate-500 dark:text-neutral-400">
                  <div className="flex items-center gap-2">
                    <span className="w-3.5 h-3.5 rounded border border-slate-300 dark:border-neutral-600 inline-block" />
                    <span>第一项任务</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3.5 h-3.5 rounded border border-slate-300 dark:border-neutral-600 inline-block" />
                    <span>第二项任务</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {hoverCanvasPos && tool === 'table' && (
            <div
              style={{
                left: Math.round(hoverCanvasPos.x - 210),
                top: Math.round(hoverCanvasPos.y - 80),
                width: 420,
              }}
              className="absolute pointer-events-none rounded-2xl border-2 border-dashed border-violet-400 bg-white/85 dark:bg-neutral-900/90 shadow-sm overflow-hidden opacity-80"
            >
              <div className="h-1.5 w-full bg-violet-500" />
              <div className="grid grid-cols-3 text-xs text-slate-500 dark:text-neutral-400">
                <div className="px-2.5 py-2 font-semibold bg-slate-50 dark:bg-neutral-800 border-b border-r border-slate-200 dark:border-neutral-700">列 1</div>
                <div className="px-2.5 py-2 font-semibold bg-slate-50 dark:bg-neutral-800 border-b border-r border-slate-200 dark:border-neutral-700">列 2</div>
                <div className="px-2.5 py-2 font-semibold bg-slate-50 dark:bg-neutral-800 border-b border-slate-200 dark:border-neutral-700">列 3</div>
                <div className="px-2.5 py-2 border-b border-r border-slate-200 dark:border-neutral-700 h-8" />
                <div className="px-2.5 py-2 border-b border-r border-slate-200 dark:border-neutral-700 h-8" />
                <div className="px-2.5 py-2 border-b border-slate-200 dark:border-neutral-700 h-8" />
                <div className="px-2.5 py-2 border-r border-slate-200 dark:border-neutral-700 h-8" />
                <div className="px-2.5 py-2 border-r border-slate-200 dark:border-neutral-700 h-8" />
                <div className="px-2.5 py-2 h-8" />
              </div>
            </div>
          )}

          {hoverCanvasPos && tool === 'flow' && (
            <div
              style={{
                left: Math.round(hoverCanvasPos.x - 80),
                top: Math.round(hoverCanvasPos.y - 32),
                width: 160,
                height: 64,
              }}
              className="absolute pointer-events-none rounded-xl border-2 border-dashed border-blue-500 bg-white/85 dark:bg-neutral-900/90 shadow-sm flex items-center justify-center opacity-80"
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-neutral-300">流程节点</span>
            </div>
          )}

          {hoverCanvasPos && tool === 'text' && (
            <div
              style={{
                left: Math.round(hoverCanvasPos.x - 10),
                top: Math.round(hoverCanvasPos.y - 16),
                width: 260,
              }}
              className="absolute pointer-events-none rounded-xl border-2 border-dashed border-sky-400 bg-white/70 dark:bg-neutral-900/80 px-3 py-2 opacity-75"
            >
              <div className="text-xl text-slate-500 dark:text-neutral-400">点击输入文字...</div>
            </div>
          )}

          {/* Alignment Guides */}
          {alignGuides?.x !== undefined && (
            <div
              style={{
                left: alignGuides.x.pos,
                top: alignGuides.x.from,
                height: Math.max(20, alignGuides.x.to - alignGuides.x.from),
              }}
              className="absolute w-px border-l border-dashed border-violet-500 pointer-events-none"
            >
              <span className="absolute -top-1 -left-[3px] w-1.5 h-1.5 rounded-full bg-violet-500" />
              <span className="absolute -bottom-1 -left-[3px] w-1.5 h-1.5 rounded-full bg-violet-500" />
            </div>
          )}
          {alignGuides?.y !== undefined && (
            <div
              style={{
                top: alignGuides.y.pos,
                left: alignGuides.y.from,
                width: Math.max(20, alignGuides.y.to - alignGuides.y.from),
              }}
              className="absolute h-px border-t border-dashed border-violet-500 pointer-events-none"
            >
              <span className="absolute -left-1 -top-[3px] w-1.5 h-1.5 rounded-full bg-violet-500" />
              <span className="absolute -right-1 -top-[3px] w-1.5 h-1.5 rounded-full bg-violet-500" />
            </div>
          )}

          {/* Marquee Selection Box */}
          {selectionBox && (
            <div
              style={{
                left: Math.min(selectionBox.startX, selectionBox.curX),
                top: Math.min(selectionBox.startY, selectionBox.curY),
                width: Math.abs(selectionBox.curX - selectionBox.startX),
                height: Math.abs(selectionBox.curY - selectionBox.startY),
              }}
              className="absolute border border-violet-500 bg-violet-500/10 rounded-lg pointer-events-none"
            />
          )}
        </div>
      </div>
      )}

      {/* Media Insert Modal */}
      {mediaModal && (
        <MediaModal
          initialMode={mediaModal.mode}
          targetLabel={
            mediaModal.targetNodeId
              ? (itemMap.get(mediaModal.targetNodeId) as MindMapNodeItem | undefined)?.text ||
                '思维导图节点'
              : '自由白板'
          }
          onClose={() => setMediaModal(null)}
          onConfirm={handleMediaConfirm}
        />
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (() => {
        const curIdx = lightboxImages.indexOf(lightboxUrl);
        const hasMultiple = lightboxImages.length > 1 && curIdx !== -1;
        const goPrev = (e: React.MouseEvent) => {
          e.stopPropagation();
          if (!hasMultiple) return;
          setLightboxUrl(lightboxImages[(curIdx - 1 + lightboxImages.length) % lightboxImages.length]);
        };
        const goNext = (e: React.MouseEvent) => {
          e.stopPropagation();
          if (!hasMultiple) return;
          setLightboxUrl(lightboxImages[(curIdx + 1) % lightboxImages.length]);
        };
        return (
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-xs z-50 flex items-center justify-center p-6"
            onClick={() => setLightboxUrl(null)}
          >
            <button
              onClick={() => setLightboxUrl(null)}
              title="关闭 (Esc)"
              className="absolute top-5 right-5 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer transition"
            >
              <X className="w-5 h-5" />
            </button>

            {hasMultiple && (
              <button
                onClick={goPrev}
                title="上一张 (←)"
                className="absolute left-4 sm:left-6 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer transition"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <img
              src={lightboxUrl}
              alt="大图预览"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-full rounded-xl shadow-2xl object-contain"
            />

            {hasMultiple && (
              <button
                onClick={goNext}
                title="下一张 (→)"
                className="absolute right-4 sm:right-6 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer transition"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}

            {hasMultiple && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/55 text-white/90 text-xs font-medium tabular-nums"
              >
                {curIdx + 1} / {lightboxImages.length}
              </div>
            )}
          </div>
        );
      })()}

      {/* Keyboard Shortcuts Modal */}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
};
