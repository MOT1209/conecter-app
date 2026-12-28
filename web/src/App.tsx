import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Pencil, Plus, Send, Share2, Smartphone, Trash2, Users } from 'lucide-react';
import QRCode from 'qrcode';
import { isSecret, newSecret } from './lib/room.ts';
import { offerCode, parseCode, redeemCode, type JoinError, type Request } from './lib/code.ts';
import { lang, switchLang, tr } from './lib/i18n.ts';
import { shrink } from './lib/shrink.ts';
import { Sources } from './Sources.tsx';
import { isFinished, type Transfer } from './lib/transfers.ts';
import { cannotDownload } from './lib/save.ts';
import { inApp, setBusyInApp, shareInApp } from './lib/native.ts';
import { GROUP_LANES, isGroup, newGroup } from './lib/group.ts';
import { PAIR_LANES } from './lib/session.ts';
import { GroupHost } from './GroupHost.tsx';
import { Row, SaveButton, Size, TextRow, useCopied } from './Rows.tsx';
import { useGroup, useMembership } from './useGroup.ts';
import { useInstall } from './lib/install.ts';
import { takeShared } from './lib/shared.ts';
import type { PairState } from './lib/pairing.ts';
import type { LinkState } from './lib/link.ts';
import { loadDevices, storeDevices, withDevice, type Device } from './lib/devices.ts';
import { disk, forget, loadKept } from './lib/disk.ts';
import { bytesIn, type Kept } from './lib/storage.ts';
import type { Presence } from '../server/presence.ts';
import { useSession, useWakeLock } from './useSession.ts';
import { usePresence } from './usePresence.ts';

type Item = File | string;

const secretFromUrl = () => {
  const hash = location.hash.slice(1);
  return isSecret(hash) || isGroup(hash) ? hash : null;
};

