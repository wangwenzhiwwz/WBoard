import type { MindMapNodeItem, NodeColor } from '../types/board';
import { estimateNodeWidth } from './mindmapLayout';
import {
  extractYouTubeId,
  generateId,
  isDirectVideoUrl,
  isImageUrl,
  normalizeSiteUrl,
} from './media';

export interface ParsedOutlineItem {
  text: string;
  depth: number;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds standard nested `<ul><li>` HTML from mind map subtrees so tools like
 * Whimsical, Notion, Miro, and Feishu recognize the hierarchy on paste.
 */
export function buildMindMapHtmlOutline(
  topIds: string[],
  nodeMap: Map<string, MindMapNodeItem>,
  childrenByParent: Map<string, MindMapNodeItem[]>,
  allowedIds: Set<string>
): string {
  const renderNode = (id: string): string => {
    const node = nodeMap.get(id);
    if (!node) return '';
    const label = escapeHtml((node.emoji ? `${node.emoji} ` : '') + (node.text || '空白节点'));
    const children = (childrenByParent.get(id) || []).filter((c) => allowedIds.has(c.id));
    if (children.length === 0) {
      return `<li>${label}</li>`;
    }
    return `<li>${label}<ul>${children.map((c) => renderNode(c.id)).join('')}</ul></li>`;
  };

  const itemsHtml = topIds.map(renderNode).filter(Boolean).join('');
  return itemsHtml ? `<ul>${itemsHtml}</ul>` : '';
}

/**
 * Builds Tab-indented plain text outline (recognized by Whimsical and other
 * mind map editors as multi-level nodes).
 */
export function buildMindMapPlainOutline(
  topIds: string[],
  nodeMap: Map<string, MindMapNodeItem>,
  childrenByParent: Map<string, MindMapNodeItem[]>,
  allowedIds: Set<string>
): string {
  const lines: string[] = [];
  const walk = (id: string, depth: number) => {
    const node = nodeMap.get(id);
    if (!node) return;
    const prefix = '\t'.repeat(depth);
    const label = (node.emoji ? `${node.emoji} ` : '') + (node.text || '空白节点');
    lines.push(`${prefix}${label}`);
    for (const c of childrenByParent.get(id) || []) {
      if (allowedIds.has(c.id)) walk(c.id, depth + 1);
    }
  };
  for (const tid of topIds) walk(tid, 0);
  return lines.join('\n');
}

/**
 * Parses nested `<ul>` / `<ol>` HTML (e.g. copied from Whimsical) into a flat
 * list of `{ text, depth }` items, preserving any preceding heading/title
 * element (`<h1>`–`<h6>`, `<p>`, `<div>`) as a parent level.
 */
function parseHtmlListOutline(html: string): ParsedOutlineItem[] | null {
  if (!html || (!html.includes('<ul') && !html.includes('<ol') && !html.includes('<li'))) {
    return null;
  }
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // Unwrap single wrapper <div>/<section>/<article> elements if Whimsical wraps the clipboard fragment
    let container: Element = doc.body;
    while (
      container.children.length === 1 &&
      (container.children[0].tagName === 'DIV' ||
        container.children[0].tagName === 'SECTION' ||
        container.children[0].tagName === 'ARTICLE')
    ) {
      container = container.children[0];
    }

    const children = Array.from(container.children);
    const hasList = children.some((el) => el.tagName === 'UL' || el.tagName === 'OL');
    if (!hasList) return null;

    const result: ParsedOutlineItem[] = [];
    let currentHeadingDepth: number | null = null;

    const walkList = (listEl: Element, depth: number) => {
      for (const child of Array.from(listEl.children)) {
        if (child.tagName !== 'LI') continue;
        const clone = child.cloneNode(true) as HTMLElement;
        for (const sub of Array.from(clone.querySelectorAll('ul, ol'))) {
          sub.remove();
        }
        const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) {
          result.push({ text, depth });
        }
        for (const subList of Array.from(child.children)) {
          if (subList.tagName === 'UL' || subList.tagName === 'OL') {
            walkList(subList, text ? depth + 1 : depth);
          }
        }
      }
    };

