import type { ListCardColor, MindMapTheme, NodeColor, NodePriority, NodeShape, StickyColor } from '../types/board';

export const NODE_COLORS: Record<
  NodeColor,
  {
    label: string;
    bg: string;
    rootBg: string;
    border: string;
    text: string;
    rootText: string;
    stroke: string;
    dot: string;
    ring: string;
  }
> = {
  purple: {
    label: '优雅紫',
    bg: 'bg-violet-50',
    rootBg: 'bg-violet-600',
    border: 'border-violet-300',
    text: 'text-violet-950',
    rootText: 'text-white',
    stroke: '#8B5CF6',
    dot: '#7C3AED',
    ring: 'ring-violet-400',
  },
  blue: {
    label: '晴空蓝',
    bg: 'bg-sky-50',
    rootBg: 'bg-sky-600',
    border: 'border-sky-300',
    text: 'text-sky-950',
    rootText: 'text-white',
    stroke: '#0EA5E9',
    dot: '#0284C7',
    ring: 'ring-sky-400',
  },
  teal: {
    label: '薄荷青',
    bg: 'bg-teal-50',
    rootBg: 'bg-teal-600',
    border: 'border-teal-300',
    text: 'text-teal-950',
    rootText: 'text-white',
    stroke: '#14B8A6',
    dot: '#0D9488',
    ring: 'ring-teal-400',
  },
  green: {
    label: '森系绿',
    bg: 'bg-emerald-50',
    rootBg: 'bg-emerald-600',
    border: 'border-emerald-300',
    text: 'text-emerald-950',
    rootText: 'text-white',
    stroke: '#10B981',
    dot: '#059669',
    ring: 'ring-emerald-400',
  },
  amber: {
    label: '琥珀橙',
    bg: 'bg-amber-50',
    rootBg: 'bg-amber-500',
    border: 'border-amber-300',
    text: 'text-amber-950',
    rootText: 'text-white',
    stroke: '#F59E0B',
    dot: '#D97706',
    ring: 'ring-amber-400',
  },
  rose: {
    label: '珊瑚粉',
    bg: 'bg-rose-50',
    rootBg: 'bg-rose-500',
    border: 'border-rose-300',
    text: 'text-rose-950',
    rootText: 'text-white',
    stroke: '#F43F5E',
    dot: '#E11D48',
    ring: 'ring-rose-400',
  },
  indigo: {
    label: '靛青蓝',
    bg: 'bg-indigo-50',
    rootBg: 'bg-indigo-600',
    border: 'border-indigo-300',
    text: 'text-indigo-950',
    rootText: 'text-white',
    stroke: '#6366F1',
    dot: '#4F46E5',
    ring: 'ring-indigo-400',
  },
  slate: {
    label: '极简灰',
    bg: 'bg-slate-100',
    rootBg: 'bg-slate-800',
    border: 'border-slate-300',
    text: 'text-slate-800',
    rootText: 'text-white',
    stroke: '#64748B',
    dot: '#475569',
    ring: 'ring-slate-400',
  },
};

export const STICKY_COLORS: Record<
  StickyColor,
  {
    label: string;
    bg: string;
    border: string;
    text: string;
    swatch: string;
    /** Dark-mode variants: deep tinted surface + light text, same hue family. */
    darkBg: string;
    darkBorder: string;
    darkText: string;
  }
> = {
  yellow: {
    label: '柠檬黄',
    bg: 'bg-[#FEF3C7]',
    border: 'border-[#FDE68A]',
    text: 'text-amber-950',
    swatch: '#FCD34D',
    darkBg: 'bg-[#3B2E14]',
    darkBorder: 'border-[#7A5E1B]',
    darkText: 'text-[#FDE68A]',
  },
  pink: {
    label: '樱花粉',
    bg: 'bg-[#FCE7F3]',
    border: 'border-[#FBCFE8]',
    text: 'text-rose-950',
    swatch: '#F472B6',
    darkBg: 'bg-[#3E1A2E]',
    darkBorder: 'border-[#7E3157]',
    darkText: 'text-[#FBCFE8]',
  },
  blue: {
    label: '冰川蓝',
    bg: 'bg-[#E0F2FE]',
    border: 'border-[#BAE6FD]',
    text: 'text-sky-950',
    swatch: '#38BDF8',
    darkBg: 'bg-[#102C42]',
    darkBorder: 'border-[#1E5A80]',
    darkText: 'text-[#BAE6FD]',
  },
  green: {
    label: '青草绿',
    bg: 'bg-[#D1FAE5]',
    border: 'border-[#A7F3D0]',
    text: 'text-emerald-950',
    swatch: '#34D399',
    darkBg: 'bg-[#103528]',
    darkBorder: 'border-[#1F6B4E]',
    darkText: 'text-[#A7F3D0]',
  },
  purple: {
    label: '薰衣草',
    bg: 'bg-[#EDE9FE]',
    border: 'border-[#DDD6FE]',
    text: 'text-violet-950',
    swatch: '#A78BFA',
    darkBg: 'bg-[#261A45]',
    darkBorder: 'border-[#5A4497]',
    darkText: 'text-[#DDD6FE]',
  },
  orange: {
    label: '蜜桃橘',
    bg: 'bg-[#FFEDD5]',
    border: 'border-[#FED7AA]',
    text: 'text-orange-950',
    swatch: '#FB923C',
    darkBg: 'bg-[#3B2513]',
    darkBorder: 'border-[#8A4B1B]',
    darkText: 'text-[#FED7AA]',
  },
};

