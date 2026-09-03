// Shared display formatters. One definition so the dashboard, history and
// transfer card never drift on units or thresholds.

/** Bytes → "1.8 GB" / "340 MB" / "5 KB" / "820 B". */
export function fmtSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(0)} KB`;
  return `${Math.round(bytes)} B`;
}

/** MB/s → "28.4 م.ب/ث"; non-positive speed → "—". */
export function fmtSpeed(mbPerSec: number): string {
  if (!Number.isFinite(mbPerSec) || mbPerSec <= 0) return '—';
  return `${mbPerSec.toFixed(1)} م.ب/ث`;
}

/** Seconds remaining → "12 ث" / "3:05" / "1:02:40"; unknown → "—". */
export function fmtDuration(secs: number | null): string {
  if (secs === null || !Number.isFinite(secs) || secs < 0) return '—';
  const s = Math.round(secs);
  if (s < 60) return `${s} ث`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}:${String(rem).padStart(2, '0')}`;
  const h = Math.floor(m / 60);
  return `${h}:${String(m % 60).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/** ETA in seconds from remaining bytes and MB/s throughput; null if unknown. */
export function etaSeconds(fileSize: number, progress: number, mbPerSec: number): number | null {
  if (!Number.isFinite(mbPerSec) || mbPerSec <= 0) return null;
  const remaining = Math.max(0, fileSize * (1 - progress));
  return remaining / (mbPerSec * 1e6);
}
