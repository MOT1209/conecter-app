import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Download, File as FileIcon, FileAudio, FileImage, FileVideo, MessageSquareText, Plus, Send, Share2, Smartphone, X } from 'lucide-react';
import QRCode from 'qrcode';
import { isSecret, newSecret } from './lib/room.ts';
import { isFinished, type Transfer } from './lib/transfers.ts';
import { cannotDownload, canShare, save, share } from './lib/save.ts';
import { useInstall } from './lib/install.ts';
import { takeShared } from './lib/shared.ts';
import type { LinkState } from './lib/link.ts';
import { useSession, useWakeLock } from './useSession.ts';

type Item = File | string;

const secretFromUrl = () => {
  const hash = location.hash.slice(1);
  return isSecret(hash) ? hash : null;
};

export function App() {
  const [secret, setSecret] = useState(secretFromUrl);
  const [invited, setInvited] = useState(secret !== null);
  const session = useSession(secret);
  const { state, transfers, add } = session;
  const connected = state === 'connected';
  const busy = transfers.some(t => t.status === 'active' || t.status === 'queued');
  useWakeLock(connected);

  useEffect(() => {
    const onHash = () => { setSecret(secretFromUrl()); setInvited(true); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  // Closing the page ends the transfer, and unsaved files go with it.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  const start = (items: Item[]) => {
    add(items);
    if (secret) return;
    const created = newSecret();
    history.replaceState(null, '', `#${created}`);
    setInvited(false);
    setSecret(created);
  };
  // Opened from another app's share menu.
  useEffect(() => {
    takeShared().then(items => { if (items.length) start(items); }).catch(console.error);
  }, []);
  const leave = () => {
    if (transfers.some(t => !isFinished(t)) && !confirm('هناك ملفات لم يكتمل نقلها. هل تريد إنهاء الاتصال؟')) return;
    history.replaceState(null, '', location.pathname);
    setSecret(null);
  };

  return (
    <DropArea onFiles={start}>
      <header className="top">
        <Wordmark state={secret ? state : null} />
        {secret && <button className="btn quiet" onClick={leave}>إنهاء الاتصال</button>}
      </header>
      <main>
        {cannotDownload && (
          <p className="warning" role="alert">
            هذا المتصفح المدمج قد لا يحفظ الملفات. انسخ الرابط وافتحه في Chrome أو متصفح هاتفك قبل الاستلام.
          </p>
        )}
        {!secret ? <Home onFiles={start} /> : (
          <>
            {connected
              ? <p className="status" role="status">الجهازان متصلان. أبقِ هذه الصفحة مفتوحة حتى ينتهي النقل.</p>
              : <Connect secret={secret} state={state} invited={invited} retry={session.retry} />}
            {(connected || transfers.length > 0) && <TransferList {...session} connected={connected} onFiles={start} />}
          </>
        )}
      </main>
    </DropArea>
  );
}

/**
 * The name means "link", and Arabic writes it as one. While the two devices are
 * apart its connecting stroke is broken; when they meet, the stroke closes.
 */
function Wordmark({ state }: { state: LinkState | null }) {
  const joined = state === null || state === 'connected';
  return (
    <h1 className={`wordmark ${joined ? 'joined' : 'apart'} ${state ? 'live' : ''}`} aria-label="وصل">
      <span aria-hidden="true">وصـ</span>
      <span aria-hidden="true" className="stroke">{'ـ'.repeat(12)}</span>
      <span aria-hidden="true">ـل</span>
    </h1>
  );
}

function Home({ onFiles }: { onFiles: (files: Item[]) => void }) {
  const { install, manual } = useInstall();
  return (
    <section className="home">
      <p className="lead">أرسل صورك وفيديوهاتك وأي ملف من جهازك إلى أي جهاز، مهما كانت المسافة.</p>
      <div className="actions">
        <PickFiles className="btn primary big" onFiles={onFiles}>اختيار ملفات للإرسال</PickFiles>
        <button className="btn big" onClick={() => onFiles([])}>استقبال ملفات</button>
      </div>
      <Composer onSend={text => onFiles([text])} />
      <p className="note">
        يفتح الطرف الآخر رابطًا من هاتفه أو كمبيوتره، بلا تثبيت ولا حساب.
        تنتقل الملفات مشفّرة بين الجهازين ولا تُحفظ على أي خادم.
      </p>
      {install && <button className="btn add" onClick={install}><Smartphone /> إضافة وصل إلى الشاشة الرئيسية</button>}
      {manual && (
        <p className="note">لفتح وصل كتطبيق: اضغط زر المشاركة في Safari، ثم «إضافة إلى الشاشة الرئيسية».</p>
      )}
    </section>
  );
}

function Composer({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="composer" onSubmit={event => {
      event.preventDefault();
      if (!text.trim()) return;
      onSend(text.trim());
      setText('');
    }}>
      <textarea rows={1} dir="auto" value={text} onChange={event => setText(event.target.value)}
        placeholder="اكتب نصًا أو الصق رابطًا" aria-label="نص للإرسال" />
      <button className="btn" disabled={!text.trim()}><Send /> إرسال</button>
    </form>
  );
}

const PROBLEMS: Partial<Record<LinkState, [title: string, help: string]>> = {
  full: ['هذا الرابط مستخدم بين جهازين', 'اطلب من المرسل رابطًا جديدًا، أو أغلق الصفحة على الجهاز الآخر ثم أعد المحاولة.'],
  failed: ['تعذّر الوصول بين الجهازين', 'قد تمنع إحدى الشبكتين الاتصال المباشر. جرّب شبكة Wi-Fi أخرى أو بيانات الهاتف، ثم أعد المحاولة.'],
  offline: ['لا يوجد اتصال بالإنترنت', 'تحقق من الشبكة. سيعود الاتصال تلقائيًا.'],
};

function Connect({ secret, state, invited, retry }: {
  secret: string; state: LinkState; invited: boolean; retry: () => void;
}) {
  const problem = PROBLEMS[state];
  if (problem) {
    return (
      <section className="panel" role="alert">
        <h2>{problem[0]}</h2>
        <p>{problem[1]}</p>
        {state === 'failed' && <button className="btn primary" onClick={retry}>إعادة المحاولة</button>}
        {state === 'full' && <button className="btn primary" onClick={() => location.reload()}>إعادة المحاولة</button>}
      </section>
    );
  }
  if (state === 'linking' || state === 'joining') {
    return <p className="status" role="status">جارٍ وصل الجهازين…</p>;
  }
  return (
    <section className="panel invite">
      <h2>{invited ? 'في انتظار الجهاز الآخر' : 'افتح هذا الرابط على الجهاز الآخر'}</h2>
      {invited
        ? <p>أبقِ هذه الصفحة مفتوحة. إن أُغلقت الصفحة على الجهاز الآخر فاطلب فتحها من جديد.</p>
        : <p>وجّه كاميرا الهاتف الآخر إلى الرمز، أو أرسل الرابط في أي محادثة.</p>}
      <Invite url={`${location.origin}/#${secret}`} />
    </section>
  );
}

function Invite({ url }: { url: string }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useCopied();
  useEffect(() => {
    QRCode.toDataURL(url, { width: 480, margin: 2, color: { dark: '#0B1120', light: '#FFFFFF' } }).then(setQr);
  }, [url]);

  return (
    <>
      {qr && <img className="qr" src={qr} width={240} height={240} alt="رمز QR يفتح رابط الاتصال" />}
      <input className="link" dir="ltr" readOnly value={url} aria-label="رابط الاتصال" onFocus={e => e.target.select()} />
      <div className="actions">
        {'share' in navigator && (
          <button className="btn primary" onClick={() => navigator.share({ url }).catch(() => {})}>
            <Share2 /> مشاركة الرابط
          </button>
        )}
        <button className="btn" onClick={() => navigator.clipboard.writeText(url).then(setCopied)}>
          {copied ? <><Check /> نُسخ الرابط</> : <><Copy /> نسخ الرابط</>}
        </button>
      </div>
      <p className="note">أي شخص لديه الرابط يستطيع الاتصال بك، فأرسله لمن تريد فقط.</p>
    </>
  );
}

function TransferList({ transfers, accept, cancel, connected, onFiles }: {
  transfers: Transfer[]; accept: (key: string) => void; cancel: (key: string) => void;
  connected: boolean; onFiles: (files: Item[]) => void;
}) {
  const offers = transfers.filter(t => t.direction === 'in' && t.status === 'offered');
  const received = transfers.filter(t => t.blob);
  return (
    <section className="transfers">
      {offers.length > 1 && connected && (
        <div className="bulk">
          <span>{countFiles(offers.length)} بانتظار موافقتك · <Size bytes={offers.reduce((sum, t) => sum + t.size, 0)} /></span>
          <button className="btn primary" onClick={() => offers.forEach(t => accept(t.key))}>قبول الكل</button>
        </div>
      )}
      {received.length > 1 && (
        <div className="bulk">
          <span>ملفات مستلمة: {received.length}</span>
          <SaveButton className="btn" transfers={received}>حفظ الكل</SaveButton>
        </div>
      )}
      <ul>
        {[...transfers].reverse().map(t => (
          t.text === undefined
            ? <Row key={t.key} t={t} connected={connected} accept={accept} cancel={cancel} />
            : <TextRow key={t.key} t={t} text={t.text} connected={connected} cancel={cancel} />
        ))}
      </ul>
      {transfers.length === 0 && <p className="note">لا يوجد شيء بعد. أضف ملفات أو اكتب نصًا، أو انتظر ما يرسله الطرف الآخر.</p>}
      <PickFiles className={`btn add ${transfers.length === 0 ? 'primary big' : ''}`} onFiles={onFiles}>
        <Plus /> إضافة ملفات
      </PickFiles>
      <Composer onSend={text => onFiles([text])} />
    </section>
  );
}

function TextRow({ t, text, connected, cancel }: {
  t: Transfer; text: string; connected: boolean; cancel: (key: string) => void;
}) {
  const [copied, setCopied] = useCopied();
  const incoming = t.direction === 'in';
  const status = incoming ? 'نص من الطرف الآخر'
    : t.status === 'offered' ? (connected ? 'جارٍ الإرسال' : 'جاهز للإرسال') : describe(t, connected);
  return (
    <li className={`row ${t.status}`} data-status={t.status} data-direction={t.direction}>
      <span className="preview glyph"><MessageSquareText /></span>
      <div className="about">
        <p className="text" dir="auto">{text}</p>
        <span className="meta">{status}</span>
      </div>
      <div className="tools">
        {incoming && /^https?:\/\/\S+$/i.test(text) && (
          <a className="btn" href={text} target="_blank" rel="noopener noreferrer">فتح الرابط</a>
        )}
        {incoming && (
          <button className="btn primary" onClick={() => navigator.clipboard.writeText(text).then(setCopied)}>
            {copied ? <><Check /> نُسخ</> : <><Copy /> نسخ</>}
          </button>
        )}
        {!isFinished(t) && (
          <button className="btn icon" onClick={() => cancel(t.key)} aria-label="إلغاء النص"><X /></button>
        )}
      </div>
    </li>
  );
}

/** True for two seconds after the second value is called. */
function useCopied(): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return [copied, () => setCopied(true)];
}

function Row({ t, connected, accept, cancel }: {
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
            <progress max={t.size} value={t.bytes} aria-label={`تقدم ${t.name}`} />
            <span className="meta">
              <bdi>{percent}%</bdi>
              {t.speed > 0 && <> · <Size bytes={t.speed} />/ث{remaining(t)}</>}
            </span>
          </>
        )}
      </div>
      <div className="tools">
        {incoming && t.status === 'offered' && connected && (
          <button className="btn primary" onClick={() => accept(t.key)}>قبول</button>
        )}
        {t.blob && canShare(t) && (
          <button className="btn icon" onClick={() => share([t])} aria-label={`مشاركة ${t.name}`}><Share2 /></button>
        )}
        {t.blob && <SaveButton className="btn primary" transfers={[t]}>حفظ</SaveButton>}
        {!isFinished(t) && (
          <button className="btn icon" onClick={() => cancel(t.key)}
            aria-label={incoming && t.status === 'offered' ? `رفض ${t.name}` : `إلغاء ${t.name}`}>
            <X />
          </button>
        )}
      </div>
    </li>
  );
}

