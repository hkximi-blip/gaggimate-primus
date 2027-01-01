import { useState } from 'preact/hooks';
import { FLAVOR_MARK_COLORS, FLAVOR_WHEEL } from './taste.js';

// SCA two-level flavor wheel: inner ring is the 9 SCA categories,
// clicking one expands its specific words on the outer ring (also
// listed as pills grouped by subclass below for narrow screens).
// Words and whole categories are multi-select toggles.
const SIZE = 400;
const C = SIZE / 2;
const R_CAT_IN = 56;
const R_CAT_OUT = 104;
const R_WORD_IN = 110;
const R_WORD_OUT = 156;
const R_WORD_LABEL = 172;

function polar(r, angleDeg) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}

function sectorPath(rIn, rOut, startDeg, endDeg) {
  const [x1, y1] = polar(rOut, startDeg);
  const [x2, y2] = polar(rOut, endDeg);
  const [x3, y3] = polar(rIn, endDeg);
  const [x4, y4] = polar(rIn, startDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M${x1.toFixed(1)},${y1.toFixed(1)}`,
    `A${rOut},${rOut} 0 ${large} 1 ${x2.toFixed(1)},${y2.toFixed(1)}`,
    `L${x3.toFixed(1)},${y3.toFixed(1)}`,
    `A${rIn},${rIn} 0 ${large} 0 ${x4.toFixed(1)},${y4.toFixed(1)}`,
    'Z',
  ].join(' ');
}

// Labels stay horizontal (art review: rotated labels on the left and
// bottom read upside down); position only, never rotate.
function labelPos(r, midDeg) {
  const [x, y] = polar(r, midDeg);
  return { x: x.toFixed(1), y: y.toFixed(1) };
}

const wordsOf = cat => cat.groups.flatMap(([, words]) => words);

// Miniature wheel in the history detail right column: the wheel
// itself is the flavor mark. Picked flavors show the strong art
// palette at full opacity; unselected sectors carry no fill at
// all, only the dashed skeleton (user 2026-12-30: 没选的地方用
// 虚线, and the pale lower-half wash was removed again — dashed
// only). Clicking opens the full picker. Same sector geometry as
// the picker, no labels at this size.
export function FlavorWheelMark({ selected, className = 'h-[152px] w-[152px]' }) {
  const step = 360 / FLAVOR_WHEEL.length;
  // Unselected structure recedes to a faint dashed skeleton; picked
  // sectors carry the whole mark (art redesign 2026-12-30).
  const ringDashed = {
    fill: 'none',
    stroke: 'currentColor',
    strokeOpacity: 0.1,
    strokeWidth: 2,
    strokeDasharray: '3 9',
  };
  const radialDashed = { ...ringDashed, strokeOpacity: 0.07 };
  return (
    <svg
      // Crop the empty viewBox margin so the mark itself fills its
      // box (outer ring r=170 in a 400 box left a pale margin).
      viewBox='14 14 372 372'
      className={className}
      role='img'
      aria-label={`风味轮，已选 ${selected.length} 个风味`}
    >
      <circle cx={C} cy={C} r={R_WORD_OUT + 14} {...ringDashed} />
      <circle cx={C} cy={C} r={R_CAT_OUT + 3} {...ringDashed} />
      <circle cx={C} cy={C} r={R_CAT_IN - 8} {...ringDashed} />
      {FLAVOR_WHEEL.map((cat, i) => {
        const angle = i * step;
        const [x1, y1] = polar(R_CAT_IN - 8, angle);
        const [x2, y2] = polar(R_WORD_OUT + 14, angle);
        // Right-hand radial spokes recede further: picked word
        // sectors already fan out there, so full-strength dashed
        // spokes on that side read as a dense sunburst.
        const rightSide = angle > 0 && angle < 180;
        return (
          <line
            key={`sep-${cat.label}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            {...radialDashed}
            strokeOpacity={rightSide ? 0.03 : radialDashed.strokeOpacity}
          />
        );
      })}
      {FLAVOR_WHEEL.map((cat, i) => {
        const words = wordsOf(cat);
        const wordStep = step / words.length;
        // Gap scales with sector width: a fixed 0.8deg gap ate
        // narrow many-word sectors (fruit, 18 words) down to
        // radial hairlines on the right of the wheel.
        const wordGap = Math.min(0.8, wordStep * 0.04);
        const catActive = selected.includes(cat.label);
        const hasPick = catActive || words.some(w => selected.includes(w));
        if (!hasPick) return null;
        const [outerColor, innerColor] = FLAVOR_MARK_COLORS[cat.label];
        return (
          <g
            key={cat.label}
            opacity='1'
            transform={`translate(${C} ${C}) scale(1.035) translate(${-C} ${-C})`}
            style={{ filter: 'drop-shadow(0 2px 4px rgb(0 0 0 / 0.16))' }}
          >
            {words.map((word, j) =>
              catActive || selected.includes(word) ? (
                <path
                  key={word}
                  d={sectorPath(
                    R_WORD_IN,
                    R_WORD_OUT + 14,
                    i * step + j * wordStep + wordGap,
                    i * step + (j + 1) * wordStep - wordGap,
                  )}
                  fill={outerColor}
                  fillOpacity='1'
                  stroke='var(--color-base-100)'
                  strokeOpacity='0.35'
                  strokeWidth={0.6}
                />
              ) : null,
            )}
            <path
              d={sectorPath(R_CAT_IN - 8, R_CAT_OUT, i * step + 1.2, (i + 1) * step - 1.2)}
              fill={innerColor}
              fillOpacity='1'
              stroke='var(--color-base-100)'
              strokeOpacity='0.7'
              strokeWidth={1.4}
            />
          </g>
        );
      })}
      <circle
        cx={C}
        cy={C}
        r={R_CAT_IN - 16}
        fill='var(--color-base-100)'
        stroke='currentColor'
        strokeOpacity='0.08'
        strokeWidth='2'
      />
      <text
        x={C}
        y={C + 2}
        textAnchor='middle'
        dominantBaseline='middle'
        fontSize='56'
        fontWeight='800'
        fill='currentColor'
        className='num-solid select-none'
      >
        {selected.length}
      </text>
    </svg>
  );
}

