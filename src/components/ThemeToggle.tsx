import React, { useEffect, useRef, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../utils/themeMode';

interface ThemeToggleProps {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
  /** 'light' renders a light-styled trigger; 'dark' renders a dark-styled trigger. */
  surface?: 'light' | 'dark';
  compact?: boolean;
}

const OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
];

/** A compact 3-way theme switcher with a dropdown menu. */
export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  mode,
  onChange,
  surface = 'light',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  const current = OPTIONS.find((o) => o.value === mode) ?? OPTIONS[2];
  const CurrentIcon = current.icon;
  const dark = surface === 'dark';

  const sizeClass = compact
    ? 'w-7 h-7 flex items-center justify-center rounded-lg'
    : 'p-2 rounded-xl';

  const triggerClass = dark
    ? `${sizeClass} text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer`
    : `${sizeClass} text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-700/60`;

  const menuClass = dark
    ? 'glass-dark absolute right-0 top-full mt-2 w-36 rounded-xl p-1.5 z-50'
    : 'glass-light absolute right-0 top-full mt-2 w-36 rounded-xl p-1.5 z-50';

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={`外观：${current.label}`}
        className={triggerClass}
      >
        <CurrentIcon className={compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} />
      </button>
      {open && (
        <div className={menuClass}>
          <div
            className={`px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${
              dark ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            外观
          </div>
          {OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = opt.value === mode;
            return (
              <button
                key={opt.value}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                  active
                    ? dark
                      ? 'bg-white/10 text-white'
                      : 'bg-violet-50 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200'
                    : dark
                    ? 'text-slate-300 hover:bg-white/10'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:bg-neutral-700/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="flex-1 text-left">{opt.label}</span>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