function SaveButton({ transfers, className, children }: {
  transfers: Transfer[]; className: string; children: ReactNode;
}) {
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setStarted(false), 3000);
    return () => clearTimeout(timer);
  }, [started]);
  return (
    <button className={className} onClick={async () => setStarted(await save(transfers) === 'downloading')}>
      {started ? <><Check /> في التنزيلات</> : <><Download /> {children}</>}
    </button>
  );
}

function describe(t: Transfer, connected: boolean): string {
  const incoming = t.direction === 'in';
  switch (t.status) {
    case 'offered':
      if (incoming) return 'بانتظار موافقتك';
      return connected ? 'بانتظار موافقة الطرف الآخر' : 'جاهز للإرسال';
    case 'queued': return 'في الدور';
    case 'active': return incoming ? 'جارٍ الاستلام' : 'جارٍ الإرسال';
    case 'paused': return 'انقطع الاتصال، وسيُستأنف عند عودته';
    case 'done': return incoming ? 'اكتمل الاستلام' : 'وصل إلى الطرف الآخر';
    case 'declined': return incoming ? 'رفضته' : 'رفضه الطرف الآخر';
    case 'cancelled': return 'أُلغي';
    case 'failed': return incoming ? 'لم يكتمل. اطلب إرساله من جديد' : 'تعذّرت قراءة الملف. أضفه من جديد';
  }
}

