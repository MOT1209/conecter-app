import { useState, useEffect } from 'react';
import { Monitor, Shield, FolderOpen, Globe, Moon, Sun, Info, Clipboard, Download } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { checkForUpdate, installUpdate, isPackaged, UpdateInfo } from '../lib/updater';

const PRIVACY_URL = 'https://conecter-app.onrender.com/privacy.html';

interface Props { theme: 'light' | 'dark'; onThemeChange: (t: 'light' | 'dark') => void; }

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`toggle ${checked ? 'toggle--on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle__thumb" />
    </button>
  );
}

function SettingRow({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-row__label">{label}</div>
        {sub && <div className="setting-row__sub text-secondary">{sub}</div>}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <div className="settings-section__header">
        {icon} <span>{title}</span>
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {children}
      </div>
    </div>
  );
}

/** Preferences the backend does not own yet; kept so they survive navigation. */
function usePref(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(`wasl.${key}`);
      return stored === null ? fallback : stored === 'true';
    } catch {
      return fallback;
    }
  });

  const update = (v: boolean) => {
    setValue(v);
    try { localStorage.setItem(`wasl.${key}`, String(v)); } catch { /* private mode */ }
  };

  return [value, update] as const;
}

export function SettingsScreen({ theme, onThemeChange }: Props) {
  const [systemInfo, setSystemInfo] = useState<{ device_name: string; tls_fingerprint: string } | null>(null);
  const [autostart, setAutostart] = useState(true);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'installing'>('idle');
  const [updateProgress, setUpdateProgress] = useState(0);
  const [clipboardSync, setClipboardSync] = useState(true);
  const [clipboardAuto, setClipboardAuto] = useState(true);
  const [autoDiscover, setAutoDiscover] = usePref('autoDiscover', true);
  const [autoReconnect, setAutoReconnect] = usePref('autoReconnect', true);
  const [appVersion, setAppVersion] = useState('');
  const [packaged, setPackaged] = useState(false);

  useEffect(() => {
    invoke<boolean>('get_clipboard_sync_enabled').then(setClipboardSync).catch(() => {});
    invoke<boolean>('get_clipboard_auto_sync').then(setClipboardAuto).catch(() => {});
    invoke<{ device_name: string; tls_fingerprint: string }>('get_system_info')
      .then(setSystemInfo)
      .catch(() => {});
    invoke<boolean>('get_autostart_enabled').then(setAutostart).catch(() => {});
    void isPackaged().then(setPackaged);
    getVersion().then(setAppVersion).catch(() => {});
    checkForUpdate().then(setUpdate).catch(() => {});
  }, []);

  const handleAutostart = async (v: boolean) => {
    setAutostart(v);
    try { await invoke('set_autostart_enabled', { enabled: v }); } catch { setAutostart(!v); }
  };

  const handleCheckUpdate = async () => {
    setUpdateState('checking');
    setUpdate(await checkForUpdate());
    setUpdateState('idle');
  };

  const handleInstallUpdate = async () => {
    setUpdateState('installing');
    try {
      await installUpdate(setUpdateProgress);   // relaunches on success
    } catch {
      setUpdateState('idle');
    }
  };

  const handleClipboardSync = async (v: boolean) => {
    setClipboardSync(v);
    try { await invoke('set_clipboard_sync_enabled', { enabled: v }); } catch {}
  };

  const handleClipboardAuto = async (v: boolean) => {
    setClipboardAuto(v);
    try { await invoke('set_clipboard_auto_sync', { auto: v }); } catch {}
  };

  return (
    <div className="settings-screen">
      <div className="screen-header">
        <h1 className="screen-title">الإعدادات</h1>
      </div>

      {/* General */}
      <Section title="عام" icon={<Globe size={16} />}>
        <SettingRow label="اسم الجهاز" sub="يُؤخذ من اسم الكمبيوتر، ولا يُبَث على الشبكة قبل الاقتران">
          <span className="text-secondary mono">{systemInfo?.device_name ?? '…'}</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="المظهر">
          <div className="theme-toggle">
            <button
              className={`btn btn-sm ${theme === 'light' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={14} /> فاتح
            </button>
            <button
              className={`btn btn-sm ${theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={14} /> داكن
            </button>
          </div>
        </SettingRow>
      </Section>

      {/* Connection */}
      <Section title="الاتصال" icon={<Monitor size={16} />}>
        <SettingRow label="الاكتشاف التلقائي" sub="البحث عن الأجهزة على نفس الشبكة">
          <Toggle label="الاكتشاف التلقائي" checked={autoDiscover} onChange={setAutoDiscover} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="إعادة الاتصال التلقائي" sub="إعادة المحاولة عند انقطاع الاتصال">
          <Toggle label="إعادة الاتصال التلقائي" checked={autoReconnect} onChange={setAutoReconnect} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="التشغيل مع بدء ويندوز" sub="يبقى وصل جاهزاً لاستقبال الملفات دون فتحه">
          <Toggle label="التشغيل مع بدء ويندوز" checked={autostart} onChange={handleAutostart} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="النقل عبر الإنترنت" sub="من «عبر الإنترنت» في القائمة، إلى أي جهاز لديه متصفح">
          <span className="badge badge-success">متاح</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="الاتصال عبر البلوتوث" sub="غير متاح بعد — بديل عند غياب Wi-Fi">
          <span className="badge badge-neutral">قيد التطوير</span>
        </SettingRow>
      </Section>

      {/* Clipboard */}
      <Section title="مزامنة الحافظة" icon={<Clipboard size={16} />}>
        <SettingRow label="تفعيل المزامنة" sub="مزامنة النصوص بين الأجهزة">
          <Toggle label="تفعيل مزامنة الحافظة" checked={clipboardSync} onChange={handleClipboardSync} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مزامنة تلقائية" sub="مزامنة فورية عند نسخ النص">
          <Toggle label="مزامنة الحافظة تلقائياً" checked={clipboardAuto} onChange={handleClipboardAuto} />
        </SettingRow>
      </Section>

      {/* Transfers */}
      <Section title="النقل" icon={<FolderOpen size={16} />}>
        <SettingRow label="مجلد الحفظ الافتراضي">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="text-secondary" style={{ font: 'var(--type-body-sm)' }}>Downloads/Wasl</span>
            <button className="btn btn-sm btn-secondary"><FolderOpen size={14} /></button>
          </div>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="السؤال قبل الاستقبال" sub="كل ملف وارد يحتاج موافقتك — لا يمكن تعطيله">
          <span className="badge badge-success">مفعّل دائماً</span>
        </SettingRow>
      </Section>

      {/* Security */}
      <Section title="الأمان" icon={<Shield size={16} />}>
        <SettingRow label="التشفير" sub="TLS على قناتي التحكم والبيانات">
          <span className="badge badge-success">مفعّل</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مصادقة الأجهزة" sub="توقيع Ed25519 قبل قبول أي أمر">
          <span className="badge badge-success">مفعّلة</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مدة الجلسة" sub="انتهاء صلاحية الجلسة تلقائياً">
          <span className="badge badge-info">60 دقيقة</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="بصمة الشهادة" sub="قارنها بما يظهر على هاتفك عند الاقتران">
          <span className="text-secondary mono" style={{ fontSize: 12 }}>
            {systemInfo?.tls_fingerprint
              ? `${systemInfo.tls_fingerprint.slice(0, 4)}-${systemInfo.tls_fingerprint.slice(4, 8)}`.toUpperCase()
              : '…'}
          </span>
        </SettingRow>
      </Section>

      {/* Updates */}
      <Section title="التحديثات" icon={<Download size={16} />}>
        {packaged ? (
          <SettingRow label="التحديث التلقائي" sub="يحدّثه متجر Microsoft">
            <span className="badge badge-success">مفعّل</span>
          </SettingRow>
        ) : update ? (
          <SettingRow label={`يتوفر الإصدار ${update.version}`} sub={update.page ? 'نزّله وثبّته فوق النسخة الحالية' : update.notes || 'اضغط للتحديث وإعادة التشغيل'}>
            <button
              className="btn btn-sm btn-primary"
              disabled={updateState === 'installing'}
              onClick={update.page ? () => void openUrl(update.page!) : handleInstallUpdate}
            >
              {updateState === 'installing'
                ? `جارٍ التحديث ${Math.round(updateProgress * 100)}%`
                : update.page ? 'تنزيل' : 'تحديث الآن'}
            </button>
          </SettingRow>
        ) : (
          <SettingRow label="التحديث التلقائي" sub="يفحص وصل وجود إصدار أحدث عند التشغيل">
            <button className="btn btn-sm btn-secondary" disabled={updateState === 'checking'} onClick={handleCheckUpdate}>
              {updateState === 'checking' ? 'جارٍ الفحص…' : 'بحث عن تحديثات'}
            </button>
          </SettingRow>
        )}
      </Section>

      {/* About */}
      <Section title="حول التطبيق" icon={<Info size={16} />}>
        <SettingRow label="الإصدار"><span className="text-secondary">{appVersion || '—'}</span></SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="الخصوصية">
          <button className="btn btn-ghost btn-sm" onClick={() => void openUrl(PRIVACY_URL)}>عرض</button>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مكتبات مفتوحة المصدر">
          <button className="btn btn-ghost btn-sm">عرض</button>
        </SettingRow>
      </Section>
    </div>
  );
}
