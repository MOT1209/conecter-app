import { useState, type ReactNode } from 'react';
import { File as FileIcon, MessageSquareText, Plus, X } from 'lucide-react';
import { tr } from './lib/i18n.ts';
import { MAX_MEMBERS, type Group, type GroupView, type ItemView, type MemberView } from './lib/group.ts';
import { Pictures } from './Pictures.tsx';
import { Row, Size, TextRow } from './Rows.tsx';

/** The screen of the device sending to several others. */
export function GroupHost({ members, items, group, invite, add }: GroupView & {
  group: Group | null; invite: ReactNode; add: ReactNode;
}) {
  const [inviting, setInviting] = useState(false);
  const online = members.filter(m => m.state === 'connected').length;
  const full = members.length >= MAX_MEMBERS;
  return (
    <>
      {members.length > 0 && (
        <section className="devices members">
          <div className="bulk">
            <h2>{tr(`الأجهزة المتصلة: ${online}`, `Devices connected: ${online}`)}</h2>
          </div>
          <ul>{members.map(m => <MemberRow key={m.id} m={m} retry={() => group?.retry(m.id)} remove={() => {
            if (confirm(tr(`إزالة «${m.name}»؟ لن يصله المزيد.`, `Remove “${m.name}”? It gets nothing more.`))) group?.remove(m.id);
          }} />)}</ul>
          {full
            ? <p className="note">{tr(`اكتمل العدد: ${MAX_MEMBERS} أجهزة كحد أقصى.`, `Full: up to ${MAX_MEMBERS} devices.`)}</p>
            : (
              <button className="btn" onClick={() => setInviting(!inviting)}>
                {inviting ? tr('إخفاء الرابط', 'Hide the link') : <><Plus /> {tr('إضافة جهاز آخر', 'Add another device')}</>}
              </button>
            )}
        </section>
      )}
      {!full && (members.length === 0 || inviting) && invite}
      {members.filter(m => m.incoming.length > 0).map(m => (
        <section className="devices" key={m.id}>
          <h2>{tr('من', 'From')} <bdi>{m.name}</bdi></h2>
          <ul>
            {m.incoming.map(t => {
              const props = { t, connected: m.state === 'connected', cancel: (key: string) => group?.cancel(m.id, key) };
              return t.text === undefined
                ? <Row key={t.key} {...props} accept={key => group?.accept(m.id, key)} />
                : <TextRow key={t.key} {...props} text={t.text} />;
            })}
          </ul>
        </section>
      ))}
      <section className="transfers">
        <h2>{tr('ما ترسله للجميع', 'Sent to everyone')}</h2>
        {items.length === 0 && <p className="note">{tr('أضف ملفات أو اكتب نصًا، وسيصل إلى كل الأجهزة.', 'Add files or type a text. Every device gets it.')}</p>}
        <ul>{items.filter(i => !i.cancelled).reverse().map(i => <ItemRow key={i.index} i={i} cancel={() => group?.cancelItem(i.index)} />)}</ul>
        {add}
      </section>
    </>
  );
}

function MemberRow({ m, retry, remove }: { m: MemberView; retry: () => void; remove: () => void }) {
  const connected = m.state === 'connected';
  const moving = m.bytes > 0 && m.bytes < m.size;
  return (
    <li className="row" data-member={m.state}>
      <div className="about">
        <bdi className="name">{m.name}</bdi>
        <span className={`meta presence ${connected ? 'here' : ''}`}>{describe(m)}</span>
        {connected && m.check && !m.secret && <Pictures code={m.check} />}
        {moving && (
          <>
            <progress max={m.size} value={m.bytes} aria-label={`${tr('تقدم', 'Progress of')} ${m.name}`} />
            <span className="meta">
              <bdi>{Math.floor(m.bytes / m.size * 100)}%</bdi>
              {m.speed > 0 && <> · <Size bytes={m.speed} />{tr('/ث', '/s')}</>}
            </span>
          </>
        )}
      </div>
      <div className="tools">
        {m.state === 'failed' && <button className="btn" onClick={retry}>{tr('إعادة المحاولة', 'Try again')}</button>}
        <button className="btn icon" onClick={remove} aria-label={`${tr('إزالة', 'Remove')} ${m.name}`}><X /></button>
      </div>
    </li>
  );
}

function describe(m: MemberView): string {
  switch (m.state) {
    case 'connected':
      if (m.count === 0) return tr('متصل', 'Connected');
      if (m.done === m.count) return tr('وصله كل شيء', 'Has everything');
      if (m.waiting && m.speed === 0) return tr('بانتظار موافقته', 'Waiting for them to accept');
      return tr(`وصله ${m.done} من ${m.count}`, `Has ${m.done} of ${m.count}`);
    case 'waiting': return m.secret ? tr('افتح وصل عليه ليتصل', 'Open Wasl there to connect')
      : tr('أُغلقت الصفحة عليه. سيكمل عند عودته', 'Page closed there. Continues when it returns');
    case 'failed': return tr('تعذّر الوصول إليه', 'Could not be reached');
    case 'full': return tr('مفتوح في مكان آخر', 'Open somewhere else');
    case 'offline': return tr('لا يوجد اتصال بالإنترنت', 'No internet connection');
    default: return tr('جارٍ الاتصال', 'Connecting');
  }
}

function ItemRow({ i, cancel }: { i: ItemView; cancel: () => void }) {
  const name = i.name || tr('النص', 'text');
  return (
    <li className="row" data-item={i.count > 0 && i.done === i.count ? 'done' : 'pending'}>
      <span className="preview glyph">{i.text === undefined ? <FileIcon /> : <MessageSquareText />}</span>
      <div className="about">
        {i.text === undefined ? <bdi className="name">{i.name}</bdi> : <p className="text" dir="auto">{i.text}</p>}
        <span className="meta">
          {i.count === 0 ? tr('جاهز للإرسال', 'Ready to send') : tr(`وصل إلى ${i.done} من ${i.count}`, `Delivered to ${i.done} of ${i.count}`)}
          {i.declined > 0 && tr(` · رفضه ${i.declined}`, ` · declined by ${i.declined}`)}
          {i.text === undefined && <> · <Size bytes={i.size} /></>}
        </span>
        {i.bytes > 0 && i.bytes < i.size * i.count && (
          <progress max={i.size * i.count} value={i.bytes} aria-label={`${tr('تقدم', 'Progress of')} ${name}`} />
        )}
      </div>
      <div className="tools">
        {(i.count === 0 || i.done < i.count) && (
          <button className="btn icon" onClick={cancel} aria-label={`${tr('إلغاء', 'Cancel')} ${name}`}><X /></button>
        )}
      </div>
    </li>
  );
}