    for (const el of children) {
      if (el.tagName === 'UL' || el.tagName === 'OL') {
        const listBaseDepth = currentHeadingDepth !== null ? currentHeadingDepth + 1 : 0;
        walkList(el, listBaseDepth);
      } else if (/^H[1-6]$/.test(el.tagName)) {
        const hText = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (hText) {
          const d = Number(el.tagName[1]) - 1;
          currentHeadingDepth = d;
          result.push({ text: hText, depth: d });
        }
      } else {
        const pText = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (pText && result.length === 0) {
          currentHeadingDepth = 0;
          result.push({ text: pText, depth: 0 });
        }
      }
    }

    if (result.length === 0) return null;
    const minDepth = Math.min(...result.map((r) => r.depth));
    return result.map((r) => ({ text: r.text, depth: r.depth - minDepth }));
  } catch {
    return null;
  }
}

/**
 * Parses indented / bulleted / Markdown-heading plain text into `{ text, depth }`.
 * Returns `null` if it does not look like an outline (unless `allowPlainLines`
 * is true, e.g. when pasting directly onto a selected mind map node).
 */
export function parseOutlineItems(
  plainText: string,
  htmlText?: string,
  allowPlainLines = false
): ParsedOutlineItem[] | null {
  const htmlItems = htmlText ? parseHtmlListOutline(htmlText) : null;
  if (htmlItems && (htmlItems.length >= 2 || allowPlainLines)) {
    return htmlItems;
  }

  const rawLines = plainText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (rawLines.length === 0) return null;

  const hasOutlineMarkers = rawLines.some((line) =>
    /^(\t+| {2,}|[-*•+]\s+|\d+[.)]\s+|#{1,6}\s+)/.test(line)
  );
  const hasDepthVariation =
    new Set(rawLines.map((l) => l.match(/^(\s*)/)?.[1].length || 0)).size > 1;

  if (!allowPlainLines && !(rawLines.length >= 2 && (hasOutlineMarkers || hasDepthVariation))) {
    return null;
  }

  // Determine indentation unit (Tab = 1 level; spaces = min non-zero indent or 2)
  const spaceIndents = rawLines
    .map((l) => l.match(/^( +)/)?.[1].length || 0)
    .filter((n) => n > 0);
  const spaceUnit = spaceIndents.length > 0 ? Math.max(2, Math.min(...spaceIndents)) : 2;

  const parsed: ParsedOutlineItem[] = [];
  let activeHeadingDepth: number | null = null;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
    const raw = rawLines[lineIdx];
    const headingMatch = raw.match(/^\s*(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const hDepth = headingMatch[1].length - 1;
      activeHeadingDepth = hDepth;
      parsed.push({
        depth: hDepth,
        text: headingMatch[2].trim(),
      });
      continue;
    }

    const leadingMatch = raw.match(/^([\t ]*)(.*)$/);
    const leading = leadingMatch ? leadingMatch[1] : '';
    const rawBody = leadingMatch ? leadingMatch[2] : raw;
    const isBulletLine = /^([-*•+]\s+|\d+[.)]\s+)/.test(rawBody);

    // Strip common bullet / numbered / checkbox prefixes
    const content = rawBody
      .replace(/^[-*•+]\s+(\[[ xX]\]\s+)?/, '')
      .replace(/^\d+[.)]\s+/, '')
      .trim();

    if (!content) continue;

    const tabs = (leading.match(/\t/g) || []).length;
    const spaces = (leading.match(/ /g) || []).length;
    const indentDepth = tabs + Math.floor(spaces / spaceUnit);

    // If the very first line is a plain title (no bullet, no indent) and subsequent
    // lines start with bullet/number markers, treat it as the root heading (depth 0)
    // so unindented `- Branch` items attach under it instead of splitting into roots.
    if (
      lineIdx === 0 &&
      !isBulletLine &&
      indentDepth === 0 &&
      rawLines.slice(1).some((l) => /^\s*([-*•+]\s+|\d+[.)]\s+)/.test(l))
    ) {
      activeHeadingDepth = 0;
      parsed.push({ text: content, depth: 0 });
      continue;
    }

    const depth = activeHeadingDepth !== null ? activeHeadingDepth + 1 + indentDepth : indentDepth;
    parsed.push({ text: content, depth });
  }

  if (parsed.length === 0) return null;
  const minDepth = Math.min(...parsed.map((p) => p.depth));
  return parsed.map((p) => ({ text: p.text, depth: p.depth - minDepth }));
}

