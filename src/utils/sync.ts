// Cloud sync client for WBoard.
//
// Transport: same-origin `/api/sync` (nginx reverse proxy in prod, vite
// dev-server proxy in dev), authenticated with a bearer token obtained from
// `POST /api/auth/login` using the shared sync password. The password is kept
// in localStorage so an expired token (server restart, 7-day TTL) triggers a
// silent re-login instead of a login prompt.
//
// Sync model (deliberately Notion-like):
//
//   1. Every item carries its own baseline: the `updatedAt` value this device
//      last agreed with the server on. An item is dirty iff the current
//      `updatedAt` differs from that baseline. There is no time window, no
//      "modified in the last N minutes" heuristic — a heuristic is what made
//      the same item get re-pushed forever, and made edits from a device with
//      a slow clock never upload at all.
//
//   2. Pull is driven by a single monotonic server `seq`. Everything the
//      server changed after our `lastSeq` comes back, in order.
//
//   3. Conflicts never fork. When both sides changed the same item, the newer
//      `updatedAt` wins and the losing copy is handed to `versionHistory` as a
//      recoverable snapshot. The server is an ordered log: it assigns seqs and
//      reports `stale` for outdated writes, but never asks the client to
//      invent a home for a second copy.
//
//   4. localStorage stays the offline-first cache; a failed sync never blocks
//      local editing.

import type { Board, BoardTemplate } from '../types/board';
import { normalizeBoard, normalizeTemplate } from './boardSchema';
import { generateId } from './media';
import {
  isBuiltInDefaultId,
  isUntouchedDefaultTemplate,
  isUntouchedSeedBoard,
} from './seedDefaults';

export type SyncKind = 'board' | 'template';

export interface SyncConfig {
  /** Shared login password; also kept for silent re-login on 401. */
  password: string;
  token: string;
  deviceId: string;
}

/** What this device last agreed with the server about one item. */
export interface SyncBaseline {
  /** The item's `updatedAt` at the moment the server confirmed it. */
  syncedUpdatedAt: number;
  /** Server seq of that confirmed version. */
  seq: number;
}

export interface SyncMeta {
  /** key = "board:<id>" | "template:<id>" */
  items: Record<string, SyncBaseline>;
  /** Highest server seq already folded into local state. */
  lastSeq: number;
  lastSyncAt: number;
}

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

export interface SyncStatus {
  state: SyncState;
  message?: string;
  lastSyncAt?: number;
}

export interface PullItem {
  kind: SyncKind;
  id: string;
  seq: number;
  tombstone: boolean;
  deletedUpdatedAt?: number;
  updatedAt?: number;
  data: unknown;
}

export interface PullResult {
  seq: number;
  items: PullItem[];
}

export interface PushItem {
  kind: SyncKind;
  id: string;
  data: Board | BoardTemplate;
}

export interface PushDeletion {
  kind: SyncKind;
  id: string;
  updatedAt: number;
}

export interface PushApplied {
  key: string;
  seq: number;
  updatedAt: number;
  /** The server version this write replaced, when it replaced one. */
  previous?: unknown;
  previousUpdatedAt?: number;
}

export interface PushStale {
  kind: SyncKind;
  id: string;
  deleted?: boolean;
  data?: unknown;
}

export interface PushResult {
  seq: number;
  applied: PushApplied[];
  noop: string[];
  stale: PushStale[];
  invalid: { kind: string; id: string }[];
}

/** A genuine both-sides-changed item, resolved by last-write-wins. */
export interface PullConflict {
  kind: SyncKind;
  id: string;
  title: string;
  winner: 'local' | 'server';
  /** The losing snapshot — recoverable, never re-inserted as a new board. */
  loser: Board | BoardTemplate;
  loserUpdatedAt: number;
}

export interface MergeResult {
  boards: Board[];
  templates: BoardTemplate[];
  changed: boolean;
  conflicts: PullConflict[];
  /** Baselines to adopt after this merge. */
  baselines: Record<string, SyncBaseline>;
}

