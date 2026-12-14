import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, BoardTemplate } from './types/board';
import {
  createBlankBoard,
  createBlankTemplate,
  createBoardFromTemplate,
  getCorruptBackupKeys,
  isIdbPrimaryMode,
  loadBoards,
  loadBoardsFromIdb,
  loadTemplates,
  loadTemplatesFromIdb,
  saveBoards,
  saveBoardsAsync,
  saveTemplates,
  saveTemplatesAsync,
} from './utils/storage';
import type { SaveResult } from './utils/storage';
import { normalizeBoard, normalizeTemplate } from './utils/boardSchema';
import {
  applyPullItems,
  clearDeletions,
  clearSyncConfig,
  collectDirtyItems,
  createSyncConfig,
  dedupeLegacyCloudCopies,
  formatSyncTime,
  getPendingDeletions,
  itemKey,
  loadSyncConfig,
  loadSyncMeta,
  loginSync,
  logoutSync,
  pullChanges,
  pushChanges,
  recordDeletion,
  saveSyncConfig,
  saveSyncMeta,
} from './utils/sync';
import type { PullConflict, SyncConfig, SyncStatus } from './utils/sync';
import { SyncError } from './utils/sync';
import {
  isBuiltInDefaultId,
  isLegacyBuiltInId,
  isUntouchedDefaultTemplate,
  isUntouchedSeedBoard,
} from './utils/seedDefaults';
import {
  deleteVersion,
  clearVersions,
  getVersion,
  listVersions,
  recordVersion,
} from './utils/versionHistory';
import type { VersionEntry } from './utils/versionHistory';
import { Dashboard } from './components/Dashboard';
import { BoardEditor } from './components/BoardEditor';
import { fetchSharedBoard } from './utils/share';
import { generateId } from './utils/media';
import {
  applyThemeMode,
  getStoredThemeMode,
  storeThemeMode,
  watchSystemTheme,
} from './utils/themeMode';
import type { ThemeMode } from './utils/themeMode';

interface ToastState {
  id: number;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

/** Passive auto-syncs (tab switch, mount) are skipped when nothing changed locally within this window. */
const AUTO_SYNC_MIN_INTERVAL_MS = 30_000;
/** Edit-triggered syncs wait briefly so rapid typing/dragging batches into one request. */
const EDIT_SYNC_DEBOUNCE_MS = 3_000;
/** Fast cycles finish before this, so the UI never paints "syncing". */
const SYNCING_REVEAL_DELAY_MS = 450;
/** Manual syncs stay visible long enough to read the feedback. */
const MANUAL_SYNC_MIN_VISIBLE_MS = 600;

function parseRouteFromHash(): { boardId: string | null; templateId: string | null } {
  const hash = window.location.hash || '';
  const boardMatch = hash.match(/^#\/board\/([^/?#]+)/);
  if (boardMatch) {
    return { boardId: decodeURIComponent(boardMatch[1]), templateId: null };
  }
  const tplMatch = hash.match(/^#\/template\/([^/?#]+)/);
  if (tplMatch) {
    return { boardId: null, templateId: decodeURIComponent(tplMatch[1]) };
  }
  return { boardId: null, templateId: null };
}

/**
 * One-time migration: the product used to ship three demo boards and a
 * built-in template library. Those are now gone — a new user gets only the
 * "综合体验模板" board. For an existing user who already persisted the old
 * defaults locally, an *untouched* legacy built-in is scaffolding, not user
 * data, so it is dropped from the library. An edited copy is kept (it is real
 * user content). Idempotent: once dropped, the next load has nothing left to
 * purge, and the cleaned list is re-saved by the normal persistence effects.
 */
function purgeLegacyBuiltIns(
  boards: Board[],
  templates: BoardTemplate[]
): { boards: Board[]; templates: BoardTemplate[] } {
  const nextBoards = boards.filter(
    (b) => !(isLegacyBuiltInId('board', b.id) && isUntouchedSeedBoard(b))
  );
  const nextTemplates = templates.filter(
    (t) => !(isLegacyBuiltInId('template', t.id) && isUntouchedDefaultTemplate(t))
  );
  return { boards: nextBoards, templates: nextTemplates };
}

export function App() {
  const [initialData] = useState(() =>
    purgeLegacyBuiltIns(dedupeLegacyCloudCopies(loadBoards()), loadTemplates())
  );
  const [boards, setBoards] = useState<Board[]>(initialData.boards);
  const [templates, setTemplates] = useState<BoardTemplate[]>(initialData.templates);
  const [shareId, setShareId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('share');
  });
  const [sharedBoard, setSharedBoard] = useState<Board | null>(null);
  const [sharedLoading, setSharedLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('share'));
  });
  const [sharedError, setSharedError] = useState<string | null>(null);

