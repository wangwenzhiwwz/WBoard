import React, { useEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import type { FlowItem } from '../../types/board';
import { NODE_COLORS } from '../../utils/theme';

export type FlowDirection = 'top' | 'right' | 'bottom' | 'left';

interface FlowNodeProps {
  item: FlowItem;
  isSelected: boolean;
  isEditing: boolean;
  isConnSource: boolean;
  isDark: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onQuickAdd: (dir: FlowDirection) => void;
  onUpdateText: (text: string, commit: boolean) => void;
  onStopEdit: () => void;
}

export const FlowNode: React.FC<FlowNodeProps> = ({
  item,
  isSelected,
  isEditing,
  isConnSource,
  isDark,
  onPointerDown,
  onDoubleClick,
  onResizePointerDown,
  onQuickAdd,
  onUpdateText,
  onStopEdit,
}) => {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dirtyRef = useRef(false);
  const theme = NODE_COLORS[item.color] || NODE_COLORS.blue;

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const accentHex = theme.bg;
  const fillColor = item.filled
    ? accentHex
    : isDark
    ? 'rgba(30, 41, 59, 0.92)'
    : '#FFFFFF';
  const textColor = item.filled
    ? theme.text
    : isDark
    ? '#F1F5F9'
    : '#1E293B';

  const isSvgShape =
    item.shape === 'diamond' ||
    item.shape === 'parallelogram' ||
    item.shape === 'database';

  const borderRadiusClass =
    item.shape === 'pill' || item.shape === 'circle'
      ? 'rounded-full'
      : item.shape === 'rect'
      ? 'rounded-md'
      : 'rounded-xl';

  const commitText = () => {
    if (dirtyRef.current) {
      dirtyRef.current = false;
      onUpdateText(item.text, true);
    }
    onStopEdit();
  };

  const renderSvgShape = () => {
    const w = item.width;
    const h = item.height;
    const pad = 2;
    const strokeCol = isSelected ? '#8B5CF6' : accentHex;
    const strokeWidth = isSelected ? 2 : 1.75;

    if (item.shape === 'diamond') {
      const cx = w / 2;
      const cy = h / 2;
      const pts = `${cx},${pad} ${w - pad},${cy} ${cx},${h - pad} ${pad},${cy}`;
      return (
        <polygon
          points={pts}
          fill={fillColor}
          stroke={strokeCol}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }

    if (item.shape === 'parallelogram') {
      const skew = Math.min(22, w * 0.16);
      const pts = `${skew},${pad} ${w - pad},${pad} ${w - skew},${h - pad} ${pad},${h - pad}`;
      return (
        <polygon
          points={pts}
          fill={fillColor}
          stroke={strokeCol}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }

    // database (cylinder)
    const ry = Math.min(11, h * 0.18);
    const rx = (w - pad * 2) / 2;
    const cx = w / 2;
    const topY = pad + ry;
    const botY = h - pad - ry;
    const bodyPath = `M ${pad} ${topY} L ${pad} ${botY} A ${rx} ${ry} 0 0 0 ${w - pad} ${botY} L ${
      w - pad
    } ${topY} Z`;
    return (
      <>
        <path
          d={bodyPath}
          fill={fillColor}
          stroke={strokeCol}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
        <ellipse
          cx={cx}
          cy={topY}
          rx={rx}
          ry={ry}
          fill={item.filled ? accentHex : isDark ? '#334155' : '#F8FAFC'}
          stroke={strokeCol}
          strokeWidth={strokeWidth}
        />
      </>
    );
  };

  const quickButtons: Array<{ dir: FlowDirection; posClass: string; title: string }> = [
    { dir: 'top', posClass: 'left-1/2 -translate-x-1/2 -top-7', title: '向上添加流程节点' },
    { dir: 'right', posClass: 'top-1/2 -translate-y-1/2 -right-7', title: '向右添加流程节点' },
    { dir: 'bottom', posClass: 'left-1/2 -translate-x-1/2 -bottom-7', title: '向下添加流程节点' },
    { dir: 'left', posClass: 'top-1/2 -translate-y-1/2 -left-7', title: '向左添加流程节点' },
  ];

  return (
    <div
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className={`group absolute pointer-events-auto select-none flex items-center justify-center ${
        isConnSource ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-slate-900 rounded-xl' : ''
      }`}
    >
      {isSvgShape ? (
        <svg
          width={item.width}
          height={item.height}
          viewBox={`0 0 ${item.width} ${item.height}`}
          className={`absolute inset-0 overflow-visible pointer-events-none transition-all ${
            isSelected
              ? 'drop-shadow-[0_0_5px_rgba(139,92,246,0.38)]'
              : 'drop-shadow-sm'
          }`}
        >
          {renderSvgShape()}
        </svg>
      ) : (
        <div
          style={{
            backgroundColor: fillColor,
            borderColor: isSelected ? '#8B5CF6' : accentHex,
          }}
          className={`absolute inset-0 border-[1.75px] transition-shadow ${borderRadiusClass} ${
            isSelected
              ? 'ring-[1.5px] ring-violet-500/85 shadow-[0_0_0_3px_rgba(139,92,246,0.14)]'
              : 'shadow-sm hover:shadow-md'
          }`}
        />
      )}

      {/* Centered text / editor */}
      <div
        style={{ color: textColor }}
        className={`relative z-10 w-full px-3 flex items-center justify-center text-center ${
          item.shape === 'diamond' ? 'px-6' : ''
        } ${item.shape === 'database' ? 'pt-3' : ''}`}
      >
        {isEditing ? (
          <textarea
            ref={inputRef}
            rows={2}
            value={item.text}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              dirtyRef.current = true;
              onUpdateText(e.target.value, false);
            }}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitText();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                commitText();
              }
            }}
            className="w-full bg-transparent text-center text-xs font-semibold leading-snug resize-none focus:outline-none"
          />
        ) : (
          <span className="text-xs font-semibold leading-snug whitespace-pre-wrap break-words line-clamp-4 pointer-events-none">
            {item.text || '双击输入...'}
          </span>
        )}
      </div>

      {/* 4 directional quick-add handles when selected */}
      {isSelected && !isEditing && (
        <>
          {quickButtons.map((btn) => (
            <button
              key={btn.dir}
              type="button"
              title={btn.title}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onQuickAdd(btn.dir);
              }}
              className={`absolute ${btn.posClass} w-5 h-5 rounded-full bg-violet-600 hover:bg-violet-500 text-white shadow-md flex items-center justify-center transition-transform hover:scale-110 cursor-pointer z-20`}
            >
              <Plus className="w-3 h-3" />
            </button>
          ))}

          {/* Bottom-right resize handle */}
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              onResizePointerDown(e);
            }}
            title="拖拽调整尺寸"
            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-800 border-2 border-violet-500 cursor-nwse-resize z-20 shadow-xs"
          />
        </>
      )}
    </div>
  );
};