export function App() {
  const [secret, setSecret] = useState(secretFromUrl);
  const [invited, setInvited] = useState(secret !== null);
  const [devices, setDevices] = useState(loadDevices);
  const changeDevices = (next: Device[]) => { storeDevices(next); setDevices(next); };
  // The tab that made a group link hosts it, also after a reload; others join.
  const hosted = isGroup(secret) && sessionStorage.getItem('wasl-host') === secret ? secret : null;
  const joined = isGroup(secret) && !hosted ? secret : null;
  const membership = useMembership(joined);
  const hosting = useGroup(hosted);
  const session = useSession(isGroup(secret) ? membership.secret : secret, joined ? GROUP_LANES : PAIR_LANES, device => changeDevices(withDevice(loadDevices(), device)));
  const { state, transfers, add } = session;
  const connected = state === 'connected';
  const busy = transfers.some(t => t.status === 'active' || t.status === 'queued') || !!hosting.group.current?.busy();
  useWakeLock(connected || hosted !== null);

  const saved = devices.find(d => d.secret === secret);
  /** We tapped a saved device and it has not answered yet. */
  const [calling, setCalling] = useState(false);
  useEffect(() => { if (connected) setCalling(false); }, [connected]);
  const presence = usePresence(devices, hosted
    ? hosting.members.filter(m => m.secret && m.state !== 'connected').map(m => m.secret!)
    : calling && secret ? [secret] : [], !connected);
  const open = (device: Device, call: boolean) => {
    if (secret) session.carry();
    history.replaceState(null, '', '/');
    setCalling(call);
    setSecret(device.secret);
  };

  // A saved device calling while we are on the first page connects by itself.
  // Not once something is picked: that may be meant for someone else.
  const left = useRef<string | null>(null);
  useEffect(() => {
    if (left.current && presence[left.current] !== 'calling') left.current = null;
    const caller = devices.find(d => presence[d.secret] === 'calling' && d.secret !== left.current);
    if (!caller || secret) return;
    let stale = false;
    // With several tabs open one answers, preferably the one on screen.
    const timer = setTimeout(() => {
      const answer = () => { if (!stale) open(caller, false); };
      if (!navigator.locks) { answer(); return; }
      void navigator.locks.request('wasl-answer', { ifAvailable: true }, async lock => {
        if (!lock) return;
        answer();
        await new Promise(resolve => setTimeout(resolve, 3000));
      });
    }, document.visibilityState === 'visible' ? 0 : 700);
    return () => { stale = true; clearTimeout(timer); };
  }, [presence, devices, secret]);

  useEffect(() => {
    const onHash = () => { setSecret(secretFromUrl()); setInvited(true); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  // Closing the page interrupts the transfer, and loses what is not kept on disk.
  useEffect(() => {
    setBusyInApp(busy);
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  const start = async (items: Item[]) => {
    const small = localStorage.getItem('wasl-shrink') === '1';
    const ready = small ? await Promise.all(items.map(i => (typeof i === 'string' ? i : shrink(i)))) : items;
    if (hosted) { hosting.add(ready); return; }
    add(ready);
    if (secret) return;
    const created = newSecret();
    history.replaceState(null, '', `#${created}`);
    setInvited(false);
    setSecret(created);
  };
  /** Turn the invitation into one for several devices. */
  const widen = () => {
    const created = newGroup();
    hosting.add(session.unsent());
    sessionStorage.setItem('wasl-host', created);
    history.replaceState(null, '', `#${created}`);
    setSecret(created);
  };
  // Opened from another app's share menu.
  useEffect(() => {
    takeShared().then(items => { if (items.length) return start(items); }).catch(console.error);
  }, []);
  const leave = () => {
    if ((transfers.some(t => !isFinished(t)) || hosting.group.current?.busy()) && !confirm(tr('هناك ملفات لم يكتمل نقلها. هل تريد إنهاء الاتصال؟', 'Some items have not finished. End the connection?'))) return;
    history.replaceState(null, '', location.pathname);
    sessionStorage.removeItem('wasl-host');
    left.current = secret; // or its unanswered call would pull us right back
    setCalling(false);
    setSecret(null);
  };

  return (
    <DropArea onFiles={start}>
      <header className="top">
        <Wordmark state={!secret ? null : hosted ? (hosting.members.some(m => m.state === 'connected') ? 'connected' : 'waiting') : state} />
        {secret && <button className="btn quiet" onClick={leave}>{tr('إنهاء الاتصال', 'End')}</button>}
      </header>
      <main>
        {cannotDownload && (
          <p className="warning" role="alert">
            {tr('هذا المتصفح المدمج قد لا يحفظ الملفات. انسخ الرابط وافتحه في Chrome أو متصفح هاتفك قبل الاستلام.',
              'This in-app browser may not save files. Copy the link and open it in Chrome or your phone’s browser first.')}
          </p>
        )}
        {!secret ? (
          <Home onFiles={start} devices={devices} presence={presence} onOpen={device => open(device, true)} onChange={changeDevices} />
        ) : hosted ? (
          <GroupHost members={hosting.members} items={hosting.items} group={hosting.group.current}
            invite={
              <>
                <section className="panel invite">
                  <h2>{tr('شارك هذا الرابط مع كل من تريد', 'Share this link with everyone you want')}</h2>
                  <p>{tr('كل من يفتحه يتصل بجهازك، حتى 8 أجهزة. أبقِ هذه الصفحة مفتوحة.', 'Whoever opens it connects to this device, up to 8 devices. Keep this page open.')}</p>
                  <Invite secret={hosted} />
                </section>
                {devices.some(d => !hosting.members.some(m => m.secret === d.secret)) && (
                  <Devices devices={devices.filter(d => !hosting.members.some(m => m.secret === d.secret))} presence={presence}
                    onOpen={device => hosting.group.current?.invite(device)} title={tr('أو أضف أجهزتك المحفوظة', 'Or add your saved devices')} />
                )}
              </>
            }
            add={<Adding onFiles={start} first={hosting.items.length === 0} />} />
        ) : (
          <>
            {connected
              ? (
                <>
                  <p className="status" role="status">
                    {saved && <>{tr('متصل بجهاز', 'Connected to')} <bdi>{saved.name}</bdi>. </>}
                    {saved ? tr('أبقِ هذه الصفحة مفتوحة حتى ينتهي النقل.', 'Keep this page open until the transfer finishes.')
                      : tr('الجهازان متصلان. أبقِ هذه الصفحة مفتوحة حتى ينتهي النقل.', 'Connected. Keep this page open until the transfer finishes.')}
                  </p>
                  {!saved && !joined && <SaveDevice state={session.pairState} ask={session.askToSave} answer={session.answerSave} />}
                </>
              )
              : joined && (membership.full || !['failed', 'full', 'offline', 'linking'].includes(state)) ? <WaitForHost full={membership.full} />
              : <Connect secret={secret} state={state} invited={invited} retry={session.retry} saved={saved}>
                  <button className="btn several" onClick={widen}><Users /> {tr('إرسال إلى أكثر من جهاز', 'Send to several devices')}</button>
                  {devices.length > 0 && (
                    <Devices devices={devices} presence={presence} onOpen={device => open(device, true)}
                      title={tr('أو أرسل إلى جهاز محفوظ', 'Or send to a saved device')} />
                  )}
                </Connect>}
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
    <h1 dir="rtl" className={`wordmark ${joined ? 'joined' : 'apart'} ${state ? 'live' : ''}`} aria-label={tr('وصل', 'Wasl')}>
      <span aria-hidden="true">وصـ</span>
      <span aria-hidden="true" className="stroke">{'ـ'.repeat(12)}</span>
      <span aria-hidden="true">ـل</span>
    </h1>
  );
}

const PRESENCE: Record<Presence, string> = {
  away: tr('وصل غير مفتوح عليه', 'Wasl is not open there'),
  here: tr('جاهز الآن', 'Ready now'),
  calling: tr('يتصل بك', 'Calling you'),
};

function Devices({ title, devices, presence, onOpen, onChange }: {
  title: string; devices: Device[]; presence: Record<string, Presence>;
  onOpen: (device: Device) => void; onChange?: (devices: Device[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const rename = (device: Device) => {
    const name = prompt(tr('اسم الجهاز', 'Device name'), device.name)?.trim().slice(0, 40);
    if (name) onChange!(devices.map(d => (d === device ? { ...d, name } : d)));
  };
  const forget = (device: Device) => {
    if (confirm(tr(`حذف «${device.name}» من أجهزتك المحفوظة؟`, `Remove “${device.name}” from your saved devices?`))) {
      onChange!(devices.filter(d => d !== device));
    }
  };
  return (
    <section className="devices">
      <div className="bulk">
        <h2>{title}</h2>
        {onChange && (
          <button className="btn quiet" onClick={() => setEditing(!editing)}>{editing ? tr('تم', 'Done') : tr('تعديل', 'Edit')}</button>
        )}
      </div>
      <ul>
        {devices.map(device => {
          const state = presence[device.secret] ?? 'away';
          return (
            <li className="row" key={device.id}>
              <div className="about">
                <bdi className="name">{device.name}</bdi>
                <span className={`meta presence ${state}`}>{PRESENCE[state]}</span>
              </div>
              <div className="tools">
                {editing ? (
                  <>
                    <button className="btn icon" onClick={() => rename(device)} aria-label={`${tr('تغيير اسم', 'Rename')} ${device.name}`}><Pencil /></button>
                    <button className="btn icon" onClick={() => forget(device)} aria-label={`${tr('حذف', 'Remove')} ${device.name}`}><Trash2 /></button>
                  </>
                ) : (
                  <button className={`btn ${state === 'away' ? '' : 'primary'}`} onClick={() => onOpen(device)}
                    aria-label={`${tr('اتصال بجهاز', 'Connect to')} ${device.name}`}>{tr('اتصال', 'Connect')}</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Files from earlier visits that are incomplete or not saved yet. */
function KeptFiles() {
  const [files, setFiles] = useState<(Kept & { blob?: Blob; url?: string })[]>([]);
  useEffect(() => {
    let stale = false;
    const urls: string[] = [];
    void loadKept().then(async () => {
      const kept = await Promise.all(disk.list().filter(k => !k.saved).map(async k => {
        if (!k.done) return k;
        const blob = await disk.file(k.key).catch(() => undefined);
        if (!blob || stale) return null;
        urls.push(URL.createObjectURL(blob));
        return { ...k, blob, url: urls.at(-1) };
      }));
      if (!stale) setFiles(kept.filter(k => k !== null));
    });
    return () => { stale = true; urls.forEach(url => URL.revokeObjectURL(url)); };
  }, []);
  if (!files.length) return null;
  const drop = (file: Kept) => {
    if (!confirm(tr(`حذف «${file.name}» من وصل؟`, `Delete “${file.name}” from Wasl?`))) return;
    forget(file.key);
    setFiles(files.filter(f => f !== file));
  };
  return (
    <section className="devices">
      <h2>{tr('ملفات من مرة سابقة', 'Files from last time')}</h2>
      <ul>
        {files.map(file => (
          <li className="row" key={file.key} data-kept={file.done ? 'done' : 'partial'}>
            <div className="about">
              <bdi className="name">{file.name}</bdi>
              <span className="meta">
                {file.done ? tr('وصل ولم تحفظه بعد', 'Received, not saved yet')
                  : tr(`وصل منه ${Math.floor(bytesIn(file.have, file.size) / file.size * 100)}٪. اتصل بالمرسل ليرسل الملف نفسه، وسيكمل من هنا`,
                    `${Math.floor(bytesIn(file.have, file.size) / file.size * 100)}% received. Connect to the sender and have them send the same file to continue`)}
                {' · '}<Size bytes={file.size} />
              </span>
            </div>
            <div className="tools">
              {file.done && <SaveButton className="btn primary" transfers={[{ ...file, kept: file.key }]}>{tr('حفظ', 'Save')}</SaveButton>}
              <button className="btn icon" onClick={() => drop(file)} aria-label={`${tr('حذف', 'Delete')} ${file.name}`}><Trash2 /></button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SaveDevice({ state, ask, answer }: { state: PairState; ask: () => void; answer: (yes: boolean) => void }) {
  if (state === 'asking') {
    return (
      <div className="request" role="alert">
        <strong>{tr('يريد الطرف الآخر أن تحفظا جهازيكما، لتتصلا لاحقًا بضغطة واحدة. هل توافق؟', 'The other side wants you both to save each other, to connect with one tap next time. OK?')}</strong>
        <span className="note">{tr('وافق فقط إن كنت تعرف صاحب الجهاز. تستطيع حذفه متى شئت.', 'Agree only if you know whose device it is. You can remove it anytime.')}</span>
        <div className="actions">
          <button className="btn primary" onClick={() => answer(true)}>{tr('حفظ الجهاز', 'Save device')}</button>
          <button className="btn" onClick={() => answer(false)}>{tr('ليس الآن', 'Not now')}</button>
        </div>
      </div>
    );
  }
  if (state === 'asked') return <p className="hint" role="status">{tr('بانتظار موافقة الطرف الآخر على الحفظ…', 'Waiting for the other side to agree…')}</p>;
  if (state === 'saved') return <p className="hint" role="status">{tr('حُفظ الجهاز. ستجده في الصفحة الأولى في المرة القادمة.', 'Device saved. Find it on the first page next time.')}</p>;
  return (
    <div className="save-device">
      <button className="btn" onClick={ask}><Smartphone /> {tr('حفظ هذا الجهاز للمرات القادمة', 'Save this device for next time')}</button>
      {state === 'declined' && <p className="hint">{tr('لم يوافق الطرف الآخر على الحفظ.', 'The other side did not agree.')}</p>}
    </div>
  );
}

function Home({ onFiles, devices, presence, onOpen, onChange }: {
  onFiles: (files: Item[]) => void; devices: Device[]; presence: Record<string, Presence>;
  onOpen: (device: Device) => void; onChange: (devices: Device[]) => void;
}) {
  const { install, manual } = useInstall();
  return (
    <section className="home">
      <p className="lead">{tr('أرسل صورك وفيديوهاتك وأي ملف من جهازك إلى أي جهاز، مهما كانت المسافة.', 'Send photos, videos and any file from your device to any other, near or far.')}</p>
      {devices.length > 0 && (
        <Devices title={tr('أجهزتك', 'Your devices')} devices={devices} presence={presence} onOpen={onOpen} onChange={onChange} />
      )}
      <KeptFiles />
      <div className="actions">
        <PickFiles className="btn primary big" onFiles={onFiles}>{tr('اختيار ملفات للإرسال', 'Choose files to send')}</PickFiles>
        <button className="btn big" onClick={() => onFiles([])}>{tr('استقبال ملفات', 'Receive files')}</button>
      </div>
      <Sources onFiles={onFiles} />
      <Composer onSend={text => onFiles([text])} />
      <JoinByCode />
      <p className="note">
        {tr('يفتح الطرف الآخر رابطًا من هاتفه أو كمبيوتره، بلا تثبيت ولا حساب.',
          'The other person opens a link on their phone or computer. No install, no account.')}
      </p>
      <details>
        <summary>{tr('كيف نحمي ملفاتك', 'How your files are protected')}</summary>
        <ul>
          <li>{tr('تنتقل الملفات مشفّرة بين الجهازين، ولا تُحفظ على خادمنا.', 'Files travel encrypted between the two devices and are not stored on our server.')}</li>
          <li>{tr('لا يصل إليك أي ملف قبل أن توافق عليه. النصوص والروابط تصل مباشرة.', 'No file reaches you until you accept it. Texts and links arrive right away.')}</li>
          <li>{tr('من يملك الرابط يستطيع الاتصال بك، فأرسله لمن تريد فقط. أما الرقم القصير فيعمل مرة واحدة ولا يتصل أحد به إلا بموافقتك.', 'Anyone with the link can connect to you, so share it only with the right person. The short code works once, and only if you allow it.')}</li>
          <li>{tr('الأجهزة المحفوظة تتصل بك دون سؤال ما دامت الصفحة الأولى مفتوحة، فاحفظ أجهزة من تثق بهم فقط.', 'Saved devices connect without asking while your first page is open, so save only devices you trust.')}</li>
          <li>{tr('يتصل جهازان فقط في كل مرة، وقد يرى كل منهما عنوان شبكة الآخر (IP).', 'Only two devices connect at a time, and each may see the other’s network address (IP).')}</li>
        </ul>
      </details>
      {install && <button className="btn add" onClick={install}><Smartphone /> {tr('إضافة وصل إلى الشاشة الرئيسية', 'Add Wasl to the home screen')}</button>}
      {manual && (
        <p className="note">{tr('لفتح وصل كتطبيق: اضغط زر المشاركة في Safari، ثم «إضافة إلى الشاشة الرئيسية».', 'To open Wasl like an app: tap Share in Safari, then “Add to Home Screen”.')}</p>
      )}
      <button className="btn add" lang={lang === 'ar' ? 'en' : 'ar'} onClick={switchLang}>{tr('English', 'العربية')}</button>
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
        placeholder={tr('اكتب نصًا أو الصق رابطًا', 'Type a text or paste a link')} aria-label={tr('نص للإرسال', 'Text to send')} />
      <button className="btn" disabled={!text.trim()}><Send /> {tr('إرسال', 'Send')}</button>
    </form>
  );
}

const JOIN_ERRORS: Record<JoinError, string> = {
  unknown: tr('الرقم غير صحيح أو انتهت مدته. اكتب الرقم الظاهر الآن على الجهاز الآخر.', 'Wrong or expired code. Enter the one the other device shows now.'),
  limited: tr('محاولات كثيرة. انتظر دقيقة ثم حاول من جديد.', 'Too many tries. Wait a minute, then try again.'),
  declined: tr('لم يسمح الجهاز الآخر بالاتصال. اكتب الرقم الجديد الظاهر عليه للمحاولة.', 'The other device did not allow it. Enter its new code to try again.'),
  offline: tr('انقطع الاتصال. تحقق من الإنترنت ثم حاول من جديد.', 'Connection lost. Check your internet, then try again.'),
};

/** For when the camera is not an option. */
function JoinByCode() {
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'asking' | JoinError>('idle');
  const code = parseCode(text);
  return (
    <div>
      <form className="composer" onSubmit={event => {
        event.preventDefault();
        if (!code || state === 'asking') return;
        setState('asking');
        redeemCode(code).then(secret => { location.hash = secret; }, setState);
      }}>
        <input value={text} inputMode="numeric" autoComplete="off" maxLength={4}
          onChange={event => { setText(event.target.value); if (state !== 'asking') setState('idle'); }}
          placeholder={tr('لديك رقم من 4 خانات؟', 'Have a 4-digit code?')} aria-label={tr('رقم الاتصال', 'Connection code')} />
        <button className="btn" disabled={!code || state === 'asking'}>{tr('اتصال', 'Connect')}</button>
      </form>
      {state === 'asking' && <p className="hint" role="status">{tr('اضغط «سماح» على الجهاز الآخر…', 'Tap “Allow” on the other device…')}</p>}
      {state !== 'asking' && state !== 'idle' && <p className="hint error" role="alert">{JOIN_ERRORS[state]}</p>}
    </div>
  );
}

const PROBLEMS: Partial<Record<LinkState, [title: string, help: string]>> = {
  full: [
    tr('هذا الرابط مستخدم بين جهازين', 'Two devices are already using this link'),
    tr('اطلب من المرسل رابطًا جديدًا، أو أغلق الصفحة على الجهاز الآخر ثم أعد المحاولة.', 'Ask the sender for a new link, or close the page on the other device and try again.'),
  ],
  failed: [
    tr('تعذّر الوصول بين الجهازين', 'The devices could not reach each other'),
    tr('قد تمنع إحدى الشبكتين الاتصال المباشر. جرّب شبكة Wi-Fi أخرى أو بيانات الهاتف، ثم أعد المحاولة.', 'One of the networks may block direct connections. Try another Wi-Fi or mobile data, then try again.'),
  ],
  offline: [
    tr('لا يوجد اتصال بالإنترنت', 'No internet connection'),
    tr('تحقق من الشبكة. سيعود الاتصال تلقائيًا.', 'Check your network. Wasl reconnects on its own.'),
  ],
};

function Connect({ secret, state, invited, retry, saved, children }: {
  secret: string; state: LinkState; invited: boolean; retry: () => void; saved?: Device; children: ReactNode;
}) {
  const problem = PROBLEMS[state];
  if (problem) {
    return (
      <section className="panel" role="alert">
        <h2>{problem[0]}</h2>
        <p>{problem[1]}</p>
        {state === 'failed' && <button className="btn primary" onClick={retry}>{tr('إعادة المحاولة', 'Try again')}</button>}
        {state === 'full' && <button className="btn primary" onClick={() => location.reload()}>{tr('إعادة المحاولة', 'Try again')}</button>}
      </section>
    );
  }
  if (state === 'linking' || state === 'joining') {
    return <p className="status" role="status">{tr('جارٍ وصل الجهازين…', 'Connecting the devices…')}</p>;
  }
  // The secret of a saved device lasts, so it is never shown as a link or QR.
  if (saved) {
    return (
      <section className="panel" role="status">
        <h2>{tr('في انتظار', 'Waiting for')} <bdi>{saved.name}</bdi></h2>
        <p>{tr('افتح وصل على ذلك الجهاز، وسيتصل الجهازان وحدهما.', 'Open Wasl on that device and the two connect on their own.')}</p>
      </section>
    );
  }
  return (
    <>
    <section className="panel invite">
      <h2>{invited ? tr('في انتظار الجهاز الآخر', 'Waiting for the other device') : tr('افتح هذا الرابط على الجهاز الآخر', 'Open this link on the other device')}</h2>
      {invited
        ? <p>{tr('أبقِ هذه الصفحة مفتوحة. إن أُغلقت الصفحة على الجهاز الآخر فاطلب فتحها من جديد.', 'Keep this page open. If it was closed on the other device, ask them to open it again.')}</p>
        : <p>{tr('وجّه كاميرا الهاتف الآخر إلى الرمز، أو أرسل الرابط في أي محادثة.', 'Point the other phone’s camera at the code, or send the link in any chat.')}</p>}
      <Invite secret={secret} />
    </section>
    {!invited && children}
    </>
  );
}

/** Opened a group link, and the sender is not there yet. */
function WaitForHost({ full }: { full: boolean }) {
  return (
    <section className="panel" role="status">
      <h2>{full ? tr('اكتمل عدد الأجهزة', 'No more devices fit') : tr('في انتظار المرسل', 'Waiting for the sender')}</h2>
      <p>{full ? tr('اطلب من المرسل إزالة جهاز، ثم افتح الرابط من جديد.', 'Ask the sender to remove a device, then open the link again.')
        : tr('أبقِ هذه الصفحة مفتوحة، وسيتصل الجهازان عندما تكون صفحة المرسل مفتوحة.', 'Keep this page open. You connect once the sender’s page is open.')}</p>
    </section>
  );
}

function Code({ secret }: { secret: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  useEffect(() => offerCode(secret, { code: setCode, request: setRequest }), [secret]);
  if (request) {
    return (
      <div className="request" role="alert">
        <strong>{tr('جهاز كتب رقمك ويريد الاتصال بك. هل تسمح له؟', 'A device entered your code and wants to connect. Allow it?')}</strong>
        <div className="actions">
          <button className="btn primary" onClick={request.allow}>{tr('سماح', 'Allow')}</button>
          <button className="btn" onClick={request.decline}>{tr('رفض', 'Decline')}</button>
        </div>
      </div>
    );
  }
  return (
    <p className="code">
      {tr('أو اكتب هذا الرقم في الصفحة الأولى على الجهاز الآخر:', 'Or enter this code on the first page of the other device:')}
      <bdi>{code ?? '····'}</bdi>
    </p>
  );
}

function Invite({ secret }: { secret: string }) {
  const url = `${location.origin}/#${secret}`;
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useCopied();
  useEffect(() => {
    QRCode.toDataURL(url, { width: 480, margin: 2, color: { dark: '#0B1120', light: '#FFFFFF' } }).then(setQr);
  }, [url]);

  return (
    <>
      {qr && <img className="qr" src={qr} width={240} height={240} alt={tr('رمز QR يفتح رابط الاتصال', 'QR code that opens the link')} />}
      <Code secret={secret} />
      <input className="link" dir="ltr" readOnly value={url} aria-label={tr('رابط الاتصال', 'Connection link')} onFocus={e => e.target.select()} />
      <div className="actions">
        {(inApp || 'share' in navigator) && (
          <button className="btn primary" onClick={() => (inApp ? shareInApp(url) : navigator.share({ url }).catch(() => {}))}>
            <Share2 /> {tr('مشاركة الرابط', 'Share link')}
          </button>
        )}
        <button className="btn" onClick={() => navigator.clipboard.writeText(url).then(setCopied)}>
          {copied ? <><Check /> {tr('نُسخ الرابط', 'Link copied')}</> : <><Copy /> {tr('نسخ الرابط', 'Copy link')}</>}
        </button>
      </div>
      <p className="note">{tr('أي شخص لديه الرابط يستطيع الاتصال بك، فأرسله لمن تريد فقط.', 'Anyone with this link can connect to you, so send it only to the right person.')}</p>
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
          <span>{countFiles(offers.length)} {tr('بانتظار موافقتك', 'waiting for you')} · <Size bytes={offers.reduce((sum, t) => sum + t.size, 0)} /></span>
          <button className="btn primary" onClick={() => offers.forEach(t => accept(t.key))}>{tr('قبول الكل', 'Accept all')}</button>
        </div>
      )}
      {received.length > 1 && (
        <div className="bulk">
          <span>{tr('ملفات مستلمة:', 'Files received:')} {received.length}</span>
          <SaveButton className="btn" transfers={received}>{tr('حفظ الكل', 'Save all')}</SaveButton>
        </div>
      )}
      <ul>
        {[...transfers].reverse().map(t => (
          t.text === undefined
            ? <Row key={t.key} t={t} connected={connected} accept={accept} cancel={cancel} />
            : <TextRow key={t.key} t={t} text={t.text} connected={connected} cancel={cancel} />
        ))}
      </ul>
      {transfers.length === 0 && <p className="note">{tr('لا يوجد شيء بعد. أضف ملفات أو اكتب نصًا، أو انتظر ما يرسله الطرف الآخر.', 'Nothing here yet. Add files, type a text, or wait for the other side.')}</p>}
      <Adding onFiles={onFiles} first={transfers.length === 0} />
    </section>
  );
}

function Adding({ onFiles, first }: { onFiles: (files: Item[]) => void; first: boolean }) {
  return (
    <>
      <PickFiles className={`btn add ${first ? 'primary big' : ''}`} onFiles={onFiles}>
        <Plus /> {tr('إضافة ملفات', 'Add files')}
      </PickFiles>
      <Sources onFiles={onFiles} />
      <ShrinkOption />
      <Composer onSend={text => onFiles([text])} />
    </>
  );
}

function ShrinkOption() {
  const [on, setOn] = useState(localStorage.getItem('wasl-shrink') === '1');
  return (
    <label className="option">
      <input type="checkbox" checked={on} onChange={event => {
        setOn(event.target.checked);
        localStorage.setItem('wasl-shrink', event.target.checked ? '1' : '0');
      }} />
      {tr('تصغير الصور التي أضيفها لإرسال أسرع', 'Shrink photos I add, to send faster')}
    </label>
  );
}

const countFiles = (n: number) =>
  tr(n === 2 ? 'ملفان' : n <= 10 ? `${n} ملفات` : `${n} ملفًا`, `${n} files`);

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
    <div className={`page ${over ? 'over' : ''}`} data-drop={tr('أفلت الملفات لإرسالها', 'Drop files to send them')}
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