export const BRANCH_PALETTE: NodeColor[] = [
  'blue',
  'teal',
  'amber',
  'rose',
  'green',
  'indigo',
  'purple',
];

/* ------------------------------------------------------------------ *
 * Mind map themes: each theme maps a NodeColor to a resolved palette.
 * Nodes without a per-node override inherit the theme's colors.
 * ------------------------------------------------------------------ */

export interface ThemeNodeStyle {
  stroke: string; // branch line / border accent
  rootBg: string; // root node background (hex)
  rootText: string;
  bg: string; // normal node background (hex)
  text: string;
}

export interface MindMapThemeDef {
  key: MindMapTheme;
  label: string;
  /** Per-color resolved palette for this theme. */
  colors: Record<NodeColor, ThemeNodeStyle>;
  /** Default branch line style when the board doesn't specify one. */
  branchStyle: 'curve' | 'dashed' | 'elbow' | 'straight';
  branchWidth: number;
}

const THEME_PALETTES: Record<
  MindMapTheme,
  { stroke: string; rootBg: string; rootText: string; bg: string; text: string }[]
> = {
  default: [
    /* purple */ { stroke: '#8B5CF6', rootBg: '#7C3AED', rootText: '#FFFFFF', bg: '#F5F3FF', text: '#3B2F80' },
    /* blue   */ { stroke: '#0EA5E9', rootBg: '#0284C7', rootText: '#FFFFFF', bg: '#E0F2FE', text: '#0C4A6E' },
    /* teal   */ { stroke: '#14B8A6', rootBg: '#0D9488', rootText: '#FFFFFF', bg: '#CCFBF1', text: '#134E4A' },
    /* green  */ { stroke: '#10B981', rootBg: '#059669', rootText: '#FFFFFF', bg: '#D1FAE5', text: '#064E3B' },
    /* amber  */ { stroke: '#F59E0B', rootBg: '#D97706', rootText: '#FFFFFF', bg: '#FEF3C7', text: '#78350F' },
    /* rose   */ { stroke: '#F43F5E', rootBg: '#E11D48', rootText: '#FFFFFF', bg: '#FFE4E6', text: '#881337' },
    /* indigo */ { stroke: '#6366F1', rootBg: '#4F46E5', rootText: '#FFFFFF', bg: '#E0E7FF', text: '#312E81' },
    /* slate  */ { stroke: '#64748B', rootBg: '#334155', rootText: '#FFFFFF', bg: '#F1F5F9', text: '#1E293B' },
  ],
  business: [
    { stroke: '#2563EB', rootBg: '#1D4ED8', rootText: '#FFFFFF', bg: '#EFF6FF', text: '#1E3A8A' },
    { stroke: '#0891B2', rootBg: '#0E7490', rootText: '#FFFFFF', bg: '#ECFEFF', text: '#164E63' },
    { stroke: '#0F766E', rootBg: '#115E59', rootText: '#FFFFFF', bg: '#F0FDFA', text: '#134E4A' },
    { stroke: '#16A34A', rootBg: '#15803D', rootText: '#FFFFFF', bg: '#F0FDF4', text: '#14532D' },
    { stroke: '#D97706', rootBg: '#B45309', rootText: '#FFFFFF', bg: '#FFFBEB', text: '#78350F' },
    { stroke: '#DC2626', rootBg: '#B91C1C', rootText: '#FFFFFF', bg: '#FEF2F2', text: '#7F1D1D' },
    { stroke: '#4F46E5', rootBg: '#4338CA', rootText: '#FFFFFF', bg: '#EEF2FF', text: '#312E81' },
    { stroke: '#475569', rootBg: '#334155', rootText: '#FFFFFF', bg: '#F8FAFC', text: '#1E293B' },
  ],
  fresh: [
    { stroke: '#A855F7', rootBg: '#9333EA', rootText: '#FFFFFF', bg: '#FAF5FF', text: '#581C87' },
    { stroke: '#38BDF8', rootBg: '#0EA5E9', rootText: '#FFFFFF', bg: '#F0F9FF', text: '#075985' },
    { stroke: '#2DD4BF', rootBg: '#14B8A6', rootText: '#FFFFFF', bg: '#F0FDFA', text: '#115E59' },
    { stroke: '#4ADE80', rootBg: '#22C55E', rootText: '#FFFFFF', bg: '#F0FDF4', text: '#14532D' },
    { stroke: '#FBBF24', rootBg: '#F59E0B', rootText: '#FFFFFF', bg: '#FFFBEB', text: '#78350F' },
    { stroke: '#FB7185', rootBg: '#F43F5E', rootText: '#FFFFFF', bg: '#FFF1F2', text: '#881337' },
    { stroke: '#818CF8', rootBg: '#6366F1', rootText: '#FFFFFF', bg: '#EEF2FF', text: '#312E81' },
    { stroke: '#94A3B8', rootBg: '#64748B', rootText: '#FFFFFF', bg: '#F8FAFC', text: '#1E293B' },
  ],
  dark: [
    { stroke: '#6D28D9', rootBg: '#4C1D95', rootText: '#FFFFFF', bg: '#EDE9FE', text: '#2E1065' },
    { stroke: '#0369A1', rootBg: '#075985', rootText: '#FFFFFF', bg: '#E0F2FE', text: '#0C4A6E' },
    { stroke: '#0F766E', rootBg: '#115E59', rootText: '#FFFFFF', bg: '#CCFBF1', text: '#134E4A' },
    { stroke: '#15803D', rootBg: '#166534', rootText: '#FFFFFF', bg: '#DCFCE7', text: '#14532D' },
    { stroke: '#B45309', rootBg: '#92400E', rootText: '#FFFFFF', bg: '#FEF3C7', text: '#78350F' },
    { stroke: '#BE123C', rootBg: '#9F1239', rootText: '#FFFFFF', bg: '#FFE4E6', text: '#881337' },
    { stroke: '#3730A3', rootBg: '#312E81', rootText: '#FFFFFF', bg: '#E0E7FF', text: '#1E1B4B' },
    { stroke: '#404040', rootBg: '#171717', rootText: '#FFFFFF', bg: '#F5F5F5', text: '#171717' },
  ],
};

