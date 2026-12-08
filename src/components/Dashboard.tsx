import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Star,
  LayoutGrid,
  List,
  Trash2,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderInput,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Copy,
  RotateCcw,
  MoreHorizontal,
  Upload,
  Download,
  Pencil,
  Check,
  X,
  Menu,
  AlertTriangle,
  LayoutTemplate,
} from 'lucide-react';
import type { Board, BoardTemplate } from '../types/board';
import { formatRelativeTime } from '../utils/media';
import { getStorageUsageBytes } from '../utils/storage';
import { parseImportPayload } from '../utils/boardSchema';
import type { SyncConfig, SyncStatus } from '../utils/sync';
import type { VersionEntry } from '../utils/versionHistory';
import { BoardThumbnail } from './BoardThumbnail';
import { BrandLogo } from './BrandLogo';
import { SyncPanel } from './SyncPanel';
import { ThemeToggle } from './ThemeToggle';
import type { ThemeMode } from '../utils/themeMode';

interface DashboardProps {
  boards: Board[];
  templates: BoardTemplate[];
  onOpenBoard: (boardId: string) => void;
  onCreateBoard: (title: string, folder?: string) => void;
  onMoveBoardToFolder: (boardId: string, folder?: string) => void;
  onRenameFolder: (oldName: string, newName: string) => void;
  onDeleteFolder: (folderName: string) => void;
  onMoveFolder: (oldPath: string, targetParentPath?: string) => void;
  onToggleStar: (boardId: string) => void;
  onRenameBoard: (boardId: string, newTitle: string) => void;
  onDuplicateBoard: (boardId: string) => void;
  onTrashBoard: (boardId: string) => void;
  onRestoreBoard: (boardId: string) => void;
  onDeleteForever: (boardId: string) => void;
  onEmptyTrash: () => void;
  onImportData: (boards: Board[], templates?: BoardTemplate[], skipped?: number) => void;
  onCreateFromTemplate: (templateId: string) => void;
  onCreateTemplate: (title: string, description: string) => void;
  onEditTemplate: (templateId: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  onSaveAsTemplate: (boardId: string) => void;
  onNotify?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  sync?: {
    config: SyncConfig | null;
    status: SyncStatus;
    onLogin: (password: string) => Promise<boolean>;
    onDisable: () => void;
    onSyncNow: () => void;
    versions: VersionEntry[];
    onRestoreVersion: (key: string) => void;
    onDeleteVersion: (key: string) => void;
    onClearVersions: () => void;
  };
}

type NavTab = 'all' | 'starred' | 'templates' | 'trash';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const FOLDERS_STORAGE_KEY = 'wboard_folders_v1';

function loadStoredFolders(): string[] {
  try {
    const raw = localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export const Dashboard: React.FC<DashboardProps> = ({
  boards,
  templates,
  onOpenBoard,
  onCreateBoard,
  onMoveBoardToFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveFolder,
  onToggleStar,
  onRenameBoard,
  onDuplicateBoard,
  onTrashBoard,
  onRestoreBoard,
  onDeleteForever,
  onEmptyTrash,
  onImportData,
  onCreateFromTemplate,
  onCreateTemplate,
  onEditTemplate,
  onDeleteTemplate,
  onSaveAsTemplate,
  onNotify,
  themeMode,
  onThemeModeChange,
  sync,
}) => {
  const [activeTab, setActiveTab] = useState<NavTab>('all');
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [customFolders, setCustomFolders] = useState<string[]>(() => loadStoredFolders());
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderMoveBoardId, setNewFolderMoveBoardId] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renamingCardFolder, setRenamingCardFolder] = useState<string | null>(null);
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [folderMenuOpen, setFolderMenuOpen] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [moveSubmenuBoardId, setMoveSubmenuBoardId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarFolderMenu, setSidebarFolderMenu] = useState<string | null>(null);
  const drawerTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBoardFolder, setNewBoardFolder] = useState<string>('');
  const [showNewTemplateModal, setShowNewTemplateModal] = useState(false);
  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplDesc, setNewTplDesc] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'single'; board: Board }
    | { kind: 'emptyTrash'; count: number }
    | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeBoards = useMemo(() => boards.filter((b) => !b.trashed), [boards]);
  const trashedBoards = useMemo(() => boards.filter((b) => b.trashed), [boards]);
  const starredBoards = useMemo(
    () => activeBoards.filter((b) => b.starred),
    [activeBoards]
  );

  const allFolders = useMemo(() => {
    const set = new Set<string>();
    const addWithAncestors = (raw: string) => {
      const parts = raw
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean);
      for (let i = 1; i <= parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/'));
      }
    };
    for (const f of customFolders) addWithAncestors(f);
    for (const b of activeBoards) {
      if (b.folder?.trim()) addWithAncestors(b.folder);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [customFolders, activeBoards]);

  const directChildFolders = (parentPath: string | null) =>
    allFolders.filter((f) => {
      const idx = f.lastIndexOf('/');
      const p = idx > 0 ? f.slice(0, idx) : null;
      return p === parentPath;
    });

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of allFolders) {
      let c = 0;
      for (const b of activeBoards) {
        if (b.folder === f || b.folder?.startsWith(`${f}/`)) c += 1;
      }
      counts.set(f, c);
    }
    return counts;
  }, [allFolders, activeBoards]);

  const toggleExpandFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const persistFolders = (next: string[]) => {
    setCustomFolders(next);
    try {
      localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const openNewFolderModal = (parent: string | null = activeFolder, moveBoardId: string | null = null) => {
    setNewFolderParent(parent);
    setNewFolderMoveBoardId(moveBoardId);
    setNewFolderName('');
    setShowNewFolderModal(true);
  };

  const openNewBoardModal = () => {
    setNewTitle('');
    setNewBoardFolder(activeFolder || '');
    setShowNewModal(true);
  };

  const handleCreateFolder = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newFolderName.trim().replace(/\//g, '-');
    if (!trimmed) {
      setShowNewFolderModal(false);
      setNewFolderParent(null);
      setNewFolderMoveBoardId(null);
      return;
    }
    const targetPath = newFolderParent ? `${newFolderParent}/${trimmed}` : trimmed;
    if (!allFolders.includes(targetPath)) {
      persistFolders([...customFolders, targetPath]);
    }
    if (newFolderParent) {
      setExpandedFolders((prev) => new Set(prev).add(newFolderParent));
    }
    if (newFolderMoveBoardId) {
      onMoveBoardToFolder(newFolderMoveBoardId, targetPath);
      onNotify?.(`已创建「${trimmed}」并移入画板`, 'success');
    } else {
      setActiveTab('all');
      setActiveFolder(targetPath);
      onNotify?.(`已创建文件夹「${trimmed}」`, 'success');
    }
    setNewFolderName('');
    setShowNewFolderModal(false);
    setNewFolderParent(null);
    setNewFolderMoveBoardId(null);
  };

  const handleCommitRenameFolder = (oldPath: string) => {
    const trimmed = renameFolderValue.trim().replace(/\//g, '-');
    setRenamingFolder(null);
    setRenamingCardFolder(null);
    if (!trimmed) return;
    const parts = oldPath.split('/');
    parts[parts.length - 1] = trimmed;
    const newPath = parts.join('/');
    if (newPath === oldPath) return;

    const updatedCustom = customFolders.map((f) => {
      if (f === oldPath) return newPath;
      if (f.startsWith(`${oldPath}/`)) return `${newPath}${f.slice(oldPath.length)}`;
      return f;
    });
    persistFolders(Array.from(new Set(updatedCustom)));
    onRenameFolder(oldPath, trimmed);
    if (activeFolder === oldPath) setActiveFolder(newPath);
    else if (activeFolder?.startsWith(`${oldPath}/`)) {
      setActiveFolder(`${newPath}${activeFolder.slice(oldPath.length)}`);
    }
    onNotify?.(`文件夹已重命名为「${trimmed}」`, 'success');
  };

  const handleRemoveFolder = (folderPath: string) => {
    const lastSlash = folderPath.lastIndexOf('/');
    const parentPath = lastSlash > 0 ? folderPath.slice(0, lastSlash) : null;
    persistFolders(
      customFolders.filter((f) => f !== folderPath && !f.startsWith(`${folderPath}/`))
    );
    onDeleteFolder(folderPath);
    if (activeFolder === folderPath || activeFolder?.startsWith(`${folderPath}/`)) {
      setActiveFolder(parentPath);
    }
    onNotify?.(
      `已删除文件夹「${folderPath.split('/').pop()}」（画板已保留并移至上一级）`,
      'info'
    );
  };

  const handleDropBoardToFolder = (e: React.DragEvent, targetFolder?: string) => {
    e.preventDefault();
    setDragOverFolder(null);
    const draggedFolder = e.dataTransfer.getData('text/wboard-folder');
    if (draggedFolder) {
      if (
        targetFolder === draggedFolder ||
        (targetFolder && targetFolder.startsWith(`${draggedFolder}/`))
      ) {
        return;
      }
      const leaf = draggedFolder.split('/').pop() || draggedFolder;
      const nextPath = targetFolder ? `${targetFolder}/${leaf}` : leaf;
      if (nextPath === draggedFolder) return;
      const updatedCustom = customFolders.map((f) => {
        if (f === draggedFolder) return nextPath;
        if (f.startsWith(`${draggedFolder}/`)) return `${nextPath}${f.slice(draggedFolder.length)}`;
        return f;
      });
      persistFolders(Array.from(new Set(updatedCustom)));
      onMoveFolder(draggedFolder, targetFolder);
      if (activeFolder === draggedFolder) setActiveFolder(nextPath);
      onNotify?.(
        targetFolder ? `已将文件夹移入「${targetFolder.split('/').pop()}」` : '已将文件夹移至根目录',
        'success'
      );
      return;
    }
    const boardId = e.dataTransfer.getData('text/wboard-id');
    if (!boardId) return;
    onMoveBoardToFolder(boardId, targetFolder);
    onNotify?.(
      targetFolder ? `已移入文件夹「${targetFolder.split('/').pop()}」` : '已移回全部画板根目录',
      'success'
    );
  };
  const storageSizeText = useMemo(
    () => formatBytes(getStorageUsageBytes()),
    // Re-evaluate when boards or templates change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boards, templates]
  );

  const filteredBoards = useMemo(() => {
    const hasSearch = searchQuery.trim().length > 0;
    let list =
      activeTab === 'trash'
        ? trashedBoards
        : activeTab === 'starred'
        ? starredBoards
        : hasSearch
        ? activeBoards
        : activeFolder
        ? activeBoards.filter((b) => b.folder === activeFolder)
        : activeBoards.filter((b) => !b.folder);

    if (hasSearch) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          (b.description && b.description.toLowerCase().includes(q)) ||
          (b.folder && b.folder.toLowerCase().includes(q))
      );
    }

    return [...list].sort((a, b) => {
      const starDiff = Number(Boolean(b.starred)) - Number(Boolean(a.starred));
      if (starDiff !== 0) return starDiff;
      return b.updatedAt - a.updatedAt;
    });
  }, [activeTab, activeFolder, activeBoards, starredBoards, trashedBoards, searchQuery]);

  const currentSubfolders = useMemo(
    () => (activeTab === 'all' && !searchQuery.trim() ? directChildFolders(activeFolder) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab, activeFolder, searchQuery, allFolders]
  );

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateBoard(newTitle.trim() || '未命名画板', newBoardFolder || undefined);
    setNewTitle('');
    setShowNewModal(false);
  };

  const handleExportAllBackup = () => {
    const payload = {
      app: 'WBoard',
      version: 1,
      exportedAt: Date.now(),
      boards,
      templates,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wboard-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    try {
      a.click();
    } finally {
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    onNotify?.(`已备份导出 ${boards.length} 个画板与 ${templates.length} 个模板`, 'success');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = parseImportPayload(String(reader.result ?? ''));
      if (result.error) {
        onNotify?.(`导入失败：${result.error}`, 'error');
        return;
      }
      if (result.boards.length === 0 && result.templates.length === 0) {
        onNotify?.('未识别到有效的 WBoard 数据', 'warning');
        return;
      }
      const skipped = result.skippedBoards + result.skippedTemplates;
      onImportData(result.boards, result.templates, skipped);
    };
    reader.onerror = () => onNotify?.('读取文件失败，请重试或另选一个文件', 'error');
    reader.onabort = () => onNotify?.('文件读取已取消', 'warning');
    reader.readAsText(file);
    e.target.value = '';
  };

  const startRename = (board: Board) => {
    setRenamingId(board.id);
    setRenameValue(board.title);
    setMenuOpenId(null);
  };

  const commitRename = (boardId: string) => {
    if (renameValue.trim()) {
      onRenameBoard(boardId, renameValue.trim());
    }
    setRenamingId(null);
  };

  const sidebarContent = (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto pb-3">
        <div className="relative h-16 px-4 lg:px-5 flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 overflow-hidden shrink-0">
          <div className="absolute -left-6 -top-10 w-28 h-24 wb-brand-gradient opacity-[0.12] blur-2xl rounded-full pointer-events-none" />
          <div className="relative flex items-center gap-3">
            <BrandLogo size={34} />
            <div>
              <div className="font-bold text-slate-900 dark:text-neutral-50 text-base leading-tight tracking-tight">
                W<span className="wb-brand-text">Board</span>
              </div>
              <div className="text-[11px] text-slate-400 dark:text-neutral-500">思维导图 & 自由白板</div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="关闭侧边栏"
            className="lg:hidden w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 dark:text-neutral-500 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4">
          <button
            onClick={() => {
              openNewBoardModal();
              setSidebarOpen(false);
            }}
            className="wb-brand-gradient-strong w-full py-2.5 px-4 rounded-xl text-white font-medium text-sm flex items-center justify-center gap-2 shadow-lg shadow-rose-200/50 dark:shadow-none hover:brightness-110 active:scale-[0.99] transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新建画板
          </button>
        </div>

        <nav className="px-3 space-y-1">
          <button
            onClick={() => {
              setActiveTab('all');
              setActiveFolder(null);
              setSidebarOpen(false);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverFolder('__root__');
            }}
            onDragLeave={() => setDragOverFolder(null)}
            onDrop={(e) => handleDropBoardToFolder(e, undefined)}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'all' && activeFolder === null
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100/80 dark:hover:bg-neutral-800/80'
            } ${dragOverFolder === '__root__' ? 'ring-2 ring-rose-400' : ''}`}
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen className="w-4 h-4" />
              全部画板
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400">
              {activeBoards.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab('starred');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'starred'
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100/80 dark:bg-neutral-800/80'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Star className="w-4 h-4" />
              已加星标
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400">
              {starredBoards.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab('templates');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'templates'
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100/80 dark:bg-neutral-800/80'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4" />
              模板中心
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400">
              {templates.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab('trash');
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'trash'
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700'
                : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100/80 dark:bg-neutral-800/80'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Trash2 className="w-4 h-4" />
              回收站
            </span>
            {trashedBoards.length > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-600">
                {trashedBoards.length}
              </span>
            )}
          </button>
        </nav>

        {/* Folders Section */}
        <div className="mt-5 px-3">
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
              文件夹
            </span>
            <button
              onClick={() => openNewFolderModal(null)}
              title="新建文件夹"
              className="w-8 h-8 lg:w-6 lg:h-6 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer"
            >
              <FolderPlus className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
            </button>
          </div>

          <div className="space-y-0.5 lg:max-h-64 lg:overflow-y-auto">
            {(() => {
              const renderTree = (parentPath: string | null, depth: number): React.ReactNode =>
                directChildFolders(parentPath).map((folder) => {
                  const name = folder.split('/').pop() || folder;
                  const count = folderCounts.get(folder) || 0;
                  const children = directChildFolders(folder);
                  const hasChildren = children.length > 0;
                  const isExpanded = expandedFolders.has(folder);
                  const isSelected = activeTab === 'all' && activeFolder === folder;
                  const isRenamingThis = renamingFolder === folder;

                  return (
                    <React.Fragment key={folder}>
                      {isRenamingThis ? (
                        <div
                          style={{ paddingLeft: `${8 + depth * 14}px` }}
                          className="flex items-center gap-1 pr-1 py-0.5"
                        >
                          <input
                            autoFocus
                            value={renameFolderValue}
                            onChange={(e) => setRenameFolderValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleCommitRenameFolder(folder);
                              if (e.key === 'Escape') setRenamingFolder(null);
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-rose-300 bg-white dark:bg-neutral-900 text-xs focus:outline-none"
                          />
                          <button
                            onClick={() => handleCommitRenameFolder(folder)}
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          style={{ paddingLeft: `${8 + depth * 14}px` }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverFolder(folder);
                          }}
                          onDragLeave={() => setDragOverFolder(null)}
                          onDrop={(e) => handleDropBoardToFolder(e, folder)}
                          onClick={() => {
                            setActiveTab('all');
                            setActiveFolder(folder);
                            if (hasChildren) {
                              setExpandedFolders((prev) => new Set(prev).add(folder));
                            }
                            setSidebarOpen(false);
                          }}
                          className={`group/fld flex items-center justify-between pr-2 py-2 lg:py-1.5 rounded-xl text-[13px] lg:text-xs font-medium transition cursor-pointer ${
                            isSelected
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                              : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100/80 dark:hover:bg-neutral-800/80'
                          } ${dragOverFolder === folder ? 'ring-2 ring-rose-400 bg-rose-50/80 dark:bg-rose-500/20' : ''}`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            {hasChildren ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleExpandFolder(folder);
                                }}
                                className="w-6 h-6 lg:w-4 lg:h-4 flex items-center justify-center rounded hover:bg-black/5 dark:hover:bg-white/10 text-slate-400 cursor-pointer shrink-0"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                                )}
                              </button>
                            ) : (
                              <span className="w-6 lg:w-4 shrink-0" />
                            )}
                            {isSelected || isExpanded ? (
                              <FolderOpen className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0 text-amber-500" />
                            ) : (
                              <Folder className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0 text-amber-500" />
                            )}
                            <span className="truncate">{name}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <div className="hidden lg:group-hover/fld:flex items-center gap-0.5">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openNewFolderModal(folder);
                                }}
                                title="新建子文件夹"
                                className="p-0.5 rounded hover:bg-white dark:hover:bg-neutral-700 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingFolder(folder);
                                  setRenameFolderValue(name);
                                }}
                                title="重命名文件夹"
                                className="p-0.5 rounded hover:bg-white dark:hover:bg-neutral-700 text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveFolder(folder);
                                }}
                                title="删除文件夹（保留画板）"
                                className="p-0.5 rounded hover:bg-white dark:hover:bg-neutral-700 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400 lg:group-hover/fld:hidden">
                              {count}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSidebarFolderMenu((prev) => (prev === folder ? null : folder));
                              }}
                              aria-label="文件夹操作"
                              className="lg:hidden w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                      {sidebarFolderMenu === folder && (
                        <div
                          style={{ paddingLeft: `${16 + depth * 14}px` }}
                          className="lg:hidden flex items-center gap-1.5 py-1 pr-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarFolderMenu(null);
                              openNewFolderModal(folder);
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-neutral-800 text-[11px] font-medium text-slate-600 dark:text-neutral-300 flex items-center justify-center gap-1"
                          >
                            <Plus className="w-3 h-3" />
                            子文件夹
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarFolderMenu(null);
                              setRenamingFolder(folder);
                              setRenameFolderValue(name);
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-neutral-800 text-[11px] font-medium text-slate-600 dark:text-neutral-300 flex items-center justify-center gap-1"
                          >
                            <Pencil className="w-3 h-3" />
                            重命名
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSidebarFolderMenu(null);
                              handleRemoveFolder(folder);
                            }}
                            className="py-1.5 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-[11px] font-medium text-rose-600 dark:text-rose-400 flex items-center justify-center"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {hasChildren && isExpanded && renderTree(folder, depth + 1)}
                    </React.Fragment>
                  );
                });
              return renderTree(null, 0);
            })()}
            {allFolders.length === 0 && (
              <div className="px-3 py-1.5 text-[11px] text-slate-400 dark:text-neutral-500">
                点击右上角 + 新建文件夹
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Backup & Storage */}
      <div className="p-4 border-t border-slate-100 dark:border-neutral-800 space-y-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportJson}
          className="hidden"
        />
        {sync && (
          <SyncPanel
            config={sync.config}
            status={sync.status}
            onLogin={sync.onLogin}
            onDisable={sync.onDisable}
            onSyncNow={sync.onSyncNow}
            versions={sync.versions}
            onRestoreVersion={sync.onRestoreVersion}
            onDeleteVersion={sync.onDeleteVersion}
            onClearVersions={sync.onClearVersions}
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="py-2 px-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            导入
          </button>
          <button
            onClick={handleExportAllBackup}
            className="py-2 px-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            全量备份
          </button>
        </div>
        <div className="text-[11px] text-center text-slate-400 dark:text-neutral-500">
          本地缓存 · 已用 {storageSizeText}
        </div>
      </div>
    </>
  );

  return (
    <div
      className="flex h-screen w-screen bg-[#F7F8FB] dark:bg-black text-slate-800 dark:text-neutral-100 overflow-hidden"
      onClick={() => setMenuOpenId(null)}
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 bg-white/85 dark:bg-[#080808]/95 backdrop-blur-xl border-r border-slate-200/70 dark:border-neutral-800/80 flex-col justify-between shrink-0">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs lg:hidden flex"
          onClick={() => setSidebarOpen(false)}
          onTouchStart={(e) => {
            if (e.touches.length === 1) {
              drawerTouchStartRef.current = {
                x: e.touches[0].clientX,
                y: e.touches[0].clientY,
              };
            }
          }}
          onTouchEnd={(e) => {
            const start = drawerTouchStartRef.current;
            drawerTouchStartRef.current = null;
            if (!start || e.changedTouches.length === 0) return;
            const dx = e.changedTouches[0].clientX - start.x;
            const dy = e.changedTouches[0].clientY - start.y;
            if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              setSidebarOpen(false);
            }
          }}
        >
          <aside
            className="w-full sm:w-[320px] bg-white/95 dark:bg-[#080808]/95 backdrop-blur-xl h-full border-r border-slate-200 dark:border-neutral-800 flex flex-col justify-between shadow-2xl pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-16 bg-white/80 dark:bg-black/85 backdrop-blur-md border-b border-slate-200/80 dark:border-neutral-800/80 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-0 max-w-md">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
              title="打开菜单"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索画板名称或描述..."
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-100/80 dark:bg-neutral-800/80 border border-transparent focus:bg-white dark:bg-neutral-900 focus:border-rose-300 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20 focus:outline-none text-sm transition"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 ml-auto">
            {activeTab !== 'templates' && activeTab !== 'trash' && (
              /* Grid / List View Switch */
              <div className="flex items-center bg-slate-100 dark:bg-neutral-800 p-1 rounded-xl">
                <button
                  onClick={() => setViewMode('grid')}
                  title="网格视图"
                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-white dark:bg-neutral-900 text-rose-600 shadow-xs'
                      : 'text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:text-neutral-100'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  title="列表视图"
                  className={`p-1.5 rounded-lg transition cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-white dark:bg-neutral-900 text-rose-600 shadow-xs'
                      : 'text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:text-neutral-100'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            )}

            <ThemeToggle mode={themeMode} onChange={onThemeModeChange} surface="light" />
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-8">
          <div className="max-w-[1440px] mx-auto">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="wb-brand-gradient inline-block w-6 h-1 rounded-full" />
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 dark:text-neutral-500">
                    {activeTab === 'all' ? 'My Workspace' : activeTab === 'starred' ? 'Favorites' : activeTab === 'templates' ? 'Templates' : 'Trash'}
                  </span>
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-neutral-50 tracking-tight flex flex-wrap items-center gap-1.5">
                  {activeTab === 'all' && activeFolder ? (
                    <>
                      <button
                        onClick={() => setActiveFolder(null)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverFolder('__root__');
                        }}
                        onDragLeave={() => setDragOverFolder(null)}
                        onDrop={(e) => handleDropBoardToFolder(e, undefined)}
                        className={`text-slate-400 dark:text-neutral-500 hover:text-slate-800 dark:hover:text-neutral-200 transition cursor-pointer rounded-lg px-1.5 py-0.5 ${
                          dragOverFolder === '__root__' ? 'ring-2 ring-rose-400 bg-rose-50' : ''
                        }`}
                      >
                        全部画板
                      </button>
                      {activeFolder.split('/').map((seg, idx, arr) => {
                        const segPath = arr.slice(0, idx + 1).join('/');
                        const isLast = idx === arr.length - 1;
                        return (
                          <React.Fragment key={segPath}>
                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            <button
                              onClick={() => setActiveFolder(segPath)}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDragOverFolder(segPath);
                              }}
                              onDragLeave={() => setDragOverFolder(null)}
                              onDrop={(e) => handleDropBoardToFolder(e, segPath)}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 transition cursor-pointer ${
                                isLast
                                  ? 'text-slate-900 dark:text-neutral-50'
                                  : 'text-slate-400 dark:text-neutral-500 hover:text-slate-800 dark:hover:text-neutral-200'
                              } ${dragOverFolder === segPath ? 'ring-2 ring-rose-400 bg-rose-50' : ''}`}
                            >
                              {isLast && <FolderOpen className="w-5 h-5 text-amber-500 shrink-0" />}
                              <span className="truncate max-w-[220px]">{seg}</span>
                            </button>
                          </React.Fragment>
                        );
                      })}
                    </>
                  ) : (
                    <>
                      {activeTab === 'all' && '全部画板'}
                      {activeTab === 'starred' && '已加星标'}
                      {activeTab === 'templates' && '从模板快速开始'}
                      {activeTab === 'trash' && '回收站'}
                    </>
                  )}
                </h1>
                <p className="text-sm text-slate-500 dark:text-neutral-400 mt-1">
                  {activeTab === 'templates'
                    ? '选择模板快速新建画板，或新增、编辑自定义模板'
                    : activeTab === 'trash'
                    ? '已删除的画板可在此恢复或永久清除'
                    : activeTab === 'all'
                    ? '可新建子文件夹或将画板拖入文件夹进行层级管理'
                    : '点击任意画板进入无限画布编辑模式'}
                </p>
              </div>

              {activeTab === 'all' && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openNewFolderModal(activeFolder)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <FolderPlus className="w-4 h-4 text-amber-500" />
                    {activeFolder ? '新建子文件夹' : '新建文件夹'}
                  </button>
                  <button
                    onClick={openNewBoardModal}
                    className="wb-brand-gradient-strong px-4 py-2 rounded-xl text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    新建画板
                  </button>
                </div>
              )}

              {activeTab === 'templates' && (
                <button
                  onClick={() => setShowNewTemplateModal(true)}
                  className="wb-brand-gradient-strong px-4 py-2 rounded-xl text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  新建模板
                </button>
              )}

              {activeTab === 'trash' && trashedBoards.length > 0 && (
                <button
                  onClick={() =>
                    setConfirmDelete({ kind: 'emptyTrash', count: trashedBoards.length })
                  }
                  className="px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 border border-rose-200 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  清空回收站
                </button>
              )}
            </div>

            {/* Whimsical-style Folder Cards Grid for current directory */}
            {activeTab === 'all' && !searchQuery.trim() && currentSubfolders.length > 0 && (
              <div className="mb-6">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500 mb-2.5">
                  文件夹 ({currentSubfolders.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {currentSubfolders.map((folder) => {
                    const name = folder.split('/').pop() || folder;
                    const count = folderCounts.get(folder) || 0;
                    const isRenamingCard = renamingCardFolder === folder;
                    const isMenuOpen = folderMenuOpen === folder;
                    return (
                      <div
                        key={folder}
                        draggable={!isRenamingCard}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/wboard-folder', folder);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={() => {
                          if (!isRenamingCard) {
                            setFolderMenuOpen(null);
                            setActiveFolder(folder);
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverFolder(folder);
                        }}
                        onDragLeave={() => setDragOverFolder(null)}
                        onDrop={(e) => handleDropBoardToFolder(e, folder)}
                        className={`group/fc relative flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border bg-white dark:bg-neutral-900 transition-all cursor-pointer ${
                          dragOverFolder === folder
                            ? 'border-rose-400 bg-rose-50/80 dark:bg-rose-500/20 ring-2 ring-rose-300'
                            : 'border-slate-200/90 dark:border-neutral-700/70 hover:border-amber-300 dark:hover:border-amber-500/50 hover:shadow-md'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                            <Folder className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            {isRenamingCard ? (
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  autoFocus
                                  value={renameFolderValue}
                                  onChange={(e) => setRenameFolderValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCommitRenameFolder(folder);
                                    if (e.key === 'Escape') setRenamingCardFolder(null);
                                  }}
                                  className="w-full px-2 py-1 text-xs border border-rose-400 rounded-lg bg-white dark:bg-neutral-800 focus:outline-none"
                                />
                                <button
                                  onClick={() => handleCommitRenameFolder(folder)}
                                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="font-semibold text-sm text-slate-800 dark:text-neutral-100 truncate">
                                  {name}
                                </div>
                                <div className="text-[11px] text-slate-400 dark:text-neutral-500">
                                  {count} 个画板
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        <div
                          className="relative shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => setFolderMenuOpen(isMenuOpen ? null : folder)}
                            className={`p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 transition cursor-pointer ${
                              isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover/fc:opacity-100'
                            }`}
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                          {isMenuOpen && (
                            <div className="absolute right-0 top-full mt-1 w-36 bg-white dark:bg-neutral-900 rounded-xl shadow-xl border border-slate-200 dark:border-neutral-700 py-1.5 z-30 text-xs">
                              <button
                                onClick={() => {
                                  setFolderMenuOpen(null);
                                  openNewFolderModal(folder);
                                }}
                                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 text-slate-700 dark:text-neutral-200 cursor-pointer"
                              >
                                <FolderPlus className="w-3.5 h-3.5 text-amber-500" />
                                新建子文件夹
                              </button>
                              <button
                                onClick={() => {
                                  setFolderMenuOpen(null);
                                  setRenamingCardFolder(folder);
                                  setRenameFolderValue(name);
                                }}
                                className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 text-slate-700 dark:text-neutral-200 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                重命名
                              </button>
                              <div className="my-1 border-t border-slate-100 dark:border-neutral-800" />
                              <button
                                onClick={() => {
                                  setFolderMenuOpen(null);
                                  handleRemoveFolder(folder);
                                }}
                                className="w-full px-3 py-1.5 text-left hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                删除文件夹
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'templates' && templates.length === 0 ? (
              <div className="bg-white/70 dark:bg-neutral-900/70 backdrop-blur-sm rounded-2xl border border-dashed border-slate-300 dark:border-neutral-600 p-16 text-center">
                <div className="relative w-14 h-14 rounded-2xl bg-slate-100 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500 flex items-center justify-center mx-auto mb-4">
                  <span className="absolute -inset-1 wb-brand-gradient opacity-20 blur-lg rounded-2xl" />
                  <LayoutTemplate className="relative w-6 h-6" />
                </div>
                <div className="text-slate-700 dark:text-neutral-200 font-medium mb-1">还没有自定义模板</div>
                <div className="text-slate-400 dark:text-neutral-500 text-sm mb-5">
                  点击右上角「新建模板」，或把任意画板「存为模板」以便反复复用
                </div>
              </div>
            ) : activeTab === 'templates' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {templates.map((tpl) => {
                  const previewBoard: Board = {
                    id: tpl.id,
                    title: tpl.title,
                    starred: false,
                    category: 'hybrid',
                    createdAt: tpl.createdAt,
                    updatedAt: tpl.updatedAt,
                    viewport: tpl.viewport,
                    items: tpl.items,
                    connectors: tpl.connectors,
                  };
                  return (
                    <div
                      key={tpl.id}
                      onClick={() => onCreateFromTemplate(tpl.id)}
                      className="group bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/90 dark:border-neutral-700/70 overflow-hidden hover:shadow-xl hover:shadow-rose-200/40 dark:hover:shadow-black/40 hover:-translate-y-0.5 hover:border-rose-300 dark:hover:border-rose-500/50 transition-all duration-200 cursor-pointer flex flex-col"
                    >
                      <div className="h-40 border-b border-slate-100 dark:border-neutral-800 relative overflow-hidden bg-slate-50 dark:bg-neutral-800/60">
                        <BoardThumbnail board={previewBoard} />
                        <div
                          className="absolute top-3 right-3 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() => onEditTemplate(tpl.id)}
                            title="编辑模板内容"
                            className="px-2.5 py-1 rounded-lg bg-white/95 dark:bg-neutral-900/95 hover:bg-rose-50 text-slate-700 dark:text-neutral-200 hover:text-rose-600 border border-slate-200 dark:border-neutral-700 shadow-xs text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            编辑
                          </button>
                          <button
                            onClick={() => onDeleteTemplate(tpl.id)}
                            title="删除模板"
                            className="p-1.5 rounded-lg bg-white/95 dark:bg-neutral-900/95 hover:bg-rose-50 dark:bg-rose-950/40 text-slate-500 dark:text-neutral-400 hover:text-rose-600 border border-slate-200 dark:border-neutral-700 shadow-xs cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          <h3 className="font-semibold text-slate-900 dark:text-neutral-50 text-base mb-1.5">
                            {tpl.title}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-neutral-400 leading-relaxed">
                            {tpl.description}
                          </p>
                        </div>
                        <div className="mt-4 flex items-center justify-between">
                          <span className="text-xs font-medium text-rose-600 group-hover:translate-x-1 transition inline-flex items-center gap-1">
                            使用此模板创建 →
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                            {tpl.items.length} 个元素
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : currentSubfolders.length === 0 && filteredBoards.length === 0 ? (
              <div className="bg-white/70 dark:bg-neutral-900/70 backdrop-blur-sm rounded-2xl border border-dashed border-slate-300 dark:border-neutral-600 p-16 text-center">
                <div className="relative w-14 h-14 rounded-2xl bg-slate-100 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500 flex items-center justify-center mx-auto mb-4">
                  <span className="absolute -inset-1 wb-brand-gradient opacity-20 blur-lg rounded-2xl" />
                  <FolderOpen className="relative w-6 h-6" />
                </div>
                <div className="text-slate-700 dark:text-neutral-200 font-medium mb-1">暂无画板</div>
                <div className="text-slate-400 dark:text-neutral-500 text-sm mb-5">
                  {searchQuery
                    ? '没有找到匹配的画板，换个关键词试试'
                    : activeTab === 'trash'
                    ? '回收站是空的'
                    : '点击左上角「新建画板」开始你的创作'}
                </div>
                {activeTab !== 'trash' && (
                  <button
                    onClick={openNewBoardModal}
                    className="wb-brand-gradient-strong px-4 py-2 rounded-xl text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    新建画板
                  </button>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredBoards.map((board) => {
                  const isRenaming = renamingId === board.id;

                  return (
                    <div
                      key={board.id}
                      draggable={!board.trashed && !isRenaming}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/wboard-id', board.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => {
                        if (!isRenaming && !board.trashed) {
                          onOpenBoard(board.id);
                        }
                      }}
                      className={`group bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/90 dark:border-neutral-700/70 overflow-visible hover:shadow-xl hover:shadow-rose-200/40 dark:hover:shadow-black/40 hover:-translate-y-0.5 hover:border-rose-300 dark:hover:border-rose-500/50 transition-all duration-200 flex flex-col ${
                        board.trashed ? 'opacity-80' : 'cursor-pointer'
                      }`}
                    >
                      <div className="h-44 rounded-t-2xl overflow-hidden border-b border-slate-100 dark:border-neutral-800 relative bg-slate-50 dark:bg-neutral-800/60">
                        <BoardThumbnail board={board} />

                        {!board.trashed && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleStar(board.id);
                            }}
                            title={board.starred ? '取消星标' : '加星标'}
                            className={`absolute top-3 right-3 p-1.5 rounded-lg backdrop-blur-md transition cursor-pointer ${
                              board.starred
                                ? 'bg-amber-50/90 text-amber-500 shadow-xs'
                                : 'bg-white/85 dark:bg-neutral-900/85 text-slate-400 dark:text-neutral-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:text-amber-500 hover:bg-amber-50/90'
                            }`}
                          >
                            <Star
                              className="w-4 h-4"
                              fill={board.starred ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}

                      </div>

                      <div className="p-4 flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <div
                              className="flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                autoFocus
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRename(board.id);
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                className="w-full px-2 py-1 text-sm border border-rose-400 rounded-lg focus:outline-none"
                              />
                              <button
                                onClick={() => commitRename(board.id)}
                                className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setRenamingId(null)}
                                className="p-1 text-slate-400 dark:text-neutral-500 hover:bg-slate-100 dark:bg-neutral-800 rounded"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <h3 className="font-semibold text-slate-900 dark:text-neutral-50 text-base truncate">
                              {board.title}
                            </h3>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
                            <span>{board.items.length} 个元素</span>
                            <span>·</span>
                            <span>{formatRelativeTime(board.updatedAt)}</span>
                            {board.folder && !activeFolder && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
                                <Folder className="w-2.5 h-2.5" />
                                {board.folder}
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          className="relative"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() =>
                              setMenuOpenId(menuOpenId === board.id ? null : board.id)
                            }
                            className="p-1.5 rounded-lg text-slate-400 dark:text-neutral-500 hover:text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:bg-neutral-800 transition cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {menuOpenId === board.id && (
                            <div className="absolute right-0 bottom-full mb-1 w-40 bg-white dark:bg-neutral-900 rounded-xl shadow-xl border border-slate-200 dark:border-neutral-700 py-1.5 z-30 text-xs">
                              {!board.trashed ? (
                                <>
                                  <button
                                    onClick={() => startRename(board)}
                                    className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:bg-neutral-900 flex items-center gap-2 text-slate-700 dark:text-neutral-200 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    重命名
                                  </button>
                                  <button
                                    onClick={() => {
                                      onDuplicateBoard(board.id);
                                      setMenuOpenId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:bg-neutral-900 flex items-center gap-2 text-slate-700 dark:text-neutral-200 cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    创建副本
                                  </button>
                                  <button
                                    onClick={() => {
                                      onSaveAsTemplate(board.id);
                                      setMenuOpenId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center gap-2 text-rose-600 cursor-pointer"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    存为模板
                                  </button>
                                  <div className="relative">
                                    <button
                                      onClick={() =>
                                        setMoveSubmenuBoardId(
                                          moveSubmenuBoardId === board.id ? null : board.id
                                        )
                                      }
                                      className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-800 flex items-center justify-between gap-2 text-slate-700 dark:text-neutral-200 cursor-pointer"
                                    >
                                      <span className="flex items-center gap-2">
                                        <FolderInput className="w-3.5 h-3.5" />
                                        移动到文件夹
                                      </span>
                                    </button>
                                    {moveSubmenuBoardId === board.id && (
                                      <div className="mx-1.5 mb-1 rounded-lg border border-slate-100 dark:border-neutral-700 bg-slate-50/90 dark:bg-neutral-800/90 py-1 max-h-36 overflow-y-auto">
                                        {board.folder && (
                                          <button
                                            onClick={() => {
                                              onMoveBoardToFolder(board.id, undefined);
                                              setMoveSubmenuBoardId(null);
                                              setMenuOpenId(null);
                                              onNotify?.('已移出文件夹', 'info');
                                            }}
                                            className="w-full px-2.5 py-1.5 text-left text-[11px] text-slate-500 hover:bg-white dark:hover:bg-neutral-700 cursor-pointer"
                                          >
                                            移出文件夹（根目录）
                                          </button>
                                        )}
                                        {allFolders.map((f) => (
                                          <button
                                            key={f}
                                            onClick={() => {
                                              onMoveBoardToFolder(board.id, f);
                                              setMoveSubmenuBoardId(null);
                                              setMenuOpenId(null);
                                              onNotify?.(`已移入「${f}」`, 'success');
                                            }}
                                            className={`w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between hover:bg-white dark:hover:bg-neutral-700 cursor-pointer ${
                                              board.folder === f
                                                ? 'text-rose-600 font-semibold'
                                                : 'text-slate-700 dark:text-neutral-200'
                                            }`}
                                          >
                                            <span className="truncate flex items-center gap-1.5">
                                              <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                                              {f}
                                            </span>
                                            {board.folder === f && <Check className="w-3 h-3 shrink-0" />}
                                          </button>
                                        ))}
                                        {allFolders.length === 0 && (
                                          <div className="px-2.5 py-1.5 text-[11px] text-slate-400">
                                            暂无文件夹
                                          </div>
                                        )}
                                        <button
                                          onClick={() => {
                                            setMoveSubmenuBoardId(null);
                                            setMenuOpenId(null);
                                            openNewFolderModal(activeFolder, board.id);
                                          }}
                                          className="w-full px-2.5 py-1.5 text-left text-[11px] text-rose-600 font-medium hover:bg-white dark:hover:bg-neutral-700 flex items-center gap-1.5 border-t border-slate-200/70 dark:border-neutral-700 mt-1 pt-1.5 cursor-pointer"
                                        >
                                          <FolderPlus className="w-3 h-3 shrink-0" />
                                          新建文件夹并移入
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                  <div className="my-1 border-t border-slate-100 dark:border-neutral-800" />
                                  <button
                                    onClick={() => {
                                      onTrashBoard(board.id);
                                      setMenuOpenId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:bg-rose-950/40 flex items-center gap-2 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    移至回收站
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => {
                                      onRestoreBoard(board.id);
                                      setMenuOpenId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:bg-neutral-900 flex items-center gap-2 text-emerald-600 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    恢复画板
                                  </button>
                                  <button
                                    onClick={() => {
                                      setConfirmDelete({ kind: 'single', board });
                                      setMenuOpenId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:bg-rose-950/40 flex items-center gap-2 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    永久删除
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
                {filteredBoards.map((board) => {
                  return (
                    <div
                      key={board.id}
                      onClick={() => !board.trashed && onOpenBoard(board.id)}
                      className="px-5 py-3.5 flex items-center justify-between hover:bg-slate-50/80 dark:bg-neutral-900/80 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-16 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-neutral-700 shrink-0">
                          <BoardThumbnail board={board} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-neutral-50 text-sm truncate">
                            {board.title}
                          </div>
                          <div className="text-xs text-slate-400 dark:text-neutral-500 mt-0.5">
                            {board.items.length} 个元素 · 更新于{' '}
                            {formatRelativeTime(board.updatedAt)}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!board.trashed ? (
                          <>
                            <button
                              onClick={() => onToggleStar(board.id)}
                              className={`p-1.5 rounded-lg transition cursor-pointer ${
                                board.starred
                                  ? 'text-amber-500'
                                  : 'text-slate-300 dark:text-neutral-600 hover:text-amber-500'
                              }`}
                            >
                              <Star
                                className="w-4 h-4"
                                fill={board.starred ? 'currentColor' : 'none'}
                              />
                            </button>
                            <button
                              onClick={() => onTrashBoard(board.id)}
                              className="p-1.5 rounded-lg text-slate-400 dark:text-neutral-500 hover:text-rose-600 hover:bg-rose-50 dark:bg-rose-950/40 transition cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => onRestoreBoard(board.id)}
                              className="px-2.5 py-1 text-xs font-medium text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                            >
                              恢复
                            </button>
                            <button
                              onClick={() => setConfirmDelete({ kind: 'single', board })}
                              className="px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:bg-rose-950/40 rounded-lg cursor-pointer"
                            >
                              永久删除
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* New Board Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setShowNewModal(false)}
        >
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-neutral-700 w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-neutral-50 mb-1">新建画板</h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mb-5">
              新建后即可在同一画布中自由混排思维导图、便签、文字、图片与视频。
            </p>
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                  画板名称
                </label>
                <input
                  autoFocus
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="例如：新产品功能拆解..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:border-rose-500 focus:outline-none text-sm"
                />
              </div>

              {allFolders.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                    所属文件夹
                  </label>
                  <select
                    value={newBoardFolder}
                    onChange={(e) => setNewBoardFolder(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 focus:border-rose-500 focus:outline-none text-sm"
                  >
                    <option value="">全部画板（根目录）</option>
                    {allFolders.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:bg-neutral-800 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="wb-brand-gradient-strong px-5 py-2 rounded-xl text-sm font-medium text-white shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                >
                  创建并打开
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <div
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setShowNewFolderModal(false)}
        >
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-neutral-700 w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-neutral-50 mb-1 flex items-center gap-2">
              <FolderPlus className="w-5 h-5 text-amber-500" />
              {newFolderMoveBoardId ? '新建文件夹并移入画板' : newFolderParent ? '新建子文件夹' : '新建文件夹'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mb-5">
              支持多级嵌套与拖拽整理，文件夹归属会自动同步到云端。
            </p>
            <form onSubmit={handleCreateFolder} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                  文件夹名称
                </label>
                <input
                  autoFocus
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="例如：产品规划、学习笔记..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:border-rose-500 focus:outline-none text-sm"
                />
              </div>

              {allFolders.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                    所在位置
                  </label>
                  <select
                    value={newFolderParent || ''}
                    onChange={(e) => setNewFolderParent(e.target.value || null)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 focus:border-rose-500 focus:outline-none text-sm"
                  >
                    <option value="">全部画板（根目录）</option>
                    {allFolders.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewFolderModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="wb-brand-gradient-strong px-5 py-2 rounded-xl text-sm font-medium text-white shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                >
                  {newFolderMoveBoardId ? '创建并移入' : '创建文件夹'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Template Modal */}
      {showNewTemplateModal && (
        <div
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setShowNewTemplateModal(false)}
        >
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-neutral-700 w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-neutral-50 mb-1">新建模板</h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mb-5">
              创建后将直接进入画布，您可以自由设计模板结构并自动保存。
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onCreateTemplate(
                  newTplTitle.trim() || '自定义模板',
                  newTplDesc.trim()
                );
                setNewTplTitle('');
                setNewTplDesc('');
                setShowNewTemplateModal(false);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                  模板名称
                </label>
                <input
                  autoFocus
                  type="text"
                  value={newTplTitle}
                  onChange={(e) => setNewTplTitle(e.target.value)}
                  placeholder="例如：周会复盘模板..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 focus:border-rose-500 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-200 mb-1.5">
                  模板说明（可选）
                </label>
                <input
                  type="text"
                  value={newTplDesc}
                  onChange={(e) => setNewTplDesc(e.target.value)}
                  placeholder="简短描述适用场景..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-neutral-700 focus:border-rose-500 focus:outline-none text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewTemplateModal(false)}
                  className="px-4 py-2 rounded-xl text-sm text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:bg-neutral-800 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="wb-brand-gradient-strong px-5 py-2 rounded-xl text-sm font-medium text-white shadow-lg shadow-rose-200/40 dark:shadow-none hover:brightness-110 cursor-pointer"
                >
                  创建并编辑
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-neutral-700 w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-neutral-50 text-base">
                  {confirmDelete.kind === 'emptyTrash' ? '清空回收站' : '永久删除画板'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">此操作不可撤销</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 dark:text-neutral-300 mb-5">
              {confirmDelete.kind === 'emptyTrash'
                ? `确定要永久删除回收站中的全部 ${confirmDelete.count} 个画板吗？`
                : `确定要永久删除「${confirmDelete.board.title}」吗？`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl text-sm text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:bg-neutral-800 cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={() => {
                  if (confirmDelete.kind === 'emptyTrash') {
                    onEmptyTrash();
                  } else {
                    onDeleteForever(confirmDelete.board.id);
                  }
                  setConfirmDelete(null);
                }}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
