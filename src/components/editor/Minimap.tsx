import React, { useRef } from 'react';
import { LocateFixed, Map as MapIcon, X } from 'lucide-react';
import type { BoardItem, Viewport } from '../../types/board';
import { estimateNodeHeight } from '../../utils/mindmapLayout';
import { LIST_CARD_COLORS, NODE_COLORS, STICKY_COLORS } from '../../utils/theme';

interface MinimapProps {
  items: BoardItem[];
  hiddenNodeIds: Set<string>;
  viewport: Viewport;
  canvasWidth: number;
  canvasHeight: number;
  open: boolean;
  onToggle: () => void;
  onFitScreen?: () => void;
  onPanTo: (nextViewportX: number, nextViewportY: number) => void;
}

interface DragState {
  mode: 'jump' | 'pan';
  startPointerX: number;
  startPointerY: number;
  startCenterX: number;
  startCenterY: number;
}

/** Approximate screen width of the minimap svg (w-52 panel minus its padding). */
const SVG_SCREEN_W = 192;

export const Minimap: React.FC<MinimapProps> = ({
  items,
  hiddenNodeIds,
  viewport,
  canvasWidth,
  canvasHeight,
  open,
  onToggle,
  onFitScreen,
  onPanTo,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  if (!open) {
    return null;
  }

  const visibleItems = items.filter((i) => !hiddenNodeIds.has(i.id));
  const vpWorldX = -viewport.x / viewport.zoom;
  const vpWorldY = -viewport.y / viewport.zoom;
  const vpWorldW = Math.max(200, canvasWidth) / viewport.zoom;
  const vpWorldH = Math.max(200, canvasHeight) / viewport.zoom;

  let minX = vpWorldX;
  let minY = vpWorldY;
  let maxX = vpWorldX + vpWorldW;
  let maxY = vpWorldY + vpWorldH;

  for (const item of visibleItems) {
    const h =
      item.type === 'mindmap'
        ? estimateNodeHeight(item)
        : item.type === 'list'
        ? Math.max(90, 68 + item.entries.length * 28)
        : item.type === 'table'
        ? Math.max(100, (item.title ? 40 : 12) + item.rows.length * 32)
        : item.height || 48;
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + h);
  }

  const pad = 120;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const worldW = Math.max(400, maxX - minX);
  const worldH = Math.max(300, maxY - minY);

  // World units per screen pixel — keeps strokes / corners visually stable
  // no matter how large the board is.
  const wpx = worldW / SVG_SCREEN_W;
  const gridStep = Math.max(wpx * 16, worldW / 16);
  const vpCenterX = vpWorldX + vpWorldW / 2;
  const vpCenterY = vpWorldY + vpWorldH / 2;

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const scale = Math.min(rect.width / worldW, rect.height / worldH);
    const drawnW = worldW * scale;
    const drawnH = worldH * scale;
    const offsetX = (rect.width - drawnW) / 2;
    const offsetY = (rect.height - drawnH) / 2;
    return {
      x: minX + (clientX - rect.left - offsetX) / scale,
      y: minY + (clientY - rect.top - offsetY) / scale,
    };
  };

  const panToWorldCenter = (worldCenterX: number, worldCenterY: number) => {
    onPanTo(
      canvasWidth / 2 - worldCenterX * viewport.zoom,
      canvasHeight / 2 - worldCenterY * viewport.zoom
    );
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const p = clientToWorld(e.clientX, e.clientY);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const insideViewport =
      p.x >= vpWorldX &&
      p.x <= vpWorldX + vpWorldW &&
      p.y >= vpWorldY &&
      p.y <= vpWorldY + vpWorldH;

    if (insideViewport) {
      // Grab the viewport frame and drag it around.
      dragRef.current = {
        mode: 'pan',
        startPointerX: p.x,
        startPointerY: p.y,
        startCenterX: vpCenterX,
        startCenterY: vpCenterY,
      };
    } else {
      // Click outside the frame: jump to that point.
      dragRef.current = {
        mode: 'jump',
        startPointerX: p.x,
        startPointerY: p.y,
        startCenterX: vpCenterX,
        startCenterY: vpCenterY,
      };
      panToWorldCenter(p.x, p.y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = clientToWorld(e.clientX, e.clientY);
    if (!p) return;
    if (drag.mode === 'pan') {
      panToWorldCenter(
        drag.startCenterX + (p.x - drag.startPointerX),
        drag.startCenterY + (p.y - drag.startPointerY)
      );
    } else {
      panToWorldCenter(p.x, p.y);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="glass-light absolute bottom-16 right-4 z-30 rounded-2xl p-2 w-56 select-none shadow-lg"
    >
      <div className="flex items-center justify-between px-1 pb-1.5 text-[11px] font-medium text-slate-500 dark:text-neutral-300">
        <span className="flex items-center gap-1.5">
          <MapIcon className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
          画布导航
          <span className="font-normal text-slate-400 dark:text-neutral-500">{visibleItems.length}</span>
        </span>
        <div className="flex items-center gap-0.5">
          {onFitScreen && (
            <button
              onClick={onFitScreen}
              title="画面归位 (F)"
              className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-violet-600 cursor-pointer transition dark:hover:bg-white/10 dark:text-neutral-400 dark:hover:text-violet-300"
            >
              <LocateFixed className="w-3 h-3" />
            </button>
          )}
          <button
            onClick={onToggle}
            title="收起导航图"
            className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer transition dark:hover:bg-white/10 dark:text-neutral-500 dark:hover:text-neutral-200"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`${minX} ${minY} ${worldW} ${worldH}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-32 rounded-xl bg-slate-50/80 border border-slate-200/80 cursor-crosshair touch-none dark:bg-neutral-950/50 dark:border-white/10"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <pattern
            id="mm-grid"
            width={gridStep}
            height={gridStep}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
              fill="none"
              stroke="var(--wb-minimap-grid, #E2E8F0)"
              strokeWidth={Math.max(1, wpx * 0.8)}
            />
          </pattern>
          <linearGradient id="mm-viewport" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FEDA75" />
            <stop offset="0.45" stopColor="#D62976" />
            <stop offset="1" stopColor="#4F5BD5" />
          </linearGradient>
        </defs>

        <rect x={minX} y={minY} width={worldW} height={worldH} fill="url(#mm-grid)" />

        {visibleItems.map((item) => {
          const h =
            item.type === 'mindmap'
              ? estimateNodeHeight(item)
              : item.type === 'list'
              ? Math.max(90, 68 + item.entries.length * 28)
              : item.type === 'table'
              ? Math.max(100, (item.title ? 40 : 12) + item.rows.length * 32)
              : item.height || 42;
          const fill =
            item.type === 'mindmap'
              ? NODE_COLORS[item.color]?.stroke || '#8B5CF6'
              : item.type === 'flow'
              ? NODE_COLORS[item.color]?.bg || '#3B82F6'
              : item.type === 'sticky'
              ? STICKY_COLORS[item.color]?.swatch || '#FCD34D'
              : item.type === 'list' || item.type === 'table'
              ? LIST_CARD_COLORS[item.color || 'purple']?.accent || '#8B5CF6'
              : item.type === 'video'
              ? '#F43F5E'
              : item.type === 'link'
              ? '#0EA5E9'
              : item.type === 'image'
              ? '#6366F1'
              : '#94A3B8';
          return (
            <rect
              key={item.id}
              x={item.x}
              y={item.y}
              width={Math.max(item.width, wpx * 4)}
              height={Math.max(h, wpx * 4)}
              rx={wpx * 2.5}
              fill={fill}
              fillOpacity={0.8}
              stroke={fill}
              strokeOpacity={0.55}
              strokeWidth={Math.max(0.6, wpx * 0.9)}
            />
          );
        })}

        <rect
          x={vpWorldX}
          y={vpWorldY}
          width={vpWorldW}
          height={vpWorldH}
          fill="#8B5CF6"
          fillOpacity={0.16}
          stroke="url(#mm-viewport)"
          strokeWidth={Math.max(2, wpx * 2)}
          rx={wpx * 3}
        />
      </svg>
    </div>
  );
};
