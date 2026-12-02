/**
 * Built-in demo boards and the template library are generated locally on
 * every device that has never opened WBoard before. They are *product
 * scaffolding*, not user content, and must never enter the shared sync space.
 *
 * Before this existed, signing in on a fresh device pushed all three demo
 * boards (and the two default templates) to the server, because a first-ever
 * sync has no baselines, so every local item looked "dirty". Every other
 * device then pulled those demos back and saw default boards reappear —
 * including devices where the user had already deleted them.
 *
 * Rule: a built-in item is pristine (untouched) while its structure matches
 * the bundled constant. `createdAt` / `updatedAt` are excluded from the
 * comparison because each device stamps its own values at seed time; any real
 * edit (title, node, star, trash, ...) changes either another field or the
 * structure, so the item stops being pristine and becomes an ordinary piece
 * of user data that syncs normally. No new persisted state, no server change.
 *
 * --- Product change: single onboarding board ---
 * A brand-new user now starts with exactly one board — the "综合体验模板"
 * (SEED_BOARDS). The extra demo boards and the built-in template library have
 * been removed from the product. But devices that already persisted those old
 * built-ins still hold them locally, so they must STILL be recognised as
 * built-ins: otherwise an old default would suddenly look like user content
 * and get uploaded to the cloud on the next sync, resurrecting it on every
 * other device. `LEGACY_SEED_BOARDS` / `LEGACY_DEFAULT_TEMPLATES` keep those
 * fingerprints alive purely for that recognition — they are never seeded.
 */
import type { Board, BoardTemplate } from '../types/board';
import { SEED_BOARDS } from '../data/seedBoards';
import { normalizeBoard, normalizeTemplate } from './boardSchema';
import { DEFAULT_TEMPLATES } from './storage';

/**
 * Built-ins that older builds seeded on fresh devices but that the current
 * product no longer ships. Pristine copies are still recognised (and kept out
 * of sync); an edited copy is treated as ordinary user data.
 */
const LEGACY_SEED_BOARDS: Board[] = [
  {
    id: 'board_roadmap',
    title: 'Q4 产品路线图思维导图',
    description: '清晰梳理第四季度研发里程碑、增长实验与基础设施升级',
    starred: true,
    category: 'mindmap',
    createdAt: 0,
    updatedAt: 0,
    viewport: { x: 180, y: 120, zoom: 0.95 },
    items: [
      { id: 'rm_root', type: 'mindmap', parentId: null, x: 80, y: 240, width: 190, text: 'Q4 产品路线图', color: 'indigo' },
      { id: 'rm_1', type: 'mindmap', parentId: 'rm_root', x: 350, y: 100, width: 180, text: '核心功能迭代', color: 'blue', direction: 'right' },
      { id: 'rm_1_1', type: 'mindmap', parentId: 'rm_1', x: 610, y: 65, width: 190, text: '多人实时光标协作', color: 'blue' },
      { id: 'rm_1_2', type: 'mindmap', parentId: 'rm_1', x: 610, y: 135, width: 190, text: '导出高清 PNG / PDF', color: 'blue' },
      { id: 'rm_2', type: 'mindmap', parentId: 'rm_root', x: 350, y: 250, width: 180, text: '增长与留存', color: 'green', direction: 'right' },
      { id: 'rm_2_1', type: 'mindmap', parentId: 'rm_2', x: 610, y: 225, width: 185, text: '社区模板广场上线', color: 'green' },
      { id: 'rm_2_2', type: 'mindmap', parentId: 'rm_2', x: 610, y: 295, width: 185, text: '新用户引导动画优化', color: 'green' },
      { id: 'rm_3', type: 'mindmap', parentId: 'rm_root', x: 350, y: 390, width: 180, text: '性能与稳定性', color: 'rose', direction: 'right' },
      { id: 'rm_3_1', type: 'mindmap', parentId: 'rm_3', x: 610, y: 390, width: 200, text: '千级节点渲染帧率 60fps', color: 'rose' },
    ],
    connectors: [],
  },
  {
    id: 'board_brainstorm',
    title: '周五头脑风暴便签墙',
    description: '收集关于新视觉风格、互动细节与用户反馈的零散灵感',
    starred: false,
    category: 'whiteboard',
    createdAt: 0,
    updatedAt: 0,
    viewport: { x: 140, y: 100, zoom: 1.2 },
    items: [
      { id: 'bs_h1', type: 'text', x: 100, y: 60, width: 360, text: '🧠 用户体验改进收集箱', fontSize: 'xl', bold: true, color: '#0F172A' },
      { id: 'bs_s1', type: 'sticky', x: 100, y: 140, width: 210, height: 160, text: '希望画布背景的点阵在缩放时依然保持细腻锐利，不要发虚。', color: 'blue', author: 'Alex' },
      { id: 'bs_s2', type: 'sticky', x: 340, y: 140, width: 210, height: 160, text: '支持直接把本地图片拖进画布，或者粘贴图片链接秒级预览。', color: 'green', author: 'Mina' },
      { id: 'bs_s3', type: 'sticky', x: 580, y: 140, width: 210, height: 160, text: '便签颜色要像 Whimsical 一样柔和护眼，不能太刺眼！', color: 'purple', author: 'Leo' },
    ],
    connectors: [],
  },
];