const BRANCH_COLORS: NodeColor[] = ['purple', 'blue', 'teal', 'green', 'amber', 'rose'];

/**
 * Converts parsed outline items into `MindMapNodeItem[]`.
 * If `targetParent` is provided, all depth-0 items attach as its children.
 * Otherwise, if there is a single depth-0 item it becomes root; if multiple
 * depth-0 items exist, each becomes an independent root (or attaches under
 * the first if appropriate).
 */
export function buildMindMapNodesFromOutline(
  outline: ParsedOutlineItem[],
  originX: number,
  originY: number,
  targetParent?: MindMapNodeItem
): { nodes: MindMapNodeItem[]; topIds: string[] } {
  const nodes: MindMapNodeItem[] = [];
  const topIds: string[] = [];
  const stack: Array<{ depth: number; node: MindMapNodeItem }> = [];

  let colorIdx = 0;

  for (const entry of outline) {
    while (stack.length > 0 && stack[stack.length - 1].depth >= entry.depth) {
      stack.pop();
    }

    const parentEntry = stack.length > 0 ? stack[stack.length - 1].node : targetParent;
    const parentId = parentEntry ? parentEntry.id : null;
    const isRoot = parentId === null;

    let color: NodeColor;
    if (isRoot) {
      color = 'purple';
    } else if (parentEntry && parentEntry.parentId === null) {
      color = BRANCH_COLORS[colorIdx % BRANCH_COLORS.length];
      colorIdx += 1;
    } else {
      color = parentEntry?.color || 'purple';
    }

    const direction: 'left' | 'right' | undefined = parentEntry
      ? parentEntry.parentId === null
        ? parentEntry.direction || 'right'
        : parentEntry.direction || 'right'
      : undefined;

    let nodeText = entry.text.trim();
    let nodeLink: string | undefined;
    let nodeMedia: MindMapNodeItem['media'];

    const mdLinkMatch = nodeText.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (mdLinkMatch) {
      nodeText = mdLinkMatch[1].trim();
      nodeLink = mdLinkMatch[2].trim();
    } else {
      const ytId = extractYouTubeId(nodeText);
      if (ytId) {
        nodeMedia = [
          { id: generateId('med'), kind: 'video', url: nodeText, youtubeId: ytId, title: 'YouTube 视频' },
        ];
        nodeText = 'YouTube 视频';
      } else if (isDirectVideoUrl(nodeText)) {
        nodeMedia = [
          { id: generateId('med'), kind: 'video', url: nodeText, youtubeId: null, title: '视频' },
        ];
        nodeText = '视频';
      } else if (isImageUrl(nodeText)) {
        nodeMedia = [{ id: generateId('med'), kind: 'image', url: nodeText }];
        nodeText = '图片';
      } else {
        const siteUrl = normalizeSiteUrl(nodeText);
        if (siteUrl) {
          nodeLink = siteUrl;
        }
      }
    }

    const draft: MindMapNodeItem = {
      id: generateId('mm'),
      type: 'mindmap',
      parentId,
      x: Math.round(originX),
      // Space independent top-level trees far enough apart so autoLayoutMindMap doesn't overlap them
      y: Math.round(originY + (isRoot ? topIds.length * 240 : nodes.length * 36)),
      width: 120,
      text: nodeText,
      color,
      ...(direction ? { direction } : {}),
      ...(nodeLink ? { link: nodeLink } : {}),
      ...(nodeMedia ? { media: nodeMedia } : {}),
    };
    draft.width = estimateNodeWidth(draft);

    nodes.push(draft);
    if (stack.length === 0) {
      topIds.push(draft.id);
    }
    stack.push({ depth: entry.depth, node: draft });
  }

  return { nodes, topIds };
}