const SYNC_CONFIG_KEY = 'wboard_sync_v2';
const LEGACY_CONFIG_KEY = 'wboard_sync_v1';
const SYNC_META_KEY = 'wboard_sync_meta_v1';
const SYNC_DELETIONS_KEY = 'wboard_sync_deletions_v1';
/** Boards embed base64 images; a first pull can be several MB. */
const SYNC_TIMEOUT_MS = 90_000;

export class SyncError extends Error {
  readonly offline: boolean;
  readonly retriable: boolean;
  /** HTTP status when the failure came from the server, e.g. 401. */
  readonly status?: number;

  constructor(
    message: string,
    opts: { offline?: boolean; retriable?: boolean; status?: number } = {}
  ) {
    super(message);
    this.name = 'SyncError';
    this.offline = opts.offline ?? false;
    this.retriable = opts.retriable ?? true;
    this.status = opts.status;
  }
}

export function itemKey(kind: SyncKind, id: string): string {
  return `${kind}:${id}`;
}

/* ---------- config ---------- */

function readConfig(key: string): Partial<SyncConfig> & { lastRevision?: unknown } {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Partial<SyncConfig> & { lastRevision?: unknown };
  } catch {
    return {};
  }
}

export function loadSyncConfig(): SyncConfig | null {
  for (const key of [SYNC_CONFIG_KEY, LEGACY_CONFIG_KEY]) {
    const cfg = readConfig(key);
    if (
      typeof cfg.password === 'string' &&
      cfg.password.length >= 4 &&
      typeof cfg.token === 'string' &&
      cfg.token.length >= 16
    ) {
      return {
        password: cfg.password,
        token: cfg.token,
        deviceId: typeof cfg.deviceId === 'string' && cfg.deviceId ? cfg.deviceId : generateId('dvc'),
      };
    }
  }
  return null;
}

export function saveSyncConfig(config: SyncConfig): void {
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Storage full — sync still works for this session, config re-derives.
  }
}

export function clearSyncConfig(): void {
  // Drop the in-memory mirror too: leaving it behind would make the next
  // login reuse baselines from the previous session and skip real uploads.
  metaCache = null;
  try {
    localStorage.removeItem(SYNC_CONFIG_KEY);
    localStorage.removeItem(LEGACY_CONFIG_KEY);
    localStorage.removeItem(SYNC_META_KEY);
    localStorage.removeItem(SYNC_DELETIONS_KEY);
  } catch {
    // ignore
  }
}

export function createSyncConfig(password: string, token: string): SyncConfig {
  return { password, token, deviceId: generateId('dvc') };
}

/* ---------- per-item baselines ----------
 * Kept in its own storage key and mirrored in memory: a full quota made
 * localStorage.setItem fail silently before, which used to poison every
 * following cycle. The in-memory copy keeps the session correct, and losing
 * the persisted copy at worst causes a harmless full re-push (the server
 * treats identical payloads as `noop`).
 */

let metaCache: SyncMeta | null = null;

function emptyMeta(): SyncMeta {
  return { items: {}, lastSeq: 0, lastSyncAt: 0 };
}

function isValidBaseline(value: unknown): value is SyncBaseline {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as SyncBaseline).syncedUpdatedAt === 'number' &&
    Number.isFinite((value as SyncBaseline).syncedUpdatedAt) &&
    typeof (value as SyncBaseline).seq === 'number' &&
    Number.isFinite((value as SyncBaseline).seq)
  );
}

