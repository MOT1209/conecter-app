import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, Download, File as FileIcon, FileAudio, FileImage, FileVideo, MessageSquareText, Share2, X } from 'lucide-react';
import { tr } from './lib/i18n.ts';
import { canShare, save, share, type Received } from './lib/save.ts';
import { isFinished, type Transfer } from './lib/transfers.ts';

export function TextRow({ t, text, connected, cancel }: {
  t: Transfer; text: string; connected: boolean; cancel: (key: string) => void;
}) {
  const [copied, setCopied] = useCopied();
  const incoming = t.direction === 'in';
  const status = incoming ? tr('نص من الطرف الآخر', 'Text from the other side')
    : t.status === 'offered' ? (connected ? tr('جارٍ الإرسال', 'Sending') : tr('جاهز للإرسال', 'Ready to send')) : describe(t, connected);
  return (
    <li className={`row ${t.status}`} data-status={t.status} data-direction={t.direction}>
      <span className="preview glyph"><MessageSquareText /></span>
      <div className="about">
        <p className="text" dir="auto">{text}</p>
        <span className="meta">{status}</span>
      </div>
      <div className="tools">
        {incoming && /^https?:\/\/\S+$/i.test(text) && (
          <a className="btn" href={text} target="_blank" rel="noopener noreferrer">{tr('فتح الرابط', 'Open link')}</a>
        )}
        {incoming && (
          <button className="btn primary" onClick={() => navigator.clipboard.writeText(text).then(setCopied)}>
            {copied ? <><Check /> {tr('نُسخ', 'Copied')}</> : <><Copy /> {tr('نسخ', 'Copy')}</>}
          </button>
        )}
        {!isFinished(t) && (
          <button className="btn icon" onClick={() => cancel(t.key)} aria-label={tr('إلغاء النص', 'Cancel text')}><X /></button>
        )}
      </div>
    </li>
  );
}

/** True for two seconds after the second value is called. */
export function useCopied(): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return [copied, () => setCopied(true)];
}

export function Row({ t, connected, accept, cancel }: {
  t: Transfer; connected: boolean; accept: (key: string) => void; cancel: (key: string) => void;
}) {
  const incoming = t.direction === 'in';
  const moving = t.status === 'active' || t.status === 'paused';
  const percent = t.size ? Math.floor((t.bytes / t.size) * 100) : 0;
  return (
    <li className={`row ${t.status}`} data-status={t.status} data-direction={t.direction}>
      <Preview t={t} />
      <div className="about">
        <bdi className="name">{t.name}</bdi>
        <span className="meta">{describe(t, connected)} · <Size bytes={t.size} /></span>
        {moving && (
          <>
            <progress max={t.size} value={t.bytes} aria-label={`${tr('تقدم', 'Progress of')} ${t.name}`} />
            <span className="meta">
              <bdi>{percent}%</bdi>
              {t.speed > 0 && <> · <Size bytes={t.speed} />{tr('/ث', '/s')}{remaining(t)}</>}
            </span>
          </>
        )}
      </div>
      <div className="tools">
        {incoming && t.status === 'offered' && connected && (
          <button className="btn primary" onClick={() => accept(t.key)}>{tr('قبول', 'Accept')}</button>
        )}
        {t.blob && canShare(t) && (
          <button className="btn icon" onClick={() => share([t])} aria-label={`${tr('مشاركة', 'Share')} ${t.name}`}><Share2 /></button>
        )}
        {t.blob && <SaveButton className="btn primary" transfers={[t]}>{tr('حفظ', 'Save')}</SaveButton>}
        {!isFinished(t) && (
          <button className="btn icon" onClick={() => cancel(t.key)}
            aria-label={incoming && t.status === 'offered' ? `${tr('رفض', 'Decline')} ${t.name}` : `${tr('إلغاء', 'Cancel')} ${t.name}`}>
            <X />
          </button>
        )}
      </div>
    </li>
  );
}

