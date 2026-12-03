import type {
  Board,
  BoardItem,
  BoardTemplate,
  Connector,
  FlowItem,
  FlowShape,
  CodeBlockItem,
  ImageItem,
  LinkItem,
  ListCardColor,
  ListEntry,
  ListItem,
  ListStyleType,
  MediaAttachment,
  MindMapNodeItem,
  NodeColor,
  StickyColor,
  StickyNoteItem,
  TableItem,
  TextItem,
  VideoItem,
  Viewport,
} from '../types/board';
import { generateId } from './media';

type Dict = Record<string, unknown>;

const isObj = (v: unknown): v is Dict =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback: number): number => (isNum(v) ? v : fallback);
const flag = (v: unknown, fallback = false): boolean =>
  typeof v === 'boolean' ? v : fallback;

const NODE_COLORS = new Set<NodeColor>([
  'purple', 'blue', 'teal', 'green', 'amber', 'rose', 'indigo', 'slate',
]);
const STICKY_COLORS = new Set<StickyColor>([
  'yellow', 'pink', 'blue', 'green', 'purple', 'orange',
]);
const TEXT_SIZES = new Set<TextItem['fontSize']>(['sm', 'md', 'lg', 'xl']);
const STICKY_SIZES = new Set<NonNullable<StickyNoteItem['fontSize']>>([
  'auto', 'sm', 'md', 'lg',
]);
const LIST_TYPES = new Set<ListStyleType>(['checklist', 'bullet', 'numbered']);
const LIST_COLORS = new Set<ListCardColor>([
  'slate', 'purple', 'blue', 'green', 'amber', 'rose',
]);
const FLOW_SHAPES = new Set<FlowShape>([
  'rounded', 'rect', 'pill', 'diamond', 'parallelogram', 'database', 'circle',
]);
const CATEGORIES = new Set<Board['category']>(['mindmap', 'whiteboard', 'hybrid']);

/** Colors are interpolated into SVG attributes during export, so keep them inert. */
export function isSafeColor(value: string): boolean {
  return /^#[0-9a-fA-F]{3,8}$/.test(value) || /^[a-zA-Z]{1,24}$/.test(value);
}

function normalizeViewport(raw: unknown): Viewport {
  if (!isObj(raw)) return { x: 0, y: 0, zoom: 1 };
  const zoom = num(raw.zoom, 1);
  return {
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    zoom: Math.min(10, Math.max(0.05, zoom)),
  };
}

function normalizeMedia(raw: unknown): MediaAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: MediaAttachment[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const m = raw[index];
    if (!isObj(m)) continue;
    const url = str(m.url);
    if (!url) continue;
    out.push({
      // Deterministic fallback id: a random one here made every pull rebuild
      // the payload differently and re-upload it forever.
      id: str(m.id) || `med_${index}`,
      kind: m.kind === 'video' ? 'video' : 'image',
      url,
      youtubeId: typeof m.youtubeId === 'string' ? m.youtubeId : null,
      title: typeof m.title === 'string' ? m.title : undefined,
    });
  }
  return out.length > 0 ? out : undefined;
}

