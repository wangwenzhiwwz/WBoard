// wboard-api storage: per-space JSON file store with atomic writes and a
// per-space serialization queue.
//
// Data model (per space, stored as <DATA_DIR>/<CODE>.json):
//   {
//     code,
//     seq,                      // monotonic; every accepted write takes the next one
//     entries: { "<kind>:<id>": Entry }
//   }
// Entry = {
//   kind, id, seq, updatedAt,
//   tombstone, deletedUpdatedAt,
//   data,                       // null while tombstone
//   history: [{ seq, updatedAt, data }]   // last overwritten versions
// }
//
// Sync semantics (deliberately Notion-like, NOT a merge engine):
//   - The server assigns every accepted write the next `seq`. `seq` is the
//     only ordering authority; client clocks are advisory.
//   - The server NEVER reports a "conflict". A merge engine that answers
//     "both sides changed this" forces the client to invent a place to put
//     the losing copy — which is exactly how duplicate boards were being
//     spawned on every sync cycle.
//   - A write is therefore either `applied`, `noop` (byte-identical retry) or
//     `stale` (the stored copy is strictly newer). `stale` is safe: the client
//     simply adopts the stored copy, nothing is duplicated.
//   - Overwritten copies are kept in `history` so the client can offer a
//     recoverable version instead of a forked board.

import { promises as fs } from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.WBOARD_DATA_DIR || path.resolve(process.cwd(), 'data');
const MAX_SPACES_IN_MEMORY = 200;
/** Full snapshots kept per entry; enough to undo one bad overwrite. */
const HISTORY_LIMIT = 2;

// Crockford-ish base32 (no I / L / O / U) — same alphabet the client uses to
// derive a space from the password. A strict whitelist here is also the
// path-traversal guard: anything that fails this pattern never reaches disk.
const CODE_PATTERN = /^[0-9A-Z]{8,24}$/;

export function isValidCode(code) {
  return typeof code === 'string' && CODE_PATTERN.test(code);
}

const KINDS = new Set(['board', 'template']);

const cache = new Map(); // code -> { store, queue: Promise, lastAccess }

function filePath(code) {
  return path.join(DATA_DIR, `${code}.json`);
}

function newEmptyStore(code) {
  return { code, seq: 0, entries: {} };
}

function clientTs(data) {
  const n = Number(data && data.updatedAt);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Order-independent deep comparison. The client re-normalizes every pulled
// board through boardSchema, which rebuilds objects with a fixed key order; a
// plain JSON.stringify comparison then reports "different content" for two
// logically identical payloads. Sorting keys makes retries idempotent.
function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const parts = [];
  for (const key of Object.keys(value).sort()) {
    const child = value[key];
    if (child === undefined) continue; // JSON.stringify drops undefined props
    parts.push(`${JSON.stringify(key)}:${stableStringify(child)}`);
  }
  return `{${parts.join(',')}}`;
}

function sameJson(a, b) {
  return stableStringify(a) === stableStringify(b);
}

function isValidStoreShape(value) {
  return (
    value &&
    typeof value === 'object' &&
    (typeof value.seq === 'number' || typeof value.revision === 'number') &&
    value.entries &&
    typeof value.entries === 'object'
  );
}

/**
 * Bring a v1 file ({ revision, entries[k].rev }) up to the seq-based shape so
 * an in-place upgrade never loses a single board.
 */
function upgradeStore(code, parsed) {
  const store = newEmptyStore(code);
  const rawSeq = typeof parsed.seq === 'number' ? parsed.seq : Number(parsed.revision);
  store.seq = Number.isFinite(rawSeq) && rawSeq >= 0 ? rawSeq : 0;
  for (const [key, entry] of Object.entries(parsed.entries)) {
    if (!entry || typeof entry !== 'object') continue;
    if (!KINDS.has(entry.kind) || typeof entry.id !== 'string' || !entry.id) continue;
    const rawEntrySeq = typeof entry.seq === 'number' ? entry.seq : Number(entry.rev);
    const tombstone = entry.tombstone === true;
    store.entries[key] = {
      kind: entry.kind,
      id: entry.id,
      seq: Number.isFinite(rawEntrySeq) && rawEntrySeq >= 0 ? rawEntrySeq : 0,
      updatedAt: tombstone ? 0 : clientTs(entry.data) ?? 0,
      tombstone,
      deletedUpdatedAt: tombstone ? Number(entry.deletedUpdatedAt) || 0 : null,
      data: tombstone ? null : entry.data ?? null,
      history: Array.isArray(entry.history) ? entry.history.slice(0, HISTORY_LIMIT) : [],
    };
  }
  return store;
}

