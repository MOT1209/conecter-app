/** This device, a line still looking, and the one it waits for. */
export function Waiting() {
  return (
    <svg className="waiting" viewBox="0 0 240 70" aria-hidden="true">
      <rect x="8" y="6" width="34" height="58" rx="8" />
      <path d="M54 35H158" />
      <rect x="170" y="10" width="62" height="42" rx="6" />
      <path className="foot" d="M192 62h18M201 52v10" />
    </svg>
  );
}
