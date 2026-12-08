import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  LogIn,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { SyncConfig, SyncStatus } from '../utils/sync';
import { formatSyncRelative, formatSyncTime } from '../utils/sync';
import type { VersionEntry, VersionReason } from '../utils/versionHistory';

interface SyncPanelProps {
  config: SyncConfig | null;
  status: SyncStatus;
  onLogin: (password: string) => Promise<boolean>;
  onDisable: () => void;
  onSyncNow: () => void;
  versions?: VersionEntry[];
  onRestoreVersion?: (key: string) => void;
  onDeleteVersion?: (key: string) => void;
  onClearVersions?: () => void;
}

const REASON_LABEL: Record<VersionReason, string> = {
  'server-overwritten': '云端版本被本地覆盖',
  'local-overwritten': '本地版本被云端覆盖',
  'push-replaced': '覆盖了云端旧版本',
};

// No pulsing dots: fast sync cycles are hidden entirely (see App.syncNow),
// so any animation here is reserved for genuinely visible states.
const STATUS_META: Record<SyncStatus['state'], { label: string; dot: string; pill: string }> = {
  idle: { label: '待同步', dot: 'bg-slate-300', pill: 'bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400' },
  syncing: { label: '同步中', dot: 'bg-amber-400', pill: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700' },
  synced: { label: '已同步', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700' },
  error: { label: '同步出错', dot: 'bg-rose-500', pill: 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' },
  offline: { label: '离线', dot: 'bg-slate-400', pill: 'bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400' },
};

export const SyncPanel: React.FC<SyncPanelProps> = ({
  config,
  status,
  onLogin,
  onDisable,
  onSyncNow,
  versions = [],
  onRestoreVersion,
  onDeleteVersion,
  onClearVersions,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const statusMeta = STATUS_META[status.state] ?? STATUS_META.idle;
  const isSyncing = status.state === 'syncing';
  const trimmed = password.trim();
  const canSubmit = trimmed.length >= 4 && !submitting;

  if (!config) {
    const submit = async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (trimmed.length < 4 || submitting) return;
      setSubmitting(true);
      const ok = await onLogin(trimmed);
      setSubmitting(false);
      if (ok) {
        setPassword('');
        setShowPassword(false);
        setExpanded(false);
      }
    };

    // App writes a login failure into status.message; it stays visible while
    // the user edits the password (typing only changes local state).
    const errorText = status.state === 'error' && status.message ? status.message : '';

    return (
      <div className="rounded-2xl border border-amber-100/80 dark:border-white/10 bg-gradient-to-b from-amber-50/70 via-rose-50/40 to-white dark:from-neutral-800/80 dark:via-neutral-800/60 dark:to-neutral-900/70 p-3.5 space-y-3 shadow-sm">
        {/* Brand header */}
        <div className="flex items-center gap-2.5">
          <span className="wb-brand-gradient w-9 h-9 rounded-xl text-white flex items-center justify-center shadow-md shadow-rose-200/50 shrink-0">
            <Cloud className="w-[18px] h-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-slate-800 dark:text-neutral-100 leading-tight">开启云同步</div>
            <div className="text-[11px] text-slate-500 dark:text-neutral-400 leading-tight mt-0.5">多设备自动保持一致</div>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-neutral-400">
          输入同步口令登录，使用同一口令的设备将共享同一份画板与模板。
        </p>

        <form onSubmit={submit} className="space-y-2">
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              autoFocus
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入同步口令"
              autoComplete="current-password"
              disabled={submitting}
              className="w-full pl-8 pr-9 py-2 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-800 dark:text-neutral-100 focus:border-rose-300 focus:ring-2 focus:ring-rose-100 focus:outline-none text-xs placeholder:text-slate-400 dark:placeholder:text-neutral-500 disabled:bg-slate-50 dark:disabled:bg-neutral-800 transition"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              title={showPassword ? '隐藏口令' : '显示口令'}
              aria-label={showPassword ? '隐藏口令' : '显示口令'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 dark:text-neutral-500 hover:text-slate-600 dark:hover:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {trimmed.length > 0 && trimmed.length < 4 && (
            <p className="flex items-center gap-1 text-[10px] text-amber-600">
              <AlertCircle className="w-3 h-3 shrink-0" />
              口令至少需要 4 位
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="wb-brand-gradient-strong w-full py-2 rounded-lg text-white text-xs font-medium flex items-center justify-center gap-1.5 shadow-sm shadow-rose-200/60 hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                正在登录并对齐数据…
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5" />
                登录并开启同步
              </>
            )}
          </button>
        </form>

        {errorText && (
          <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-100 dark:border-rose-900/50 px-2.5 py-2 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" />
            <span className="break-all">{errorText}</span>
          </div>
        )}

        <p className="text-[10px] text-slate-400 dark:text-neutral-500 flex items-center gap-1">
          <ShieldCheck className="w-3 h-3 shrink-0" />
          口令仅保存在本地，用于自动重新登录
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-2.5 space-y-2.5 shadow-sm">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-neutral-100">
          <span className="wb-brand-gradient w-6 h-6 rounded-lg text-white flex items-center justify-center shadow-sm shrink-0">
            <Cloud className="w-3.5 h-3.5" />
          </span>
          云同步
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${statusMeta.pill}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
            {statusMeta.label}
          </span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
          )}
        </span>
      </button>

      {expanded && (
        <>

      {(status.state === 'error' || status.state === 'offline') && status.message && (
        <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-100 dark:border-rose-900/50 px-2.5 py-2 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" />
          <span className="break-all">{status.message}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-slate-400 dark:text-neutral-500" title={status.lastSyncAt ? formatSyncTime(status.lastSyncAt) : undefined}>
          上次同步：{formatSyncRelative(status.lastSyncAt)}
        </p>
        {status.state === 'error' ? (
          <span className="flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-3 h-3 shrink-0" />
            同步异常
          </span>
        ) : status.state === 'offline' ? (
          <span className="flex items-center gap-1 text-[10px] text-slate-400 dark:text-neutral-500">
            <CloudOff className="w-3 h-3 shrink-0" />
            离线中
          </span>
        ) : (
          <span className="flex items-center gap-1 text-[10px] text-emerald-600">
            <Check className="w-3 h-3 shrink-0" />
            已登录
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirmDisable(false);
            onSyncNow();
          }}
          disabled={isSyncing}
          className="wb-brand-gradient-strong py-1.5 rounded-lg text-white text-xs font-medium flex items-center justify-center gap-1.5 shadow-sm shadow-rose-200/50 hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:brightness-100"
        >
          {isSyncing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {isSyncing ? '同步中' : '立即同步'}
        </button>
        {confirmDisable ? (
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                setConfirmDisable(false);
                onDisable();
              }}
              className="flex-1 py-1.5 rounded-lg bg-rose-500 text-white text-[11px] font-medium hover:bg-rose-600 transition cursor-pointer"
            >
              确认退出
            </button>
            <button
              type="button"
              onClick={() => setConfirmDisable(false)}
              className="flex-1 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-300 text-[11px] font-medium transition cursor-pointer"
            >
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDisable(true)}
            title="退出云同步（本地与云端数据均保留）"
            className="py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-300 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <CloudOff className="w-3.5 h-3.5" />
            退出
          </button>
        )}
      </div>

      {/* Sync never forks a board any more; a losing version lands here
          instead, where it is one click away from being restored. */}
      {versions.length > 0 && (
        <div className="pt-1.5 border-t border-slate-100 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setShowVersions((v) => !v)}
            className="w-full flex items-center justify-between gap-2 py-1 text-[11px] text-slate-500 dark:text-neutral-400 hover:text-slate-700 dark:text-neutral-200 cursor-pointer"
          >
            <span className="flex items-center gap-1">
              <History className="w-3 h-3" />
              同步记录（{versions.length}）
            </span>
            {showVersions ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>

          {showVersions && (
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
              {versions.map((entry) => (
                <div
                  key={entry.key}
                  className="rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50/70 p-1.5"
                >
                  <div
                    className="text-[11px] font-medium text-slate-700 dark:text-neutral-200 truncate"
                    title={entry.title}
                  >
                    {entry.title || '未命名'}
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-neutral-500 mt-0.5">
                    {formatSyncTime(entry.updatedAt)} · {REASON_LABEL[entry.reason]}
                  </div>
                  <div className="flex items-center gap-1 mt-1">
                    <button
                      type="button"
                      disabled={!entry.data}
                      onClick={() => onRestoreVersion?.(entry.key)}
                      title={entry.data ? '恢复到这一版' : '该版本内容过大，仅保留记录'}
                      className="flex-1 py-1 rounded-md bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 text-[10px] text-slate-600 dark:text-neutral-300 hover:bg-rose-50 dark:bg-rose-950/40 hover:border-rose-200 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      恢复
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteVersion?.(entry.key)}
                      title="删除这条记录"
                      className="p-1 rounded-md text-slate-400 dark:text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={onClearVersions}
                className="w-full py-1 text-[10px] text-slate-400 dark:text-neutral-500 hover:text-rose-600 cursor-pointer"
              >
                清空全部记录
              </button>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};
