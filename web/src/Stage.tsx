import { tr } from './lib/i18n.ts';

/** Sky, far hill. Three small landscapes stand in for someone's photos. */
const SCENES = [['#FFB86B', '#E4572E', '#5B2A3C'], ['#8FD3F4', '#3A7BD5', '#1F4D3A'], ['#F6D365', '#F08A5D', '#3D5A45']];

function Photo({ scene, x, y, w, h }: { scene: number; x: number; y: number; w: number; h: number }) {
  return (
    <svg x={x} y={y} width={w} height={h} viewBox="0 0 100 70" preserveAspectRatio="xMidYMid slice">
      <rect width="100" height="70" rx="6" fill={`url(#sky${scene})`} />
      <circle cx="70" cy="24" r="10" fill="#fff" opacity=".85" />
      <path d="M0 58L28 34L48 54L66 42L100 62V64Q100 70 94 70H6Q0 70 0 64Z" fill={SCENES[scene][2]} />
    </svg>
  );
}

/** Photos on their way from a phone to a computer. */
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
        <g className="device">
          <path className="solid" d="M160 348H244L262 392H142Z" />
          <rect className="body" x="33" y="85" width="338" height="260" rx="16" />
          <Photo scene={1} x={52} y={104} w={146} h={102} /><Photo scene={2} x={206} y={104} w={146} h={102} />
          <Photo scene={0} x={52} y={214} w={146} h={102} />
          <rect className="body" x="398" y="208" width="162" height="352" rx="32" />
          <Photo scene={0} x={413} y={240} w={132} h={95} /><Photo scene={2} x={413} y={343} w={132} h={95} />
          <Photo scene={1} x={413} y={446} w={132} h={95} />
        </g>
        <g className="flying">
          <g transform="rotate(-8 328 483)">
            <rect x="260" y="434" width="136" height="100" rx="14" fill="#fff" />
            <Photo scene={0} x={266} y={440} w={124} h={88} />
          </g>
        </g>
        <g className="chip">
          <rect x="68" y="470" width="166" height="50" rx="16" />
          <text x="151" y="501" textAnchor="middle" direction={tr('rtl', 'ltr') as 'rtl' | 'ltr'}>
            <tspan className="done">✓ {tr('وصلت', 'Arrived:')} </tspan>{tr('12 صورة', '12 photos')}
          </text>
        </g>
      </svg>
    </div>
  );
}