  useEffect(() => {
    if (!shareId) {
      setSharedBoard(null);
      setSharedError(null);
      setSharedLoading(false);
      return;
    }
    let cancelled = false;
    setSharedLoading(true);
    setSharedError(null);
    fetchSharedBoard(shareId)
      .then((b) => {
        if (!cancelled) {
          setSharedBoard(b);
          setSharedLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSharedError(err instanceof Error ? err.message : '分享链接无效或已失效');
          setSharedLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const clearShareRoute = useCallback(() => {
    setShareId(null);
    setSharedBoard(null);
    setSharedError(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('share');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, []);
  const idbReadyRef = useRef(!isIdbPrimaryMode());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [idbBoards, idbTemplates] = await Promise.all([
          loadBoardsFromIdb(),
          loadTemplatesFromIdb(),
        ]);
        if (cancelled) return;
        const primary = isIdbPrimaryMode();
        if (idbBoards && idbBoards.length > 0) {
          const localMax = boardsRef.current.reduce((m, b) => Math.max(m, b.updatedAt || 0), 0);
          const idbMax = idbBoards.reduce((m, b) => Math.max(m, b.updatedAt || 0), 0);
          if (primary || idbMax > localMax || idbBoards.length > boardsRef.current.length) {
            const cleaned = purgeLegacyBuiltIns(dedupeLegacyCloudCopies(idbBoards), idbTemplates || templatesRef.current);
            boardsRef.current = cleaned.boards;
            setBoards(cleaned.boards);
          }
        }
        if (idbTemplates && idbTemplates.length > 0) {
          const localTplMax = templatesRef.current.reduce((m, t) => Math.max(m, t.updatedAt || 0), 0);
          const idbTplMax = idbTemplates.reduce((m, t) => Math.max(m, t.updatedAt || 0), 0);
          if (primary || idbTplMax > localTplMax || idbTemplates.length > templatesRef.current.length) {
            templatesRef.current = idbTemplates;
            setTemplates(idbTemplates);
          }
        }
      } finally {
        idbReadyRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const initialRoute = parseRouteFromHash();
  const [activeBoardId, setActiveBoardId] = useState<string | null>(initialRoute.boardId);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(
    initialRoute.templateId
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const [storageError, setStorageError] = useState<string | null>(() => {
    const keys = getCorruptBackupKeys();
    return keys.length > 0
      ? `检测到 ${keys.length} 份损坏数据备份（原始数据已保留、未被覆盖），建议导出 JSON 备份后检查。`
      : null;
  });

  const boardsRef = useRef(boards);
  const templatesRef = useRef(templates);

  // ---------- cloud sync state ----------
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(() => loadSyncConfig());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    // Seed from the persisted meta so a reload shows the last sync time
    // immediately instead of "从未" until the first cycle lands.
    const meta = loadSyncMeta();
    return meta.lastSyncAt > 0
      ? { state: 'synced', lastSyncAt: meta.lastSyncAt }
      : { state: 'idle' };
  });
  // Recoverable snapshots archived by sync instead of forked boards.
  const [versions, setVersions] = useState<VersionEntry[]>(() => listVersions());
  const syncConfigRef = useRef<SyncConfig | null>(syncConfig);
  const syncingRef = useRef(false);
  // Anti-flicker bookkeeping: when the last cycle finished, what the local
  // data looked like then, and the pending status timers.
  const lastSyncFinishRef = useRef(0);
  const lastSyncFingerprintRef = useRef('');
  const syncStartedAtRef = useRef(0);
  const syncingStatusTimerRef = useRef<number | null>(null);
  const syncingFinishedTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (message: string, type: ToastState['type'] = 'info') => {
      const id = Date.now() + Math.random();
      setToast({ id, type, message });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 3600);
    },
    []
  );

  // A failed write must stay visible: a 3-second toast is not enough when every
  // subsequent edit is silently lost.
  const reportSave = useCallback((res: SaveResult, label: string) => {
    if (res.ok) {
      setStorageError(null);
      return;
    }
    setStorageError(
      res.quotaExceeded
        ? '本地存储空间已满，后续修改无法保存！请删除多余图片，并立即导出 JSON 备份。'
        : `${label}失败（${res.message || '未知错误'}），后续修改可能无法保存，请导出 JSON 备份。`
    );
  }, []);

  // Archive one overwritten server version so the user can get it back.
  const archiveServerVersion = useCallback(
    (key: string, previous: unknown, previousUpdatedAt: number) => {
      const sep = key.indexOf(':');
      const kind = key.slice(0, sep);
      const id = key.slice(sep + 1);
      if ((kind !== 'board' && kind !== 'template') || !id) return;
      if (!previous || typeof previous !== 'object') return;
      const title =
        typeof (previous as { title?: unknown }).title === 'string'
          ? (previous as { title: string }).title
          : '';
      recordVersion({
        kind,
        id,
        title,
        updatedAt: Number.isFinite(previousUpdatedAt) ? previousUpdatedAt : 0,
        reason: 'push-replaced',
        data: previous as Board | BoardTemplate,
      });
    },
    []
  );

  // Archive the losing side of a genuine both-sides-changed conflict.
  //
  // This replaces the old behaviour of inserting a "（云端版本）" board. That
  // copy was itself dirty (fresh timestamp, new id), so it uploaded again,
  // came back on the next pull, conflicted again, and spawned another copy —
  // an endless fork loop. Archiving keeps the data without ever growing the
  // board list.
  const archiveConflict = useCallback((conflict: PullConflict) => {
    recordVersion({
      kind: conflict.kind,
      id: conflict.id,
      title: conflict.title,
      updatedAt: conflict.loserUpdatedAt,
      reason: conflict.winner === 'local' ? 'server-overwritten' : 'local-overwritten',
      data: conflict.loser,
    });
  }, []);

  // Cheap identity of the local dataset: length + newest timestamp per list.
  const dataFingerprint = useCallback(() => {
    const boardTs = boardsRef.current.reduce((max, b) => Math.max(max, b.updatedAt), 0);
    const templateTs = templatesRef.current.reduce((max, t) => Math.max(max, t.updatedAt), 0);
    return `${boardsRef.current.length}:${boardTs}|${templatesRef.current.length}:${templateTs}`;
  }, []);

  const localItemByKey = useCallback((key: string) => {
    const sep = key.indexOf(':');
    const kind = key.slice(0, sep);
    const id = key.slice(sep + 1);
    if (kind === 'board') return boardsRef.current.find((b) => b.id === id);
    if (kind === 'template') return templatesRef.current.find((t) => t.id === id);
    return undefined;
  }, []);

  // One sync cycle: pull -> fold in -> push everything off-baseline.
  //
  // The cycle is fully convergent: after it finishes, every item it touched
  // has a baseline equal to its own updatedAt, so the next cycle pushes
  // nothing. That property is what stops the "sync forever, fork forever"
  // behaviour of the old time-window model.
  //
  // Two rules keep the status indicator from flickering:
  //  - a cycle that finishes in under SYNCING_REVEAL_DELAY_MS never renders
  //    "syncing" at all (that state is entered only after a delay);
  //  - no config object is written back into React state on success, so the
  //    effects that schedule cycles are not re-armed by a cycle finishing.
  // A 401 (expired token / server restart) triggers one silent re-login.
  const syncNow = useCallback(
    async (manual = false) => {
      const initialCfg = syncConfigRef.current;
      if (!initialCfg || syncingRef.current) return;

      // Automatic triggers (mount, focus, edit debounce) are throttled: when
      // offline or nothing changed locally and we synced recently there is nothing to do.
      if (!manual) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncStatus((cur) => (cur.state === 'offline' ? cur : { ...cur, state: 'offline' }));
          return;
        }
        const fingerprint = dataFingerprint();
        if (
          fingerprint === lastSyncFingerprintRef.current &&
          getPendingDeletions().length === 0 &&
          Date.now() - lastSyncFinishRef.current < AUTO_SYNC_MIN_INTERVAL_MS
        ) {
          return;
        }
      }

      syncingRef.current = true;
      syncStartedAtRef.current = Date.now();

      if (syncingStatusTimerRef.current !== null) {
        window.clearTimeout(syncingStatusTimerRef.current);
        syncingStatusTimerRef.current = null;
      }
      if (syncingFinishedTimerRef.current !== null) {
        window.clearTimeout(syncingFinishedTimerRef.current);
        syncingFinishedTimerRef.current = null;
      }

      if (manual) {
        setSyncStatus((cur) => ({ ...cur, state: 'syncing' }));
      } else {
        syncingStatusTimerRef.current = window.setTimeout(() => {
          syncingStatusTimerRef.current = null;
          setSyncStatus((cur) => (cur.state === 'syncing' ? cur : { ...cur, state: 'syncing' }));
        }, SYNCING_REVEAL_DELAY_MS);
      }

      // Publish the final status, holding "syncing" briefly for manual runs so
      // a click always produces visible feedback.
      const settle = (apply: () => void) => {
        if (syncingStatusTimerRef.current !== null) {
          window.clearTimeout(syncingStatusTimerRef.current);
          syncingStatusTimerRef.current = null;
        }
        const wait = manual
          ? Math.max(0, MANUAL_SYNC_MIN_VISIBLE_MS - (Date.now() - syncStartedAtRef.current))
          : 0;
        if (wait > 0) {
          syncingFinishedTimerRef.current = window.setTimeout(() => {
            syncingFinishedTimerRef.current = null;
            apply();
          }, wait);
        } else {
          apply();
        }
      };

      let cfg = initialCfg;
      let reloginAttempted = false;
      try {
        // The cycle body may run twice: the second pass only happens after a
        // silent re-login following a 401 (expired token / server restart).
        for (;;) {
          try {
            const meta = loadSyncMeta();
            // A first-ever sync has no baselines yet, so every local item looks
            // dirty by definition. Remember that so a bulk "conflict" (really
            // just first-time alignment) does not spam the user.
            const hadBaselines = Object.keys(meta.items).length > 0;

            // 1. Pull everything the server changed since our last seq.
            const pulled = await pullChanges(cfg.token, meta.lastSeq);
            let conflicts: PullConflict[] = [];
            if (pulled.items.length > 0) {
              const merged = applyPullItems(
                boardsRef.current,
                templatesRef.current,
                pulled.items,
                meta
              );
              conflicts = merged.conflicts;
              if (merged.changed) {
                // Keep the refs fresh so the push below sees the merged data.
                boardsRef.current = merged.boards;
                templatesRef.current = merged.templates;
                setBoards(merged.boards);
                setTemplates(merged.templates);
              }
              for (const [key, baseline] of Object.entries(merged.baselines)) {
                meta.items[key] = baseline;
              }
            }
            meta.lastSeq = Math.max(meta.lastSeq, pulled.seq);

            // 2. Push everything whose content no longer matches its baseline.
            const dirty = collectDirtyItems(boardsRef.current, templatesRef.current, meta);
            const allDeletions = getPendingDeletions();
            // Deleting a locally generated demo board must not delete a real
            // cloud board that happens to share that built-in id (e.g. another
            // device edited the demo into a real board). Only forward built-in
            // deletions once this device actually synced that id before.
            const deletions = allDeletions.filter(
              (d) =>
                !isBuiltInDefaultId(d.kind, d.id) ||
                meta.items[itemKey(d.kind, d.id)] !== undefined
            );
            if (deletions.length !== allDeletions.length) {
              const skipped = allDeletions.filter((d) => !deletions.includes(d));
              clearDeletions(skipped.map((d) => itemKey(d.kind, d.id)));
            }
            if (dirty.length > 0 || deletions.length > 0) {
              const pushed = await pushChanges(cfg.token, cfg.deviceId, dirty, deletions);
              for (const applied of pushed.applied) {
                meta.items[applied.key] = {
                  syncedUpdatedAt: applied.updatedAt,
                  seq: applied.seq,
                };
                // Whatever this write replaced on the server stays recoverable.
                if (applied.previous !== undefined) {
                  archiveServerVersion(
                    applied.key,
                    applied.previous,
                    applied.previousUpdatedAt ?? 0
                  );
                }
              }
              for (const key of pushed.noop) {
                const local = localItemByKey(key);
                if (!local) continue;
                meta.items[key] = {
                  syncedUpdatedAt: local.updatedAt,
                  seq: meta.items[key]?.seq ?? 0,
                };
              }
              const settled = new Set([
                ...pushed.applied.map((a) => a.key),
                ...pushed.noop,
              ]);
              clearDeletions(
                deletions
                  .filter((d) => settled.has(itemKey(d.kind, d.id)))
                  .map((d) => itemKey(d.kind, d.id))
              );
              meta.lastSeq = Math.max(meta.lastSeq, pushed.seq);

              // `stale` means the server moved on between our pull and our
              // push. It must be folded in here: the server's seq did not
              // change for us, so an incremental pull would never return this
              // item again and the device would sit on outdated content.
              if (pushed.stale.length > 0) {
                const live = pushed.stale.filter((s) => !s.deleted && s.data !== undefined);
                const gone = pushed.stale.filter((s) => s.deleted);
                if (live.length > 0) {
                  const adopted = applyPullItems(
                    boardsRef.current,
                    templatesRef.current,
                    live.map((s) => ({
                      kind: s.kind,
                      id: s.id,
                      seq: meta.lastSeq,
                      tombstone: false,
                      data: s.data,
                    })),
                    meta
                  );
                  if (adopted.changed) {
                    boardsRef.current = adopted.boards;
                    templatesRef.current = adopted.templates;
                    setBoards(adopted.boards);
                    setTemplates(adopted.templates);
                  }
                  for (const [key, baseline] of Object.entries(adopted.baselines)) {
                    meta.items[key] = baseline;
                  }
                  conflicts = [...conflicts, ...adopted.conflicts];
                }
                for (const entry of gone) {
                  const key = itemKey(entry.kind, entry.id);
                  if (entry.kind === 'board') {
                    boardsRef.current = boardsRef.current.filter((b) => b.id !== entry.id);
                  } else {
                    templatesRef.current = templatesRef.current.filter((t) => t.id !== entry.id);
                  }
                  meta.items[key] = { syncedUpdatedAt: 0, seq: meta.items[key]?.seq ?? 0 };
                }
                if (gone.length > 0) {
                  setBoards(boardsRef.current);
                  setTemplates(templatesRef.current);
                }
              }
            }

            // 3. Conflicts only ever produce history entries, never new boards.
            if (conflicts.length > 0) {
              for (const conflict of conflicts) archiveConflict(conflict);
              setVersions(listVersions());
              if (hadBaselines) {
                notify(
                  `已按最新版本同步 ${conflicts.length} 处改动，旧版本已存入同步记录`,
                  'info'
                );
              }
            }

            meta.lastSyncAt = Date.now();
            saveSyncMeta(meta);

            lastSyncFinishRef.current = meta.lastSyncAt;
            lastSyncFingerprintRef.current = dataFingerprint();
            settle(() => setSyncStatus({ state: 'synced', lastSyncAt: meta.lastSyncAt }));
            return;
          } catch (err) {
            if (
              err instanceof SyncError &&
              err.status === 401 &&
              !reloginAttempted &&
              syncConfigRef.current
            ) {
              reloginAttempted = true;
              try {
                const fresh = await loginSync(syncConfigRef.current.password);
                cfg = { ...syncConfigRef.current, token: fresh.token };
                syncConfigRef.current = cfg;
                saveSyncConfig(cfg);
                // Token-only change: keep it out of React state so the sync
                // effects stay registered and no extra cycle is scheduled.
                continue;
              } catch (loginErr) {
                const isInvalidAuth =
                  loginErr instanceof SyncError && loginErr.status === 401;
                if (isInvalidAuth) {
                  clearSyncConfig();
                  syncConfigRef.current = null;
                  lastSyncFinishRef.current = 0;
                  lastSyncFingerprintRef.current = '';
                  setSyncConfig(null);
                }
                const msg = isInvalidAuth
                  ? '云同步口令已失效，请重新登录'
                  : '自动重新登录失败';
                settle(() => setSyncStatus({ state: 'error', message: msg }));
                return;
              }
            }
            throw err;
          }
        }
      } catch (err) {
        const offline = err instanceof SyncError && err.offline;
        const message = err instanceof Error ? err.message : '未知错误';
        lastSyncFingerprintRef.current = dataFingerprint();
        settle(() =>
          setSyncStatus({
            state: offline ? 'offline' : 'error',
            message: offline ? '当前离线，恢复网络后自动同步' : message,
          })
        );
      } finally {
        syncingRef.current = false;
      }
    },
    [archiveConflict, archiveServerVersion, dataFingerprint, localItemByKey, notify]
  );

  // Returns true once logged in (the first sync may still be running), so the
  // login form can show a proper pending state instead of guessing.
  const handleLoginSync = useCallback(
    async (password: string): Promise<boolean> => {
      try {
        const { token } = await loginSync(password);
        const cfg = createSyncConfig(password, token);
        syncConfigRef.current = cfg;
        setSyncConfig(cfg);
        saveSyncConfig(cfg);
        // First sync after login is manual: it can move MBs of base64 data,
        // so the user gets visible progress instead of a silent pause.
        await syncNow(true);
        const localDemos = boardsRef.current.filter(isUntouchedSeedBoard).length;
        notify(
          localDemos > 0
            ? `云同步已开启；${localDemos} 个本地示例画板仅保留在本机，不会上传到云端`
            : '云同步已开启，数据已对齐',
          'success'
        );
        return true;
      } catch (err) {
        const message =
          err instanceof SyncError
            ? err.offline
              ? '无法连接同步服务，请检查网络'
              : err.status === 401
              ? '口令错误，请重新输入'
              : err.message
            : '登录失败，请稍后重试';
        setSyncStatus({ state: 'error', message });
        return false;
      }
    },
    [notify, syncNow]
  );

  const handleDisableSync = useCallback(() => {
    const cfg = syncConfigRef.current;
    if (cfg) void logoutSync(cfg.token);
    clearSyncConfig();
    syncConfigRef.current = null;
    lastSyncFinishRef.current = 0;
    lastSyncFingerprintRef.current = '';
    setSyncConfig(null);
    setSyncStatus({ state: 'idle' });
    notify('已退出云同步；本地与云端数据均保留', 'info');
  }, [notify]);

  // Restore an archived snapshot. The restored copy gets a fresh updatedAt, so
  // the next sync pushes it over whatever replaced it: an explicit restore is
  // by definition the newest write.
  const handleRestoreVersion = useCallback(
    (key: string) => {
      const entry = getVersion(key);
      if (!entry) return;
      if (!entry.data) {
        notify('该版本未保留完整内容，无法恢复', 'warning');
        return;
      }
      const now = Date.now();
      if (entry.kind === 'board') {
        const board = normalizeBoard(entry.data, undefined, 0);
        if (!board) {
          notify('该版本内容无法解析，已跳过', 'error');
          return;
        }
        const restored: Board = { ...board, trashed: false, updatedAt: now };
        setBoards((prev) =>
          prev.some((b) => b.id === restored.id)
            ? prev.map((b) => (b.id === restored.id ? restored : b))
            : [restored, ...prev]
        );
        notify(`已恢复「${restored.title}」${formatSyncTime(entry.updatedAt)} 的版本`, 'success');
      } else {
        const template = normalizeTemplate(entry.data, 0);
        if (!template) {
          notify('该版本内容无法解析，已跳过', 'error');
          return;
        }
        const restored: BoardTemplate = { ...template, updatedAt: now };
        setTemplates((prev) =>
          prev.some((t) => t.id === restored.id)
            ? prev.map((t) => (t.id === restored.id ? restored : t))
            : [restored, ...prev]
        );
        notify(`已恢复模板「${restored.title}」`, 'success');
      }
      deleteVersion(key);
      setVersions(listVersions());
    },
    [notify]
  );

  const handleDeleteVersion = useCallback((key: string) => {
    deleteVersion(key);
    setVersions(listVersions());
  }, []);

  const handleClearVersions = useCallback(() => {
    clearVersions();
    setVersions(listVersions());
    notify('已清空同步记录', 'info');
  }, [notify]);

  // Sync URL hash with active board / template
  useEffect(() => {
    const targetHash = editingTemplateId
      ? `#/template/${encodeURIComponent(editingTemplateId)}`
      : activeBoardId
      ? `#/board/${encodeURIComponent(activeBoardId)}`
      : '';
    if (window.location.hash !== targetHash) {
      if (targetHash) {
        window.history.replaceState(null, '', targetHash);
      } else if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [activeBoardId, editingTemplateId]);

  useEffect(() => {
    const onHashChange = () => {
      const route = parseRouteFromHash();
      setActiveBoardId(route.boardId);
      setEditingTemplateId(route.templateId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Apply the theme whenever the mode changes, and react to OS changes while
  // in "system" mode. Persist explicit choices so they survive reloads.
  useEffect(() => {
    applyThemeMode(themeMode);
    return watchSystemTheme(() => {
      if (themeMode === 'system') applyThemeMode('system');
    });
  }, [themeMode]);

  const handleThemeModeChange = useCallback((mode: ThemeMode) => {
    setThemeMode(mode);
    storeThemeMode(mode);
  }, []);

  const lastSavedFpRef = useRef<string>('');

  // Debounced persistence so 60fps pan/drag/typing never blocks the main thread;
  // viewport-only updates (pan/zoom) wait longer before serializing large boards.
  useEffect(() => {
    boardsRef.current = boards;
    if (!idbReadyRef.current) return;
    const fp = dataFingerprint();
    const contentChanged = fp !== lastSavedFpRef.current;
    const delay = contentChanged ? 350 : 1200;
    const timer = window.setTimeout(() => {
      lastSavedFpRef.current = dataFingerprint();
      void saveBoardsAsync(boards).then((res) => reportSave(res, '画板保存'));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [boards, reportSave, dataFingerprint]);

  useEffect(() => {
    templatesRef.current = templates;
    if (!idbReadyRef.current) return;
    const timer = window.setTimeout(() => {
      void saveTemplatesAsync(templates).then((res) => reportSave(res, '模板保存'));
    }, 320);
    return () => window.clearTimeout(timer);
  }, [templates, reportSave]);

  useEffect(() => {
    const flush = () => {
      saveBoards(boardsRef.current);
      saveTemplates(templatesRef.current);
    };
    window.addEventListener('beforeunload', flush);
    return () => {
      flush();
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

  // Only re-register these listeners when sync is turned on/off. Depending on
  // the config OBJECT would re-arm them after every cycle (it used to change
  // on each sync), which is what kept retriggering the status indicator.
  const syncEnabled = syncConfig !== null;

  // Cloud sync: fire once shortly after mount, whenever connectivity returns,
  // and when the tab becomes visible again.
  useEffect(() => {
    if (!syncEnabled) return;
    const timer = window.setTimeout(() => {
      void syncNow();
    }, 1500);
    const onOnline = () => void syncNow();
    // Only on becoming visible — firing on hide as well doubled every switch.
    const onVisibility = () => {
      if (!document.hidden) void syncNow();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncEnabled, syncNow]);

  const editSyncTimerRef = useRef<number | null>(null);
  const lastScheduledSyncFpRef = useRef<string>('');

  // Push local edits to the cloud shortly after actual content changes (ignoring viewport pan/zoom).
  useEffect(() => {
    if (!syncEnabled) return;
    const fp = dataFingerprint();
    const hasDeletions = getPendingDeletions().length > 0;
    if (fp === lastSyncFingerprintRef.current && !hasDeletions) {
      return;
    }
    if (fp === lastScheduledSyncFpRef.current && editSyncTimerRef.current !== null && !hasDeletions) {
      return;
    }
    lastScheduledSyncFpRef.current = fp;
    if (editSyncTimerRef.current !== null) {
      window.clearTimeout(editSyncTimerRef.current);
    }
    editSyncTimerRef.current = window.setTimeout(() => {
      editSyncTimerRef.current = null;
      void syncNow();
    }, EDIT_SYNC_DEBOUNCE_MS);
  }, [boards, templates, syncEnabled, syncNow, dataFingerprint]);

  useEffect(() => {
    return () => {
      if (editSyncTimerRef.current !== null) {
        window.clearTimeout(editSyncTimerRef.current);
        editSyncTimerRef.current = null;
      }
    };
  }, []);

  const activeBoard = boards.find((b) => b.id === activeBoardId && !b.trashed) || null;
  const editingTemplate = templates.find((t) => t.id === editingTemplateId) || null;

  // Every board is a hybrid canvas — no type has to be chosen up front.
  const handleCreateBoard = (title: string, folder?: string) => {
    const newBoard = createBlankBoard(title, 'hybrid');
    if (folder?.trim()) {
      newBoard.folder = folder.trim();
    }
    setBoards((prev) => [newBoard, ...prev]);
    setActiveBoardId(newBoard.id);
  };

  const handleMoveBoardToFolder = (boardId: string, folder?: string) => {
    const nextFolder = folder?.trim() || undefined;
    setBoards((prev) =>
      prev.map((b) =>
        b.id === boardId ? { ...b, folder: nextFolder, updatedAt: Date.now() } : b
      )
    );
  };

  const handleRenameFolder = (oldPath: string, newName: string) => {
    const trimmed = newName.trim().replace(/\//g, '-');
    if (!trimmed) return;
    const parts = oldPath.split('/');
    parts[parts.length - 1] = trimmed;
    const newPath = parts.join('/');
    if (newPath === oldPath) return;
    const now = Date.now();
    setBoards((prev) =>
      prev.map((b) => {
        if (b.folder === oldPath) {
          return { ...b, folder: newPath, updatedAt: now };
        }
        if (b.folder?.startsWith(`${oldPath}/`)) {
          return {
            ...b,
            folder: `${newPath}${b.folder.slice(oldPath.length)}`,
            updatedAt: now,
          };
        }
        return b;
      })
    );
  };

  const handleDeleteFolder = (folderPath: string) => {
    const now = Date.now();
    const lastSlash = folderPath.lastIndexOf('/');
    const parentPath = lastSlash > 0 ? folderPath.slice(0, lastSlash) : undefined;
    setBoards((prev) =>
      prev.map((b) => {
        if (b.folder === folderPath || b.folder?.startsWith(`${folderPath}/`)) {
          return { ...b, folder: parentPath, updatedAt: now };
        }
        return b;
      })
    );
  };

  const handleMoveFolder = (oldPath: string, targetParentPath?: string) => {
    if (
      targetParentPath === oldPath ||
      (targetParentPath && targetParentPath.startsWith(`${oldPath}/`))
    ) {
      return;
    }
    const leaf = oldPath.split('/').pop() || oldPath;
    const newPath = targetParentPath ? `${targetParentPath}/${leaf}` : leaf;
    if (newPath === oldPath) return;
    const now = Date.now();
    setBoards((prev) =>
      prev.map((b) => {
        if (b.folder === oldPath) return { ...b, folder: newPath, updatedAt: now };
        if (b.folder?.startsWith(`${oldPath}/`)) {
          return {
            ...b,
            folder: `${newPath}${b.folder.slice(oldPath.length)}`,
            updatedAt: now,
          };
        }
        return b;
      })
    );
  };

  const handleUpdateBoard = useCallback((updated: Board) => {
    setBoards((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  }, []);

  const handleToggleStar = (boardId: string) => {
    setBoards((prev) =>
      prev.map((b) =>
        // updatedAt must advance: it is the sync merge key, so without it a
        // star toggle on one device would never replicate to the others.
        b.id === boardId ? { ...b, starred: !b.starred, updatedAt: Date.now() } : b
      )
    );
  };

  const handleRenameBoard = (boardId: string, newTitle: string) => {
    setBoards((prev) =>
      prev.map((b) =>
        b.id === boardId ? { ...b, title: newTitle, updatedAt: Date.now() } : b
      )
    );
  };

  const handleDuplicateBoard = (boardId: string) => {
    const src = boards.find((b) => b.id === boardId);
    if (!src) return;
    const now = Date.now();
    const copy: Board = {
      ...JSON.parse(JSON.stringify(src)),
      id: generateId('board'),
      title: `${src.title} (副本)`,
      starred: false,
      trashed: false,
      createdAt: now,
      updatedAt: now,
    };
    setBoards((prev) => [copy, ...prev]);
    notify(`已创建「${copy.title}」`, 'success');
  };

  const handleTrashBoard = (boardId: string) => {
    setBoards((prev) =>
      prev.map((b) =>
        // Trashing is a sync-relevant change: bump updatedAt or the trash
        // state never reaches other devices.
        b.id === boardId ? { ...b, trashed: true, updatedAt: Date.now() } : b
      )
    );
    if (activeBoardId === boardId) setActiveBoardId(null);
    notify('已移至回收站', 'info');
  };

  const handleRestoreBoard = (boardId: string) => {
    setBoards((prev) =>
      prev.map((b) =>
        b.id === boardId ? { ...b, trashed: false, updatedAt: Date.now() } : b
      )
    );
    notify('画板已恢复', 'success');
  };

  const handleDeleteForever = (boardId: string) => {
    // Record a local tombstone so other devices learn about the deletion.
    if (syncConfigRef.current) recordDeletion('board', boardId);
    setBoards((prev) => prev.filter((b) => b.id !== boardId));
    notify('画板已永久删除', 'info');
  };

  const handleEmptyTrash = () => {
    if (syncConfigRef.current) {
      for (const b of boards) {
        if (b.trashed) recordDeletion('board', b.id);
      }
    }
    setBoards((prev) => prev.filter((b) => !b.trashed));
    notify('已清空回收站', 'info');
  };

  const handleImportData = (
    importedBoards: Board[],
    importedTemplates?: BoardTemplate[],
    skipped = 0
  ) => {
    if (importedBoards.length > 0) {
      setBoards((prev) => {
        const existingIds = new Set(prev.map((b) => b.id));
        const normalized = importedBoards.map((b) => {
          let id = b.id;
          while (existingIds.has(id)) id = generateId('board');
          existingIds.add(id);
          return id === b.id ? b : { ...b, id };
        });
        return [...normalized, ...prev];
      });
    }
    if (importedTemplates && importedTemplates.length > 0) {
      setTemplates((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const normalized = importedTemplates.map((t) => {
          let id = t.id;
          while (existingIds.has(id)) id = generateId('tpl');
          existingIds.add(id);
          return id === t.id ? t : { ...t, id };
        });
        return [...normalized, ...prev];
      });
    }
    notify(
      `成功导入 ${importedBoards.length} 个画板${
        importedTemplates?.length ? `、${importedTemplates.length} 个模板` : ''
      }${skipped > 0 ? `，已跳过 ${skipped} 条不合法数据` : ''}`,
      skipped > 0 ? 'warning' : 'success'
    );
  };

  const handleCreateFromTemplate = (templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    const newBoard = createBoardFromTemplate(tpl);
    setBoards((prev) => [newBoard, ...prev]);
    setActiveBoardId(newBoard.id);
  };

  const handleCreateTemplate = (title: string, description: string) => {
    const newTpl = createBlankTemplate(title, description);
    setTemplates((prev) => [newTpl, ...prev]);
    setEditingTemplateId(newTpl.id);
  };

  const handleDeleteTemplate = (templateId: string) => {
    if (syncConfigRef.current) recordDeletion('template', templateId);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
    if (editingTemplateId === templateId) setEditingTemplateId(null);
    notify('模板已删除', 'info');
  };

  const handleSaveAsTemplate = (boardId: string) => {
    const src = boards.find((b) => b.id === boardId);
    if (!src) return;
    const now = Date.now();
    const tpl: BoardTemplate = {
      id: generateId('tpl'),
      title: `${src.title} 模板`,
      description: src.description || `由「${src.title}」保存的自定义模板`,
      accent: 'from-violet-500 to-indigo-500',
      createdAt: now,
      updatedAt: now,
      viewport: { ...src.viewport },
      items: JSON.parse(JSON.stringify(src.items)),
      connectors: JSON.parse(JSON.stringify(src.connectors)),
    };
    setTemplates((prev) => [tpl, ...prev]);
    notify(`已存为模板「${tpl.title}」`, 'success');
  };

  const toastEl = toast && (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[100] pointer-events-none">
      <div
        className={`px-4 py-2.5 rounded-xl shadow-lg text-xs font-medium flex items-center gap-2 border backdrop-blur-md ${
          toast.type === 'warning'
            ? 'bg-amber-950/90 text-amber-100 border-amber-500/40'
            : toast.type === 'error'
            ? 'bg-rose-950/90 text-rose-100 border-rose-500/40'
            : toast.type === 'success'
            ? 'bg-emerald-950/90 text-emerald-100 border-emerald-500/40'
            : 'bg-slate-900/90 text-white border-white/10'
        }`}
      >
        <span>{toast.message}</span>
      </div>
    </div>
  );

  const storageErrorEl = storageError && (
    <div
      role="alert"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[110] max-w-[min(92vw,760px)]"
    >
      <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-rose-950/95 text-rose-100 border border-rose-500/50 shadow-lg text-xs font-medium backdrop-blur-md">
        <span>{storageError}</span>
        <button
          onClick={() => setStorageError(null)}
          className="shrink-0 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
        >
          知道了
        </button>
      </div>
    </div>
  );

  const overlays = (
    <>
      {storageErrorEl}
      {toastEl}
    </>
  );

  if (editingTemplate) {
    const templateAsBoard: Board = {
      id: editingTemplate.id,
      title: editingTemplate.title,
      description: editingTemplate.description,
      starred: false,
      category: 'hybrid',
      createdAt: editingTemplate.createdAt,
      updatedAt: editingTemplate.updatedAt,
      viewport: editingTemplate.viewport,
      items: editingTemplate.items,
      connectors: editingTemplate.connectors,
    };

    return (
      <>
        <BoardEditor
          key={editingTemplate.id}
          board={templateAsBoard}
          isTemplateMode
          onUpdateBoard={(updated) => {
            setTemplates((prev) =>
              prev.map((t) =>
                t.id === editingTemplate.id
                  ? {
                      ...t,
                      title: updated.title,
                      updatedAt: Date.now(),
                      viewport: updated.viewport,
                      items: updated.items,
                      connectors: updated.connectors,
                    }
                  : t
              )
            );
          }}
          onBack={() => setEditingTemplateId(null)}
          onNotify={notify}
          themeMode={themeMode}
          onThemeModeChange={handleThemeModeChange}
        />
        {overlays}
      </>
    );
  }

  if (shareId) {
    if (sharedLoading) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[#F7F8FB] dark:bg-black text-slate-600 dark:text-neutral-300 text-sm">
          正在加载分享的画板...
        </div>
      );
    }
    if (sharedError || !sharedBoard) {
      return (
        <div className="h-screen w-screen flex flex-col items-center justify-center gap-4 bg-[#F7F8FB] dark:bg-black text-slate-700 dark:text-neutral-200 p-6">
          <div className="text-base font-semibold">
            {sharedError || '分享链接不存在或已失效'}
          </div>
          <button
            onClick={clearShareRoute}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium cursor-pointer"
          >
            返回我的画板
          </button>
        </div>
      );
    }
    return (
      <>
        <BoardEditor
          key={`share-${shareId}`}
          board={sharedBoard}
          readOnly
          onSaveSharedCopy={() => {
            const now = Date.now();
            const copy: Board = {
              ...sharedBoard,
              id: generateId('board'),
              title: `${sharedBoard.title || '分享的画板'} (副本)`,
              starred: false,
              trashed: false,
              folder: undefined,
              createdAt: now,
              updatedAt: now,
            };
            setBoards((prev) => [copy, ...prev]);
            clearShareRoute();
            setActiveBoardId(copy.id);
            notify('已保存到我的画板', 'success');
          }}
          onUpdateBoard={() => {}}
          onBack={clearShareRoute}
          onNotify={notify}
          themeMode={themeMode}
          onThemeModeChange={handleThemeModeChange}
        />
        {overlays}
      </>
    );
  }

  if (activeBoard) {
    return (
      <>
        <BoardEditor
          key={activeBoard.id}
          board={activeBoard}
          onUpdateBoard={handleUpdateBoard}
          onBack={() => setActiveBoardId(null)}
          onNotify={notify}
          themeMode={themeMode}
          onThemeModeChange={handleThemeModeChange}
        />
        {overlays}
      </>
    );
  }

  return (
    <>
      <Dashboard
        boards={boards}
        templates={templates}
        onOpenBoard={setActiveBoardId}
        onCreateBoard={handleCreateBoard}
        onMoveBoardToFolder={handleMoveBoardToFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        onMoveFolder={handleMoveFolder}
        onToggleStar={handleToggleStar}
        onRenameBoard={handleRenameBoard}
        onDuplicateBoard={handleDuplicateBoard}
        onTrashBoard={handleTrashBoard}
        onRestoreBoard={handleRestoreBoard}
        onDeleteForever={handleDeleteForever}
        onEmptyTrash={handleEmptyTrash}
        onImportData={handleImportData}
        onCreateFromTemplate={handleCreateFromTemplate}
        onCreateTemplate={handleCreateTemplate}
        onEditTemplate={setEditingTemplateId}
        onDeleteTemplate={handleDeleteTemplate}
        onSaveAsTemplate={handleSaveAsTemplate}
        onNotify={notify}
        themeMode={themeMode}
        onThemeModeChange={handleThemeModeChange}
        sync={{
          config: syncConfig,
          status: syncStatus,
          onLogin: handleLoginSync,
          onDisable: handleDisableSync,
          onSyncNow: () => void syncNow(true),
          versions,
          onRestoreVersion: handleRestoreVersion,
          onDeleteVersion: handleDeleteVersion,
          onClearVersions: handleClearVersions,
        }}
      />
      {overlays}
    </>
  );
}

export default App;
