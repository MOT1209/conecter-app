import { useEffect, useState } from 'react';
import { Check, Clipboard, Download, FileImage, Globe, Images, Monitor, ScanLine, Smartphone, Wifi } from 'lucide-react';
import { tr } from './lib/i18n.ts';

const REPOSITORY = 'https://github.com/MOT1209/conecter-app';
const system = /Android/.test(navigator.userAgent) ? 'android' : /Windows/.test(navigator.userAgent) ? 'windows' : null;

/** Everything below the tool itself, for people meeting Wasl for the first time. */
export function Landing() {
  return (
    <>
      <Steps />
      <Apps />
      <Questions />
      <footer className="footer">
        <span>{tr('وصل. ملفاتك من جهاز إلى جهاز.', 'Wasl. Your files, device to device.')}</span>
        <a href={REPOSITORY} target="_blank" rel="noopener noreferrer">{tr('الشيفرة على GitHub', 'Source on GitHub')}</a>
      </footer>
    </>
  );
}

function Steps() {
  return (
    <section className="band" id="how">
      <h2>{tr('ثلاث خطوات فقط', 'Three steps')}</h2>
      <ol className="steps">
        <li>
          <div className="scene" aria-hidden="true">
            <span className="sheet back" /><span className="sheet"><FileImage /></span>
          </div>
          <h3>{tr('اختر ما تريد إرساله', 'Choose what to send')}</h3>
          <p>{tr('صورًا أو فيديو أو أي ملف، أو اكتب نصًا.', 'Photos, videos or any file, or type a text.')}</p>
        </li>
        <li>
          <div className="scene" aria-hidden="true"><span className="scan"><ScanLine /></span><span className="digits">4 8 2 7</span></div>
          <h3>{tr('صل الجهاز الآخر', 'Connect the other device')}</h3>
          <p>{tr('يصوّر الرمز بالكاميرا، أو يفتح الرابط، أو يكتب 4 أرقام.', 'It scans the code, opens the link, or types 4 digits.')}</p>
        </li>
        <li>
          <div className="scene" aria-hidden="true"><span className="sheet ok"><Check /></span></div>
          <h3>{tr('يوافق فيصل الملف', 'It accepts, and the file arrives')}</h3>
          <p>{tr('مشفّرًا، ويُستأنف وحده إن انقطع الاتصال.', 'Encrypted, and it resumes on its own if the connection drops.')}</p>
        </li>
      </ol>
    </section>
  );
}