const APP_DARK_CANVAS_PALETTE: ThemeNodeStyle[] = [
  { stroke: '#A78BFA', rootBg: '#6D28D9', rootText: '#FFFFFF', bg: '#2E1065', text: '#EDE9FE' },
  { stroke: '#38BDF8', rootBg: '#0369A1', rootText: '#FFFFFF', bg: '#0C4A6E', text: '#E0F2FE' },
  { stroke: '#2DD4BF', rootBg: '#0F766E', rootText: '#FFFFFF', bg: '#134E4A', text: '#CCFBF1' },
  { stroke: '#4ADE80', rootBg: '#15803D', rootText: '#FFFFFF', bg: '#14532D', text: '#DCFCE7' },
  { stroke: '#FBBF24', rootBg: '#B45309', rootText: '#FFFFFF', bg: '#78350F', text: '#FEF3C7' },
  { stroke: '#FB7185', rootBg: '#BE123C', rootText: '#FFFFFF', bg: '#881337', text: '#FFE4E6' },
  { stroke: '#818CF8', rootBg: '#3730A3', rootText: '#FFFFFF', bg: '#312E81', text: '#E0E7FF' },
  { stroke: '#A3A3A3', rootBg: '#262626', rootText: '#FFFFFF', bg: '#171717', text: '#F5F5F5' },
];

const NODE_COLOR_ORDER: NodeColor[] = [
  'purple', 'blue', 'teal', 'green', 'amber', 'rose', 'indigo', 'slate',
];

export const MINDMAP_THEMES: Record<MindMapTheme, MindMapThemeDef> = (() => {
  const out = {} as Record<MindMapTheme, MindMapThemeDef>;
  for (const key of Object.keys(THEME_PALETTES) as MindMapTheme[]) {
    const pal = THEME_PALETTES[key];
    const colors = {} as Record<NodeColor, ThemeNodeStyle>;
    NODE_COLOR_ORDER.forEach((c, i) => {
      const p = pal[i];
      colors[c] = {
        stroke: p.stroke,
        rootBg: p.rootBg,
        rootText: p.rootText,
        bg: p.bg,
        text: p.text,
      };
    });
    const branchStyle: MindMapThemeDef['branchStyle'] =
      key === 'business' ? 'elbow' : 'curve';
    const branchWidth = key === 'business' ? 2.5 : 2;
    out[key] = {
      key,
      label:
        key === 'default' ? '默认' : key === 'business' ? '商务' : key === 'fresh' ? '清新' : '深色',
      colors,
      branchStyle,
      branchWidth,
    };
  }
  return out;
})();

