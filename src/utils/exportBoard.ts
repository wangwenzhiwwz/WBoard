import type { Board, BoardItem, MindMapNodeItem } from '../types/board';
import { estimateNodeHeight, getHiddenMindMapNodeIds } from './mindmapLayout';
import { LIST_CARD_COLORS, NODE_COLORS, STICKY_COLORS, resolveNodeTheme } from './theme';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeFilename(name: string): string {
  // Stripping control characters is the point of this sanitizer.
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'wboard';
}

/** Connector colors are interpolated into SVG attributes; keep them inert. */
function safeColor(value: string | undefined): string {
  const s = value || '#8B5CF6';
  return /^#[0-9a-fA-F]{3,8}$/.test(s) || /^[a-zA-Z]{1,24}$/.test(s)
    ? s
    : '#8B5CF6';
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFilename(filename);
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function exportBoardAsJson(board: Board): void {
  const blob = new Blob([JSON.stringify(board, null, 2)], {
    type: 'application/json',
  });
  downloadBlob(blob, `${board.title || 'wboard'}.json`);
}

export function exportBoardAsMarkdown(board: Board): void {
  const hidden = getHiddenMindMapNodeIds(board.items);
  const visibleItems = board.items.filter((i) => !hidden.has(i.id));
  const mindNodes = visibleItems.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const childrenMap = new Map<string, MindMapNodeItem[]>();
  for (const n of mindNodes) {
    if (n.parentId) {
      const arr = childrenMap.get(n.parentId) || [];
      arr.push(n);
      childrenMap.set(n.parentId, arr);
    }
  }

  const lines: string[] = [`# ${board.title || '未命名白板'}`, ''];
  if (board.description) {
    lines.push(`> ${board.description}`, '');
  }

  const roots = mindNodes.filter((n) => n.parentId === null);
  if (roots.length > 0) {
    lines.push('## 思维导图', '');
    const walk = (node: MindMapNodeItem, depth: number) => {
      const indent = '  '.repeat(depth);
      let text = (node.text || '空白节点').replace(/\n/g, ' ');
      if (node.emoji) text = `${node.emoji} ${text}`;
      if (node.priority) {
        const mark = node.priority === 'high' ? '!!' : node.priority === 'medium' ? '!' : '';
        if (mark) text = `${mark}${text}`;
      }
      if (node.link) text = `[${text}](${node.link})`;
      lines.push(`${indent}- ${depth === 0 ? `**${text}**` : text}`);
      if (node.tags && node.tags.length > 0) {
        lines.push(`${indent}  ${node.tags.map((t) => `#${t}`).join(' ')}`);
      }
      if (node.note) {
        lines.push(`${indent}  > ${node.note.replace(/\n/g, ' ')}`);
      }
      if (node.media && node.media.length > 0) {
        for (const m of node.media) {
          lines.push(`${indent}  - [${m.title || (m.kind === 'video' ? '视频' : '图片')}](${m.url})`);
        }
      }
      const children = childrenMap.get(node.id) || [];
      for (const c of children) walk(c, depth + 1);
    };
    for (const r of roots) {
      walk(r, 0);
      lines.push('');
    }
  }

  const stickies = visibleItems.filter((i) => i.type === 'sticky');
  if (stickies.length > 0) {
    lines.push('## 便签笔记', '');
    for (const s of stickies) {
      const author = s.author ? ` — *${s.author}*` : '';
      const tags = s.tags && s.tags.length > 0 ? ` ${s.tags.map((t) => `\`${t}\``).join(' ')}` : '';
      const marks = `${s.pinned ? '📌' : ''}${s.starred ? '⭐' : ''}`;
      const title = s.title ? `**${s.title}** — ` : '';
      lines.push(`- ${marks} ${title}${s.text.replace(/\n/g, ' ') || '(空白便签)'}${tags}${author}`.trim());
    }
    lines.push('');
  }

  const lists = visibleItems.filter((i) => i.type === 'list');
  if (lists.length > 0) {
    lines.push('## 列表清单', '');
    for (const l of lists) {
      lines.push(`### ${l.title || '待办清单'}`);
      l.entries.forEach((entry, idx) => {
        const prefix =
          l.listType === 'checklist'
            ? `- [${entry.checked ? 'x' : ' '}] `
            : l.listType === 'numbered'
            ? `${idx + 1}. `
            : '- ';
        lines.push(`${prefix}${entry.text}`);
      });
      lines.push('');
    }
  }

  const tables = visibleItems.filter((i) => i.type === 'table');
  if (tables.length > 0) {
    lines.push('## 表格', '');
    for (const tb of tables) {
      if (tb.title) lines.push(`### ${tb.title}`, '');
      const colCount = Math.max(1, tb.rows[0]?.length || 1);
      const escapeCell = (s: string) => (s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br/>');
      tb.rows.forEach((row, rIdx) => {
        const padded = Array.from({ length: colCount }, (_, cIdx) => escapeCell(row[cIdx] ?? ''));
        lines.push(`| ${padded.join(' | ')} |`);
        if (rIdx === 0) {
          lines.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
        }
      });
      lines.push('');
    }
  }

  const flows = visibleItems.filter((i) => i.type === 'flow');
  if (flows.length > 0) {
    const flowIds = new Set(flows.map((f) => f.id));
    lines.push('## 流程图', '', '```mermaid', 'flowchart LR');
    const safeLabel = (s: string) => (s || '节点').replace(/"/g, "'").replace(/\r?\n/g, ' ');
    for (const f of flows) {
      const lbl = safeLabel(f.text);
      const nodeExpr =
        f.shape === 'diamond'
          ? `${f.id}{"${lbl}"}`
          : f.shape === 'pill'
          ? `${f.id}(["${lbl}"])`
          : f.shape === 'circle'
          ? `${f.id}(("${lbl}"))`
          : f.shape === 'database'
          ? `${f.id}[("${lbl}")]`
          : f.shape === 'parallelogram'
          ? `${f.id}[/"${lbl}"/]`
          : f.shape === 'rect'
          ? `${f.id}["${lbl}"]`
          : `${f.id}("${lbl}")`;
      lines.push(`  ${nodeExpr}`);
    }
    for (const c of board.connectors) {
      if (flowIds.has(c.fromId) && flowIds.has(c.toId)) {
        const edge = c.style === 'dashed' ? '-.->' : '-->';
        const lbl = c.label ? `|${safeLabel(c.label)}|` : '';
        lines.push(`  ${c.fromId} ${edge}${lbl} ${c.toId}`);
      }
    }
    lines.push('```', '');
  }

  const texts = visibleItems.filter((i) => i.type === 'text');
  if (texts.length > 0) {
    lines.push('## 文字块', '');
    for (const t of texts) {
      lines.push(t.text || '');
      lines.push('');
    }
  }

  const media = visibleItems.filter((i) => i.type === 'image' || i.type === 'video');
  if (media.length > 0) {
    lines.push('## 媒体资源', '');
    for (const m of media) {
      if (m.type === 'image') {
        const label = m.caption || '图片';
        const src = m.url.startsWith('data:') ? '[本地嵌入式图片]' : m.url;
        lines.push(`- 🖼️ ${label}: ${src}`);
      } else {
        lines.push(`- 🎬 [${m.title || '视频'}](${m.url})`);
      }
    }
    lines.push('');
  }

  const links = visibleItems.filter((i) => i.type === 'link');
  if (links.length > 0) {
    lines.push('## 网站链接', '');
    for (const l of links) {
      lines.push(`- 🔗 [${l.title || l.siteName || l.url}](${l.url})`);
    }
    lines.push('');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  downloadBlob(blob, `${board.title || 'wboard'}.md`);
}

function getStickyBgHex(color: string): { bg: string; border: string; text: string } {
  const map: Record<string, { bg: string; border: string; text: string }> = {
    yellow: { bg: '#FEF3C7', border: '#FDE68A', text: '#451A03' },
    pink: { bg: '#FCE7F3', border: '#FBCFE8', text: '#500724' },
    blue: { bg: '#E0F2FE', border: '#BAE6FD', text: '#082F49' },
    green: { bg: '#D1FAE5', border: '#A7F3D0', text: '#022C22' },
    purple: { bg: '#EDE9FE', border: '#DDD6FE', text: '#2E1065' },
    orange: { bg: '#FFEDD5', border: '#FED7AA', text: '#431407' },
  };
  return map[color] || map.yellow;
}

function getItemBox(item: BoardItem): { x: number; y: number; w: number; h: number } {
  const h =
    item.type === 'mindmap'
      ? estimateNodeHeight(item)
      : item.type === 'list'
      ? Math.max(96, 76 + item.entries.length * 28)
      : item.type === 'table'
      ? Math.max(110, (item.title ? 46 : 16) + item.rows.length * 36)
      : item.type === 'code'
      ? Math.max(120, 56 + (item.code || '').split('\n').length * 20)
      : item.type === 'text'
      ? Math.max(40, 16 + Math.max(1, (item.text || '').split('\n').length) * 24)
      : item.height || 48;
  return { x: item.x, y: item.y, w: item.width, h };
}

export function getConnectorEndpoints(
  from: BoardItem,
  to: BoardItem
): { x1: number; y1: number; x2: number; y2: number; axis: 'horizontal' | 'vertical' } {
  const a = getItemBox(from);
  const b = getItemBox(to);
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  // Compare edge-to-edge gaps so wide/tall cards anchor to the true facing side
  // and Bezier tangents always stay perpendicular to the anchored edge.
  const gapX = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
  const useHorizontal =
    gapX > 0 || gapY > 0 ? gapX >= gapY : Math.abs(dx) >= Math.abs(dy);

  if (useHorizontal) {
    const x1 = dx >= 0 ? a.x + a.w : a.x;
    const x2 = dx >= 0 ? b.x - 2 : b.x + b.w + 2;
    return { x1, y1: acy, x2, y2: bcy, axis: 'horizontal' };
  }
  const isTransparentLeafFrom =
    from.type === 'mindmap' && from.parentId !== null && !from.bgColor;
  const isTransparentLeafTo =
    to.type === 'mindmap' && to.parentId !== null && !to.bgColor;
  const y1 =
    dy >= 0
      ? a.y + a.h - (isTransparentLeafFrom ? 2 : 0)
      : a.y + (isTransparentLeafFrom ? 4 : 0);
  const y2 =
    dy >= 0
      ? b.y - 2 + (isTransparentLeafTo ? 4 : 0)
      : b.y + b.h + 2 - (isTransparentLeafTo ? 2 : 0);
  return { x1: acx, y1, x2: bcx, y2, axis: 'vertical' };
}

export function buildConnectorPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  routing: 'curve' | 'orthogonal' | 'straight' = 'curve',
  axis?: 'horizontal' | 'vertical'
): string {
  if (routing === 'straight') {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const adx = Math.abs(x2 - x1);
  const ady = Math.abs(y2 - y1);
  const useHorizontal = axis ? axis === 'horizontal' : adx >= ady;

  if (routing === 'orthogonal') {
    if (useHorizontal) {
      const mx = (x1 + x2) / 2;
      const sx = x2 >= x1 ? 1 : -1;
      const sy = y2 >= y1 ? 1 : -1;
      const r = Math.min(8, adx / 4, ady / 2);
      if (r < 2) return `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`;
      return `M ${x1} ${y1} L ${mx - sx * r} ${y1} Q ${mx} ${y1} ${mx} ${y1 + sy * r} L ${mx} ${
        y2 - sy * r
      } Q ${mx} ${y2} ${mx + sx * r} ${y2} L ${x2} ${y2}`;
    }
    const my = (y1 + y2) / 2;
    const sx = x2 >= x1 ? 1 : -1;
    const sy = y2 >= y1 ? 1 : -1;
    const r = Math.min(8, ady / 4, adx / 2);
    if (r < 2) return `M ${x1} ${y1} L ${x1} ${my} L ${x2} ${my} L ${x2} ${y2}`;
    return `M ${x1} ${y1} L ${x1} ${my - sy * r} Q ${x1} ${my} ${x1 + sx * r} ${my} L ${
      x2 - sx * r
    } ${my} Q ${x2} ${my} ${x2} ${my + sy * r} L ${x2} ${y2}`;
  }
  if (useHorizontal) {
    const sx = x2 >= x1 ? 1 : -1;
    const stem = Math.min(18, adx * 0.25);
    const sx1 = x1 + sx * stem;
    const sx2 = x2 - sx * stem;
    const dx = Math.max(24, Math.abs(sx2 - sx1) * 0.48);
    return `M ${x1} ${y1} L ${sx1} ${y1} C ${sx1 + sx * dx} ${y1}, ${
      sx2 - sx * dx
    } ${y2}, ${sx2} ${y2} L ${x2} ${y2}`;
  }
  const sy = y2 >= y1 ? 1 : -1;
  const stem = Math.min(18, ady * 0.25);
  const sy1 = y1 + sy * stem;
  const sy2 = y2 - sy * stem;
  const dy = Math.max(24, Math.abs(sy2 - sy1) * 0.48);
  return `M ${x1} ${y1} L ${x1} ${sy1} C ${x1} ${sy1 + sy * dy}, ${x2} ${
    sy2 - sy * dy
  }, ${x2} ${sy2} L ${x2} ${y2}`;
}

export function buildBoardSvgString(board: Board): {
  svg: string;
  width: number;
  height: number;
} {
  const hidden = getHiddenMindMapNodeIds(board.items);
  const visibleItems = board.items.filter((i) => !hidden.has(i.id));

  if (visibleItems.length === 0) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500"><rect width="800" height="500" fill="#F8FAFC"/><text x="400" y="250" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="18">${escapeXml(
      board.title || 'WBoard'
    )}</text></svg>`;
    return { svg, width: 800, height: 500 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of visibleItems) {
    const box = getItemBox(item);
    if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) continue;
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  // Every box was invalid: fall back to a sane canvas instead of emitting NaN.
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 400;
    maxY = 300;
  }

  const pad = 64;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const width = Math.max(400, Math.ceil(maxX - minX));
  const height = Math.max(300, Math.ceil(maxY - minY));

  const mindNodes = visibleItems.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const mindMap = new Map(mindNodes.map((n) => [n.id, n]));
  const itemMap = new Map(visibleItems.map((i) => [i.id, i]));

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">`
  );
  parts.push(
    `<defs><pattern id="wb-dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="#CBD5E1"/></pattern></defs>`
  );
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#F8FAFC"/>`);
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="url(#wb-dots)"/>`);

  // Mindmap edges
  for (const node of mindNodes) {
    if (!node.parentId) continue;
    const parent = mindMap.get(node.parentId);
    if (!parent) continue;
    const pH = estimateNodeHeight(parent);
    const nH = estimateNodeHeight(node);
    const pY = parent.y + pH / 2;
    const nY = node.y + nH / 2;
    const isLeft = node.x + node.width / 2 < parent.x + parent.width / 2;
    const startX = isLeft ? parent.x : parent.x + parent.width;
    const endX = isLeft ? node.x + node.width : node.x;
    const midX = (startX + endX) / 2;
    const stroke = resolveNodeTheme(board.mindmapTheme, node.color).stroke;
    const branchStyle = board.branchStyle || 'curve';
    const branchWidth = board.branchWidth || 2;
    let d: string;
    let dash: string | undefined;
    if (branchStyle === 'elbow') {
      d = `M ${startX} ${pY} H ${midX} V ${nY} H ${endX}`;
    } else if (branchStyle === 'straight') {
      d = `M ${startX} ${pY} L ${endX} ${nY}`;
    } else {
      d = `M ${startX} ${pY} C ${midX} ${pY}, ${midX} ${nY}, ${endX} ${nY}`;
      dash = branchStyle === 'dashed' ? '6 5' : undefined;
    }
    parts.push(
      `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${branchWidth}" stroke-linecap="round" stroke-opacity="0.85"${
        dash ? ` stroke-dasharray="${dash}"` : ''
      }/>`
    );
  }

  // Free connectors
  const connColors = new Set<string>(['#8B5CF6']);
  for (const c of board.connectors) connColors.add(safeColor(c.color));
  for (const col of connColors) {
    const id = `arr-${col.replace('#', '')}`;
    parts.push(
      `<defs><marker id="${id}" markerWidth="7" markerHeight="6" refX="6" refY="3" orient="auto"><polygon points="0 0.5, 7 3, 0 5.5" fill="${col}"/></marker></defs>`
    );
  }
  for (const conn of board.connectors) {
    const from = itemMap.get(conn.fromId);
    const to = itemMap.get(conn.toId);
    if (!from || !to) continue;
    const { x1, y1, x2, y2, axis } = getConnectorEndpoints(from, to);
    const path = buildConnectorPath(x1, y1, x2, y2, conn.routing || 'curve', axis);
    const col = safeColor(conn.color);
    const markerId = `arr-${col.replace('#', '')}`;
    parts.push(
      `<path d="${path}" fill="none" stroke="${col}" stroke-width="2" ${
        conn.style === 'dashed' ? 'stroke-dasharray="6 5"' : ''
      } marker-end="url(#${markerId})"/>`
    );
    if (conn.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const lw = Math.max(48, conn.label.length * 12 + 16);
      parts.push(
        `<rect x="${mx - lw / 2}" y="${my - 12}" width="${lw}" height="24" rx="12" fill="#FFFFFF" stroke="${col}" stroke-width="1.5"/>`
      );
      parts.push(
        `<text x="${mx}" y="${my + 4}" text-anchor="middle" fill="#1E293B" font-family="sans-serif" font-size="12" font-weight="500">${escapeXml(
          conn.label
        )}</text>`
      );
    }
  }

  // Items
  for (const item of visibleItems) {
    const box = getItemBox(item);
    if (item.type === 'mindmap') {
      const isRoot = item.parentId === null;
      const themeStyle = resolveNodeTheme(board.mindmapTheme, item.color);
      const shapeRadius = item.shape === 'capsule' ? box.h / 2 : item.shape === 'square' ? 3 : 10;
      const bgHex = item.bgColor || (isRoot ? themeStyle.rootBg : themeStyle.bg);
      const textHex = isRoot ? themeStyle.rootText : themeStyle.text;
      if (isRoot) {
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="12" fill="${bgHex}" stroke="${item.borderColor || themeStyle.stroke}" stroke-width="1.5"/>`
        );
      } else {
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${shapeRadius}" fill="${bgHex}" fill-opacity="0.72" stroke="${item.borderColor || themeStyle.stroke}" stroke-opacity="0.3" stroke-width="1"/>`
        );
      }
      const fontSize = isRoot ? 15 : item.fontSize || 14;
      let firstLineText = (item.text || '空白节点').split('\n')[0];
      if (item.emoji) firstLineText = `${item.emoji} ${firstLineText}`;
      const lines = (item.text || '空白节点').split('\n');
      const startY = box.y + (isRoot ? 26 : 19);
      lines.forEach((line, idx) => {
        const display = idx === 0 && item.emoji ? `${item.emoji} ${line}` : line;
        const tx = isRoot
          ? box.x + box.w / 2
          : item.direction === 'left'
          ? box.x + box.w - 8
          : box.x + 8;
        const anchor = isRoot ? 'middle' : item.direction === 'left' ? 'end' : 'start';
        parts.push(
          `<text x="${tx}" y="${startY + idx * 20}" text-anchor="${anchor}" fill="${textHex}" font-family="sans-serif" font-size="${fontSize}" font-weight="${
            isRoot ? '600' : item.bold ? '700' : '500'
          }">${escapeXml(display)}</text>`
        );
      });
    } else if (item.type === 'sticky') {
      const st = getStickyBgHex(item.color);
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10" fill="${st.bg}" stroke="${st.border}" stroke-width="1.5"/>`
      );
      let yOffset = box.y + 28;
      if (item.title) {
        parts.push(
          `<text x="${box.x + 14}" y="${yOffset}" fill="${st.text}" font-family="sans-serif" font-size="14" font-weight="700">${escapeXml(
            item.title.slice(0, 40)
          )}</text>`
        );
        yOffset += 22;
      }
      const lines = (item.text || '').split('\n').slice(0, 8);
      lines.forEach((line, idx) => {
        parts.push(
          `<text x="${box.x + 14}" y="${yOffset + idx * 20}" fill="${st.text}" font-family="sans-serif" font-size="13">${escapeXml(
            line.slice(0, 32)
          )}</text>`
        );
      });
      if (item.tags && item.tags.length > 0) {
        const tagText = item.tags.map((t) => `#${t}`).join(' ');
        parts.push(
          `<text x="${box.x + 14}" y="${box.y + box.h - 30}" fill="${st.text}" fill-opacity="0.6" font-family="sans-serif" font-size="10">${escapeXml(
            tagText.slice(0, 40)
          )}</text>`
        );
      }
      if (item.author) {
        parts.push(
          `<text x="${box.x + 14}" y="${box.y + box.h - 14}" fill="${st.text}" fill-opacity="0.7" font-family="sans-serif" font-size="11">${escapeXml(
            item.author
          )}</text>`
        );
      }
    } else if (item.type === 'list') {
      const accent = LIST_CARD_COLORS[item.color || 'purple']?.accent || '#8B5CF6';
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`
      );
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="6" rx="3" fill="${accent}"/>`
      );
      parts.push(
        `<text x="${box.x + 14}" y="${box.y + 28}" fill="#1E293B" font-family="sans-serif" font-size="14" font-weight="700">${escapeXml(
          (item.title || '待办清单').slice(0, 32)
        )}</text>`
      );
      item.entries.slice(0, 12).forEach((entry, idx) => {
        const prefix =
          item.listType === 'checklist'
            ? entry.checked
              ? '☑ '
              : '☐ '
            : item.listType === 'numbered'
            ? `${idx + 1}. `
            : '• ';
        parts.push(
          `<text x="${box.x + 14}" y="${box.y + 54 + idx * 24}" fill="#475569" font-family="sans-serif" font-size="13">${escapeXml(
            (prefix + entry.text).slice(0, 36)
          )}</text>`
        );
      });
    } else if (item.type === 'table') {
      const accent = LIST_CARD_COLORS[item.color || 'purple']?.accent || '#8B5CF6';
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`
      );
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="6" rx="3" fill="${accent}"/>`
      );
      const colCount = Math.max(1, item.rows[0]?.length || 1);
      const colW = box.w / colCount;
      const startY = item.title ? box.y + 38 : box.y + 10;
      if (item.title) {
        parts.push(
          `<text x="${box.x + 14}" y="${box.y + 28}" fill="#1E293B" font-family="sans-serif" font-size="13" font-weight="700">${escapeXml(
            item.title.slice(0, 36)
          )}</text>`
        );
      }
      const rowH = Math.max(24, (box.h - (startY - box.y) - 8) / Math.max(1, item.rows.length));
      item.rows.slice(0, 12).forEach((row, rIdx) => {
        const ry = startY + rIdx * rowH;
        const isHeader = item.hasHeaderRow !== false && rIdx === 0;
        if (isHeader) {
          parts.push(
            `<rect x="${box.x + 1}" y="${ry}" width="${box.w - 2}" height="${rowH}" fill="#F8FAFC"/>`
          );
        }
        parts.push(
          `<line x1="${box.x}" y1="${ry + rowH}" x2="${box.x + box.w}" y2="${ry + rowH}" stroke="#E2E8F0" stroke-width="1"/>`
        );
        row.forEach((cell, cIdx) => {
          if (cIdx > 0) {
            const cx = box.x + cIdx * colW;
            parts.push(
              `<line x1="${cx}" y1="${ry}" x2="${cx}" y2="${ry + rowH}" stroke="#E2E8F0" stroke-width="1"/>`
            );
          }
          parts.push(
            `<text x="${box.x + cIdx * colW + 8}" y="${ry + rowH * 0.65}" fill="${
              isHeader ? '#0F172A' : '#475569'
            }" font-family="sans-serif" font-size="11" font-weight="${isHeader ? '700' : '400'}">${escapeXml(
              (cell || '').slice(0, 18)
            )}</text>`
          );
        });
      });
    } else if (item.type === 'flow') {
      const theme = NODE_COLORS[item.color] || NODE_COLORS.blue;
      const fill = item.filled ? theme.bg : '#FFFFFF';
      const stroke = theme.bg;
      const textFill = item.filled ? theme.text : '#1E293B';
      if (item.shape === 'diamond') {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        parts.push(
          `<polygon points="${cx},${box.y} ${box.x + box.w},${cy} ${cx},${box.y + box.h} ${box.x},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
        );
      } else if (item.shape === 'parallelogram') {
        const skew = Math.min(20, box.w * 0.16);
        parts.push(
          `<polygon points="${box.x + skew},${box.y} ${box.x + box.w},${box.y} ${
            box.x + box.w - skew
          },${box.y + box.h} ${box.x},${box.y + box.h}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
        );
      } else {
        const rx =
          item.shape === 'pill' || item.shape === 'circle'
            ? Math.min(box.w / 2, box.h / 2)
            : item.shape === 'rect'
            ? 4
            : 12;
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
        );
      }
      parts.push(
        `<text x="${box.x + box.w / 2}" y="${
          box.y + box.h / 2 + 4
        }" text-anchor="middle" fill="${textFill}" font-family="sans-serif" font-size="13" font-weight="600">${escapeXml(
          (item.text || '').slice(0, 28)
        )}</text>`
      );
    } else if (item.type === 'text') {
      if (item.hasBg) {
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`
        );
      }
      const sizeMap = { sm: 14, md: 16, lg: 20, xl: 24 };
      const fs = sizeMap[item.fontSize] || 16;
      const lines = (item.text || '').split('\n');
      lines.forEach((line, idx) => {
        parts.push(
          `<text x="${box.x + 12}" y="${box.y + fs + 10 + idx * (fs * 1.4)}" fill="${
            item.color || '#1E293B'
          }" font-family="sans-serif" font-size="${fs}" font-weight="${item.bold ? '700' : '400'}">${escapeXml(
            line
          )}</text>`
        );
      });
    } else if (item.type === 'image') {
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`
      );
      if (item.url.startsWith('data:image/')) {
        parts.push(
          `<image href="${escapeXml(item.url)}" x="${box.x + 2}" y="${box.y + 2}" width="${
            box.w - 4
          }" height="${Math.max(40, box.h - (item.caption ? 30 : 4))}" preserveAspectRatio="xMidYMid slice"/>`
        );
      } else {
        parts.push(
          `<text x="${box.x + box.w / 2}" y="${box.y + box.h / 2}" text-anchor="middle" fill="#64748B" font-family="sans-serif" font-size="13">🖼️ ${escapeXml(
            item.caption || '外部图片'
          )}</text>`
        );
      }
      if (item.caption) {
        parts.push(
          `<text x="${box.x + 12}" y="${box.y + box.h - 10}" fill="#475569" font-family="sans-serif" font-size="12">${escapeXml(
            item.caption
          )}</text>`
        );
      }
    } else if (item.type === 'video') {
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="#0F172A" stroke="#334155" stroke-width="1.5"/>`
      );
      parts.push(
        `<text x="${box.x + box.w / 2}" y="${box.y + box.h / 2}" text-anchor="middle" fill="#F8FAFC" font-family="sans-serif" font-size="14" font-weight="600">🎬 ${escapeXml(
          item.title || '视频卡片'
        )}</text>`
      );
    } else if (item.type === 'link') {
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.5"/>`
      );
      parts.push(
        `<text x="${box.x + 18}" y="${box.y + 30}" fill="#0F172A" font-family="sans-serif" font-size="14" font-weight="600">🔗 ${escapeXml(
          (item.title || item.siteName || '网页链接').slice(0, 36)
        )}</text>`
      );
      parts.push(
        `<text x="${box.x + 18}" y="${box.y + 52}" fill="#64748B" font-family="sans-serif" font-size="11">${escapeXml(
          (item.siteName || item.url).slice(0, 52)
        )}</text>`
      );
    }
  }

  parts.push('</svg>');
  return { svg: parts.join(''), width, height };
}

export function exportBoardAsSvg(board: Board): boolean {
  try {
    const { svg } = buildBoardSvgString(board);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, `${board.title || 'wboard'}.svg`);
    return true;
  } catch {
    return false;
  }
}

export async function exportBoardAsPng(board: Board): Promise<boolean> {
  let url: string | null = null;
  try {
    const { svg, width, height } = buildBoardSvgString(board);
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const src = URL.createObjectURL(svgBlob);
    url = src;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('SVG render failed'));
      el.src = src;
    });

    // Allow downscaling: a very large board must not request a huge canvas.
    const scale = Math.max(0.05, Math.min(2, 3200 / Math.max(width, height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) return false;
    downloadBlob(pngBlob, `${board.title || 'wboard'}.png`);
    return true;
  } catch {
    return false;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

export { STICKY_COLORS };