/** A phone and a computer, joined by the long stroke of the name. */
function Apps() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    fetch('/downloads.json').then(r => r.json()).then(d => setVersion(d.version)).catch(() => {});
  }, []);
  const release = version && <span className="version">{tr('الإصدار', 'Version')} <bdi>{version}</bdi></span>;
  return (
    <section className="apps" id="apps">
      <div className="inner">
        <h2>{tr('حمّل وصل على هاتفك وكمبيوترك', 'Get Wasl on your phone and computer')}</h2>
        <p className="sub">{tr('الموقع يكفي للإرسال. والتطبيق يضيف المشاركة من المعرض، والنقل على الشبكة نفسها دون إنترنت.',
          'The site is enough to send. The app adds sharing from your gallery, and transfers on the same network without internet.')}</p>

        <div className="pair" aria-hidden="true">
          <div className="phone">
            <div className="screen">
              <b>{tr('وصل', 'Wasl')}</b>
              <span className="tile on"><Globe /> {tr('إلى أي جهاز', 'Any device')}</span>
              <span className="tile"><Wifi /> {tr('على شبكتي', 'My network')}</span>
              <span className="line" /><span className="line short" />
            </div>
          </div>
          <div className="wire"><span className="parcel"><FileImage /></span></div>
          <div className="window">
            <div className="bar"><i /><i /><i /></div>
            <div className="body">
              <div className="side"><b>{tr('وصل', 'Wasl')}</b><span className="on" /><span /><span /></div>
              <div className="main">
                <span className="file"><FileImage /><span><span className="line" /><span className="track"><span /></span></span></span>
                <span className="file"><Check /><span className="line" /></span>
                <span className="file"><Check /><span className="line short" /></span>
              </div>
            </div>
          </div>
        </div>

        <div className="cards">
          <article className={system === 'android' ? 'yours' : ''}>
            <h3><Smartphone /> {tr('للهاتف: أندرويد', 'Android phone')}</h3>
            <ul>
              <li><Images /> {tr('أرسل من المعرض مباشرة', 'Send straight from the gallery')}</li>
              <li><Globe /> {tr('روابط وصل تُفتح في التطبيق', 'Wasl links open in the app')}</li>
              <li><Wifi /> {tr('نقل إلى كمبيوترك دون إنترنت', 'Transfer to your computer without internet')}</li>
            </ul>
            <a className="btn big" href="/download/android"><Download /> {tr('تنزيل لأندرويد', 'Download for Android')}</a>
            <p>{release} {tr('أندرويد 7 أو أحدث. اسمح بالتثبيت من المتصفح عندما يسألك الهاتف.', 'Android 7 or later. Allow installing from your browser when asked.')}</p>
          </article>
          <article className={system === 'windows' ? 'yours' : ''}>
            <h3><Monitor /> {tr('للكمبيوتر: ويندوز', 'Windows computer')}</h3>
            <ul>
              <li><Download /> {tr('يستقبل من هاتفك وهو يعمل في الخلفية', 'Receives from your phone in the background')}</li>
              <li><Clipboard /> {tr('انسخ على جهاز والصق على الآخر', 'Copy on one device, paste on the other')}</li>
              <li><Globe /> {tr('أرسل إلى أي جهاز عبر الإنترنت', 'Send to any device over the internet')}</li>
            </ul>
            <a className="btn big" href="/download/windows"><Download /> {tr('تنزيل لويندوز', 'Download for Windows')}</a>
            <p>{release} {tr('ويندوز 10 أو 11. إن ظهر تحذير SmartScreen فاختر «مزيد من المعلومات» ثم «تشغيل على أي حال».', 'Windows 10 or 11. If SmartScreen warns you, choose “More info”, then “Run anyway”.')}</p>
          </article>
        </div>
        <p className="sub">{tr('على آيفون وماك ولينكس لا تحتاج تطبيقًا: افتح هذا الموقع وأرسل.', 'On iPhone, Mac and Linux you need no app: open this site and send.')}</p>
      </div>
    </section>
  );
}

const QUESTIONS: [string, string][] = [
  [tr('هل يحتاج الطرف الآخر إلى تثبيت شيء؟', 'Does the other person have to install anything?'),
    tr('لا. يفتح الرابط في متصفح هاتفه أو كمبيوتره فقط، ولا يحتاج إلى حساب.', 'No. They open the link in the browser of their phone or computer. No account either.')],
  [tr('هل يوجد حد لحجم الملف؟', 'Is there a size limit?'),
    tr('الحد هو المساحة الفارغة في الجهاز المستلم. وإن منعت الشبكة الاتصال المباشر مرّت الملفات مشفّرة عبر خادمنا، وعندها يكون الحد 1 جيجابايت في كل اتصال.',
      'Only the free space on the receiving device. If a network blocks direct connections, files pass encrypted through our server, up to 1 GB per connection.')],
  [tr('هل ترون ملفاتي؟', 'Can you see my files?'),
    tr('لا. تُشفّر على جهازك ولا تُفتح إلا على الجهاز الآخر، ولا نحتفظ بنسخة منها.', 'No. They are encrypted on your device and only opened on the other one. We keep no copy.')],
  [tr('ماذا لو انقطع الاتصال؟', 'What if the connection drops?'),
    tr('يكمل النقل من حيث توقف عندما يعود الجهازان، ولا يبدأ من جديد.', 'The transfer continues where it stopped once both devices are back.')],
  [tr('لماذا يجب أن تبقى الصفحة مفتوحة؟', 'Why does the page have to stay open?'),
    tr('لأن الملف ينتقل من جهازك إلى الجهاز الآخر دون أن نخزنه بينهما.', 'Because the file goes from your device to the other without being stored in between.')],
];

function Questions() {
  return (
    <section className="band" id="faq">
      <h2>{tr('أسئلة شائعة', 'Questions')}</h2>
      <div className="faq">
        {QUESTIONS.map(([question, answer]) => (
          <details key={question}><summary>{question}</summary><p>{answer}</p></details>
        ))}
      </div>
    </section>
  );
}