export const MINDMAP_THEME_KEYS: MindMapTheme[] = ['default', 'business', 'fresh', 'dark'];

/** Resolve a node's effective theme style given the board theme and node color. */
export function resolveNodeTheme(
  theme: MindMapTheme | undefined,
  color: NodeColor
): ThemeNodeStyle {
  const def = MINDMAP_THEMES[theme || 'default'] || MINDMAP_THEMES.default;
  return def.colors[color] || def.colors.purple;
}

const APP_DARK_COLORS: Record<NodeColor, ThemeNodeStyle> = (() => {
  const out = {} as Record<NodeColor, ThemeNodeStyle>;
  NODE_COLOR_ORDER.forEach((c, i) => {
    out[c] = APP_DARK_CANVAS_PALETTE[i];
  });
  return out;
})();

/**
 * Resolve node colors for the app-wide dark appearance.
 * Deep tinted root background, light node text and brighter branch strokes —
 * all legible on the pure-black dark canvas while preserving color semantics.
 */
export function resolveNodeThemeDark(
  _theme: MindMapTheme | undefined,
  color: NodeColor
): ThemeNodeStyle {
  return APP_DARK_COLORS[color] || APP_DARK_COLORS.purple;
}

/**
 * Ensure an arbitrary text color stays legible on a dark canvas.
 * Keeps the original hue but raises lightness for dark colors; leaves already
 * light colors untouched. Used for user-authored text colors (quick text).
 */
export function ensureLightText(hex: string | undefined, fallback = '#E5E5E5'): string {
  if (!hex || typeof hex !== 'string') return fallback;
  let m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  let r: number, g: number, b: number;
  if (m) {
    const n = parseInt(m[1], 16);
    r = (n >> 16) & 255;
    g = (n >> 8) & 255;
    b = n & 255;
  } else {
    m = /^#([0-9a-f]{3})$/i.exec(hex.trim());
    if (m) {
      r = parseInt(m[1][0] + m[1][0], 16);
      g = parseInt(m[1][1] + m[1][1], 16);
      b = parseInt(m[1][2] + m[1][2], 16);
    } else {
      return hex; // named colors / rgb() — leave as-is
    }
  }
  // Relative luminance (sRGB) — 0..1
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum >= 0.55) return hex; // already light enough
  // Lift toward white while preserving hue: mix with white by a factor.
  const t = 0.82;
  const nr = Math.round(r + (255 - r) * t);
  const ng = Math.round(g + (255 - g) * t);
  const nb = Math.round(b + (255 - b) * t);
  return `rgb(${nr}, ${ng}, ${nb})`;
}

export const NODE_SHAPES: Record<NodeShape, { label: string; radius: number }> = {
  rounded: { label: '圆角', radius: 10 },
  capsule: { label: '胶囊', radius: 999 },
  square: { label: '方角', radius: 3 },
};

export const NODE_PRIORITIES: Record<NodePriority, { label: string; color: string }> = {
  high: { label: '高优先级', color: '#E11D48' },
  medium: { label: '中优先级', color: '#F59E0B' },
  low: { label: '低优先级', color: '#0EA5E9' },
};

export const BRANCH_STYLES: {
  key: 'curve' | 'dashed' | 'elbow' | 'straight';
  label: string;
}[] = [
  { key: 'curve', label: '曲线' },
  { key: 'elbow', label: '折线' },
  { key: 'straight', label: '直线' },
  { key: 'dashed', label: '虚线' },
];

export const LIST_CARD_COLORS: Record<
  ListCardColor,
  { label: string; accent: string; softBg: string }
> = {
  slate: { label: '极简灰', accent: '#64748B', softBg: 'rgba(100,116,139,0.08)' },
  purple: { label: '优雅紫', accent: '#8B5CF6', softBg: 'rgba(139,92,246,0.09)' },
  blue: { label: '晴空蓝', accent: '#0EA5E9', softBg: 'rgba(14,165,233,0.09)' },
  green: { label: '森系绿', accent: '#10B981', softBg: 'rgba(16,185,129,0.09)' },
  amber: { label: '琥珀橙', accent: '#F59E0B', softBg: 'rgba(245,158,11,0.09)' },
  rose: { label: '珊瑚粉', accent: '#F43F5E', softBg: 'rgba(244,63,94,0.09)' },
};
