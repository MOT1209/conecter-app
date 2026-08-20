import { useState, useEffect } from 'react';
import { Monitor, Shield, FolderOpen, Globe, Moon, Sun, Info, Bluetooth, Clipboard, RefreshCw, Zap } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';

interface Props { theme: 'light' | 'dark'; onThemeChange: (t: 'light' | 'dark') => void; }

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={`toggle ${checked ? 'toggle--on' : ''}`} onClick={() => onChange(!checked)}>
      <div className="toggle__thumb" />
    </div>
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

export function SettingsScreen({ theme, onThemeChange }: Props) {
  const [deviceName, setDeviceName] = useState('My Windows PC');
  const [autoDiscover, setAutoDiscover] = useState(true);
  const [autoAccept, setAutoAccept] = useState(false);
  const [askBeforeReceive, setAskBeforeReceive] = useState(true);
  const [concurrent, setConcurrent] = useState(2);
  const [requireConfirm, setRequireConfirm] = useState(true);
  const [clipboardSync, setClipboardSync] = useState(true);
  const [clipboardAuto, setClipboardAuto] = useState(true);
  const [autoReconnect, setAutoReconnect] = useState(true);
  const [bluetoothFallback, setBluetoothFallback] = useState(true);

  useEffect(() => {
    invoke<boolean>('get_clipboard_sync_enabled').then(setClipboardSync).catch(() => {});
    invoke<boolean>('get_clipboard_auto_sync').then(setClipboardAuto).catch(() => {});
  }, []);

  const handleClipboardSync = async (v: boolean) => {
    setClipboardSync(v);
    try { await invoke('set_clipboard_sync_enabled', { enabled: v }); } catch {}
  };

  const handleClipboardAuto = async (v: boolean) => {
    setClipboardAuto(v);
    try { await invoke('set_clipboard_auto_sync', { auto: v }); } catch {}
  };

  const handleMaxConcurrent = async (v: number) => {
    setConcurrent(v);
    try { await invoke('set_max_concurrent_transfers', { max: v }); } catch {}
  };

  return (
    <div className="settings-screen">
      <div className="screen-header">
        <h1 className="screen-title">الإعدادات</h1>
      </div>

      {/* General */}
      <Section title="عام" icon={<Globe size={16} />}>
        <SettingRow label="اسم الجهاز" sub="هذا الاسم يظهر للأجهزة الأخرى">
          <input className="input" style={{ width: 200 }} value={deviceName} onChange={e => setDeviceName(e.target.value)} />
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
          <Toggle checked={autoDiscover} onChange={setAutoDiscover} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="إعادة الاتصال التلقائي" sub="إعادة المحاولة عند انقطاع الاتصال">
          <Toggle checked={autoReconnect} onChange={setAutoReconnect} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="النقل عبر الإنترنت" sub="قريباً">
          <Toggle checked={false} onChange={() => {}} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="الاتصال عبر البلوتوث" sub="كم קורה عندما لا يتوفر Wi-Fi">
          <Toggle checked={bluetoothFallback} onChange={setBluetoothFallback} />
        </SettingRow>
      </Section>

      {/* Clipboard */}
      <Section title="مزامنة الحافظة" icon={<Clipboard size={16} />}>
        <SettingRow label="تفعيل المزامنة" sub="مزامنة النصوص بين الأجهزة">
          <Toggle checked={clipboardSync} onChange={handleClipboardSync} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مزامنة تلقائية" sub="مزامنة فورية عند نسخ النص">
          <Toggle checked={clipboardAuto} onChange={handleClipboardAuto} />
        </SettingRow>
      </Section>

      {/* Transfers */}
      <Section title="النقل" icon={<FolderOpen size={16} />}>
        <SettingRow label="مجلد الحفظ الافتراضي">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="text-secondary" style={{ font: 'var(--type-body-sm)' }}>Downloads/DeviceLink</span>
            <button className="btn btn-sm btn-secondary"><FolderOpen size={14} /></button>
          </div>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="قبول تلقائي">
          <Toggle checked={autoAccept} onChange={setAutoAccept} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="السؤال قبل الاستقبال">
          <Toggle checked={askBeforeReceive} onChange={setAskBeforeReceive} />
        </SettingRow>
      </Section>

      {/* Security */}
      <Section title="الأمان" icon={<Shield size={16} />}>
        <SettingRow label="تأكيد قبل الاتصال" sub="اطلب موافقتك عند كل اتصال جديد">
          <Toggle checked={requireConfirm} onChange={setRequireConfirm} />
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مدة الجلسة" sub="انتهاء صلاحية الجلسة تلقائياً">
          <span className="badge badge-info">60 دقيقة</span>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="التشفير">
          <span className="badge badge-medium">قريبًا — غير مفعّل بعد</span>
        </SettingRow>
      </Section>

      {/* Transfer Stats */}
      <Section title="إحصائيات النقل" icon={<Zap size={16} />}>
        <SettingRow label="الحد الأقصى للنقل المتزامن">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn btn-sm btn-secondary" onClick={() => handleMaxConcurrent(Math.max(1, concurrent - 1))}>−</button>
            <span style={{ font: 'var(--type-h3)', minWidth: 20, textAlign: 'center' }}>{concurrent}</span>
            <button className="btn btn-sm btn-secondary" onClick={() => handleMaxConcurrent(Math.min(5, concurrent + 1))}>+</button>
          </div>
        </SettingRow>
      </Section>

      {/* About */}
      <Section title="حول التطبيق" icon={<Info size={16} />}>
        <SettingRow label="الإصدار"><span className="text-secondary">0.1.0</span></SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="الخصوصية">
          <button className="btn btn-ghost btn-sm">عرض</button>
        </SettingRow>
        <div className="divider" style={{ margin: 0 }} />
        <SettingRow label="مكتبات مفتوحة المصدر">
          <button className="btn btn-ghost btn-sm">عرض</button>
        </SettingRow>
      </Section>
    </div>
  );
}
