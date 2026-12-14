import React, { useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Video,
  PlaySquare,
  Upload,
  X,
  Link2,
  CheckCircle2,
  Globe,
} from 'lucide-react';
import {
  compressImageFile,
  extractYouTubeId,
  getSiteHostname,
  getYouTubeThumbnail,
  normalizeSiteUrl,
} from '../utils/media';
import { SiteFavicon } from './SiteFavicon';

export type MediaKind = 'image' | 'video' | 'link';

export interface MediaPayload {
  kind: MediaKind;
  url: string;
  youtubeId?: string | null;
  title?: string;
  description?: string;
  siteName?: string;
}

interface MediaModalProps {
  initialMode: MediaKind;
  targetLabel?: string;
  onClose: () => void;
  onConfirm: (payload: MediaPayload) => void;
}

const TITLE: Record<MediaKind, string> = {
  image: '插入图片',
  video: '插入视频',
  link: '添加网站链接',
};

export const MediaModal: React.FC<MediaModalProps> = ({
  initialMode,
  targetLabel,
  onClose,
  onConfirm,
}) => {
  const [mode, setMode] = useState<MediaKind>(initialMode);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const detectedYoutubeId = useMemo(
    () => (mode === 'video' ? extractYouTubeId(url) : null),
    [mode, url]
  );

  // Resolved lazily so the preview and the submit path agree on the exact URL
  // that will be stored (`example.com` -> `https://example.com/`).
  const siteUrl = useMemo(() => (mode === 'link' ? normalizeSiteUrl(url) : null), [mode, url]);

  // Switching tabs must not carry over the previous kind's URL (e.g. a base64
  // image data URL submitted as a "video").
  const switchMode = (next: MediaKind) => {
    if (next === mode) return;
    setMode(next);
    setUrl('');
    setTitle('');
    setDescription('');
    setPreviewFailed(false);
    setError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl } = await compressImageFile(file);
      setUrl(dataUrl);
      setPreviewFailed(false);
      setError(null);
      setTitle((cur) => cur || file.name.replace(/\.[^.]+$/, ''));
    } catch {
      setError('图片读取失败，请重试或换一张图片');
      setPreviewFailed(true);
    } finally {
      // Allow selecting the same file again after a failed attempt.
      e.target.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'link') {
      if (!siteUrl) {
        setError('请输入有效的网址，例如 notion.so 或 https://example.com');
        return;
      }
      onConfirm({
        kind: 'link',
        url: siteUrl,
        title: title.trim() || getSiteHostname(siteUrl),
        description: description.trim() || undefined,
        siteName: getSiteHostname(siteUrl),
      });
      return;
    }

    const trimmed = url.trim();
    if (!trimmed) return;
    onConfirm({
      kind: mode,
      url: trimmed,
      youtubeId: mode === 'video' ? extractYouTubeId(trimmed) : null,
      title: title.trim() || undefined,
    });
  };

  const canSubmit = mode === 'link' ? Boolean(siteUrl) : Boolean(url.trim());

  return (
    <div
      className="fixed inset-0 bg-slate-900/40 dark:bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-neutral-800 w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-neutral-100 text-base">{TITLE[mode]}</h3>
            {targetLabel && (
              <p className="text-xs text-slate-400 dark:text-neutral-500 mt-0.5">添加到：{targetLabel}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 dark:text-neutral-400 hover:text-slate-700 dark:hover:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-neutral-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => switchMode('image')}
              className={`py-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                mode === 'image'
                  ? 'bg-white dark:bg-neutral-900 text-violet-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              图片
            </button>
            <button
              type="button"
              onClick={() => switchMode('video')}
              className={`py-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                mode === 'video'
                  ? 'bg-white dark:bg-neutral-900 text-rose-600 dark:text-rose-400 shadow-xs'
                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              视频
            </button>
            <button
              type="button"
              onClick={() => switchMode('link')}
              className={`py-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                mode === 'link'
                  ? 'bg-white dark:bg-neutral-900 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              网页
            </button>
          </div>

          {mode === 'image' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  图片链接或上传本地图片
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      autoFocus
                      type="text"
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setPreviewFailed(false);
                        setError(null);
                      }}
                      placeholder="https://example.com/image.png"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-violet-500 focus:outline-none text-sm"
                    />
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-slate-50 dark:hover:bg-neutral-700 text-xs font-medium text-slate-700 dark:text-neutral-200 flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    上传
                  </button>
                </div>
              </div>

              {url.trim() && (
                <div className="rounded-xl border border-slate-200 dark:border-neutral-700 overflow-hidden bg-slate-50 dark:bg-neutral-800/60 max-h-44 min-h-20 flex items-center justify-center">
                  {previewFailed ? (
                    <p className="text-xs text-slate-400 dark:text-neutral-500 px-4 py-6 text-center">
                      图片预览加载失败，请检查链接是否有效
                    </p>
                  ) : (
                    <img
                      src={url}
                      alt="预览"
                      className="max-h-44 object-contain"
                      onError={() => setPreviewFailed(true)}
                    />
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  图片说明（可选）
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="输入图片标题或备注..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-violet-500 focus:outline-none text-sm"
                />
              </div>
            </>
          )}

          {mode === 'video' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  视频链接（支持自动识别 YouTube）
                </label>
                <div className="relative">
                  <PlaySquare className="w-4 h-4 text-rose-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    autoFocus
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=... 或 mp4 链接"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-violet-500 focus:outline-none text-sm"
                  />
                </div>
              </div>

              {detectedYoutubeId && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/40 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    已自动识别 YouTube 视频（ID: {detectedYoutubeId}）
                  </div>
                  <div className="rounded-lg overflow-hidden aspect-video bg-black/5 dark:bg-black/40">
                    <img
                      src={getYouTubeThumbnail(detectedYoutubeId)}
                      alt="YouTube 缩略图"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                    插入后卡片右上角可直接跳转到 YouTube 页面
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  视频标题（可选）
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={detectedYoutubeId ? 'YouTube 视频' : '输入视频名称...'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-violet-500 focus:outline-none text-sm"
                />
              </div>
            </>
          )}

          {mode === 'link' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  网址
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-sky-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    autoFocus
                    type="text"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setError(null);
                    }}
                    placeholder="notion.so 或 https://example.com/page"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-sky-500 focus:outline-none text-sm"
                  />
                </div>
                <p className="text-[11px] text-slate-400 dark:text-neutral-500 mt-1.5">
                  可以省略 https://，会自动补全。点击卡片即可在新标签页打开。
                </p>
              </div>

              {siteUrl && (
                <div className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 p-3 flex items-start gap-2.5">
                  <SiteFavicon url={siteUrl} className="w-6 h-6 rounded mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 dark:text-neutral-100 truncate">
                      {title.trim() || getSiteHostname(siteUrl)}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-neutral-400 truncate">{siteUrl}</div>
                    {description.trim() && (
                      <div className="text-[11px] text-slate-500 dark:text-neutral-400 mt-1 line-clamp-2">
                        {description.trim()}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  标题（可选）
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={siteUrl ? getSiteHostname(siteUrl) : '页面标题'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-sky-500 focus:outline-none text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  备注（可选）
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="这个链接为什么值得保留..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-sky-500 focus:outline-none text-sm"
                />
              </div>
            </>
          )}

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-5 py-2 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white shadow-xs cursor-pointer"
            >
              插入到画布
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
