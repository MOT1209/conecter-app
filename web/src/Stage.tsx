import type { CSSProperties } from 'react';
import { tr } from './lib/i18n.ts';

/** Sky, sky below, near hill. Small landscapes stand in for someone's photos. */
const SCENES = [['#FFB86B', '#E4572E', '#5B2A3C'], ['#8FD3F4', '#3A7BD5', '#1F4D3A'], ['#F6D365', '#F08A5D', '#3D5A45']];

/** Where each photo starts on the phone, and where it lands on the computer. */
const PHOTOS = [
  { scene: 0, from: [413, 240], to: [52, 104] },
  { scene: 2, from: [413, 343], to: [206, 104] },
  { scene: 1, from: [413, 446], to: [52, 214] },
];

function Photo({ scene, x, y, w, h }: { scene: number; x: number; y: number; w: number; h: number }) {
  return (
    <svg x={x} y={y} width={w} height={h} viewBox="0 0 100 70" preserveAspectRatio="xMidYMid slice">
      <rect width="100" height="70" rx="6" fill={`url(#sky${scene})`} />
      <circle cx="70" cy="24" r="10" fill="#fff" opacity=".85" />
      <path d="M0 58L28 34L48 54L66 42L100 62V64Q100 70 94 70H6Q0 70 0 64Z" fill={SCENES[scene][2]} />
    </svg>
  );
}

/** Photos cross from a phone to a computer, one after another. */
export function Stage() {
  return (
    <div className="stage" aria-hidden="true">
      <svg viewBox="0 0 592 600" direction="ltr">
        <defs>
          {SCENES.map(([top, bottom], i) => (
            <linearGradient key={top} id={`sky${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor={top} /><stop offset="1" stopColor={bottom} />
            </linearGradient>
          ))}
        </defs>
        <path className="way" d="M400 500C300 505 210 470 205 392" />
        <path className="solid" d="M160 348H244L262 392H142Z" />
        <rect className="body" x="33" y="85" width="338" height="260" rx="16" />
        <rect className="body" x="398" y="208" width="162" height="352" rx="32" />
        {PHOTOS.map(({ scene, from }) => <Photo key={scene} scene={scene} x={from[0]} y={from[1]} w={132} h={95} />)}
        {PHOTOS.map(({ scene, from, to }, i) => (
          <g key={scene} className="travel" style={{ '--x': `${from[0] - to[0]}px`, '--y': `${from[1] - to[1]}px`, animationDelay: `${0.5 + i * 0.7}s` } as CSSProperties}>
            <Photo scene={scene} x={to[0]} y={to[1]} w={146} h={102} />
          </g>
        ))}
        <g className="chip">
          <rect x="68" y="470" width="166" height="50" rx="16" />
          <text x="151" y="501" textAnchor="middle" direction={tr('rtl', 'ltr') as 'rtl' | 'ltr'}>
            <tspan className="done">✓ {tr('وصلت', 'Arrived:')} </tspan>{tr('3 صور', '3 photos')}
          </text>
        </g>
        <g className="drop">
          <rect x="12" y="12" width="568" height="576" rx="28" />
          <text x="296" y="306" textAnchor="middle" direction={tr('rtl', 'ltr') as 'rtl' | 'ltr'}>{tr('أفلتها هنا', 'Drop them here')}</text>
        </g>
      </svg>
    </div>
  );
}