export function SaveButton({ transfers, className, children }: {
  transfers: Received[]; className: string; children: ReactNode;
}) {
  const [started, setStarted] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setStarted(false), 3000);
    return () => clearTimeout(timer);
  }, [started]);
  return (
    <button className={className} disabled={saving} onClick={async () => {
      setSaving(true);
      try {
        setStarted(await save(transfers) === 'downloading');
      } catch (error) {
        console.error('[save]', error);
        alert(tr('تعذّر الحفظ. تأكد من وجود مساحة كافية ومن السماح بالتخزين.', 'Could not save. Check that there is enough space and that storage is allowed.'));
      } finally {
        setSaving(false);
      }
    }}>
      {started ? <><Check /> {tr('في التنزيلات', 'In Downloads')}</> : <><Download /> {children}</>}
    </button>
  );
}

function describe(t: Transfer, connected: boolean): string {
  const incoming = t.direction === 'in';
  switch (t.status) {
    case 'offered':
      if (incoming && t.bytes > 0) {
        const percent = Math.floor((t.bytes / t.size) * 100);
        return tr(`وصل منه ${percent}٪ سابقًا. اقبله ليكمل`, `${percent}% already here. Accept to continue`);
      }
      if (incoming) return tr('بانتظار موافقتك', 'Waiting for you');
      return connected ? tr('بانتظار موافقة الطرف الآخر', 'Waiting for the other side') : tr('جاهز للإرسال', 'Ready to send');
    case 'queued': return tr('في الدور', 'Queued');
    case 'active': return incoming ? tr('جارٍ الاستلام', 'Receiving') : tr('جارٍ الإرسال', 'Sending');
    case 'paused': return tr('انقطع الاتصال، وسيُستأنف عند عودته', 'Connection lost. Resumes when it returns');
    case 'done': return incoming ? tr('اكتمل الاستلام', 'Received') : tr('وصل إلى الطرف الآخر', 'Delivered');
    case 'declined': return incoming ? tr('رفضته', 'You declined') : tr('رفضه الطرف الآخر', 'Declined by the other side');
    case 'cancelled': return tr('أُلغي', 'Cancelled');
    case 'failed':
      if (t.reason === 'space') return tr('لا توجد مساحة كافية على هذا الجهاز', 'Not enough space on this device');
      return incoming ? tr('لم يكتمل. اطلب إرساله من جديد', 'Incomplete. Ask for it again')
      : tr('تعذّرت قراءة الملف. أضفه من جديد', 'The file could not be read. Add it again');
  }
}

function remaining(t: Transfer): string {
  const seconds = (t.size - t.bytes) / t.speed;
  if (seconds < 60) return tr(' · أقل من دقيقة', ' · under a minute');
  const minutes = Math.round(seconds / 60);
  const hours = Math.round(minutes / 60);
  return minutes < 60 ? tr(` · نحو ${minutes} د`, ` · about ${minutes} min`) : tr(` · نحو ${hours} س`, ` · about ${hours} h`);
}

function Preview({ t }: { t: Transfer }) {
  const kind = t.type.split('/')[0];
  if (t.url && kind === 'image') return <img className="preview" src={t.url} alt="" />;
  if (t.url && kind === 'video') return <video className="preview wide" src={t.url} controls playsInline preload="metadata" />;
  if (t.url && kind === 'audio') return <audio className="preview wide" src={t.url} controls preload="metadata" />;
  const Icon = kind === 'image' ? FileImage : kind === 'video' ? FileVideo : kind === 'audio' ? FileAudio : FileIcon;
  return <span className="preview glyph"><Icon /></span>;
}

export function Size({ bytes }: { bytes: number }) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const power = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** power;
  return <bdi dir="ltr">{value >= 100 || power === 0 ? Math.round(value) : value.toFixed(1)} {units[power]}</bdi>;
}
