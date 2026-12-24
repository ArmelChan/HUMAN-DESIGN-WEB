import { useState, type ReactNode } from 'react';
import { shareLink } from '../lib/router';
import { LAYER_LABEL, VERIFICATION_LABEL, type Layer, type Verification } from '../data/sources';
import type { GateSource } from '../lib/chart';

/**
 * 個人排圖中閘門顏色的意思。用字與圖例、詞彙表「人格／設計」及人生角色頁一致，
 * 「意識面／潛意識面」是體系的稱呼，不是心理學結論。
 */
export const SOURCE_INFO: Record<GateSource, { label: string; colour: string; meaning: string }> = {
  personality: { label: '人格', colour: '深色', meaning: '人格（體系稱為意識面）：出生時刻的星體位置' },
  design: { label: '設計', colour: '紅色', meaning: '設計（體系稱為潛意識面）：太陽回推 88° 的時刻，約出生前三個月' },
  both: { label: '人格與設計', colour: '紅底深色虛線', meaning: '人格與設計兩個時刻的星體都落在這個閘門' },
};

/** 與圖例相同的小線段，標示閘門來自人格、設計或兩者（裝飾用，文字另有說明）。 */
export function SourceSwatch({ source }: { source: GateSource }) {
  return (
    <svg className="source-swatch" width="26" height="12" viewBox="0 0 26 12" aria-hidden="true" focusable="false">
      {source === 'both' ? (
        <>
          <line x1="2" y1="6" x2="24" y2="6" className="lg-line-both-base" />
          <line x1="2" y1="6" x2="24" y2="6" className="lg-line-both-dash" />
        </>
      ) : (
        <line x1="2" y1="6" x2="24" y2="6" className={source === 'design' ? 'lg-line-design' : 'lg-line-on'} />
      )}
    </svg>
  );
}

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