async function loadOrCreate(code) {
  let raw = null;
  try {
    raw = await fs.readFile(filePath(code), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return newEmptyStore(code);
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // A corrupt file must never take the whole service down; start fresh but
    // keep the broken payload aside for manual recovery.
    await fs.rename(filePath(code), `${filePath(code)}.corrupt-${Date.now()}`);
    return newEmptyStore(code);
  }
  if (!isValidStoreShape(parsed)) return newEmptyStore(code);
  const store = upgradeStore(code, parsed);
  store.code = code;
  return store;
}

async function atomicSave(code, store) {
  // The data dir is created lazily so a fresh deployment never fails its first
  // write just because the directory does not exist yet.
  await fs.mkdir(DATA_DIR, { recursive: true });
  const target = filePath(code);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store));
  await fs.rename(tmp, target);
}

function getSlot(code) {
  let slot = cache.get(code);
  if (!slot) {
    slot = { store: null, queue: Promise.resolve(), lastAccess: Date.now() };
    cache.set(code, slot);
    if (cache.size > MAX_SPACES_IN_MEMORY) {
      // Evict the least recently accessed idle slot (no store loaded, queue
      // drained) — busy slots stay so in-flight work is never dropped.
      let victim = null;
      for (const entry of cache.values()) {
        if (entry === slot) continue;
        const idle = entry.store === null && entry.queue === Promise.resolve();
        if (idle && (!victim || entry.lastAccess < victim.lastAccess)) victim = entry;
      }
      if (victim) {
        for (const [cachedCode, entry] of cache) {
          if (entry === victim) cache.delete(cachedCode);
        }
      }
    }
  }
  slot.lastAccess = Date.now();
  return slot;
}

// Serialize every operation on the same space so concurrent pushes/pulls can
// never interleave reads and writes on one file.
function enqueue(code, task) {
  const slot = getSlot(code);
  const run = slot.queue.then(task);
  slot.queue = run.then(
    () => {},
    () => {}
  );
  return run;
}

async function ensureLoaded(code) {
  const slot = getSlot(code);
  if (!slot.store) slot.store = await loadOrCreate(code);
  return slot.store;
}

function validItemShape(item) {
  return (
    item &&
    typeof item === 'object' &&
    KINDS.has(item.kind) &&
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    item.id.length <= 128 &&
    item.data &&
    typeof item.data === 'object' &&
    typeof item.data.updatedAt === 'number'
  );
}

function validDeletionShape(del) {
  return (
    del &&
    typeof del === 'object' &&
    KINDS.has(del.kind) &&
    typeof del.id === 'string' &&
    del.id.length > 0 &&
    del.id.length <= 128 &&
    typeof del.updatedAt === 'number' &&
    Number.isFinite(del.updatedAt)
  );
}

/**
 * Write a new version, keeping the previous one recoverable.
 * Returns the seq assigned to the write.
 */
function writeEntry(store, kind, id, data, ts, previous) {
  store.seq += 1;
  const key = `${kind}:${id}`;
  const history = [];
  if (previous && !previous.tombstone && previous.data) {
    history.push({ seq: previous.seq, updatedAt: previous.updatedAt, data: previous.data });
    if (Array.isArray(previous.history)) history.push(...previous.history);
  }
  store.entries[key] = {
    kind,
    id,
    seq: store.seq,
    updatedAt: ts,
    tombstone: false,
    deletedUpdatedAt: null,
    data,
    history: history.slice(0, HISTORY_LIMIT),
  };
  return store.seq;
}

/**
 * Incremental pull: every entry changed after `since`, plus the current seq.
 */
export function pull(code, since) {
  return enqueue(code, async () => {
    const store = await ensureLoaded(code);
    const sinceNum = Number.isFinite(Number(since)) ? Number(since) : 0;
    const items = [];
    for (const entry of Object.values(store.entries)) {
      if (entry.seq <= sinceNum) continue;
      items.push(
        entry.tombstone
          ? {
              kind: entry.kind,
              id: entry.id,
              seq: entry.seq,
              tombstone: true,
              deletedUpdatedAt: entry.deletedUpdatedAt,
              data: null,
            }
          : {
              kind: entry.kind,
              id: entry.id,
              seq: entry.seq,
              tombstone: false,
              updatedAt: entry.updatedAt,
              data: entry.data,
            }
      );
    }
    // Sort by seq so a client can apply items in order and land on the same
    // result regardless of how Object.values happens to order them.
    items.sort((a, b) => a.seq - b.seq);
    return { seq: store.seq, revision: store.seq, items };
  });
}

/**
 * Merge-push. Every item is judged on its own and the outcome is one of:
 *   applied  — stored, new seq assigned
 *   noop     — byte-identical retry; no seq burn
 *   stale    — the stored copy is strictly newer; client should adopt it
 *   invalid  — malformed payload
 * There is no `conflict` outcome by design: the server is an ordered log, not
 * a merge arbiter. Ties (same updatedAt, different bytes) go to the later
 * arrival, and the replaced copy stays in `history`.
 */
