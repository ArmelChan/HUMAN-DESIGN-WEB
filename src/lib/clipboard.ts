// 複製文字：先用 Clipboard API；內嵌環境（例如 iframe 檢視器）常封鎖它，就改用舊式的選取後複製；
// 兩者都失敗時回傳 'manual'，由介面列出全文讓使用者自行選取複製，不會讓使用者卡住。
// 內容只交給使用者自己的剪貼簿，不傳送到其他地方。

export type CopyOutcome = 'copied' | 'manual';

export interface CopyDeps {
  /** Clipboard API；不存在或被封鎖時為 null 或會拋出錯誤。 */
  writeText: ((text: string) => Promise<void>) | null;
  /** 舊式複製；成功回傳 true。 */
  legacyCopy: (text: string) => boolean;
}

/** 以隱藏的文字框選取後執行複製指令。部分瀏覽器已不支援，失敗時回傳 false。 */
export function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.opacity = '0';
  ta.style.pointerEvents = 'none';
  document.body.appendChild(ta);
  const active = document.activeElement as HTMLElement | null;
  try {
    ta.select();
    ta.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
    active?.focus?.({ preventScroll: true });
  }
}

function defaultDeps(): CopyDeps {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  return {
    writeText: clip && typeof clip.writeText === 'function' ? (t) => clip.writeText(t) : null,
    legacyCopy,
  };
}

export async function copyText(text: string, deps: CopyDeps = defaultDeps()): Promise<CopyOutcome> {
  if (deps.writeText) {
    try {
      await deps.writeText(text);
      return 'copied';
    } catch {
      /* 改用舊式複製 */
    }
  }
  return deps.legacyCopy(text) ? 'copied' : 'manual';
}