const LEGACY_DEFAULT_TEMPLATES: BoardTemplate[] = [
  {
    id: 'tpl_mindmap_hybrid',
    title: '产品方案与思维导图模板',
    description: '包含中心主题与多色分支结构，适合产品拆解、功能规划与媒体资料收集。',
    accent: 'from-violet-500 to-indigo-500',
    createdAt: 0,
    updatedAt: 0,
    viewport: { x: 140, y: 120, zoom: 1.2 },
    items: [
      { id: 'tpl_mm_root', type: 'mindmap', parentId: null, x: 200, y: 220, width: 210, text: '核心项目主题', color: 'purple' },
      { id: 'tpl_mm_1', type: 'mindmap', parentId: 'tpl_mm_root', x: 464, y: 160, width: 170, text: '目标与背景', color: 'blue', direction: 'right' },
      { id: 'tpl_mm_2', type: 'mindmap', parentId: 'tpl_mm_root', x: 464, y: 225, width: 170, text: '核心功能模块', color: 'teal', direction: 'right' },
      { id: 'tpl_mm_3', type: 'mindmap', parentId: 'tpl_mm_root', x: 464, y: 290, width: 170, text: '上线计划与指标', color: 'amber', direction: 'right' },
    ],
    connectors: [],
  },
  {
    id: 'tpl_brainstorm',
    title: '灵感便签墙模板',
    description: '预设标题与彩色便签分组，适合团队头脑风暴、复盘与问题收集。',
    accent: 'from-amber-400 to-rose-500',
    createdAt: 0,
    updatedAt: 0,
    viewport: { x: 120, y: 100, zoom: 1 },
    items: [
      { id: 'tpl_bs_t1', type: 'text', x: 100, y: 60, width: 340, text: '💡 头脑风暴讨论区', fontSize: 'xl', bold: true, color: '#0F172A' },
      { id: 'tpl_bs_s1', type: 'sticky', x: 100, y: 130, width: 210, height: 165, text: '做得好的地方：', color: 'green' },
      { id: 'tpl_bs_s2', type: 'sticky', x: 340, y: 130, width: 210, height: 165, text: '待改进的问题：', color: 'pink' },
      { id: 'tpl_bs_s3', type: 'sticky', x: 580, y: 130, width: 210, height: 165, text: '下一步行动项：', color: 'blue' },
    ],
    connectors: [],
  },
];

const SEED_BOARD_IDS = new Set(SEED_BOARDS.map((b) => b.id));
const DEFAULT_TEMPLATE_IDS = new Set(DEFAULT_TEMPLATES.map((t) => t.id));
const LEGACY_BOARD_IDS = new Set(LEGACY_SEED_BOARDS.map((b) => b.id));
const LEGACY_TEMPLATE_IDS = new Set(LEGACY_DEFAULT_TEMPLATES.map((t) => t.id));

