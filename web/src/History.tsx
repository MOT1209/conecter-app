import { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { lang, tr } from './lib/i18n.ts';
import { clearHistory, loadHistory } from './lib/history.ts';
import { Size } from './Rows.tsx';

const when = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

export function History() {
  const [entries, setEntries] = useState(loadHistory);
  const [all, setAll] = useState(false);
  if (!entries.length) return null;
  return (
    <details className="fold">
      <summary>{tr('سجل الملفات', 'File history')} <span className="count">{entries.length}</span></summary>
      <p className="note">{tr('أسماء ما أرسلته واستلمته. محفوظة على هذا الجهاز فقط.', 'Names of what you sent and received. Kept on this device only.')}</p>
      <ul className="log">
        {(all ? entries : entries.slice(0, 8)).map((e, i) => (
          <li key={i}>
            {e.out ? <ArrowUpFromLine aria-label={tr('أُرسل', 'Sent')} /> : <ArrowDownToLine aria-label={tr('استُلم', 'Received')} />}
            <bdi className="name">{e.name}</bdi>
            <span className="meta"><Size bytes={e.size} /> · {when.format(e.at)}</span>
          </li>
        ))}
      </ul>
      <div className="actions">
        {!all && entries.length > 8 && <button className="btn" onClick={() => setAll(true)}>{tr('عرض الكل', 'Show all')}</button>}
        <button className="btn quiet" onClick={() => {
          if (!confirm(tr('مسح السجل؟ الملفات نفسها لا تُحذف.', 'Clear the history? The files themselves stay.'))) return;
          clearHistory();
          setEntries([]);
        }}>{tr('مسح السجل', 'Clear history')}</button>
      </div>
    </details>
  );
}