export default function FlavorWheel({ selected, onToggle }) {
  const [openLabel, setOpenLabel] = useState(() => {
    const hit = FLAVOR_WHEEL.find(
      cat => selected.includes(cat.label) || wordsOf(cat).some(w => selected.includes(w)),
    );
    return (hit || FLAVOR_WHEEL[1]).label;
  });
  const openIndex = Math.max(
    0,
    FLAVOR_WHEEL.findIndex(cat => cat.label === openLabel),
  );
  const open = FLAVOR_WHEEL[openIndex];
  const openWords = wordsOf(open);
  const catStep = 360 / FLAVOR_WHEEL.length;
  // Only the open category's outer arc is coloured, centred on that
  // category and widened enough for its words; the rest of the outer
  // ring stays nearly invisible instead of a pale empty annulus.
  const openMid = openIndex * catStep + catStep / 2;
  const wordArc = Math.min(210, Math.max(100, openWords.length * 15));
  const wordStart = openMid - wordArc / 2;
  const wordStep = wordArc / openWords.length;

  return (
    <div>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className='mx-auto w-full max-w-100'
        role='group'
        aria-label='SCA 风味轮，内圈选大类，外圈选具体风味，可多选'
      >
        {FLAVOR_WHEEL.map((cat, i) => (
          <path
            key={`outer-${cat.label}`}
            d={sectorPath(R_WORD_IN, R_WORD_OUT, i * catStep + 1.2, (i + 1) * catStep - 1.2)}
            fill={cat.color}
            fillOpacity={cat.label === openLabel ? 0.1 : 0.05}
            stroke='var(--color-base-100)'
            strokeWidth={1.5}
            className='pointer-events-none'
          />
        ))}
        {openWords.map((word, i) => {
          const start = wordStart + i * wordStep + 0.8;
          const end = wordStart + (i + 1) * wordStep - 0.8;
          const mid = (start + end) / 2;
          const active = selected.includes(word);
          return (
            <g key={word}>
              <path
                d={sectorPath(R_WORD_IN, R_WORD_OUT, start, end)}
                fill={open.color}
                fillOpacity={active ? 1 : 0.5 + (i % 3) * 0.12}
                stroke='var(--color-base-100)'
                strokeWidth={active ? 2.5 : 1.5}
                className='cursor-pointer transition-opacity'
                role='button'
                aria-pressed={active}
                aria-label={`${word}${active ? '，已选' : ''}`}
                onClick={() => onToggle(word)}
              >
                <title>{word}</title>
              </path>
              <text
                {...labelPos(R_WORD_LABEL + (wordStep < 14 && i % 2 ? 14 : 0), mid)}
                textAnchor='middle'
                dominantBaseline='middle'
                fontSize='14'
                fontWeight={active ? 700 : 500}
                fill='currentColor'
                opacity={active ? 1 : 0.8}
                className='pointer-events-none select-none'
              >
                {word}
              </text>
            </g>
          );
        })}
        {FLAVOR_WHEEL.map((cat, i) => {
          const start = i * catStep + 1.2;
          const end = (i + 1) * catStep - 1.2;
          const mid = (start + end) / 2;
          const isOpen = cat.label === openLabel;
          const hasPick =
            selected.includes(cat.label) || wordsOf(cat).some(w => selected.includes(w));
          return (
            <g key={cat.label}>
              <path
                d={sectorPath(R_CAT_IN, R_CAT_OUT, start, end)}
                fill={cat.color}
                fillOpacity={isOpen ? 1 : hasPick ? 0.75 : 0.4}
                stroke='var(--color-base-100)'
                strokeWidth={isOpen ? 3 : 1.5}
                className='cursor-pointer transition-opacity'
                role='button'
                aria-expanded={isOpen}
                aria-label={`${cat.label}大类${hasPick ? '，有已选' : ''}`}
                onClick={() => setOpenLabel(cat.label)}
              >
                <title>{cat.label}</title>
              </path>
              <text
                {...labelPos((R_CAT_IN + R_CAT_OUT) / 2, mid)}
                textAnchor='middle'
                dominantBaseline='middle'
                fontSize='15'
                fontWeight={isOpen || hasPick ? 700 : 500}
                fill='currentColor'
                opacity={isOpen || hasPick ? 1 : 0.85}
                className='pointer-events-none select-none'
              >
                {cat.label}
              </text>
            </g>
          );
        })}
        <text
          x={C}
          y={C - 16}
          textAnchor='middle'
          fontSize='15'
          fill='currentColor'
          opacity='0.7'
          className='pointer-events-none select-none'
        >
          {open.label} · 已选
        </text>
        <text
          x={C}
          y={C + 16}
          textAnchor='middle'
          fontSize='30'
          fontWeight='700'
          fill='currentColor'
          className='num-solid pointer-events-none select-none'
        >
          {selected.length}
        </text>
      </svg>

      <div className='mt-1 flex flex-wrap items-center gap-1.5'>
        <button
          type='button'
          aria-pressed={selected.includes(open.label)}
          onClick={() => onToggle(open.label)}
          className={`hoyi-pill-control min-h-11 ${
            selected.includes(open.label)
              ? 'font-semibold ring-1 ring-current/30'
              : 'bg-base-content/5 hover:bg-base-content/10'
          }`}
          style={selected.includes(open.label) ? { backgroundColor: open.color } : undefined}
        >
          整个{open.label}
        </button>
        {open.groups.map(([group, words]) => (
          <span key={group} className='flex flex-wrap items-center gap-1.5'>
            <span className='text-base-content/70 text-[13px]'>{group}</span>
            {words.map(word => {
              const active = selected.includes(word);
              return (
                <button
                  key={word}
                  type='button'
                  aria-pressed={active}
                  onClick={() => onToggle(word)}
                  className={`hoyi-pill-control min-h-11 ${
                    active
                      ? 'font-semibold ring-1 ring-current/30'
                      : 'bg-base-content/5 hover:bg-base-content/10'
                  }`}
                  style={active ? { backgroundColor: open.color } : undefined}
                >
                  {word}
                </button>
              );
            })}
          </span>
        ))}
      </div>
    </div>
  );
}