export function loadSyncMeta(): SyncMeta {
  if (metaCache) return metaCache;
  const meta = emptyMeta();
  try {
    const raw = localStorage.getItem(SYNC_META_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const candidate = parsed as Partial<SyncMeta>;
        if (candidate.items && typeof candidate.items === 'object') {
          for (const [key, value] of Object.entries(candidate.items)) {
            if (isValidBaseline(value)) meta.items[key] = value;
          }
        }
        if (typeof candidate.lastSeq === 'number' && Number.isFinite(candidate.lastSeq)) {
          meta.lastSeq = Math.max(0, candidate.lastSeq);
        }
        if (typeof candidate.lastSyncAt === 'number' && Number.isFinite(candidate.lastSyncAt)) {
          meta.lastSyncAt = candidate.lastSyncAt;
        }
      }
    } else {
      // Migrate the pre-baseline config so an existing device does not re-pull
      // the entire space from zero.
      const legacy = readConfig(LEGACY_CONFIG_KEY);
      const legacyRev = Number(legacy.lastRevision);
      if (Number.isFinite(legacyRev) && legacyRev > 0) meta.lastSeq = legacyRev;
    }
  } catch {
    // Corrupt meta: start from zero. Pull is incremental from seq 0, which is
    // always safe — the merge below is idempotent.
  }
  metaCache = meta;
  return meta;
}

export function saveSyncMeta(meta: SyncMeta): void {
  metaCache = meta;
  try {
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // Quota exceeded: the in-memory copy keeps this session consistent.
  }
}

/** Test/repair helper: forget every baseline (forces a full re-derive). */
export function resetSyncMeta(): void {
  metaCache = emptyMeta();
  try {
    localStorage.removeItem(SYNC_META_KEY);
  } catch {
    // ignore
  }
}

/** One-time cleanup of copies produced by the old conflict handler. */
const DEDUPE_KEY = 'wboard_dedupe_cloudcopies_v2';

/**
 * Move legacy "（云端版本）" / `cloudcopy_*` duplicates into the trash
 * (recoverable) instead of deleting them. The updatedAt bump propagates the
 * change to the cloud on the next sync, so every device converges to a clean
 * list. Runs once only, so a board the user later names "…（云端版本）" is
 * never touched.
 */
export function dedupeLegacyCloudCopies(boards: Board[]): Board[] {
  try {
    if (localStorage.getItem(DEDUPE_KEY)) return boards;
    localStorage.setItem(DEDUPE_KEY, String(Date.now()));
  } catch {
    return boards;
  }
  const suffix = /（云端版本）+$/;
  let count = 0;
  const next = boards.map((board) => {
    const isLegacyCopy = suffix.test(board.title || '') || board.id.startsWith('cloudcopy_');
    if (board.trashed || !isLegacyCopy) return board;
    count += 1;
    return { ...board, trashed: true, starred: false, updatedAt: Date.now() };
  });
  return count > 0 ? next : boards;
}

/* ---------- pending deletions (local tombstones) ---------- */

