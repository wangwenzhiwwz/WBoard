import React, { useEffect, useMemo, useState } from 'react';
import { getSiteFaviconCandidates, getSiteHostname } from '../utils/media';

interface SiteFaviconProps {
  url: string;
  className?: string;
}

const MONOGRAM_PALETTE = [
  'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
];

export const SiteFavicon: React.FC<SiteFaviconProps> = ({ url, className = 'w-8 h-8 rounded-lg' }) => {
  const candidates = useMemo(() => getSiteFaviconCandidates(url), [url]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [url]);

  const host = getSiteHostname(url);
  const letter = (host.match(/[a-zA-Z0-9\u4e00-\u9fff]/)?.[0] || 'W').toUpperCase();
  const colorIdx = host.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % MONOGRAM_PALETTE.length;
  const activeSrc = candidates[attempt];

  return (
    <span
      className={`relative shrink-0 overflow-hidden flex items-center justify-center ${
        activeSrc ? 'bg-slate-100 dark:bg-neutral-700' : MONOGRAM_PALETTE[colorIdx]
      } ${className}`}
    >
      <span className="text-xs font-bold select-none">{letter}</span>
      {activeSrc && (
        <img
          key={activeSrc}
          src={activeSrc}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth === 0) {
              setAttempt((prev) => prev + 1);
            }
          }}
          onError={() => {
            setAttempt((prev) => prev + 1);
          }}
          className="absolute inset-0 w-full h-full object-contain p-1 bg-white"
        />
      )}
    </span>
  );
};
