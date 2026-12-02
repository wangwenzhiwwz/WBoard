import React, { useState } from 'react';
import { Play, PlaySquare, ExternalLink, Film, Link2 } from 'lucide-react';
import {
  extractYouTubeId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnail,
  getYouTubeWatchUrl,
  isDirectVideoUrl,
} from '../utils/media';

interface YouTubeCardProps {
  url: string;
  youtubeId?: string | null;
  title?: string;
  compact?: boolean;
  fill?: boolean;
  /** True while the parent board is dragging/resizing — disables iframe pointer capture. */
  isDragging?: boolean;
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export const YouTubeCard: React.FC<YouTubeCardProps> = ({
  url,
  youtubeId,
  title,
  compact = false,
  fill = false,
  isDragging = false,
}) => {
  const [playing, setPlaying] = useState(false);
  const resolvedId = youtubeId ?? extractYouTubeId(url);
  const frameClass = fill ? 'w-full h-full' : 'w-full aspect-video rounded-lg';

  if (resolvedId) {
    const watchUrl = getYouTubeWatchUrl(resolvedId);

    if (playing) {
      return (
        <div
          className={`relative ${frameClass} overflow-hidden bg-black`}
          onPointerDown={stop}
        >
          <iframe
            src={getYouTubeEmbedUrl(resolvedId)}
            title={title || 'YouTube Video'}
            className={`w-full h-full border-0 ${isDragging ? 'pointer-events-none' : ''}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
          <button
            type="button"
            onPointerDown={stop}
            onClick={(e) => {
              e.stopPropagation();
              setPlaying(false);
            }}
            title="退出播放回到封面"
            className="absolute top-1.5 left-1.5 z-10 px-2 py-1 rounded-md bg-black/70 hover:bg-black/90 text-white text-[10px] font-medium backdrop-blur-xs transition cursor-pointer"
          >
            停止播放
          </button>
          <a
            href={watchUrl}
            target="_blank"
            rel="noreferrer"
            onPointerDown={stop}
            onClick={stop}
            title="在 YouTube 打开"
            className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1 pl-1.5 pr-2 py-1 rounded-md bg-black/70 hover:bg-black/90 text-white text-[10px] font-medium backdrop-blur-xs transition cursor-pointer"
          >
            <PlaySquare className="w-3 h-3 text-rose-400" />
            在 YouTube 打开
          </a>
        </div>
      );
    }

    return (
      <div
        className={`group/yt relative ${frameClass} overflow-hidden bg-slate-900 select-none`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setPlaying(true);
        }}
      >
        <img
          src={getYouTubeThumbnail(resolvedId)}
          alt={title || 'YouTube 视频'}
          className="w-full h-full object-cover group-hover/yt:scale-[1.02] transition duration-300 pointer-events-none"
          draggable={false}
        />
        <div className="absolute inset-0 bg-black/20 group-hover/yt:bg-black/30 transition flex items-center justify-center pointer-events-none">
          <button
            type="button"
            onPointerDown={stop}
            onClick={(e) => {
              e.stopPropagation();
              setPlaying(true);
            }}
            title="点击播放视频"
            className={`${
              compact ? 'w-9 h-9' : 'w-12 h-12'
            } pointer-events-auto rounded-full bg-rose-600/95 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg hover:scale-110 transition cursor-pointer`}
          >
            <Play className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} ml-0.5`} fill="currentColor" />
          </button>
        </div>

        <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-semibold flex items-center gap-1 backdrop-blur-xs pointer-events-none">
          <PlaySquare className="w-3 h-3 text-rose-400" />
          YouTube
        </div>

        {/* Direct jump out of the canvas, without starting the inline player. */}
        <a
          href={watchUrl}
          target="_blank"
          rel="noreferrer"
          onPointerDown={stop}
          onClick={stop}
          title="在 YouTube 打开"
          className="absolute top-1.5 right-1.5 flex items-center gap-1 px-2 py-1 rounded-md bg-black/70 hover:bg-black/90 text-white text-[10px] font-medium backdrop-blur-xs shadow-sm transition cursor-pointer"
        >
          <PlaySquare className="w-3 h-3 text-rose-400" />
          打开
        </a>

        {title && !/^youtube(\s*视频|\s*video)?$/i.test(title.trim()) && (
          <div className="absolute bottom-0 inset-x-0 px-2.5 py-1.5 bg-gradient-to-t from-black/85 to-transparent text-white text-[11px] font-medium truncate pointer-events-none">
            {title}
          </div>
        )}
      </div>
    );
  }

  if (isDirectVideoUrl(url)) {
    return (
      <div
        className={`relative ${frameClass} overflow-hidden bg-black`}
        onPointerDown={stop}
      >
        <video
          src={url}
          controls
          className={`w-full h-full object-contain ${isDragging ? 'pointer-events-none' : ''}`}
        />
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          onPointerDown={stop}
          onClick={stop}
          title="在新窗口打开"
          className="absolute top-1.5 right-1.5 z-10 p-1.5 rounded-md bg-black/65 hover:bg-black/90 text-white backdrop-blur-xs transition cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    );
  }

  // Fallback: an external video URL we cannot embed. Show it as a compact card
  // that still opens in one click.
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={stop}
      onPointerDown={stop}
      className={`flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-100 hover:bg-slate-200/70 text-slate-700 transition text-xs ${
        fill ? 'w-full h-full' : ''
      }`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <Film className="w-4 h-4 text-violet-600 shrink-0" />
        <span className="truncate font-medium">{title || url}</span>
      </span>
      <span className="flex items-center gap-1 shrink-0 text-[10px] text-slate-400">
        <Link2 className="w-3 h-3" />
        打开
      </span>
    </a>
  );
};
