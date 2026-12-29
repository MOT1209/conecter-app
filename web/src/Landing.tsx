import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Clipboard, Download, Globe, Images, Monitor, Smartphone, Wifi } from 'lucide-react';
import { lang, tr } from './lib/i18n.ts';

const REPOSITORY = 'https://github.com/MOT1209/conecter-app';
const system = /Android/.test(navigator.userAgent) ? 'android' : /Windows/.test(navigator.userAgent) ? 'windows' : null;

/** A picture of the real screen for a step; made by scripts/screens.mjs. */
function Screen({ step }: { step: number }) {
  return (
    <div className="scene" aria-hidden="true">
      {['light', 'dark'].map(theme => (
        <img key={theme} className={theme} src={`/screens/${step}-${lang}-${theme}.webp`} alt="" width={360} height={240} loading="lazy" />
      ))}
    </div>
  );
}

/** On a computer, the quickest way to get the app onto a phone. */
function PhoneCode() {
  const [qr, setQr] = useState('');
  useEffect(() => {
    QRCode.toDataURL(`${location.origin}/download/android`, { width: 240, margin: 2, color: { dark: '#101828', light: '#FFFFFF' } }).then(setQr);
  }, []);
  if (system === 'android') return null;
  return (
    <div className="phone-code">
      {qr && <img src={qr} width={112} height={112} alt={tr('رمز QR لتنزيل تطبيق أندرويد', 'QR code that downloads the Android app')} />}
      <span>{tr('أو صوّر الرمز بكاميرا هاتفك ليبدأ التنزيل عليه.', 'Or scan it with your phone’s camera to download it there.')}</span>
    </div>
  );
}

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
          <Screen step={1} />
          <h3>{tr('اختر ما تريد إرساله', 'Choose what to send')}</h3>
          <p>{tr('صورًا أو فيديو أو أي ملف، أو اكتب نصًا.', 'Photos, videos or any file, or type a text.')}</p>
        </li>
        <li>
          <Screen step={2} />
          <h3>{tr('صل الجهاز الآخر', 'Connect the other device')}</h3>
          <p>{tr('يصوّر الرمز بالكاميرا، أو يفتح الرابط، أو يكتب 4 أرقام.', 'It scans the code, opens the link, or types 4 digits.')}</p>
        </li>
        <li>
          <Screen step={3} />
          <h3>{tr('يضغط «قبول» ويستلم', 'They accept and receive')}</h3>
          <p>{tr('مشفّرًا، ويُستأنف وحده إن انقطع الاتصال.', 'Encrypted, and it resumes on its own if the connection drops.')}</p>
        </li>
      </ol>
    </section>
  );
}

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

        <div className="cards">
          <article className={system === 'android' ? 'yours' : ''}>
            <h3><Smartphone /> {tr('للهاتف: أندرويد', 'Android phone')}</h3>
            <ul>
              <li><Images /> {tr('أرسل من المعرض مباشرة', 'Send straight from the gallery')}</li>
              <li><Globe /> {tr('روابط وصل تُفتح في التطبيق', 'Wasl links open in the app')}</li>
              <li><Wifi /> {tr('نقل إلى كمبيوترك دون إنترنت', 'Transfer to your computer without internet')}</li>
            </ul>
            <img className="shot" src="/screens/android.webp" alt={tr('شاشة تطبيق أندرويد', 'The Android app')} width={270} height={600} loading="lazy" />
            <a className="btn big" href="/download/android"><Download /> {tr('تنزيل لأندرويد', 'Download for Android')}</a>
            <p>{release} {tr('أندرويد 7 أو أحدث. اسمح بالتثبيت من المتصفح عندما يسألك الهاتف.', 'Android 7 or later. Allow installing from your browser when asked.')}</p>
            <PhoneCode />
          </article>
          <article className={system === 'windows' ? 'yours' : ''}>
            <h3><Monitor /> {tr('للكمبيوتر: ويندوز', 'Windows computer')}</h3>
            <ul>
              <li><Download /> {tr('يستقبل من هاتفك وهو يعمل في الخلفية', 'Receives from your phone in the background')}</li>
              <li><Clipboard /> {tr('انسخ على جهاز والصق على الآخر', 'Copy on one device, paste on the other')}</li>
              <li><Globe /> {tr('أرسل إلى أي جهاز عبر الإنترنت', 'Send to any device over the internet')}</li>
            </ul>
            <img className="shot wide" src="/screens/windows.webp" alt={tr('شاشة تطبيق ويندوز', 'The Windows app')} width={720} height={244} loading="lazy" />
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
