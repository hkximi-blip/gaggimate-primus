import { detectChanneling } from '../utils/channeling.js';

// Channeling badge (local rules): suspect shows the numeric
// evidence, steady shows 未检出明显通道, insufficient data shows
// nothing at all.
export function ChannelBadge({ samples, className = '' }) {
  const result = detectChanneling(samples);
  if (!result) return null;
  if (!result.suspect) {
    return (
      <span
        className={`hoyi-pill px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${className}`}
        style={{
          color: 'var(--color-success, #3f7a5c)',
          border: '1px solid rgba(63, 122, 92, 0.4)',
          backgroundColor: 'rgba(63, 122, 92, 0.1)',
        }}
        title={result.evidence.join('；')}
      >
        ✓ 未检出明显通道
      </span>
    );
  }
  return (
    <span
      className={`hoyi-pill max-w-full px-3 py-1.5 text-center text-xs leading-relaxed font-semibold whitespace-normal ${className}`}
      style={{
        color: '#b45309',
        border: '1px solid rgba(180, 83, 9, 0.45)',
        backgroundColor: 'rgba(180, 83, 9, 0.12)',
      }}
      title={result.evidence.join('；')}
    >
      ⚠ 疑似通道 · {result.evidence.join(' · ')}
    </span>
  );
}