export interface ParsedClipboardTable {
  rows: string[][];
  hasHeaderRow: boolean;
}

function normalizeTableGrid(rawRows: string[][]): string[][] {
  const colCount = rawRows.reduce((m, r) => Math.max(m, r.length), 0);
  if (colCount === 0) return [];
  return rawRows.map((r) => {
    const padded = r.slice(0, colCount);
    while (padded.length < colCount) padded.push('');
    return padded;
  });
}

/**
 * Parses a table from clipboard `text/html` (Notion, Feishu, Google Docs, Excel)
 * or `text/plain` (Markdown table or TSV).
 */
export function parseTableFromClipboard(
  text: string,
  html: string
): ParsedClipboardTable | null {
  // 1. HTML <table> (Notion, Excel, Google Sheets, Feishu, etc.)
  if (html && /<table[\s>]/i.test(html) && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const table = doc.querySelector('table');
      if (table) {
        const trs = Array.from(table.querySelectorAll('tr'));
        const rawRows: string[][] = [];
        let firstRowIsHeader = false;
        trs.forEach((tr, idx) => {
          const cells = Array.from(tr.querySelectorAll('th, td'));
          if (cells.length === 0) return;
          if (idx === 0) {
            firstRowIsHeader =
              tr.parentElement?.tagName.toLowerCase() === 'thead' ||
              cells.every((c) => c.tagName.toLowerCase() === 'th');
          }
          const rowVals = cells.map((cell) => {
            // Preserve explicit <br> / block breaks as newlines, normalize other whitespace
            const clone = cell.cloneNode(true) as HTMLElement;
            clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
            return (clone.textContent || '')
              .replace(/\r\n/g, '\n')
              .replace(/[ \t]+/g, ' ')
              .replace(/\n{3,}/g, '\n\n')
              .trim();
          });
          rawRows.push(rowVals);
        });
        const rows = normalizeTableGrid(rawRows);
        if (rows.length >= 1 && (rows[0].length >= 2 || rows.length >= 2)) {
          return { rows, hasHeaderRow: firstRowIsHeader || rows.length > 1 };
        }
      }
    } catch {
      // Fallback to plain-text parsing below
    }
  }

  // 2. Markdown table (| col1 | col2 | \n | --- | --- |)
  const normText = (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normText) {
    const lines = normText.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) {
      const isSepLine = (l: string) =>
        /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(l);
      if (isSepLine(lines[1]) && lines[0].includes('|')) {
        const splitPipe = (l: string) => {
          const stripped = l.replace(/^\|/, '').replace(/\|$/, '');
          return stripped.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
        };
        const rawRows = [splitPipe(lines[0])];
        for (let i = 2; i < lines.length; i += 1) {
          if (lines[i].includes('|')) rawRows.push(splitPipe(lines[i]));
        }
        const rows = normalizeTableGrid(rawRows);
        if (rows.length >= 1 && rows[0].length >= 2) {
          return { rows, hasHeaderRow: true };
        }
      }
    }

    // 3. TSV (Tab-separated values from Notion / Excel / Google Sheets)
    if (normText.includes('\t')) {
      const rawLines = normText.split('\n');
      const tsvRows = rawLines.map((l) => l.split('\t').map((c) => c.trim()));
      const hasMultiCol = tsvRows.some((r) => r.length >= 2);
      if (hasMultiCol && tsvRows.length >= 2) {
        const rows = normalizeTableGrid(tsvRows);
        return { rows, hasHeaderRow: true };
      }
    }
  }

  return null;
}