const countFiles = (n: number) => (n === 2 ? 'ملفان' : n <= 10 ? `${n} ملفات` : `${n} ملفًا`);

function remaining(t: Transfer): string {
  const seconds = (t.size - t.bytes) / t.speed;
  if (seconds < 60) return ' · أقل من دقيقة';
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? ` · نحو ${minutes} د` : ` · نحو ${Math.round(minutes / 60)} س`;
}

function Preview({ t }: { t: Transfer }) {
  const kind = t.type.split('/')[0];
  if (t.url && kind === 'image') return <img className="preview" src={t.url} alt="" />;
  if (t.url && kind === 'video') return <video className="preview wide" src={t.url} controls playsInline preload="metadata" />;
  if (t.url && kind === 'audio') return <audio className="preview wide" src={t.url} controls preload="metadata" />;
  const Icon = kind === 'image' ? FileImage : kind === 'video' ? FileVideo : kind === 'audio' ? FileAudio : FileIcon;
  return <span className="preview glyph"><Icon /></span>;
}

function Size({ bytes }: { bytes: number }) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const power = bytes < 1 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** power;
  return <bdi dir="ltr">{value >= 100 || power === 0 ? Math.round(value) : value.toFixed(1)} {units[power]}</bdi>;
}

function PickFiles({ onFiles, className, children }: {
  onFiles: (files: Item[]) => void; className: string; children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => input.current!.click()}>{children}</button>
      <input ref={input} type="file" multiple hidden onChange={event => {
        const files = [...event.target.files ?? []];
        event.target.value = ''; // so the same file can be picked again
        if (files.length) onFiles(files);
      }} />
    </>
  );
}

function DropArea({ onFiles, children }: { onFiles: (files: Item[]) => void; children: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div className={`page ${over ? 'over' : ''}`}
      onDragOver={event => { event.preventDefault(); setOver(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false); }}
      onDrop={event => {
        event.preventDefault();
        setOver(false);
        // A dropped folder shows up as an unreadable entry; only take files.
        const files = [...event.dataTransfer.items]
          .filter(item => item.kind === 'file' && !item.webkitGetAsEntry()?.isDirectory)
          .map(item => item.getAsFile())
          .filter(file => file !== null);
        if (files.length) onFiles(files);
      }}>
      {children}
    </div>
  );
}
