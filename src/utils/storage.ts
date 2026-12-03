import type { Board, BoardTemplate, MindMapNodeItem } from '../types/board';
import { SEED_BOARDS } from '../data/seedBoards';
import { sanitizeBoardList, sanitizeTemplateList } from './boardSchema';
import { estimateNodeWidth } from './mindmapLayout';
import { idbGet, idbSet, isIndexedDbAvailable } from './idbStorage';

const STORAGE_KEY = 'wboard_boards_v1';
const TEMPLATES_KEY = 'wboard_templates_v1';
const IDB_PRIMARY_KEY = 'wboard_idb_primary_v1';

export function isIdbPrimaryMode(): boolean {
  try {
    return localStorage.getItem(IDB_PRIMARY_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Never let a fallback overwrite the only copy of a user's data. When the stored
 * payload is unreadable or malformed we preserve the original string under a
 * separate key before returning safe defaults.
 */
function backupCorrupt(key: string, raw: string): void {
  try {
    localStorage.setItem(`${key}__corrupt_${Date.now()}`, raw);
  } catch {
    // Storage itself is unavailable or full; the original data is already lost.
  }
}

export function getCorruptBackupKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(STORAGE_KEY) || k.startsWith(TEMPLATES_KEY)) && k.includes('__corrupt_')) {
        keys.push(k);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function readCorruptBackup(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Built-in template library. The product no longer ships pre-built default
 * templates: a brand-new user starts with a single "综合体验模板" board (see
 * data/seedBoards.ts), and existing users simply load their own data. The
 * array is kept empty so `loadTemplates()` seeds nothing for fresh devices.
 *
 * Exported so sync can tell pristine defaults from user-edited templates (see
 * utils/seedDefaults.ts); the legacy default-template fingerprints live there
 * so that devices which already persisted the old defaults still recognise
 * them as built-ins and never re-upload them.
 */
export const DEFAULT_TEMPLATES: BoardTemplate[] = [];

export interface SaveResult {
  ok: boolean;
  quotaExceeded?: boolean;
  message?: string;
}

function describeSaveError(err: unknown): SaveResult {
  const name = err instanceof DOMException ? err.name : '';
  const isQuota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
  const message =
    err instanceof Error && err.message ? err.message : '浏览器拒绝写入本地存储';
  return {
    ok: false,
    quotaExceeded: isQuota,
    message: isQuota ? '浏览器本地存储空间已满' : message,
  };
}

/**
 * The seed path used to return the raw constants while the read-back path went
 * through sanitizeBoardList / sanitizeTemplateList. Those two shapes differ
 * (`trashed`, normalized items, ...), which made the same demo board look like
 * "user edited" to the sync layer. Always hand out the normalized shape.
 */
const freshSeedBoards = (): Board[] => sanitizeBoardList(SEED_BOARDS);
const freshDefaultTemplates = (): BoardTemplate[] =>
  sanitizeTemplateList(DEFAULT_TEMPLATES);

export function loadTemplates(): BoardTemplate[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(TEMPLATES_KEY);
  } catch {
    return freshDefaultTemplates();
  }
  if (!raw) {
    const seeded = freshDefaultTemplates();
    try {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(seeded));
    } catch {
      // Ignore: defaults still work in memory.
    }
    return seeded;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      backupCorrupt(TEMPLATES_KEY, raw);
      return freshDefaultTemplates();
    }
    const clean = sanitizeTemplateList(parsed);
    if (clean.length !== parsed.length) backupCorrupt(TEMPLATES_KEY, raw);
    if (clean.length === 0 && parsed.length > 0) return DEFAULT_TEMPLATES;
    return clean;
  } catch {
    backupCorrupt(TEMPLATES_KEY, raw);
    return freshDefaultTemplates();
  }
}

export function saveTemplates(templates: BoardTemplate[]): SaveResult {
  void idbSet(TEMPLATES_KEY, templates);
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
    return { ok: true };
  } catch (err) {
    if (isIndexedDbAvailable()) {
      try {
        localStorage.removeItem(TEMPLATES_KEY);
      } catch {
        // ignore
      }
      return { ok: true };
    }
    console.error('Failed to save templates:', err);
    return describeSaveError(err);
  }
}

export async function saveTemplatesAsync(templates: BoardTemplate[]): Promise<SaveResult> {
  const idbOk = await idbSet(TEMPLATES_KEY, templates);
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
    return { ok: true };
  } catch (err) {
    if (idbOk) {
      try {
        localStorage.removeItem(TEMPLATES_KEY);
      } catch {
        // ignore
      }
      return { ok: true };
    }
    return describeSaveError(err);
  }
}

export async function loadTemplatesFromIdb(): Promise<BoardTemplate[] | null> {
  const raw = await idbGet<unknown>(TEMPLATES_KEY);
  if (!Array.isArray(raw)) return null;
  return sanitizeTemplateList(raw);
}

