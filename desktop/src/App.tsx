import { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ToastProvider, useToast } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './screens/Dashboard';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { Device } from './components/DeviceCard';
import { Transfer } from './components/TransferCard';
import './index.css';
import './App.css';

type Page = 'dashboard' | 'history' | 'settings';
type Theme = 'light' | 'dark';

interface RawTransfer {
  id: string; file_name: string; file_size: number;
  direction: string; status: string; progress: number;
}

interface RawDevice {
  id: string; name: string; ip: string; tcp_port: number; platform: string;
}

interface SystemInfoResult {
  ip: string; port: number; device_name: string; device_id: string;
}

function AppInner() {
  const { toast } = useToast();
  const [page, setPage] = useState<Page>('dashboard');
  const [theme, setTheme] = useState<Theme>('dark');
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfoResult | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const fetchTransfers = useCallback(async () => {
    try {
      const raw = await invoke<RawTransfer[]>('get_transfer_history');
      setTransfers(raw.map(r => ({
        id: r.id,
        fileName: r.file_name,
        fileSize: r.file_size,
        direction: r.direction === 'INCOMING' ? 'receive' : 'send',
        status: r.status.toLowerCase() as Transfer['status'],
        progress: r.progress,
        speedMbps: 0,
        secsRemaining: 0,
        deviceName: 'الجهاز',
      })));
    } catch { /* server may not be ready yet */ }
  }, []);

  const fetchDevices = useCallback(async () => {
    try {
      const raw = await invoke<RawDevice[]>('get_connected_devices');
      setDevices(raw.map(d => ({
        id: d.id,
        name: d.name,
        os: d.platform,
        type: (d.platform?.toLowerCase() === 'android' ? 'android' : 'desktop') as Device['type'],
        status: 'online' as const,
        ip: d.ip,
        tcpPort: d.tcp_port,
      })));
    } catch { /* server may not be ready yet */ }
  }, []);

  useEffect(() => {
    // Start server and get system info in one call
    invoke<SystemInfoResult>('start_link_server')
      .then(info => {
        setSystemInfo(info);
        toast('خادم DeviceLink يعمل · ' + info.ip, 'success');
      })
      .catch(() => {
        // Server might already be running; fetch info separately
        invoke<SystemInfoResult>('get_system_info').then(setSystemInfo).catch(() => {});
      });

    const id = setInterval(() => {
      fetchTransfers();
      fetchDevices();
    }, 1500);
    fetchTransfers();
    fetchDevices();
    return () => clearInterval(id);
  }, [fetchTransfers, fetchDevices]);

  const handleTheme = (t: Theme) => {
    setTheme(t);
    toast(t === 'dark' ? 'الوضع الداكن' : 'الوضع الفاتح', 'info');
  };

  return (
    <div className="app-root">
      <Sidebar
        currentPage={page}
        onNavigate={setPage}
        connectedDevices={devices}
        onAddDevice={() => { setPage('dashboard'); }}
      />
      <main className="app-content">
        {page === 'dashboard' && (
          <Dashboard
            devices={devices}
            transfers={transfers}
            systemInfo={systemInfo}
            onRefresh={fetchTransfers}
          />
        )}
        {page === 'history' && (
          <HistoryScreen
            transfers={transfers}
            onClear={async () => {
              try {
                await invoke('clear_transfer_history');
                setTransfers([]);
                toast('تم حذف جميع سجلات النقل', 'success');
              } catch (err) {
                toast('فشل حذف السجل', 'error');
              }
            }}
          />
        )}
        {page === 'settings' && (
          <SettingsScreen theme={theme} onThemeChange={handleTheme} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AppInner />
      </ToastProvider>
    </ErrorBoundary>
  );
}
