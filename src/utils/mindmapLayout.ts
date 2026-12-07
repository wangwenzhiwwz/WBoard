import type { BoardItem, MindMapNodeItem } from '../types/board';

const H_GAP = 48;
const V_GAP = 10;

let measureCtx: CanvasRenderingContext2D | null = null;
let cachedFontFamily: string | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  return measureCtx;
}

function measureLinePx(line: string, fontSize = 15, boldScale = 1): number {
  const ctx = getMeasureContext();
  if (ctx) {
    if (!cachedFontFamily) {
      cachedFontFamily =
        (typeof window !== 'undefined' &&
          window.getComputedStyle(document.body).fontFamily) ||
        'system-ui, -apple-system, sans-serif';
    }
    const weight = boldScale > 1.05 ? 600 : 500;
    ctx.font = `${weight} ${fontSize}px ${cachedFontFamily}`;
    return ctx.measureText(line).width + 2;
  }

  let px = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0) || 0;
    if (/[\u3000-\u9fff\uff00-\uffef]/.test(ch)) {
      px += fontSize * 1.02;
    } else if (cp > 0x2000) {
      px += fontSize * 1.15;
    } else if (/[A-Z]/.test(ch)) {
      px += fontSize * 0.68;
    } else {
      px += fontSize * 0.54;
    }
  }
  return px * boldScale;
}

function visibleLineText(line: string): string {
  return line.replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/g, '$1');
}