export function normalizeItem(raw: unknown, index = 0): BoardItem | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id) || `item_${index}`;
  const x = num(raw.x, 0);
  const y = num(raw.y, 0);
  const width = Math.max(20, num(raw.width, 200));
  const height = Math.max(20, num(raw.height, 160));

  switch (raw.type) {
    case 'mindmap': {
      const media = normalizeMedia(raw.media);
      const direction = raw.direction === 'left' || raw.direction === 'right' ? raw.direction : undefined;
      const color: NodeColor = NODE_COLORS.has(raw.color as NodeColor)
        ? (raw.color as NodeColor)
        : 'purple';
      const node: MindMapNodeItem = {
        id,
        type: 'mindmap',
        x,
        y,
        width,
        parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
        text: str(raw.text),
        color,
        collapsed: flag(raw.collapsed),
      };
      if (direction) node.direction = direction;
      if (media) node.media = media;
      // New content fields
      if (typeof raw.link === 'string' && /^https?:\/\//i.test(raw.link)) node.link = raw.link;
      if (typeof raw.emoji === 'string' && raw.emoji.trim()) node.emoji = raw.emoji.trim();
      if (typeof raw.note === 'string' && raw.note.trim()) node.note = raw.note;
      if (Array.isArray(raw.tags)) {
        const tags = raw.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim())
          .slice(0, 12);
        if (tags.length > 0) node.tags = tags;
      }
      if (raw.priority === 'high' || raw.priority === 'medium' || raw.priority === 'low') {
        node.priority = raw.priority;
      }
      // New style fields
      const shape = raw.shape;
      if (shape === 'rounded' || shape === 'capsule' || shape === 'square') node.shape = shape;
      if (isNum(raw.fontSize)) node.fontSize = Math.min(48, Math.max(9, Math.round(raw.fontSize)));
      if (typeof raw.bold === 'boolean') node.bold = raw.bold;
      if (typeof raw.bgColor === 'string' && isSafeColor(raw.bgColor)) node.bgColor = raw.bgColor;
      if (typeof raw.borderColor === 'string' && isSafeColor(raw.borderColor)) node.borderColor = raw.borderColor;
      return node;
    }
    case 'sticky': {
      const color: StickyColor = STICKY_COLORS.has(raw.color as StickyColor)
        ? (raw.color as StickyColor)
        : 'yellow';
      const fontSize = STICKY_SIZES.has(raw.fontSize as NonNullable<StickyNoteItem['fontSize']>)
        ? (raw.fontSize as NonNullable<StickyNoteItem['fontSize']>)
        : 'auto';
      const note: StickyNoteItem = {
        id, type: 'sticky', x, y, width, height,
        text: str(raw.text), color, fontSize,
        bold: flag(raw.bold),
        italic: flag(raw.italic),
        underline: flag(raw.underline),
        align: raw.align === 'center' ? 'center' : 'left',
        votes: Math.max(0, Math.round(num(raw.votes, 0))),
      };
      if (typeof raw.author === 'string') note.author = raw.author;
      if (typeof raw.showAuthor === 'boolean') note.showAuthor = raw.showAuthor;
      if (typeof raw.title === 'string' && raw.title.trim()) note.title = raw.title.trim();
      if (Array.isArray(raw.tags)) {
        const tags = raw.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim())
          .slice(0, 12);
        if (tags.length > 0) note.tags = tags;
      }
      if (typeof raw.starred === 'boolean') note.starred = raw.starred;
      if (typeof raw.pinned === 'boolean') note.pinned = raw.pinned;
      return note;
    }
    case 'text': {
      const fontSize = TEXT_SIZES.has(raw.fontSize as TextItem['fontSize'])
        ? (raw.fontSize as TextItem['fontSize'])
        : 'md';
      const item: TextItem = {
        id, type: 'text', x, y, width,
        text: str(raw.text), fontSize,
        color: isSafeColor(str(raw.color, '#1E293B')) ? str(raw.color, '#1E293B') : '#1E293B',
        bold: flag(raw.bold),
        italic: flag(raw.italic),
        hasBg: flag(raw.hasBg),
        isCode: flag(raw.isCode),
      };
      const align = raw.align;
      if (align === 'center' || align === 'right') item.align = align;
      return item;
    }
    case 'list': {
      const listType: ListStyleType = LIST_TYPES.has(raw.listType as ListStyleType)
        ? (raw.listType as ListStyleType)
        : 'checklist';
      const color: ListCardColor = LIST_COLORS.has(raw.color as ListCardColor)
        ? (raw.color as ListCardColor)
        : 'purple';
      const entries: ListEntry[] = Array.isArray(raw.entries)
        ? raw.entries
            .filter((e): e is Dict => isObj(e))
            .map((e, idx) => ({
              id: str(e.id) || `le_${idx}`,
              text: str(e.text),
              checked: flag(e.checked),
            }))
        : [];
      const item: ListItem = {
        id,
        type: 'list',
        x,
        y,
        width: Math.max(200, width),
        title: str(raw.title, '待办清单'),
        listType,
        color,
        entries,
      };
      return item;
    }
    case 'table': {
      const color: ListCardColor = LIST_COLORS.has(raw.color as ListCardColor)
        ? (raw.color as ListCardColor)
        : 'purple';
      const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
      const normalizedRows: string[][] = rawRows
        .filter((r): r is unknown[] => Array.isArray(r))
        .map((r) => r.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))));
      const colCount = Math.max(
        1,
        normalizedRows.reduce((m, r) => Math.max(m, r.length), 0) || 3
      );
      const rows =
        normalizedRows.length > 0
          ? normalizedRows.map((r) => {
              const padded = r.slice(0, colCount);
              while (padded.length < colCount) padded.push('');
              return padded;
            })
          : [
              ['列 1', '列 2', '列 3'],
              ['', '', ''],
              ['', '', ''],
            ];
      const colWidths = Array.isArray(raw.colWidths)
        ? raw.colWidths
            .slice(0, colCount)
            .map((w) => (isNum(w) && w >= 60 ? Math.round(w) : 140))
        : undefined;
      const item: TableItem = {
        id,
        type: 'table',
        x,
        y,
        width: Math.max(240, width),
        title: typeof raw.title === 'string' ? raw.title : '',
        color,
        hasHeaderRow: raw.hasHeaderRow !== false,
        striped: flag(raw.striped, false),
        rows,
        ...(colWidths && colWidths.length === colCount ? { colWidths } : {}),
      };
      return item;
    }
    case 'flow': {
      const shape: FlowShape = FLOW_SHAPES.has(raw.shape as FlowShape)
        ? (raw.shape as FlowShape)
        : 'rounded';
      const color: NodeColor = NODE_COLORS.has(raw.color as NodeColor)
        ? (raw.color as NodeColor)
        : 'blue';
      const item: FlowItem = {
        id,
        type: 'flow',
        x,
        y,
        width: Math.max(80, width),
        height: Math.max(44, height),
        shape,
        text: str(raw.text, '流程节点'),
        color,
        filled: flag(raw.filled, false),
      };
      return item;
    }
    case 'code': {
      const item: CodeBlockItem = {
        id,
        type: 'code',
        x,
        y,
        width: Math.max(260, width),
        code: typeof raw.code === 'string' ? raw.code : '',
        language: typeof raw.language === 'string' && raw.language ? raw.language : 'typescript',
        ...(typeof raw.title === 'string' && raw.title ? { title: raw.title } : {}),
        showLineNumbers: raw.showLineNumbers !== false,
        wrapLines: flag(raw.wrapLines, false),
      };
      return item;
    }
    case 'image': {
      const url = str(raw.url);
      if (!url) return null;
      const item: ImageItem = { id, type: 'image', x, y, width, height, url };
      if (typeof raw.caption === 'string') item.caption = raw.caption;
      if (isObj(raw.crop)) {
        const cx = num(raw.crop.x, 0);
        const cy = num(raw.crop.y, 0);
        const cw = num(raw.crop.w, 1);
        const ch = num(raw.crop.h, 1);
        if (cw >= 0.05 && ch >= 0.05 && cx >= 0 && cy >= 0 && cx + cw <= 1.001 && cy + ch <= 1.001) {
          item.crop = {
            x: Math.max(0, Math.min(0.95, cx)),
            y: Math.max(0, Math.min(0.95, cy)),
            w: Math.max(0.05, Math.min(1, cw)),
            h: Math.max(0.05, Math.min(1, ch)),
          };
        }
      }
      return item;
    }
    case 'video': {
      const url = str(raw.url);
      if (!url) return null;
      const item: VideoItem = {
        id, type: 'video', x, y, width, height, url,
        youtubeId: typeof raw.youtubeId === 'string' ? raw.youtubeId : null,
      };
      if (typeof raw.title === 'string') item.title = raw.title;
      return item;
    }
    case 'link': {
      const url = str(raw.url);
      // Only http(s) may become a clickable card: a `javascript:` payload in a
      // synced/imported board would otherwise become a live link.
      if (!/^https?:\/\//i.test(url)) return null;
      const item: LinkItem = { id, type: 'link', x, y, width, height, url };
      if (typeof raw.title === 'string') item.title = raw.title;
      if (typeof raw.description === 'string') item.description = raw.description;
      if (typeof raw.siteName === 'string') item.siteName = raw.siteName;
      return item;
    }
    default:
      return null;
  }
}