export function push(code, payload) {
  return enqueue(code, async () => {
    const store = await ensureLoaded(code);
    const applied = [];
    const noop = [];
    const stale = [];
    const invalid = [];
    let touched = false;

    const items = Array.isArray(payload.items) ? payload.items : [];
    for (const item of items) {
      if (!validItemShape(item)) {
        invalid.push({
          kind: typeof item?.kind === 'string' ? item.kind : 'unknown',
          id: typeof item?.id === 'string' ? item.id : 'unknown',
        });
        continue;
      }
      const key = `${item.kind}:${item.id}`;
      const ts = clientTs(item.data);
      if (ts == null) {
        invalid.push({ kind: item.kind, id: item.id });
        continue;
      }

      const existing = store.entries[key];

      // Never seen, or reviving a deleted entry with a newer stamp.
      if (!existing) {
        const seq = writeEntry(store, item.kind, item.id, item.data, ts, null);
        applied.push({ key, seq, updatedAt: ts });
        touched = true;
        continue;
      }

      if (existing.tombstone) {
        const deletedTs = existing.deletedUpdatedAt ?? -1;
        if (ts > deletedTs) {
          const seq = writeEntry(store, item.kind, item.id, item.data, ts, null);
          applied.push({ key, seq, updatedAt: ts });
          touched = true;
        } else {
          stale.push({ kind: item.kind, id: item.id, deleted: true });
        }
        continue;
      }

      const serverTs = existing.updatedAt ?? 0;
      const identical = sameJson(existing.data, item.data);

      if (ts < serverTs) {
        // Older write: identical bytes are a harmless retry, anything else
        // must not roll the stored copy back.
        if (identical) noop.push(key);
        else stale.push({ kind: item.kind, id: item.id, data: existing.data });
        continue;
      }

      if (ts === serverTs && identical) {
        noop.push(key);
        continue;
      }

      // ts > serverTs, or same ms with different bytes (later arrival wins).
      const previousData = existing.data;
      const previousUpdatedAt = serverTs;
      const seq = writeEntry(store, item.kind, item.id, item.data, ts, existing);
      applied.push({
        key,
        seq,
        updatedAt: ts,
        previous: previousData,
        previousUpdatedAt,
      });
      touched = true;
    }

    const deletions = Array.isArray(payload.deletions) ? payload.deletions : [];
    for (const del of deletions) {
      if (!validDeletionShape(del)) {
        invalid.push({
          kind: typeof del?.kind === 'string' ? del.kind : 'unknown',
          id: typeof del?.id === 'string' ? del.id : 'unknown',
        });
        continue;
      }
      const key = `${del.kind}:${del.id}`;
      const existing = store.entries[key];
      if (!existing) {
        noop.push(key); // already gone — idempotent
        continue;
      }
      const serverTs = existing.tombstone
        ? existing.deletedUpdatedAt ?? -1
        : existing.updatedAt ?? 0;
      if (del.updatedAt < serverTs) {
        stale.push({
          kind: del.kind,
          id: del.id,
          deleted: existing.tombstone === true,
          data: existing.tombstone ? undefined : existing.data,
        });
        continue;
      }
      if (existing.tombstone) {
        noop.push(key);
        continue;
      }
      store.seq += 1;
      store.entries[key] = {
        kind: existing.kind,
        id: existing.id,
        seq: store.seq,
        updatedAt: 0,
        tombstone: true,
        deletedUpdatedAt: del.updatedAt,
        data: null,
        history: [
          { seq: existing.seq, updatedAt: existing.updatedAt, data: existing.data },
          ...(Array.isArray(existing.history) ? existing.history : []),
        ].slice(0, HISTORY_LIMIT),
      };
      applied.push({ key, seq: store.seq, updatedAt: del.updatedAt });
      touched = true;
    }

    if (touched) await atomicSave(code, store);
    return { seq: store.seq, revision: store.seq, applied, noop, stale, invalid };
  });
}

const SHARE_ID_PATTERN = /^[a-zA-Z0-9_-]{6,32}$/;

export function isValidShareId(id) {
  return typeof id === 'string' && SHARE_ID_PATTERN.test(id);
}

function sharesDir() {
  return path.join(DATA_DIR, 'shares');
}

function shareFilePath(id) {
  return path.join(sharesDir(), `${id}.json`);
}

export async function saveShare(id, board) {
  if (!isValidShareId(id)) {
    throw new Error('Invalid share id');
  }
  const dir = sharesDir();
  await fs.mkdir(dir, { recursive: true });
  const target = shareFilePath(id);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  const payload = {
    id,
    createdAt: Date.now(),
    board,
  };
  await fs.writeFile(tmp, JSON.stringify(payload), 'utf8');
  await fs.rename(tmp, target);
  return payload;
}

export async function getShare(id) {
  if (!isValidShareId(id)) return null;
  try {
    const raw = await fs.readFile(shareFilePath(id), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.board) return null;
    return parsed;
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

export function dataDir() {
  return DATA_DIR;
}
