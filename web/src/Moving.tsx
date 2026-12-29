import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { tr } from './lib/i18n.ts';
import { Size } from './Rows.tsx';
import { save } from './lib/save.ts';
import type { Transfer } from './lib/transfers.ts';

/** The whole batch at a glance: how far, how fast, how long still. */
export function Overall({ transfers, progress }: { transfers: Transfer[]; progress: number }) {
  const moving = transfers.filter(t => t.status === 'active' || t.status === 'queued' || t.status === 'paused');
  const left = moving.reduce((sum, t) => sum + t.size - t.bytes, 0);
  const speed = moving.reduce((sum, t) => sum + (t.status === 'active' ? t.speed : 0), 0);
  return (
    <div className="overall">
      <strong><bdi>{Math.floor(progress * 100)}%</bdi></strong>
      <span>
        {speed > 0 ? <><Size bytes={speed} />{tr('/ث', '/s')} · {duration(left / speed)}</> : tr('لحظة…', 'One moment…')}
      </span>
      <progress max={1} value={progress} aria-label={tr('تقدم الكل', 'Overall progress')} />
    </div>
  );
}

function duration(seconds: number): string {
  if (seconds < 60) return tr('بقي أقل من دقيقة', 'under a minute left');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return tr(`بقي نحو ${minutes} دقيقة`, `about ${minutes} min left`);
  const hours = Math.round(minutes / 60);
  return tr(`بقي نحو ${hours} ساعة`, `about ${hours} h left`);
}

/** Received pictures side by side, like in a gallery. Tapping one saves it. */
export function Gallery({ transfers }: { transfers: Transfer[] }) {
  const photos = transfers.filter(t => t.direction === 'in' && t.blob && t.url && t.type.startsWith('image/'));
  if (photos.length < 2) return null;
  return (
    <div className="gallery">
      {photos.map(t => (
        <button key={t.key} onClick={() => void save([t]).catch(console.error)} aria-label={`${tr('حفظ الصورة', 'Save picture')} ${t.name}`}>
          <img src={t.url} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
}

const PIECES = Array.from({ length: 24 }, (_, i) => i);

/** A short burst once a batch has fully crossed. */
export function Celebration({ transfers }: { transfers: Transfer[] }) {
  const pending = transfers.some(t => t.status === 'active' || t.status === 'queued' || t.status === 'paused');
  const done = transfers.filter(t => t.status === 'done' && t.text === undefined).length;
  // How many had arrived the last time nothing was on the way.
  const settled = useRef(done);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (pending) return;
    if (done > settled.current) setBurst(n => n + 1);
    settled.current = done;
  }, [pending, done]);
  if (!burst) return null;
  return (
    <div className="burst" key={burst} aria-hidden="true">
      {PIECES.map(i => <i key={i} style={{ '--i': i, '--fall': `${(i * 53) % 40 - 18}vh` } as CSSProperties} />)}
    </div>
  );
}