/**
 * A parentId cycle or a dangling parent makes the mindmap layout loop forever.
 * Detach affected nodes so they become independent roots instead.
 */
function breakParentCycles(items: BoardItem[]): void {
  const nodes = items.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const node of nodes) {
    const seen = new Set<string>([node.id]);
    let parentId = node.parentId;
    let broken = false;
    while (parentId) {
      if (seen.has(parentId)) {
        broken = true;
        break;
      }
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) {
        broken = true;
        break;
      }
      parentId = parent.parentId;
    }
    if (broken) node.parentId = null;
  }
}

function normalizeConnectors(raw: unknown, itemIds: Set<string>): Connector[] {
  if (!Array.isArray(raw)) return [];
  const out: Connector[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const c = raw[index];
    if (!isObj(c)) continue;
    const fromId = str(c.fromId);
    const toId = str(c.toId);
    if (!fromId || !toId || !itemIds.has(fromId) || !itemIds.has(toId)) continue;
    const conn: Connector = {
      // Deterministic fallback id — see normalizeMedia above.
      id: str(c.id) || `conn_${fromId}_${toId}_${index}`,
      fromId,
      toId,
      style: c.style === 'dashed' ? 'dashed' : 'solid',
    };
    if (c.routing === 'orthogonal' || c.routing === 'straight' || c.routing === 'curve') {
      conn.routing = c.routing;
    }
    if (typeof c.label === 'string') conn.label = c.label;
    if (typeof c.color === 'string' && isSafeColor(c.color)) conn.color = c.color;
    out.push(conn);
  }
  return out;
}

