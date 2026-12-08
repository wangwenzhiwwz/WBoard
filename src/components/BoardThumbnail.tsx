import React, { useId } from 'react';
import type { Board, MindMapNodeItem } from '../types/board';
import { LIST_CARD_COLORS, NODE_COLORS, STICKY_COLORS } from '../utils/theme';
import { estimateNodeHeight, getHiddenMindMapNodeIds } from '../utils/mindmapLayout';

interface BoardThumbnailProps {
  board: Board;
}

export const BoardThumbnail: React.FC<BoardThumbnailProps> = ({ board }) => {
  const uid = useId().replace(/:/g, '');
  const allItems = board.items;
  if (allItems.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-50/70 dark:bg-neutral-800/40 text-slate-300 dark:text-neutral-600 text-xs">
        空白画板
      </div>
    );
  }

  // Exclude collapsed mindmap descendants so collapsed branches don't bloat or overlap the preview
  const hiddenIds = getHiddenMindMapNodeIds(allItems);
  const items = allItems.filter((i) => !hiddenIds.has(i.id));

  const heightMap = new Map<string, number>();
  for (const item of items) {
    if (item.type === 'mindmap') {
      heightMap.set(item.id, estimateNodeHeight(item));
    } else if (item.type === 'list') {
      heightMap.set(item.id, Math.max(90, 68 + item.entries.length * 28));
    } else if (item.type === 'table') {
      heightMap.set(item.id, Math.max(100, (item.title ? 40 : 12) + item.rows.length * 32));
    } else if (item.type === 'text') {
      heightMap.set(item.id, item.height || 30);
    } else {
      heightMap.set(item.id, item.height || 52);
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const item of items) {
    const w = item.width || 180;
    const h = heightMap.get(item.id) || 52;
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + w);
    maxY = Math.max(maxY, item.y + h);
  }

  const contentW = Math.max(160, maxX - minX);
  const contentH = Math.max(100, maxY - minY);
  // Proportional padding so large multi-node boards still breathe cleanly at card edges
  const pad = Math.max(48, Math.max(contentW, contentH) * 0.08);
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  const vbW = Math.max(260, maxX - minX);
  const vbH = Math.max(170, maxY - minY);

  // Scale factor (~SVG units per CSS px on a ~320x180 thumbnail card)
  // Keeps stroke weights, corner radii, and dot grids visually consistent regardless of node count
  const scale = Math.max(vbW / 320, vbH / 180, 1);
  const edgeWidth = Math.max(1.8, 1.45 * scale);
  const strokeW = Math.max(1.1, 1.0 * scale);
  const dotStep = Math.max(30, Math.round(24 * scale));
  const dotR = Math.max(1.2, 0.9 * scale);

  const mindNodes = items.filter((i): i is MindMapNodeItem => i.type === 'mindmap');
  const nodeMap = new Map(mindNodes.map((n) => [n.id, n]));
  const itemMap = new Map(items.map((i) => [i.id, i]));

  // Compute node depth (0 = root, 1 = primary branch, 2+ = sub-branches) with cycle guard
  const depthMap = new Map<string, number>();
  const getDepth = (node: MindMapNodeItem): number => {
    const cached = depthMap.get(node.id);
    if (cached !== undefined) return cached;
    let d = 0;
    let curr: MindMapNodeItem | undefined = node;
    const visited = new Set<string>([node.id]);
    while (curr?.parentId) {
      if (visited.has(curr.parentId)) break;
      visited.add(curr.parentId);
      const p = nodeMap.get(curr.parentId);
      if (!p) break;
      d += 1;
      curr = p;
    }
    depthMap.set(node.id, d);
    return d;
  };

  return (
    <svg
      viewBox={`${minX} ${minY} ${vbW} ${vbH}`}
      className="w-full h-full bg-[var(--wb-thumb-bg,#FAFBFD)]"
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <pattern
          id={`dots-${uid}`}
          width={dotStep}
          height={dotStep}
          patternUnits="userSpaceOnUse"
        >
          <circle cx={dotStep * 0.2} cy={dotStep * 0.2} r={dotR} fill="var(--wb-thumb-dot, #E2E8F0)" />
        </pattern>
      </defs>
      <rect x={minX} y={minY} width={vbW} height={vbH} fill={`url(#dots-${uid})`} />

      {/* Free Connectors */}
      {board.connectors.map((conn) => {
        const from = itemMap.get(conn.fromId);
        const to = itemMap.get(conn.toId);
        if (!from || !to) return null;
        const fromH = heightMap.get(from.id) || 44;
        const toH = heightMap.get(to.id) || 44;
        const x1 = from.x + from.width / 2;
        const y1 = from.y + fromH / 2;
        const x2 = to.x + to.width / 2;
        const y2 = to.y + toH / 2;
        return (
          <line
            key={`c-${conn.id}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={conn.color || '#8B5CF6'}
            strokeWidth={edgeWidth * 0.9}
            strokeDasharray={conn.style === 'dashed' ? `${5 * scale} ${4 * scale}` : undefined}
            strokeOpacity={0.55}
            strokeLinecap="round"
          />
        );
      })}

      {/* Mind map edges (aligned to actual node vertical centers) */}
      {mindNodes.map((node) => {
        if (!node.parentId) return null;
        const parent = nodeMap.get(node.parentId);
        if (!parent) return null;
        const pH = heightMap.get(parent.id) || 44;
        const cH = heightMap.get(node.id) || 26;
        const pCenterY = parent.y + pH / 2;
        const cCenterY = node.y + cH / 2;
        const isLeft = node.x + node.width / 2 < parent.x + parent.width / 2;
        const startX = isLeft ? parent.x : parent.x + parent.width;
        const endX = isLeft ? node.x + node.width : node.x;
        const midX = (startX + endX) / 2;
        const stroke = NODE_COLORS[node.color]?.stroke || '#8B5CF6';

        return (
          <path
            key={`e-${node.id}`}
            d={`M ${startX} ${pCenterY} C ${midX} ${pCenterY}, ${midX} ${cCenterY}, ${endX} ${cCenterY}`}
            fill="none"
            stroke={stroke}
            strokeWidth={edgeWidth}
            strokeOpacity={0.7}
            strokeLinecap="round"
          />
        );
      })}

      {/* Items */}
      {items.map((item) => {
        const h = heightMap.get(item.id) || 44;

        if (item.type === 'mindmap') {
          const theme = NODE_COLORS[item.color] || NODE_COLORS.purple;
          const depth = getDepth(item);
          const isRoot = depth === 0;
          const isPrimary = depth === 1;
          const rx = isRoot
            ? Math.min(h / 2, 12 * scale)
            : Math.min(h / 2, 7 * scale);
          const showSkeletonBar = h / scale >= 7 && item.width / scale >= 14;
          const barH = Math.max(2.6 * scale, Math.min(h * 0.24, 5.5 * scale));
          const barW = Math.max(8 * scale, item.width * 0.62);
          const barX = item.x + (item.width - barW) / 2;
          const barY = item.y + (h - barH) / 2;

          if (isRoot) {
            return (
              <g key={item.id}>
                <rect
                  x={item.x}
                  y={item.y}
                  width={item.width}
                  height={h}
                  rx={rx}
                  fill={theme.dot}
                />
                {showSkeletonBar && (
                  <rect
                    x={barX}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={barH / 2}
                    fill="#FFFFFF"
                    fillOpacity={0.85}
                  />
                )}
              </g>
            );
          }

          return (
            <g key={item.id}>
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={h}
                rx={rx}
                fill="var(--wb-thumb-card, #FFFFFF)"
              />
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={h}
                rx={rx}
                fill={theme.stroke}
                fillOpacity={isPrimary ? 0.1 : 0.05}
                stroke={theme.stroke}
                strokeOpacity={isPrimary ? 0.72 : 0.36}
                strokeWidth={isPrimary ? strokeW : strokeW * 0.85}
              />
              {showSkeletonBar && (
                <rect
                  x={barX}
                  y={barY}
                  width={barW}
                  height={barH * 0.85}
                  rx={barH / 2}
                  fill={isPrimary ? theme.dot : '#64748B'}
                  fillOpacity={isPrimary ? 0.55 : 0.38}
                />
              )}
            </g>
          );
        }

        if (item.type === 'sticky') {
          const swatch = STICKY_COLORS[item.color]?.swatch || '#FCD34D';
          return (
            <rect
              key={item.id}
              x={item.x}
              y={item.y}
              width={item.width}
              height={h}
              rx={Math.min(12 * scale, 14)}
              fill={swatch}
              fillOpacity={0.55}
              stroke={swatch}
              strokeWidth={strokeW}
            />
          );
        }

        if (item.type === 'image' || item.type === 'video' || item.type === 'link') {
          const tone =
            item.type === 'video'
              ? { fill: '#FEE2E2', stroke: '#F87171' }
              : item.type === 'link'
              ? { fill: '#E0F2FE', stroke: '#38BDF8' }
              : { fill: '#E0E7FF', stroke: '#818CF8' };
          return (
            <rect
              key={item.id}
              x={item.x}
              y={item.y}
              width={item.width}
              height={h}
              rx={Math.min(10 * scale, 12)}
              fill={tone.fill}
              stroke={tone.stroke}
              strokeWidth={strokeW}
            />
          );
        }

        if (item.type === 'flow') {
          const fill = NODE_COLORS[item.color]?.bg || '#3B82F6';
          const rx =
            item.shape === 'pill' || item.shape === 'circle'
              ? Math.min(h / 2, item.width / 2)
              : item.shape === 'rect'
              ? 2
              : Math.min(8 * scale, 10);
          if (item.shape === 'diamond') {
            const cx = item.x + item.width / 2;
            const cy = item.y + h / 2;
            const pts = `${cx},${item.y} ${item.x + item.width},${cy} ${cx},${item.y + h} ${item.x},${cy}`;
            return (
              <polygon
                key={item.id}
                points={pts}
                fill={fill}
                fillOpacity={item.filled ? 0.9 : 0.22}
                stroke={fill}
                strokeWidth={strokeW}
              />
            );
          }
          return (
            <rect
              key={item.id}
              x={item.x}
              y={item.y}
              width={item.width}
              height={h}
              rx={rx}
              fill={fill}
              fillOpacity={item.filled ? 0.9 : 0.2}
              stroke={fill}
              strokeWidth={strokeW}
            />
          );
        }

        if (item.type === 'table') {
          const accent = LIST_CARD_COLORS[item.color || 'purple']?.accent || '#8B5CF6';
          const rx = Math.min(10 * scale, 14);
          const colCount = Math.max(1, item.rows[0]?.length || 3);
          const rowCount = Math.max(1, Math.min(5, item.rows.length));
          return (
            <g key={item.id}>
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={h}
                rx={rx}
                fill="var(--wb-thumb-card, #FFFFFF)"
                stroke="#CBD5E1"
                strokeWidth={strokeW}
              />
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={Math.max(4, Math.min(8 * scale, 10))}
                rx={rx / 2}
                fill={accent}
              />
              <rect
                x={item.x + 6}
                y={item.y + 14}
                width={item.width - 12}
                height={Math.max(12, h * 0.22)}
                rx={3}
                fill={accent}
                fillOpacity={0.14}
              />
              {Array.from({ length: rowCount - 1 }).map((_, idx) => {
                const ry = item.y + 14 + ((idx + 1) * (h - 22)) / rowCount;
                return (
                  <line
                    key={`r-${idx}`}
                    x1={item.x + 6}
                    y1={ry}
                    x2={item.x + item.width - 6}
                    y2={ry}
                    stroke="#CBD5E1"
                    strokeWidth={strokeW * 0.8}
                  />
                );
              })}
              {Array.from({ length: colCount - 1 }).map((_, idx) => {
                const cx = item.x + ((idx + 1) * item.width) / colCount;
                return (
                  <line
                    key={`c-${idx}`}
                    x1={cx}
                    y1={item.y + 14}
                    x2={cx}
                    y2={item.y + h - 8}
                    stroke="#CBD5E1"
                    strokeWidth={strokeW * 0.8}
                  />
                );
              })}
            </g>
          );
        }

        if (item.type === 'list') {
          const accent = LIST_CARD_COLORS[item.color || 'purple']?.accent || '#8B5CF6';
          const rx = Math.min(10 * scale, 14);
          return (
            <g key={item.id}>
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={h}
                rx={rx}
                fill="var(--wb-thumb-card, #FFFFFF)"
                stroke="#CBD5E1"
                strokeWidth={strokeW}
              />
              <rect
                x={item.x}
                y={item.y}
                width={item.width}
                height={Math.max(4, Math.min(8 * scale, 10))}
                rx={rx / 2}
                fill={accent}
              />
              <rect
                x={item.x + 14}
                y={item.y + 18}
                width={Math.max(24, item.width * 0.45)}
                height={Math.max(6, 5 * scale)}
                rx={3}
                fill="#475569"
                fillOpacity={0.65}
              />
              {item.entries.slice(0, 4).map((entry, idx) => (
                <rect
                  key={entry.id}
                  x={item.x + 14}
                  y={item.y + 38 + idx * 24}
                  width={Math.max(24, item.width * (idx % 2 === 0 ? 0.68 : 0.54))}
                  height={Math.max(4, 3.5 * scale)}
                  rx={2}
                  fill={entry.checked ? accent : '#94A3B8'}
                  fillOpacity={entry.checked ? 0.45 : 0.4}
                />
              ))}
            </g>
          );
        }

        // Text item
        const textH = Math.max(14, Math.min(h, 28));
        return (
          <rect
            key={item.id}
            x={item.x}
            y={item.y}
            width={Math.min(item.width, 280)}
            height={textH}
            rx={textH / 3}
            fill="#CBD5E1"
            fillOpacity={0.55}
          />
        );
      })}
    </svg>
  );
};
