import React from 'react';
import { X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

const SHORTCUTS: Array<[string, string]> = [
  ['Tab', '选中导图节点时，快速添加子节点'],
  ['Enter', '选中导图节点时，紧邻下方添加同级节点'],
  ['方向键 ↑↓←→', '在导图节点间移动选中，或微调自由元素位置'],
  ['双击画布空白处', '随处快速插入文字'],
  ['双击任意元素', '编辑文字 / 放大图片'],
  ['空格 + 拖拽 / 滚轮', '平移与缩放无限画布'],
  ['Ctrl + V / 拖入图片', '直接粘贴 YouTube 链接或本地图片'],
  ['Ctrl + C / X / V', '复制 / 剪切 / 粘贴任意元素（含导图子树，支持跨画板）'],
  ['Ctrl + D / Ctrl + A', '复制选中元素 / 全选画布元素'],
  ['F / Ctrl + 0', '适应画布 / 重置为 100% 缩放'],
  ['拖动导图节点到同层兄弟间隙', '调整同层级节点的先后顺序'],
  ['V / H / M / S / K / G / R / T / L / C', '切换 选择 / 抓手 / 导图 / 便签 / 列表 / 表格 / 流程 / 文字 / 链接 / 连线'],
  ['Ctrl + Z / Delete', '撤销操作 / 删除选中元素'],
];

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-slate-900 text-base">快捷键与操作指南</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2 text-xs text-slate-600 max-h-[70vh] overflow-y-auto pr-1">
          {SHORTCUTS.map(([key, desc]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0"
            >
              <span>{desc}</span>
              <kbd className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono font-semibold shrink-0">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