export function createBlankTemplate(title: string, description = ''): BoardTemplate {
  const now = Date.now();
  return {
    id: `tpl_${Math.random().toString(36).slice(2, 9)}_${now.toString(36)}`,
    title: title || '未命名模板',
    description: description || '自定义自由面板模板，可在画布中自由编辑结构与内容。',
    accent: 'from-sky-500 to-violet-500',
    createdAt: now,
    updatedAt: now,
    viewport: { x: 120, y: 100, zoom: 1.2 },
    items: [
      (() => {
        const root: MindMapNodeItem = {
          id: `mm_root_${now}`,
          type: 'mindmap',
          parentId: null,
          x: 240,
          y: 260,
          width: 120,
          text: title || '中心主题',
          color: 'purple',
        };
        root.width = estimateNodeWidth(root);
        return root;
      })(),
    ],
    connectors: [],
  };
}

export function createBoardFromTemplate(template: BoardTemplate): Board {
  const now = Date.now();
  return {
    id: `board_${Math.random().toString(36).slice(2, 9)}_${now.toString(36)}`,
    title: `${template.title}`,
    description: template.description,
    starred: false,
    category: 'hybrid',
    createdAt: now,
    updatedAt: now,
    viewport: { ...template.viewport },
    items: JSON.parse(JSON.stringify(template.items)),
    connectors: JSON.parse(JSON.stringify(template.connectors)),
  };
}

export function loadBoards(): Board[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return freshSeedBoards();
  }
  if (!raw) {
    const seeded = freshSeedBoards();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    } catch {
      // Ignore: seeds still work in memory.
    }
    return seeded;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      backupCorrupt(STORAGE_KEY, raw);
      return freshSeedBoards();
    }
    const clean = sanitizeBoardList(parsed);
    if (clean.length !== parsed.length) backupCorrupt(STORAGE_KEY, raw);
    if (clean.length === 0 && parsed.length > 0) return SEED_BOARDS;
    return clean;
  } catch {
    backupCorrupt(STORAGE_KEY, raw);
    return freshSeedBoards();
  }
}

export function saveBoards(boards: Board[]): SaveResult {
  void idbSet(STORAGE_KEY, boards);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(boards));
    try {
      localStorage.removeItem(IDB_PRIMARY_KEY);
    } catch {
      // ignore
    }
    return { ok: true };
  } catch (err) {
    if (isIndexedDbAvailable()) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.setItem(IDB_PRIMARY_KEY, '1');
      } catch {
        // ignore
      }
      return { ok: true };
    }
    console.error('Failed to save boards to localStorage:', err);
    return describeSaveError(err);
  }
}

export async function saveBoardsAsync(boards: Board[]): Promise<SaveResult> {
  const idbOk = await idbSet(STORAGE_KEY, boards);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(boards));
    try {
      localStorage.removeItem(IDB_PRIMARY_KEY);
    } catch {
      // ignore
    }
    return { ok: true };
  } catch (err) {
    if (idbOk) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.setItem(IDB_PRIMARY_KEY, '1');
      } catch {
        // ignore
      }
      return { ok: true };
    }
    console.error('Failed to save boards:', err);
    return describeSaveError(err);
  }
}

export async function loadBoardsFromIdb(): Promise<Board[] | null> {
  const raw = await idbGet<unknown>(STORAGE_KEY);
  if (!Array.isArray(raw)) return null;
  return sanitizeBoardList(raw);
}

export function getStorageUsageBytes(): number {
  try {
    const b = localStorage.getItem(STORAGE_KEY) || '';
    const t = localStorage.getItem(TEMPLATES_KEY) || '';
    return (b.length + t.length) * 2;
  } catch {
    return 0;
  }
}

export function createBlankBoard(
  title: string,
  category: Board['category'] = 'hybrid'
): Board {
  const now = Date.now();
  const id = `board_${Math.random().toString(36).slice(2, 9)}_${now.toString(36)}`;
  const items: Board['items'] =
    category === 'whiteboard'
      ? [
          {
            id: `txt_${now}`,
            type: 'text',
            x: 160,
            y: 120,
            width: 340,
            text: title,
            fontSize: 'xl',
            bold: true,
            color: '#1E293B',
          },
          {
            id: `stk_${now}`,
            type: 'sticky',
            x: 160,
            y: 200,
            width: 210,
            height: 160,
            text: '双击开始记录你的想法...',
            color: 'yellow',
          },
        ]
      : [
          (() => {
            const root: MindMapNodeItem = {
              id: `mm_root_${now}`,
              type: 'mindmap',
              parentId: null,
              x: 240,
              y: 260,
              width: 120,
              text: title || '中心主题',
              color: 'purple',
            };
            root.width = estimateNodeWidth(root);
            return root;
          })(),
        ];

  return {
    id,
    title: title || '未命名白板',
    starred: false,
    category,
    createdAt: now,
    updatedAt: now,
    viewport: { x: 100, y: 80, zoom: 1.2 },
    items,
    connectors: [],
  };
}
