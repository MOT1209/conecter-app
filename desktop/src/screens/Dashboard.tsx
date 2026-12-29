import { useState, useEffect, useCallback, useRef } from 'react';
import { Globe, Upload, FolderOpen, X, Send, Wifi, Clipboard } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { stat } from '@tauri-apps/plugin-fs';
import QRCode from 'qrcode';
import { DeviceCard, Device } from '../components/DeviceCard';
import { TransferCard, Transfer } from '../components/TransferCard';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';
import { fmtSize } from '../lib/format';

interface SystemInfo { ip: string; port: number; device_name: string; device_id: string; }

interface PairingPayload {
  version: number;
  ip: string;
  control_port: number;
  data_port: number;
  device_id: string;
  device_name: string;
  tls_fingerprint: string;
  public_key: string;
  pairing_code: string;
}
interface Props {
  devices: Device[];
  transfers: Transfer[];
  systemInfo: SystemInfo | null;
  onRefresh: () => void;
  onControlTransfer: (transferId: string, action: 'PAUSE' | 'RESUME' | 'CANCEL') => void;
  onInternet: () => void;
  loading?: boolean;
}

type DropState = 'empty' | 'hover' | 'filled' | 'error';

interface SelectedFile {
  name: string;
  path: string;
  size: number;
}

