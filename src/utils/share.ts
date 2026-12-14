import type { Board } from '../types/board';
import { normalizeBoard } from './boardSchema';

export interface ShareLinkResult {
  id: string;
  url: string;
  copied: boolean;
}

export function buildShareUrl(id: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('share', id);
  return url.toString();
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function createShareLink(board: Board): Promise<ShareLinkResult> {
  const res = await fetch('/api/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ board }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || typeof data.id !== 'string') {
    throw new Error(data?.error || '生成分享链接失败');
  }
  const url = buildShareUrl(data.id);
  const copied = await copyTextToClipboard(url);
  return { id: data.id, url, copied };
}

export async function fetchSharedBoard(id: string): Promise<Board> {
  const res = await fetch(`/api/shares/${encodeURIComponent(id)}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || !data.board) {
    throw new Error(data?.error || '分享链接不存在或已失效');
  }
  const board = normalizeBoard(data.board);
  if (!board) {
    throw new Error('分享的画板数据无效');
  }
  return board;
}
