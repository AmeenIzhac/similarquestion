import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';

// When new papers are added: change both lines, then everyone sees the notice once again.
const NEWS_ID = '2026-12';
const NEWS_TEXT = 'New papers added: 2025 for every exam board, and 2026 for Cambridge IGCSE.';
const SEEN_STORAGE_KEY = 'seenNews';

// Shown once per browser: on the first visit after papers were added, until it is closed or a search starts.
export function NewPapersNotice() {
  const [visible, setVisible] = useState(() => window.localStorage.getItem(SEEN_STORAGE_KEY) !== NEWS_ID);

  useEffect(() => {
    window.localStorage.setItem(SEEN_STORAGE_KEY, NEWS_ID);
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      data-testid="new-papers-notice"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        width: 'fit-content',
        margin: '0 auto 24px',
        padding: '8px 8px 8px 16px',
        backgroundColor: 'var(--color-primary-light)',
        borderRadius: 'var(--radius-md)',
        color: '#1F4E82',
        fontSize: '14px',
        fontWeight: 500,
        lineHeight: 1.45,
        textAlign: 'left',
      }}
    >
      <Sparkles size={17} style={{ flexShrink: 0 }} aria-hidden />
      <span>{NEWS_TEXT}</span>
      <button
        type="button"
        data-testid="new-papers-notice-close"
        aria-label="Close"
        onClick={() => setVisible(false)}
        style={{
          display: 'flex',
          flexShrink: 0,
          padding: '8px',
          background: 'transparent',
          border: 'none',
          borderRadius: 'var(--radius-full)',
          color: 'inherit',
          cursor: 'pointer',
        }}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
