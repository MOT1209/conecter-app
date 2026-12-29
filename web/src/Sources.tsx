import { useEffect, useRef, useState } from 'react';
import { Camera, Folder, Mic, Square } from 'lucide-react';
import { tr } from './lib/i18n.ts';
import { inApp } from './lib/native.ts';
import { zip } from './lib/zip.ts';

type Send = (files: File[]) => void;

/** Ways to send something other than picking files. */
export function Sources({ onFiles }: { onFiles: Send }) {
  return (
    <div className="sources">
      {matchMedia('(pointer: coarse)').matches && <CameraButton onFiles={onFiles} />}
      {'MediaRecorder' in window && <Recorder onFiles={onFiles} />}
      {!inApp && 'webkitdirectory' in HTMLInputElement.prototype && <FolderButton onFiles={onFiles} />}
    </div>
  );
}

function CameraButton({ onFiles }: { onFiles: Send }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="btn" onClick={() => input.current!.click()}><Camera /> {tr('صورة', 'Photo')}</button>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={event => {
        const files = [...event.target.files ?? []];
        event.target.value = '';
        if (files.length) onFiles(files);
      }} />
    </>
  );
}

function FolderButton({ onFiles }: { onFiles: Send }) {
  const input = useRef<HTMLInputElement>(null);
  const [packing, setPacking] = useState(false);
  const pick = async (files: File[]) => {
    if (!files.length) return;
    setPacking(true);
    try {
      const packed = await zip(files[0].webkitRelativePath.split('/')[0] || 'folder',
        files.map(file => ({ path: file.webkitRelativePath || file.name, file })));
      if (packed) onFiles([packed]);
      else alert(tr('المجلد أكبر من 4 جيجابايت. أرسله على أجزاء.', 'This folder is over 4 GB. Send it in parts.'));
    } catch (error) {
      console.error('[folder]', error);
      alert(tr('تعذّرت قراءة المجلد. جرّب من جديد.', 'The folder could not be read. Try again.'));
    } finally {
      setPacking(false);
    }
  };
  return (
    <>
      <button className="btn" disabled={packing} onClick={() => input.current!.click()}>
        <Folder /> {packing ? tr('جارٍ التجهيز…', 'Packing…') : tr('مجلد', 'Folder')}
      </button>
      <input ref={element => { input.current = element; if (element) element.webkitdirectory = true; }}
        type="file" hidden onChange={event => {
          const files = [...event.target.files ?? []];
          event.target.value = '';
          void pick(files);
        }} />
    </>
  );
}

function Recorder({ onFiles }: { onFiles: Send }) {
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!recorder) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => {
      clearInterval(timer);
      recorder.stream.getTracks().forEach(track => track.stop()); // turns the microphone off
    };
  }, [recorder]);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // iPhones cannot play every WebM recording, so prefer MP4.
      const mimeType = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
      const next = new MediaRecorder(stream, { mimeType });
      const parts: Blob[] = [];
      next.ondataavailable = event => parts.push(event.data);
      next.onstop = () => {
        setRecorder(null);
        const type = next.mimeType.split(';')[0];
        const time = new Date().toTimeString().slice(0, 8).replaceAll(':', '-');
        onFiles([new File(parts, `${tr('تسجيل', 'Recording')} ${time}.${type === 'audio/mp4' ? 'm4a' : 'webm'}`, { type })]);
      };
      next.start();
      setRecorder(next);
    } catch {
      alert(tr('اسمح باستخدام الميكروفون من إعدادات المتصفح، ثم حاول من جديد.',
        'Allow the microphone in your browser settings, then try again.'));
    }
  };

  return recorder ? (
    <button className="btn recording" onClick={() => recorder.stop()}>
      <Square /> {tr('إيقاف وإرسال', 'Stop and send')}
      <bdi>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</bdi>
    </button>
  ) : <button className="btn" onClick={start}><Mic /> {tr('تسجيل صوتي', 'Voice')}</button>;
}