export function estimateNodeWidth(node: MindMapNodeItem): number {
  const isRoot = node.parentId === null;
  const fontSize = isRoot ? 17 : node.fontSize || 15;
  const boldScale = isRoot || node.bold ? 1.08 : 1.0;
  let text = node.text || (node.link ? node.link.replace(/^https?:\/\//i, '').split('/')[0] : '空白节点');
  if (node.emoji) text = node.emoji + ' ' + text;
  const rawLines = text.split('\n');
  const lines = rawLines.map(visibleLineText);
  const hasBareUrl = lines.some((l) => /https?:\/\/|www\./i.test(l));
  const maxAllowed = hasBareUrl ? 760 : 580;
  const maxLinePx = Math.max(...lines.map((l) => measureLinePx(l, fontSize, boldScale)), 32);
  // Root has px-5 (40px) + border/safety; branch has px-2.5 (20px) + 6px safety
  const pad = isRoot ? 48 : 26;
  let w = Math.ceil(maxLinePx + pad);

  // Tags / priority chips add horizontal footprint.
  if (node.tags && node.tags.length > 0) {
    const tagPx = node.tags.reduce((s, t) => s + Math.max(24, measureLinePx(t, 11) + 18), 0);
    w = Math.max(w, tagPx + 16);
  }

  if (node.media && node.media.length > 0) {
    w = Math.max(w, 230);
  }
  if (isRoot) {
    return Math.max(120, Math.min(maxAllowed, w));
  }
  return Math.max(60, Math.min(maxAllowed, w));
}

export function estimateNodeHeight(node: MindMapNodeItem): number {
  const isRoot = node.parentId === null;
  const w = estimateNodeWidth(node);
  const innerW = Math.max(32, w - (isRoot ? 46 : 22));
  const fontSize = isRoot ? 17 : node.fontSize || 15;
  const boldScale = isRoot || node.bold ? 1.08 : 1.0;
  let text = node.text || (node.link ? node.link.replace(/^https?:\/\//i, '').split('/')[0] : ' ');
  if (node.emoji) text = node.emoji + ' ' + text;
  const paragraphs = text.split('\n').map(visibleLineText);

  let lines = 0;
  for (const p of paragraphs) {
    const pPx = measureLinePx(p, fontSize, boldScale);
    lines += Math.max(1, Math.ceil(Math.max(0, pPx - 0.5) / innerW));
  }

  let h = isRoot
    ? 46 + Math.max(0, lines - 1) * 24
    : 30 + Math.max(0, lines - 1) * 22;

  if (node.tags && node.tags.length > 0) {
    h += 22;
  }

  if (node.media && node.media.length > 0) {
    for (const m of node.media) {
      h += m.kind === 'video' ? 148 : 136;
    }
    h += 8;
  }
  return h;
}

/**
 * Returns a Set of all mindmap node IDs that are currently hidden because an ancestor is collapsed.
 */
export function getHiddenMindMapNodeIds(items: BoardItem[]): Set<string> {
  const nodes = items.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const hidden = new Set<string>();

  for (const node of nodes) {
    let currParentId = node.parentId;
    // Imported / corrupted data may contain a parentId cycle. Without a visited
    // set this loop never terminates and freezes the whole tab during render.
    const visited = new Set<string>([node.id]);
    while (currParentId) {
      if (visited.has(currParentId)) break;
      visited.add(currParentId);
      const parent = nodeMap.get(currParentId);
      if (!parent) break;
      if (parent.collapsed) {
        hidden.add(node.id);
        break;
      }
      currParentId = parent.parentId;
    }
  }
  return hidden;
}

/**
 * Auto-layouts a mind map tree rooted at `targetRootId` (or all roots if omitted)
 * using clean Whimsical-style horizontal tree spacing and dynamic fit-content widths.
 */
export function autoLayoutMindMap(items: BoardItem[], targetRootId?: string): BoardItem[] {
  const mindNodes = items.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const childrenMap = new Map<string, MindMapNodeItem[]>();

  for (const n of mindNodes) {
    if (n.parentId) {
      const list = childrenMap.get(n.parentId) || [];
      list.push(n);
      childrenMap.set(n.parentId, list);
    }
  }

  const roots = mindNodes.filter(
    (n) => n.parentId === null && (!targetRootId || n.id === targetRootId)
  );

  const updatedRects = new Map<string, { x: number; y: number; width: number }>();

  // `path` carries the active recursion chain so a cycle terminates instead of
  // overflowing the stack (getHiddenMindMapNodeIds can also be called on raw data).
  const getSubtreeHeight = (node: MindMapNodeItem, path: Set<string>): number => {
    const selfH = estimateNodeHeight(node);
    if (node.collapsed || path.has(node.id)) return selfH;
    const children = childrenMap.get(node.id) || [];
    if (children.length === 0) return selfH;
    const nextPath = new Set(path);
    nextPath.add(node.id);
    const childrenTotalH = children.reduce(
      (sum, c, idx) => sum + getSubtreeHeight(c, nextPath) + (idx > 0 ? V_GAP : 0),
      0
    );
    return Math.max(selfH, childrenTotalH);
  };

  const layoutSubtree = (
    node: MindMapNodeItem,
    x: number,
    centerY: number,
    dir: 'left' | 'right',
    path: Set<string>
  ) => {
    if (path.has(node.id)) return;
    const nextPath = new Set(path);
    nextPath.add(node.id);

    const nodeW = estimateNodeWidth(node);
    const selfH = estimateNodeHeight(node);
    updatedRects.set(node.id, { x, y: centerY - selfH / 2, width: nodeW });

    if (node.collapsed) return;
    const children = childrenMap.get(node.id) || [];
    if (children.length === 0) return;

    const leftChildren = children.filter((c) => c.direction === 'left');
    const rightChildren = children.filter((c) => c.direction !== 'left');

    const placeSide = (sideChildren: MindMapNodeItem[], sideDir: 'left' | 'right') => {
      if (sideChildren.length === 0) return;
      const totalH = sideChildren.reduce(
        (sum, c, idx) => sum + getSubtreeHeight(c, nextPath) + (idx > 0 ? V_GAP : 0),
        0
      );
      let currentTop = centerY - totalH / 2;
      for (const child of sideChildren) {
        const childW = estimateNodeWidth(child);
        const subH = getSubtreeHeight(child, nextPath);
        const childCenterY = currentTop + subH / 2;
        const childX =
          sideDir === 'right' ? x + nodeW + H_GAP : x - childW - H_GAP;
        layoutSubtree(child, childX, childCenterY, sideDir, nextPath);
        currentTop += subH + V_GAP;
      }
    };

    // Honour each child's own direction: previously a whole subtree inherited
    // the parent's dir, so "move branch to the left" only flipped text alignment.
    if (leftChildren.length > 0 && rightChildren.length > 0) {
      placeSide(leftChildren, 'left');
      placeSide(rightChildren, 'right');
    } else if (leftChildren.length > 0) {
      placeSide(leftChildren, 'left');
    } else {
      placeSide(rightChildren, dir);
    }
  };

  for (const root of roots) {
    const rootW = estimateNodeWidth(root);
    const rootH = estimateNodeHeight(root);
    const rootCenterY = root.y + rootH / 2;
    updatedRects.set(root.id, { x: root.x, y: root.y, width: rootW });

    if (root.collapsed) continue;
    const children = childrenMap.get(root.id) || [];
    if (children.length === 0) continue;

    const leftChildren = children.filter((c) => c.direction === 'left');
    const rightChildren = children.filter((c) => c.direction !== 'left');
    const rootPath = new Set<string>([root.id]);

    const layoutSide = (sideChildren: MindMapNodeItem[], dir: 'left' | 'right') => {
      if (sideChildren.length === 0) return;
      const totalH = sideChildren.reduce(
        (sum, c, idx) => sum + getSubtreeHeight(c, rootPath) + (idx > 0 ? V_GAP : 0),
        0
      );
      let currentTop = rootCenterY - totalH / 2;
      for (const child of sideChildren) {
        const childW = estimateNodeWidth(child);
        const subH = getSubtreeHeight(child, rootPath);
        const childCenterY = currentTop + subH / 2;
        const childX =
          dir === 'right'
            ? root.x + rootW + H_GAP
            : root.x - childW - H_GAP;
        layoutSubtree(child, childX, childCenterY, dir, rootPath);
        currentTop += subH + V_GAP;
      }
    };

    layoutSide(rightChildren, 'right');
    layoutSide(leftChildren, 'left');
  }

  return items.map((item) => {
    if (item.type === 'mindmap' && updatedRects.has(item.id)) {
      const rect = updatedRects.get(item.id)!;
      return {
        ...item,
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
      };
    }
    return item;
  });
}