export function getPendingDeletions(): PushDeletion[] {
  try {
    const raw = localStorage.getItem(SYNC_DELETIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PushDeletion[] = [];
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === 'object' &&
        (entry.kind === 'board' || entry.kind === 'template') &&
        typeof entry.id === 'string' &&
        typeof entry.updatedAt === 'number' &&
        Number.isFinite(entry.updatedAt)
      ) {
        out.push({ kind: entry.kind, id: entry.id, updatedAt: entry.updatedAt });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function recordDeletion(kind: SyncKind, id: string): void {
  const list = getPendingDeletions();
  if (list.some((d) => d.kind === kind && d.id === id)) return;
  list.push({ kind, id, updatedAt: Date.now() });
  try {
    localStorage.setItem(SYNC_DELETIONS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function clearDeletions(keys: string[]): void {
  if (keys.length === 0) return;
  const keySet = new Set(keys);
  const remaining = getPendingDeletions().filter((d) => !keySet.has(itemKey(d.kind, d.id)));
  try {
    localStorage.setItem(SYNC_DELETIONS_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
}

/* ---------- transport ---------- */

async function requestJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: controller.signal });
    } catch {
      throw new SyncError('无法连接同步服务', { offline: true });
    }
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const body: unknown = await res.json();
        if (
          body &&
          typeof body === 'object' &&
          'error' in body &&
          typeof (body as { error: unknown }).error === 'string'
        ) {
          message = (body as { error: string }).error;
        }
      } catch {
        // Non-JSON error body — keep the HTTP status message.
      }
      throw new SyncError(message, {
        status: res.status,
        retriable: res.status >= 500 || res.status === 429,
      });
    }
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

/** Log in with the shared password; throws SyncError with status 401 if wrong. */
export async function loginSync(password: string): Promise<{ token: string }> {
  const body = await requestJson('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (
    !body ||
    typeof body !== 'object' ||
    typeof (body as { token?: unknown }).token !== 'string'
  ) {
    throw new SyncError('登录响应无效');
  }
  return { token: (body as { token: string }).token };
}

/** Best-effort logout — a failed call never blocks local cleanup. */
export async function logoutSync(token: string): Promise<void> {
  try {
    await requestJson('/api/auth/logout', {
      method: 'POST',
      headers: authHeaders(token),
    });
  } catch {
    // ignore
  }
}

export async function pullChanges(token: string, since: number): Promise<PullResult> {
  const body = await requestJson(`/api/sync?since=${encodeURIComponent(String(since))}`, {
    headers: authHeaders(token),
  });
  if (!body || typeof body !== 'object') {
    throw new SyncError('同步服务返回了无效数据');
  }
  const raw = body as { seq?: unknown; revision?: unknown; items?: unknown };
  const seqRaw = typeof raw.seq === 'number' ? raw.seq : raw.revision;
  if (typeof seqRaw !== 'number') {
    throw new SyncError('同步服务返回了无效数据');
  }
  const rawItems: unknown = raw.items;
  const items: PullItem[] = Array.isArray(rawItems)
    ? rawItems.filter(
        (it): it is PullItem =>
          !!it &&
          typeof it === 'object' &&
          typeof (it as { id?: unknown }).id === 'string' &&
          ((it as { kind?: unknown }).kind === 'board' ||
            (it as { kind?: unknown }).kind === 'template')
      )
    : [];
  return { seq: seqRaw, items };
}

export async function pushChanges(
  token: string,
  deviceId: string,
  items: PushItem[],
  deletions: PushDeletion[]
): Promise<PushResult> {
  const body = await requestJson('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ deviceId, items, deletions }),
  });
  if (!body || typeof body !== 'object') {
    throw new SyncError('同步服务返回了无效数据');
  }
  const raw = body as {
    seq?: unknown;
    revision?: unknown;
    applied?: unknown;
    noop?: unknown;
    stale?: unknown;
    invalid?: unknown;
  };
  const seqRaw = typeof raw.seq === 'number' ? raw.seq : raw.revision;
  if (typeof seqRaw !== 'number') {
    throw new SyncError('同步服务返回了无效数据');
  }
  const applied: PushApplied[] = Array.isArray(raw.applied)
    ? raw.applied.filter(
        (a): a is PushApplied =>
          !!a &&
          typeof a === 'object' &&
          typeof (a as PushApplied).key === 'string' &&
          typeof (a as PushApplied).seq === 'number' &&
          typeof (a as PushApplied).updatedAt === 'number'
      )
    : [];
  const noop: string[] = Array.isArray(raw.noop)
    ? raw.noop.filter((key): key is string => typeof key === 'string')
    : [];
  const stale: PushStale[] = Array.isArray(raw.stale)
    ? raw.stale.filter(
        (s): s is PushStale =>
          !!s &&
          typeof s === 'object' &&
          typeof (s as PushStale).id === 'string' &&
          ((s as PushStale).kind === 'board' || (s as PushStale).kind === 'template')
      )
    : [];
  const invalid = Array.isArray(raw.invalid)
    ? (raw.invalid as { kind: string; id: string }[])
    : [];
  return { seq: seqRaw, applied, noop, stale, invalid };
}

/* ---------- pure merge helpers ---------- */

/**
 * Cloud leftovers from the old buggy first-login behaviour: pristine demo
 * boards / default templates (or their tombstones) that a fresh device once
 * uploaded. They must never be re-imported into a device's library, and a
 * tombstone for a built-in id must not delete that device's local defaults.
 * An edited built-in item is genuine user data and is intentionally left
 * alone so it still syncs normally.
 */
function isPristineBuiltInPull(item: PullItem): boolean {
  if (!isBuiltInDefaultId(item.kind, item.id)) return false;
  if (item.tombstone) return true;
  if (item.kind === 'board') {
    const board = normalizeBoard(item.data, undefined, 0);
    return !!board && isUntouchedSeedBoard(board);
  }
  const template = normalizeTemplate(item.data, 0);
  return !!template && isUntouchedDefaultTemplate(template);
}

function baselineOf(meta: SyncMeta, kind: SyncKind, id: string): SyncBaseline | undefined {
  return meta.items[itemKey(kind, id)];
}

function isDirty(item: { id: string; updatedAt: number }, meta: SyncMeta, kind: SyncKind): boolean {
  const baseline = baselineOf(meta, kind, item.id);
  return !baseline || item.updatedAt !== baseline.syncedUpdatedAt;
}

type Incoming<T> =
  | { op: 'delete'; seq: number; deletedUpdatedAt: number }
  | { op: 'put'; seq: number; data: T };

/**
 * Fold server items into the local lists and report what happened.
 *
 * Server data is re-normalized with the same schema used for imports — the
 * server is deliberately lenient and must never be a source of white-screening
 * payloads. A fixed `defaultTs` of 0 keeps that normalization idempotent:
 * letting it stamp `Date.now()` on a payload that happens to lack `updatedAt`
 * made the same item look "edited now" on every single pull.
 */
export function applyPullItems(
  boards: Board[],
  templates: BoardTemplate[],
  items: PullItem[],
  meta: SyncMeta
): MergeResult {
  const baselines: Record<string, SyncBaseline> = {};
  const conflicts: PullConflict[] = [];
  let changed = false;

  const boardOps = new Map<string, Incoming<Board>>();
  const templateOps = new Map<string, Incoming<BoardTemplate>>();

  for (const item of items) {
    // Ignore pristine built-in defaults already stored in the cloud. Without
    // this, the "items this device has never seen" branch below would add
    // them back on every fresh device (and resurrect deleted demos).
    if (isPristineBuiltInPull(item)) continue;
    const seq = typeof item.seq === 'number' && Number.isFinite(item.seq) ? item.seq : 0;
    if (item.kind === 'board') {
      if (item.tombstone) {
        boardOps.set(item.id, {
          op: 'delete',
          seq,
          deletedUpdatedAt: Number(item.deletedUpdatedAt) || 0,
        });
      } else {
        const board = normalizeBoard(item.data, undefined, 0);
        if (board) boardOps.set(board.id, { op: 'put', seq, data: board });
      }
    } else if (item.kind === 'template') {
      if (item.tombstone) {
        templateOps.set(item.id, {
          op: 'delete',
          seq,
          deletedUpdatedAt: Number(item.deletedUpdatedAt) || 0,
        });
      } else {
        const template = normalizeTemplate(item.data, 0);
        if (template) templateOps.set(template.id, { op: 'put', seq, data: template });
      }
    }
  }

  const mergeList = <T extends Board | BoardTemplate>(
    list: T[],
    ops: Map<string, Incoming<T>>,
    kind: SyncKind
  ): T[] => {
    const next: T[] = [];
    const seen = new Set<string>();

    for (const local of list) {
      seen.add(local.id);
      const incoming = ops.get(local.id);
      if (!incoming) {
        next.push(local);
        continue;
      }
      const key = itemKey(kind, local.id);

      if (incoming.op === 'delete') {
        const deletedAt = incoming.deletedUpdatedAt;
        if (isDirty(local, meta, kind) && local.updatedAt > deletedAt) {
          // Local edits are newer than the delete: keep the board. The next
          // push resurrects it on the server (ts > deletedUpdatedAt).
          next.push(local);
          continue;
        }
        changed = true;
        baselines[key] = { syncedUpdatedAt: deletedAt, seq: incoming.seq };
        continue;
      }

      const server = incoming.data;
      if (!isDirty(local, meta, kind)) {
        // Clean locally: the server is authoritative, adopt its copy.
        if (server.updatedAt !== local.updatedAt) changed = true;
        next.push(server);
        baselines[key] = { syncedUpdatedAt: server.updatedAt, seq: incoming.seq };
        continue;
      }

      // Both sides changed this item — last write wins, and the loser becomes
      // a recoverable snapshot rather than a forked board.
      if (local.updatedAt >= server.updatedAt) {
        next.push(local);
        // Baseline intentionally left untouched: the next push overwrites the
        // server copy with this local version, which converges in one cycle.
        conflicts.push({
          kind,
          id: local.id,
          title: local.title,
          winner: 'local',
          loser: server as Board | BoardTemplate,
          loserUpdatedAt: server.updatedAt,
        });
        continue;
      }
      changed = true;
      next.push(server);
      baselines[key] = { syncedUpdatedAt: server.updatedAt, seq: incoming.seq };
      conflicts.push({
        kind,
        id: local.id,
        title: local.title,
        winner: 'server',
        loser: local as Board | BoardTemplate,
        loserUpdatedAt: local.updatedAt,
      });
    }

    // Items this device has never seen.
    for (const [id, incoming] of ops) {
      if (seen.has(id) || incoming.op === 'delete') continue;
      next.push(incoming.data);
      changed = true;
      baselines[itemKey(kind, id)] = {
        syncedUpdatedAt: incoming.data.updatedAt,
        seq: incoming.seq,
      };
    }

    return next;
  };

  const nextBoards = mergeList(boards, boardOps, 'board');
  const nextTemplates = mergeList(templates, templateOps, 'template');

  return { boards: nextBoards, templates: nextTemplates, changed, conflicts, baselines };
}

/**
 * Items whose content no longer matches the baseline this device agreed on.
 * No time window, no slack: a device with a slow clock still uploads, and an
 * unchanged item is never re-pushed.
 */
export function collectDirtyItems(
  boards: Board[],
  templates: BoardTemplate[],
  meta: SyncMeta
): PushItem[] {
  const items: PushItem[] = [];
  for (const board of boards) {
    // Bundled demo boards are local scaffolding. A first-ever sync has no
    // baselines, so without this guard every fresh device would upload them
    // and every other device would see the demos reappear.
    if (isUntouchedSeedBoard(board)) continue;
    if (isDirty(board, meta, 'board')) {
      items.push({ kind: 'board', id: board.id, data: board });
    }
  }
  for (const template of templates) {
    // Same for the built-in template library; an edited template is user data.
    if (isUntouchedDefaultTemplate(template)) continue;
    if (isDirty(template, meta, 'template')) {
      items.push({ kind: 'template', id: template.id, data: template });
    }
  }
  return items;
}

export function formatSyncTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '从未';
  const date = new Date(ts);
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (date.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  return `${date.getMonth() + 1}-${date.getDate()} ${hh}:${mm}`;
}

/** Human-friendly relative time, e.g. "刚刚" / "3 分钟前". Tolerates a
 *  slightly-ahead device clock (negative diff) by treating it as "刚刚". */
export function formatSyncRelative(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '从未同步';
  const diff = Date.now() - ts;
  const abs = Math.abs(diff);
  if (abs < 45_000) return '刚刚';
  if (abs < 60 * 60_000) return `${Math.max(1, Math.round(diff / 60_000))} 分钟前`;
  if (abs < 24 * 60 * 60_000) return `${Math.max(1, Math.round(diff / (60 * 60_000)))} 小时前`;
  if (abs < 7 * 24 * 60 * 60_000) return `${Math.max(1, Math.round(diff / (24 * 60 * 60_000)))} 天前`;
  return formatSyncTime(ts);
}
