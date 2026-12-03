export function generateId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

const YT_ID = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Recognizes watch / short / shorts / embed / live / music / youtu.be URLs and
 * bare 11-character IDs. Host is validated so lookalike domains are rejected.
 */
export function extractYouTubeId(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (YT_ID.test(trimmed)) return trimmed;

  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = u.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '')
      .replace(/^music\./, '');

    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (u.pathname === '/watch' && v && YT_ID.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
    if (host === 'youtu.be') {
      const m = u.pathname.match(/^\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
    // Not a parseable URL: fall through to the legacy pattern below.
  }

  const legacy = trimmed.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed|shorts|live)\/)([a-zA-Z0-9_-]{11})/i
  );
  return legacy ? legacy[1] : null;
}

export function getYouTubeThumbnail(videoId: string): string {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

export function getYouTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`;
}

/** Canonical watch page — used by "open on YouTube" actions. */
export function getYouTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/**
 * Coerce user input into an absolute http(s) URL. Bare hosts such as
 * `notion.so` become `https://notion.so`; anything without a dot (a stray
 * word, a javascript: payload) is rejected so a link card can never point at
 * an unsafe scheme.
 */
export function normalizeSiteUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Human-friendly site label: `www.figma.com/file/x` -> `figma.com`. */
export function getSiteHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

/**
 * Builds an ordered list of favicon candidates:
 * 1. First-party backend `/api/favicon` resolver (parses HTML `<link rel="icon">` / `apple-touch-icon` + `/favicon.ico`)
 * 2. Direct `${origin}/favicon.ico`
 * 3. DuckDuckGo's icon resolver (returns 404 when absent instead of a blurry globe)
 */
export function getSiteFaviconCandidates(url: string): string[] {
  const normalized = normalizeSiteUrl(url) || url.trim();
  const host = getSiteHostname(normalized);
  const candidates: string[] = [];
  if (normalized) {
    candidates.push(`/api/favicon?url=${encodeURIComponent(normalized)}`);
  }
  try {
    const parsed = new URL(normalized);
    candidates.push(`${parsed.origin}/favicon.ico`);
  } catch {
    // ignore invalid URL
  }
  if (host) {
    candidates.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`);
  }
  return candidates;
}

export function getSiteFavicon(url: string, _size = 64): string {
  const normalized = normalizeSiteUrl(url) || url.trim();
  return `/api/favicon?url=${encodeURIComponent(normalized)}`;
}

export function isDirectVideoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    return /\.(mp4|webm|ogg|mov|m4v)$/i.test(new URL(trimmed).pathname);
  } catch {
    return /\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(trimmed);
  }
}

const IMAGE_CDN_HOSTS = [
  'images.unsplash.com',
  'unsplash.com',
  'images.pexels.com',
  'picsum.photos',
  'placehold.co',
  'i.imgur.com',
  'res.cloudinary.com',
  'cdn.pixabay.com',
];

export function isImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('blob:')) return true;
  const looksLikeUrl = /^https?:\/\//i.test(trimmed) || /^[\w.-]+\.[a-z]{2,}\//i.test(trimmed);
  if (!looksLikeUrl) return false;
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i.test(trimmed)) return true;

  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    if (IMAGE_CDN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return true;
    // Extension-less image services usually expose explicit format/size params.
    if (
      /\/(image|images|img|photo|photos|thumbnail|thumb|media)\b/i.test(path) &&
      /(width|w|fm|format|auto=format|fit|crop|q)=/i.test(u.search)
    ) {
      return true;
    }
  } catch {
    // Not a URL.
  }
  return false;
}

export function formatRelativeTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '时间未知';
  const diff = Math.max(0, Date.now() - timestamp);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleDateString('zh-CN');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read file'));
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.onabort = () => reject(new Error('FileReader aborted'));
    reader.readAsDataURL(file);
  });
}

function measureImage(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || 420,
        height: img.naturalHeight || 300,
      });
    };
    img.onerror = () => resolve({ width: 420, height: 300 });
    img.src = src;
  });
}

/**
 * Compresses large local image files into WebP (preserving transparency)
 * to keep localStorage fast and within quota.
 */
export async function compressImageFile(
  file: File,
  maxDim = 1600,
  quality = 0.84
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (file.type === 'image/svg+xml' || file.type === 'image/gif' || file.size < 140 * 1024) {
    const dataUrl = await readFileAsDataUrl(file);
    const dims = await measureImage(dataUrl);
    return { dataUrl, ...dims };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || 420;
    const natH = img.naturalHeight || 300;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const fallback = await readFileAsDataUrl(file);
      return { dataUrl: fallback, width: natW, height: natH };
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    // If original is already smaller and didn't need resizing, prefer original
    if (scale === 1 && dataUrl.length > file.size * 1.37) {
      const orig = await readFileAsDataUrl(file);
      return { dataUrl: orig, width: natW, height: natH };
    }

    return { dataUrl, width: targetW, height: targetH };
  } catch {
    const dataUrl = await readFileAsDataUrl(file);
    const dims = await measureImage(dataUrl);
    return { dataUrl, ...dims };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