function normalizeItemList(raw: unknown): BoardItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardItem[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const item = normalizeItem(raw[index], index);
    if (!item) continue;
    // Deterministic dedupe suffix so repeated normalization is idempotent.
    if (ids.has(item.id)) item.id = `${item.id}_dup${index}`;
    ids.add(item.id);
    out.push(item);
  }
  breakParentCycles(out);
  return out;
}

/**
 * @param now Fallback timestamp for payloads that carry no `createdAt` /
 *   `updatedAt`. Importers pass `Date.now()`; the sync path passes `0` so the
 *   result is deterministic — stamping a fresh timestamp on every pull made an
 *   unchanged item look newly edited forever.
 */
export function normalizeBoard(
  raw: unknown,
  fallbackTitle = '未命名画板',
  now = Date.now()
): Board | null {
  if (!isObj(raw)) return null;
  const items = normalizeItemList(raw.items);
  const itemIds = new Set(items.map((i) => i.id));
  const category = CATEGORIES.has(raw.category as Board['category'])
    ? (raw.category as Board['category'])
    : 'hybrid';
  const board: Board = {
    id: str(raw.id) || generateId('board'),
    title: str(raw.title, fallbackTitle) || fallbackTitle,
    starred: flag(raw.starred),
    trashed: flag(raw.trashed),
    category,
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
    viewport: normalizeViewport(raw.viewport),
    items,
    connectors: normalizeConnectors(raw.connectors, itemIds),
  };
  if (typeof raw.description === 'string') board.description = raw.description;
  if (typeof raw.folder === 'string' && raw.folder.trim()) board.folder = raw.folder.trim();
  // Mind map theme + branch style
  const theme = raw.mindmapTheme;
  if (theme === 'default' || theme === 'business' || theme === 'fresh' || theme === 'dark') {
    board.mindmapTheme = theme;
  }
  const branchStyle = raw.branchStyle;
  if (branchStyle === 'curve' || branchStyle === 'dashed' || branchStyle === 'elbow' || branchStyle === 'straight') {
    board.branchStyle = branchStyle;
  }
  if (isNum(raw.branchWidth)) board.branchWidth = Math.min(8, Math.max(1, raw.branchWidth));
  return board;
}

