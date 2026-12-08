import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import type { ImageCrop, ImageItem } from '../../types/board';

interface ImageCropOverlayProps {
  item: ImageItem;
  zoom: number;
  onApply: (crop: ImageCrop | undefined, nextHeight: number) => void;
  onCancel: () => void;
}

type HandleKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

const MIN_SIZE = 0.08;

export const ImageCropOverlay: React.FC<ImageCropOverlayProps> = ({
  item,
  zoom,
  onApply,
  onCancel,
}) => {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [crop, setCrop] = useState<ImageCrop>(
    item.crop || { x: 0, y: 0, w: 1, h: 1 }
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    kind: HandleKind;
    startClientX: number;
    startClientY: number;
    orig: ImageCrop;
  } | null>(null);

  const displayW = item.width;
  const displayH = naturalSize
    ? Math.max(80, Math.round(displayW * (naturalSize.h / naturalSize.w)))
    : item.height;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.startClientX) / (displayW * zoom);
      const dy = (e.clientY - d.startClientY) / (displayH * zoom);
      const o = d.orig;

      let { x, y, w, h } = o;

      if (d.kind === 'move') {
        x = Math.max(0, Math.min(1 - o.w, o.x + dx));
        y = Math.max(0, Math.min(1 - o.h, o.y + dy));
      } else {
        if (d.kind.includes('w')) {
          const maxLeft = o.x + o.w - MIN_SIZE;
          const nextX = Math.max(0, Math.min(maxLeft, o.x + dx));
          w = o.w + (o.x - nextX);
          x = nextX;
        }
        if (d.kind.includes('e')) {
          w = Math.max(MIN_SIZE, Math.min(1 - o.x, o.w + dx));
        }
        if (d.kind.includes('n')) {
          const maxTop = o.y + o.h - MIN_SIZE;
          const nextY = Math.max(0, Math.min(maxTop, o.y + dy));
          h = o.h + (o.y - nextY);
          y = nextY;
        }
        if (d.kind.includes('s')) {
          h = Math.max(MIN_SIZE, Math.min(1 - o.y, o.h + dy));
        }
      }

      setCrop({ x, y, w, h });
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [displayW, displayH, zoom]);

  const startHandle = (e: React.PointerEvent, kind: HandleKind) => {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      orig: crop,
    };
  };

  const commitCrop = () => {
    const isFull =
      crop.x < 0.01 && crop.y < 0.01 && crop.w > 0.985 && crop.h > 0.985;
    const finalCrop = isFull ? undefined : crop;
    const natW = naturalSize?.w || displayW;
    const natH = naturalSize?.h || displayH;
    const nextH = finalCrop
      ? Math.max(48, Math.round(displayW * ((natH * finalCrop.h) / (natW * finalCrop.w))))
      : Math.max(48, Math.round(displayW * (natH / natW)));
    onApply(finalCrop, nextH);
  };

  return (
    <div
      style={{
        left: item.x,
        top: item.y,
        width: displayW,
        height: displayH,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitCrop();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
      tabIndex={0}
      className="absolute pointer-events-auto z-40 select-none focus:outline-none"
    >
      <div
        ref={containerRef}
        className="relative w-full h-full rounded-2xl overflow-hidden bg-slate-950 ring-2 ring-violet-500 shadow-2xl"
      >
        <img
          src={item.url}
          alt={item.caption || '裁剪图片'}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          className="w-full h-full object-fill pointer-events-none"
        />

        {/* Crop Selection Box */}
        <div
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.58)',
          }}
          onPointerDown={(e) => startHandle(e, 'move')}
          className="absolute border-2 border-white cursor-move"
        >
          {/* Rule-of-thirds guides */}
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/35" />
            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/35" />
            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/35" />
            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/35" />
          </div>

          {/* Corner handles */}
          <div
            onPointerDown={(e) => startHandle(e, 'nw')}
            className="absolute -left-1.5 -top-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-600 cursor-nwse-resize shadow-sm"
          />
          <div
            onPointerDown={(e) => startHandle(e, 'ne')}
            className="absolute -right-1.5 -top-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-600 cursor-nesw-resize shadow-sm"
          />
          <div
            onPointerDown={(e) => startHandle(e, 'sw')}
            className="absolute -left-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-600 cursor-nesw-resize shadow-sm"
          />
          <div
            onPointerDown={(e) => startHandle(e, 'se')}
            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-violet-600 cursor-nwse-resize shadow-sm"
          />

          {/* Edge handles */}
          <div
            onPointerDown={(e) => startHandle(e, 'n')}
            className="absolute left-1/2 -translate-x-1/2 -top-1 w-6 h-2 rounded-full bg-white/95 border border-violet-600 cursor-ns-resize shadow-xs"
          />
          <div
            onPointerDown={(e) => startHandle(e, 's')}
            className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-6 h-2 rounded-full bg-white/95 border border-violet-600 cursor-ns-resize shadow-xs"
          />
          <div
            onPointerDown={(e) => startHandle(e, 'w')}
            className="absolute top-1/2 -translate-y-1/2 -left-1 w-2 h-6 rounded-full bg-white/95 border border-violet-600 cursor-ew-resize shadow-xs"
          />
          <div
            onPointerDown={(e) => startHandle(e, 'e')}
            className="absolute top-1/2 -translate-y-1/2 -right-1 w-2 h-6 rounded-full bg-white/95 border border-violet-600 cursor-ew-resize shadow-xs"
          />
        </div>
      </div>

      {/* Floating Crop Action Bar */}
      <div className="absolute left-1/2 -translate-x-1/2 -bottom-11 glass-light rounded-xl px-2 py-1 flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-neutral-200 whitespace-nowrap shadow-lg">
        <button
          type="button"
          onClick={commitCrop}
          className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1 cursor-pointer transition"
        >
          <Check className="w-3.5 h-3.5" />
          完成裁剪
        </button>
        <button
          type="button"
          onClick={() => setCrop({ x: 0, y: 0, w: 1, h: 1 })}
          title="恢复完整图片"
          className="px-2 py-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 flex items-center gap-1 cursor-pointer transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-2 py-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 text-slate-500 dark:text-neutral-400 flex items-center gap-1 cursor-pointer transition"
        >
          <X className="w-3.5 h-3.5" />
          取消
        </button>
      </div>
    </div>
  );
};
