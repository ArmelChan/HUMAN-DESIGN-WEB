import { useState, type ReactNode } from 'react';
import { shareLink } from '../lib/router';
import { LAYER_LABEL, VERIFICATION_LABEL, type Layer, type Verification } from '../data/sources';

export function VerificationBadge({ status }: { status: Verification }) {
  const info = VERIFICATION_LABEL[status];
  return (
    <span className={`badge badge-${status}`} title={info.description}>
      <span aria-hidden="true">{status === 'crossChecked' ? '✓' : status === 'commonReference' ? '◐' : status === 'pending' ? '?' : '—'}</span>
      {info.label}
    </span>
  );
}

export function LayerTag({ layer }: { layer: Layer }) {
  const info = LAYER_LABEL[layer];
  return (
    <span className={`layer layer-${layer}`} title={info.description}>
      {info.label}
    </span>
  );
}

export function ShareButton({ label = '複製這個條目的連結' }: { label?: string }) {
  const [status, setStatus] = useState('');
  const copy = async () => {
    const url = shareLink();
    try {
      await navigator.clipboard.writeText(url);
      setStatus('已複製連結。');
    } catch {
      setStatus(`瀏覽器不允許自動複製，請手動複製這個網址：${url}`);
    }
  };
  return (
    <span className="share">
      <button type="button" className="btn btn-quiet" onClick={copy}>
        {label}
      </button>
      <span className="share-status" role="status" aria-live="polite">
        {status}
      </span>
    </span>
  );
}

export function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section className="section" id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <h2 id={id ? `${id}-h` : undefined}>{title}</h2>
      {children}
    </section>
  );
}

export function Callout({ tone = 'info', title, children }: { tone?: 'info' | 'caution'; title: string; children: ReactNode }) {
  return (
    <aside className={`callout callout-${tone}`}>
      <p className="callout-title">{title}</p>
      <div>{children}</div>
    </aside>
  );
}

export function NotFoundBlock({ what }: { what: string }) {
  return (
    <div className="empty">
      <h1>找不到{what}</h1>
      <p>可能是網址輸入有誤，或本站尚未收錄。</p>
      <p className="pill-row">
        <a className="pill" href="#/">
          回到首頁
        </a>
        <a className="pill" href="#/chart">
          前往個人排圖
        </a>
      </p>
    </div>
  );
}

/** 私隱提示用的鎖頭圖示（裝飾用）。 */
export function LockIcon() {
  return (
    <svg className="lock-icon" width="16" height="18" viewBox="0 0 16 18" aria-hidden="true" focusable="false">
      <rect x="1.5" y="7.5" width="13" height="9.5" rx="2" />
      <path d="M4.5 7.5V5a3.5 3.5 0 0 1 7 0v2.5" fill="none" />
    </svg>
  );
}