export function normalizeTemplate(raw: unknown, now = Date.now()): BoardTemplate | null {
  if (!isObj(raw)) return null;
  const items = normalizeItemList(raw.items);
  const itemIds = new Set(items.map((i) => i.id));
  return {
    id: str(raw.id) || generateId('tpl'),
    title: str(raw.title, '未命名模板') || '未命名模板',
    description: str(raw.description),
    accent: str(raw.accent, 'from-violet-500 to-indigo-500'),
    createdAt: num(raw.createdAt, now),
    updatedAt: num(raw.updatedAt, now),
    viewport: normalizeViewport(raw.viewport),
    items,
    connectors: normalizeConnectors(raw.connectors, itemIds),
  };
}

export function sanitizeBoardList(raw: unknown): Board[] {
  if (!Array.isArray(raw)) return [];
  const out: Board[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const board = normalizeBoard(raw[index]);
    if (!board) continue;
    // Deterministic suffix: a random id here would mint a brand-new board on
    // every reload, which sync would then upload as a separate document.
    if (ids.has(board.id)) board.id = `${board.id}_dup${index}`;
    ids.add(board.id);
    out.push(board);
  }
  return out;
}

export function sanitizeTemplateList(raw: unknown): BoardTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardTemplate[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const tpl = normalizeTemplate(raw[index]);
    if (!tpl) continue;
    if (ids.has(tpl.id)) tpl.id = `${tpl.id}_dup${index}`;
    ids.add(tpl.id);
    out.push(tpl);
  }
  return out;
}

export interface ImportParseResult {
  boards: Board[];
  templates: BoardTemplate[];
  skippedBoards: number;
  skippedTemplates: number;
  error: string | null;
}

/** Accepts a full backup payload, a bare array of boards, or a single board. */
export function parseImportPayload(text: string): ImportParseResult {
  const empty: ImportParseResult = {
    boards: [], templates: [], skippedBoards: 0, skippedTemplates: 0, error: null,
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ...empty, error: '文件不是有效的 JSON' };
  }

  let boardCandidates: unknown[] = [];
  let templateCandidates: unknown[] = [];
  if (isObj(parsed) && Array.isArray(parsed.boards)) {
    boardCandidates = parsed.boards;
    if (Array.isArray(parsed.templates)) templateCandidates = parsed.templates;
  } else if (Array.isArray(parsed)) {
    boardCandidates = parsed;
  } else if (isObj(parsed)) {
    boardCandidates = [parsed];
  } else {
    return { ...empty, error: '未识别到 WBoard 数据格式' };
  }

  const boards: Board[] = [];
  const templates: BoardTemplate[] = [];
  const seenBoards = new Set<string>();
  const seenTemplates = new Set<string>();
  let skippedBoards = 0;
  let skippedTemplates = 0;

  for (let index = 0; index < boardCandidates.length; index += 1) {
    const board = normalizeBoard(boardCandidates[index]);
    if (!board) {
      skippedBoards += 1;
      continue;
    }
    if (seenBoards.has(board.id)) board.id = `${board.id}_dup${index}`;
    seenBoards.add(board.id);
    boards.push(board);
  }
  for (let index = 0; index < templateCandidates.length; index += 1) {
    const tpl = normalizeTemplate(templateCandidates[index]);
    if (!tpl) {
      skippedTemplates += 1;
      continue;
    }
    if (seenTemplates.has(tpl.id)) tpl.id = `${tpl.id}_dup${index}`;
    seenTemplates.add(tpl.id);
    templates.push(tpl);
  }

  return { boards, templates, skippedBoards, skippedTemplates, error: null };
}