export function Dashboard({ devices, transfers, systemInfo, onRefresh, onControlTransfer, onInternet, loading }: Props) {
  const { toast } = useToast();
  const [dropState, setDropState] = useState<DropState>('empty');
  const dropZone = useRef<HTMLDivElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [qrContent, setQrContent] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [clipboardContent, setClipboardContent] = useState('');
  const [clipboardSyncEnabled, setClipboardSyncEnabled] = useState(true);
  const [fingerprint, setFingerprint] = useState('');
  const [pairingCode, setPairingCode] = useState('');

  const activeTransfers = transfers.filter(t => t.status === 'transferring' || t.status === 'paused');
  const recentTransfers = transfers.slice(0, 5);
  const connectedDevices = devices.filter(d => d.status === 'online');

  // The code changes every 5 minutes and after each successful pairing, and the
  // QR carries it, so poll the backend to keep both current.
  useEffect(() => {
    if (!systemInfo) return;
    let cancelled = false;

    const refresh = () => {
      invoke<PairingPayload>('get_pairing_payload')
        .then(payload => {
          if (cancelled) return;
          setFingerprint(payload.tls_fingerprint);
          setPairingCode(payload.pairing_code);

          // Keep the payload small: a dense QR at this size is unscannable on a
          // phone camera. Short keys, and no public key — the certificate
          // fingerprint is the trust anchor, and the key arrives over the
          // channel that fingerprint already authenticates.
          setQrContent(JSON.stringify({
            v: payload.version,
            ip: payload.ip,
            cp: payload.control_port,
            dp: payload.data_port,
            id: payload.device_id,
            fp: payload.tls_fingerprint,
            pc: payload.pairing_code,
          }));
        })
        .catch(() => {});
    };

    refresh();
    const timer = setInterval(refresh, 3_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [systemInfo]);

  // Generate QR locally — no external API — and only when its content changed.
  // The fingerprint lets the phone pin our certificate; the pairing code lets
  // the phone prove to us that it was in front of this screen.
  useEffect(() => {
    if (!qrContent) return;
    let cancelled = false;
    QRCode.toDataURL(qrContent, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: { dark: '#0B1120', light: '#FFFFFF' },
    }).then(url => { if (!cancelled) setQrDataUrl(url); }).catch(() => {});
    return () => { cancelled = true; };
  }, [qrContent]);

  // The card used to own a local flag, so it showed "مفعّل" while the real
  // Rust setting was untouched and nothing ever synced. Read and write the
  // actual setting instead.
  useEffect(() => {
    invoke<boolean>('get_clipboard_sync_enabled')
      .then(setClipboardSyncEnabled)
      .catch(() => {});
  }, []);

  const toggleClipboardSync = useCallback(async () => {
    const next = !clipboardSyncEnabled;
    setClipboardSyncEnabled(next); // optimistic — the toggle must feel instant
    try {
      await invoke('set_clipboard_sync_enabled', { enabled: next });
    } catch {
      setClipboardSyncEnabled(!next);
      toast('تعذّر تغيير إعداد مزامنة الحافظة', 'error');
    }
  }, [clipboardSyncEnabled, toast]);

  // Pasting into the window is the manual "send this now" path. The auto-sync
  // watcher only sees the system clipboard, so this makes the preview real and
  // also works when auto-sync is off.
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!clipboardSyncEnabled) return;
      const text = e.clipboardData?.getData('text');
      if (!text || connectedDevices.length === 0) return;
      setClipboardContent(text);
      invoke('send_clipboard_to_phones', { text })
        .catch(() => toast('تعذّر إرسال الحافظة إلى الهاتف', 'error'));
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [clipboardSyncEnabled, connectedDevices.length, toast]);

  // Resolve real filesystem paths into selectable files (shared by the picker
  // and the native drag-and-drop handler).
  const addPaths = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    const files: SelectedFile[] = [];
    for (const p of paths) {
      let size = 0;
      try {
        const meta = await stat(p);
        if (meta.isDirectory) continue; // folders aren't sent
        size = Number(meta.size);
      } catch { /* size stays 0 if metadata fails */ }
      files.push({ name: p.split(/[\\/]/).pop() ?? p, path: p, size });
    }
    if (files.length === 0) return;
    setSelectedFiles(prev => [...prev, ...files]);
    setDropState('filled');
  }, []);

  // Open Tauri file picker (gets real filesystem paths)
  const pickFiles = useCallback(async () => {
    try {
      const result = await openDialog({ multiple: true, directory: false });
      if (!result) return;
      await addPaths(Array.isArray(result) ? result : [result]);
    } catch (e) {
      console.error('File picker error:', e);
      toast('تعذّر فتح نافذة اختيار الملفات', 'error');
    }
  }, [addPaths, toast]);

  // Native drag-and-drop — Tauri v2 exposes real paths here (the web DataTransfer
  // API does not), so this is the only place drop can resolve a filesystem path.
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(event => {
      const p = event.payload;
      if (p.type === 'over') {
        setDropState(prev => (prev === 'filled' ? prev : 'hover'));
      } else if (p.type === 'drop') {
        void addPaths(p.paths);
      } else {
        setDropState(prev => (prev === 'hover' ? 'empty' : prev));
      }
    });
    return () => { void unlisten.then(fn => fn()); };
  }, [addPaths]);

  // The picker is at the top; what to do next is further down.
  useEffect(() => {
    if (dropState === 'filled') dropZone.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [dropState]);

  const removeFile = (idx: number) => {
    const next = selectedFiles.filter((_, i) => i !== idx);
    setSelectedFiles(next);
    if (next.length === 0) setDropState('empty');
  };

  const sendFiles = async () => {
    if (!selectedDeviceId) { toast('اختر جهازاً للإرسال', 'warning'); return; }
    const device = devices.find(d => d.id === selectedDeviceId);
    if (!device) { toast('الجهاز غير متاح', 'error'); return; }

    setSending(true);
    let successCount = 0;
    let failCount = 0;

    for (const file of selectedFiles) {
      try {
        // The backend resolves the address and the pinned certificate from the
        // live authenticated session, so only the device id travels from here.
        await invoke<string>('send_file', {
          filePath: file.path,
          deviceId: device.id,
        });
        successCount++;
      } catch (err) {
        console.error('send_file error:', err);
        failCount++;
        toast(`فشل إرسال ${file.name}: ${err}`, 'error');
      }
    }

    setSending(false);
    setSelectedFiles([]);
    setDropState('empty');
    onRefresh();

    if (successCount > 0) {
      toast(`تم إرسال ${successCount} ملف بنجاح`, 'success');
    }
    if (failCount > 0) {
      toast(`فشل إرسال ${failCount} ملف`, 'error');
    }
  };

  return (
    <div className="dashboard">
      {/* One question first: where is the other device? */}
      <h1 className="dashboard__ask">أين الجهاز الآخر؟</h1>
      <div className="dashboard__choices">
        <button className="choice choice--primary" onClick={onInternet}>
          <Globe size={26} />
          <strong>في أي مكان</strong>
          <span>أرسل واستقبل عبر الإنترنت برابط أو رقم من 4 خانات. يكفي أن يكون لديه متصفح.</span>
        </button>
        <button className="choice" onClick={pickFiles}>
          <Wifi size={26} />
          <strong>على شبكتي</strong>
          <span>اختر ملفات لهاتف أندرويد عليه وصل، دون إنترنت. الاستقبال يعمل وحده ما دام وصل مفتوحًا.</span>
        </button>
      </div>

      {/* Connection Banner */}
      {connectedDevices.length > 0 ? (
        <div className="connection-banner connection-banner--connected">
          <Wifi size={16} />
          <span>متصل · {connectedDevices[0].name} · {connectedDevices[0].os}</span>
          <StatusBadge status="online" />
        </div>
      ) : (
        <div className="connection-banner connection-banner--disconnected">
          <Wifi size={16} />
          <span>لا يوجد جهاز متصل · في انتظار الاتصال...</span>
          <StatusBadge status="offline" />
        </div>
      )}

      <div className="dashboard__grid">
        {/* Left Column */}
        <div className="dashboard__left">
          {/* QR Pairing — generated locally */}
          <div className="card qr-card">
            <div className="section-title">ربط جهاز جديد</div>
            <p className="text-secondary" style={{ font: 'var(--type-body-sm)', marginBottom: 12 }}>
              امسح هذا الرمز بتطبيق وصل على هاتفك
            </p>
            <div className="qr-wrapper">
              {qrDataUrl
                ? <img src={qrDataUrl} alt="QR Code" className="qr-img" />
                : <div className="qr-placeholder"><div className="spinner" /></div>
              }
            </div>
            {systemInfo && (
              <>
                <div className="qr-code-label">بصمة التحقق</div>
                <div className="qr-code-value mono">
                  {fingerprint
                    ? `${fingerprint.slice(0, 4)}-${fingerprint.slice(4, 8)}`.toUpperCase()
                    : '••••-••••'}
                </div>
                <div className="qr-ip text-secondary" style={{ font: 'var(--type-body-sm)' }}>
                  قارنها بما يظهر على هاتفك عند الاقتران
                </div>
                <div className="qr-ip text-secondary">
                  {systemInfo.ip}:{systemInfo.port}
                </div>

                {/* Typed-code fallback for phones that cannot use the camera. */}
                <div className="qr-code-label" style={{ marginTop: 14 }}>
                  أو أدخل هذا الكود في الهاتف
                </div>
                <div
                  className="qr-code-value mono"
                  dir="ltr"
                >
                  {pairingCode.match(/.{1,4}/g)?.join('-') ?? '••••-••••-••••'}
                </div>
                <div className="qr-ip text-secondary" style={{ font: 'var(--type-body-sm)' }}>
                  صالح 5 دقائق ولجهاز واحد · لا يُرسل الكود عبر الشبكة
                </div>
              </>
            )}
          </div>

          {/* Clipboard & Link Sharing */}
          <div className="card">
            <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clipboard size={16} /> مزامنة الحافظة
            </div>
            <p className="text-secondary" style={{ font: 'var(--type-body-sm)', marginBottom: 12 }}>
              انسخ نصاً على أي جهاز وسيتم مزامنته تلقائياً
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                type="button"
                role="switch"
                aria-checked={clipboardSyncEnabled}
                aria-label="مزامنة الحافظة"
                className={`toggle ${clipboardSyncEnabled ? 'toggle--on' : ''}`}
                onClick={toggleClipboardSync}
              >
                <span className="toggle__thumb" />
              </button>
              <span style={{ font: 'var(--type-body-sm)' }}>
                {clipboardSyncEnabled ? 'مفعّل' : 'معطّل'}
              </span>
            </div>
            {clipboardContent && (
              <div style={{ marginTop: 12, padding: '8px 12px', background: 'var(--color-surface-2)', borderRadius: 'var(--radius-md)', font: 'var(--type-body-sm)' }}>
                <span className="text-secondary">آخر نسخة: </span>
                {clipboardContent.slice(0, 60)}{clipboardContent.length > 60 ? '...' : ''}
              </div>
            )}
          </div>

          {/* Connected Devices */}
          {connectedDevices.length > 0 && (
            <div>
              <div className="section-title">الأجهزة المتصلة ({connectedDevices.length})</div>
              <div className="devices-list">
                {connectedDevices.map(d => (
                  <DeviceCard
                    key={d.id}
                    device={d}
                    selected={selectedDeviceId === d.id}
                    onConnect={() => setSelectedDeviceId(d.id === selectedDeviceId ? null : d.id)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="dashboard__right">
          {/* Drop Zone / File Selection Area */}
          {/* Drag-and-drop is wired via getCurrentWebview().onDragDropEvent above —
              the web drag events can't see real paths under Tauri. */}
          <div
            ref={dropZone}
            className={`drop-zone drop-zone--${dropState}`}
            role="button"
            tabIndex={0}
            onClick={() => dropState === 'empty' && pickFiles()}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && dropState === 'empty') { e.preventDefault(); pickFiles(); } }}
          >
            {dropState === 'empty' && (
              <div className="drop-zone__empty">
                <FolderOpen size={40} className="drop-zone__icon" />
                <span className="drop-zone__title">اختر ملفات للإرسال</span>
                <span className="drop-zone__sub text-secondary">اضغط هنا أو اسحب الملفات وأفلتها</span>
              </div>
            )}

            {dropState === 'hover' && (
              <div className="drop-zone__hover">
                <Upload size={40} className="drop-zone__icon" />
                <span className="drop-zone__title">أفلت الملفات هنا</span>
              </div>
            )}

            {dropState === 'filled' && (
              <div className="drop-zone__files">
                <div className="drop-zone__chips">
                  {selectedFiles.map((f, i) => (
                    <div key={i} className="file-chip">
                      <span className="file-chip__name" title={f.path}>{f.name}</span>
                      <button
                        className="btn-icon"
                        style={{ width: 20, height: 20 }}
                        onClick={e => { e.stopPropagation(); removeFile(i); }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={e => { e.stopPropagation(); pickFiles(); }}
                  >
                    <FolderOpen size={14} /> إضافة
                  </button>
                </div>
                <div className="drop-zone__send-row">
                  <select
                    className="input"
                    style={{ flex: 1 }}
                    value={selectedDeviceId ?? ''}
                    onChange={e => setSelectedDeviceId(e.target.value || null)}
                    onClick={e => e.stopPropagation()}
                  >
                    <option value="">اختر جهازاً...</option>
                    {connectedDevices.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-primary"
                    onClick={e => { e.stopPropagation(); sendFiles(); }}
                    disabled={sending}
                  >
                    <Send size={16} />
                    {sending ? 'جارٍ الإرسال...' : 'إرسال'}
                  </button>
                </div>
              </div>
            )}

            {dropState === 'error' && (
              <div className="drop-zone__error">
                <X size={32} style={{ color: 'var(--color-error)' }} />
                <span className="drop-zone__title" style={{ color: 'var(--color-error)' }}>
                  لا يمكن قراءة الملفات
                </span>
                <button className="btn btn-secondary btn-sm" onClick={() => setDropState('empty')}>
                  إعادة المحاولة
                </button>
              </div>
            )}
          </div>

          {/* Active Transfers */}
          {activeTransfers.length > 0 && (
            <div>
              <div className="section-title">النقل الجاري</div>
              {activeTransfers.map(t => (
                <TransferCard
                  key={t.id}
                  transfer={t}
                  onPause={() => onControlTransfer(t.id, 'PAUSE')}
                  onResume={() => onControlTransfer(t.id, 'RESUME')}
                  onCancel={() => onControlTransfer(t.id, 'CANCEL')}
                />
              ))}
            </div>
          )}

          {/* Recent Transfers */}
          <div>
            <div className="section-title">آخر عمليات النقل</div>
            {loading && recentTransfers.length === 0 ? (
              <div className="transfers-table" aria-busy="true">
                {[0, 1, 2].map(i => (
                  <div key={i} className="transfers-table__row skeleton-row">
                    <span className="skeleton" style={{ width: '40%' }} />
                    <span className="skeleton" style={{ width: 56 }} />
                    <span className="skeleton" style={{ width: 72 }} />
                    <span className="skeleton" style={{ width: 64 }} />
                  </div>
                ))}
              </div>
            ) : recentTransfers.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-title">لا توجد عمليات نقل بعد</div>
                <div className="empty-state-desc">اختر ملفاً وجهازاً للبدء</div>
              </div>
            ) : (
              <div className="transfers-table">
                {recentTransfers.map(t => (
                  <div key={t.id} className="transfers-table__row">
                    <span className="transfers-table__name" title={t.fileName}>{t.fileName}</span>
                    <span className="transfers-table__size text-secondary">
                      {fmtSize(t.fileSize)}
                    </span>
                    <span className="transfers-table__device text-secondary">{t.deviceName || '—'}</span>
                    <StatusBadge status={t.status as any} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