/** Whether an id belongs to the bundled demo boards / template library
 *  (current seeds plus the legacy built-ins older builds may still hold). */
export function isBuiltInDefaultId(kind: 'board' | 'template', id: string): boolean {
  return kind === 'board'
    ? SEED_BOARD_IDS.has(id) || LEGACY_BOARD_IDS.has(id)
    : DEFAULT_TEMPLATE_IDS.has(id) || LEGACY_TEMPLATE_IDS.has(id);
}

/** Whether an id is a *legacy* built-in that the current product no longer
 *  ships (kept only so an already-persisted copy is recognised as a built-in).
 *  Used to purge untouched legacy defaults from existing users' libraries. */
export function isLegacyBuiltInId(kind: 'board' | 'template', id: string): boolean {
  return kind === 'board' ? LEGACY_BOARD_IDS.has(id) : LEGACY_TEMPLATE_IDS.has(id);
}

/**
 * Stable structural fingerprint with the two device-local time fields removed.
 * Keys are sorted so object-creation order never matters.
 */
function fingerprint(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(fingerprint).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== 'createdAt' && k !== 'updatedAt')
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${fingerprint(obj[k])}`).join(',')}}`;
}

// Accept both the raw bundled shape and the normalized shape returned by
// loadBoards() / loadTemplates(). Older builds wrote raw seeds straight into
// localStorage, so real devices can hold either form.
function variants(raw: unknown, normalized: unknown, id: string): [string, string[]] {
  const set = new Set<string>([fingerprint(raw)]);
  if (normalized) set.add(fingerprint(normalized));
  return [id, [...set]];
}

const SEED_BOARD_FP = new Map<string, string[]>(
  SEED_BOARDS.map((raw) => variants(raw, normalizeBoard(raw, undefined, 0), raw.id))
);

// The onboarding board was renamed from "产品灵感与媒体调研板" to
// "综合体验模板". A device that already seeded the old title must still be
// recognised as an untouched built-in, so the old title is accepted as an
// extra fingerprint variant of the current seed board.
{
  const renamed = SEED_BOARDS.find((b) => b.id === 'board_demo_hybrid');
  if (renamed) {
    const legacyTitle: Board = { ...renamed, title: '产品灵感与媒体调研板' };
    const extras = variants(
      legacyTitle,
      normalizeBoard(legacyTitle, undefined, 0),
      legacyTitle.id
    );
    const cur = SEED_BOARD_FP.get(legacyTitle.id) ?? [];
    SEED_BOARD_FP.set(legacyTitle.id, [...new Set([...cur, ...extras[1]])]);
  }
}

const DEFAULT_TEMPLATE_FP = new Map<string, string[]>(
  DEFAULT_TEMPLATES.map((raw) =>
    variants(raw, normalizeTemplate(raw, 0), raw.id)
  )
);

// Legacy built-ins are fingerprinted from their raw shape (the time fields are
// already excluded, and older devices held the raw form in localStorage).
const LEGACY_BOARD_FP = new Map<string, string[]>(
  LEGACY_SEED_BOARDS.map((raw) => variants(raw, normalizeBoard(raw, undefined, 0), raw.id))
);

const LEGACY_TEMPLATE_FP = new Map<string, string[]>(
  LEGACY_DEFAULT_TEMPLATES.map((raw) => variants(raw, normalizeTemplate(raw, 0), raw.id))
);

/** True only for an unmodified bundled demo board (current or legacy). */
export function isUntouchedSeedBoard(board: Board): boolean {
  const expected = SEED_BOARD_FP.get(board.id) ?? LEGACY_BOARD_FP.get(board.id);
  return expected !== undefined && expected.includes(fingerprint(board));
}

/** True only for an unmodified bundled template (current or legacy). */
export function isUntouchedDefaultTemplate(template: BoardTemplate): boolean {
  const expected = DEFAULT_TEMPLATE_FP.get(template.id) ?? LEGACY_TEMPLATE_FP.get(template.id);
  return expected !== undefined && expected.includes(fingerprint(template));
}
