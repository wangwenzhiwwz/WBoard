// Recoverable snapshots of content that sync had to overwrite.
//
// Why this exists: a merge implementation that answers "both sides changed
// this board" by inserting a second board turns every clock skew and every
// normalization difference into a permanent duplicate in the user's list. The
// Notion-style answer is the opposite: last write wins, and the version that
// lost stays recoverable — but it stays out of the board list.
//
// Snapshots live in localStorage next to the boards, so they are bounded:
// at most MAX_ENTRIES and roughly MAX_TOTAL_BYTES. A snapshot too large to fit
// is dropped in favour of a summary-only record (metadata still tells the user
// what was lost and when), which keeps history from ever evicting real boards.

import type { Board, BoardTemplate } from '../types/board';

const VERSIONS_KEY = 'wboard_versions_v1';
const MAX_ENTRIES = 12;
/**
 * History must never compete with boards for the localStorage budget: the
 * user already sits near the quota with image-heavy boards, and a history that
 * writes first can make the *board* write fail. Keep it strictly small.
 */
const MAX_TOTAL_BYTES = 1.5 * 1024 * 1024;
/** A single snapshot above this is archived as metadata only. */
const MAX_SNAPSHOT_BYTES = 600 * 1024;

export type VersionKind = 'board' | 'template';

export type VersionReason =
  /** This device's copy was newer; the server's copy was archived. */
  | 'server-overwritten'
  /** The server's copy was newer; this device's copy was archived. */
  | 'local-overwritten'
  /** A push replaced an older server version that we had never seen. */
  | 'push-replaced';

export interface VersionEntry {
  /** Unique within the history list. */
  key: string;
  kind: VersionKind;
  id: string;
  title: string;
  /** `updatedAt` the snapshot carried. */
  updatedAt: number;
  /** When this device archived it. */
  savedAt: number;
  reason: VersionReason;
  /** Full payload, or undefined when it was too large to keep. */
  data?: Board | BoardTemplate;
  itemCount: number;
}

function byteLength(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

function readAll(): VersionEntry[] {
  try {
    const raw = localStorage.getItem(VERSIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: VersionEntry[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const candidate = entry as Partial<VersionEntry>;
      if (
        typeof candidate.key !== 'string' ||
        (candidate.kind !== 'board' && candidate.kind !== 'template') ||
        typeof candidate.id !== 'string' ||
        typeof candidate.title !== 'string' ||
        typeof candidate.updatedAt !== 'number' ||
        typeof candidate.savedAt !== 'number'
      ) {
        continue;
      }
      out.push({
        key: candidate.key,
        kind: candidate.kind,
        id: candidate.id,
        title: candidate.title,
        updatedAt: candidate.updatedAt,
        savedAt: candidate.savedAt,
        reason: (candidate.reason as VersionReason) ?? 'local-overwritten',
        data: candidate.data,
        itemCount: typeof candidate.itemCount === 'number' ? candidate.itemCount : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function writeAll(entries: VersionEntry[]): void {
  // Newest first, then trim by count and by size.
  const sorted = [...entries].sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_ENTRIES);
  let total = 0;
  const kept: VersionEntry[] = [];
  for (const entry of sorted) {
    const size = entry.data ? byteLength(entry.data) : 0;
    if (entry.data && (size > MAX_SNAPSHOT_BYTES || total + size > MAX_TOTAL_BYTES)) {
      // Keep the metadata, drop the payload: the user still learns that an
      // older version existed, and real boards keep their quota.
      kept.push({ ...entry, data: undefined });
      continue;
    }
    total += size;
    kept.push(entry);
  }
  try {
    localStorage.setItem(VERSIONS_KEY, JSON.stringify(kept));
  } catch {
    // Quota still tight: drop payloads from the oldest half and retry once.
    try {
      const slim = kept.map((entry, index) =>
        index < kept.length / 2 ? { ...entry, data: undefined } : entry
      );
      localStorage.setItem(VERSIONS_KEY, JSON.stringify(slim));
    } catch {
      // Give up quietly — history is a convenience, never the source of truth.
    }
  }
}

export function recordVersion(input: {
  kind: VersionKind;
  id: string;
  title: string;
  updatedAt: number;
  reason: VersionReason;
  data?: Board | BoardTemplate;
}): void {
  const existing = readAll();
  // Same source version already archived — do not stack duplicates.
  if (
    existing.some(
      (entry) =>
        entry.kind === input.kind && entry.id === input.id && entry.updatedAt === input.updatedAt
    )
  ) {
    return;
  }
  let savedAt = Date.now();
  const keys = new Set(existing.map((entry) => entry.key));
  while (keys.has(`${input.kind}:${input.id}:${savedAt}`)) savedAt += 1;
  const itemCount = Array.isArray((input.data as Board | undefined)?.items)
    ? ((input.data as Board).items as unknown[]).length
    : 0;
  const entry: VersionEntry = {
    key: `${input.kind}:${input.id}:${savedAt}`,
    kind: input.kind,
    id: input.id,
    title: input.title,
    updatedAt: input.updatedAt,
    savedAt,
    reason: input.reason,
    data: input.data,
    itemCount,
  };
  writeAll([entry, ...existing]);
}

export function listVersions(): VersionEntry[] {
  return readAll();
}

export function versionCount(): number {
  return readAll().length;
}

export function getVersion(key: string): VersionEntry | null {
  return readAll().find((entry) => entry.key === key) ?? null;
}

export function deleteVersion(key: string): void {
  writeAll(readAll().filter((entry) => entry.key !== key));
}

export function clearVersions(): void {
  try {
    localStorage.removeItem(VERSIONS_KEY);
  } catch {
    // ignore
  }
}
