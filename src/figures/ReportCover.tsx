// E. 個人報告封面：顯示由排圖資料產生的 SVG。網頁與匯出 HTML 使用同一組字串。

import { useSyncExternalStore } from 'react';
import { coverSvg, coverSvgPortrait, type CoverModel } from '../lib/reportCover';

const NARROW = '(max-width: 560px)';
const narrowQuery = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null);

/** 窄螢幕改用直向封面；橫向封面縮到手機寬度時字會看不清。 */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const q = narrowQuery();
      q?.addEventListener('change', onChange);
      return () => q?.removeEventListener('change', onChange);
    },
    () => narrowQuery()?.matches ?? false,
    () => false,
  );
}

export function ReportCover({ model }: { model: CoverModel }) {
  const narrow = useNarrow();
  return (
    <figure className="report-cover">
      <div className={`cover-frame${narrow ? ' is-portrait' : ''}`} dangerouslySetInnerHTML={{ __html: narrow ? coverSvgPortrait(model) : coverSvg(model) }} />
      <figcaption className="muted small">封面依你的排圖資料產生；下載的 HTML 報告會使用同一張封面。</figcaption>
    </figure>
  );
}
