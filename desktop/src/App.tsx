import { checkForUpdate } from './lib/updater';
import { useState, useEffect, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { ToastProvider, useToast } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './screens/Dashboard';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TransferApprovalDialog, TransferRequest } from './components/TransferApprovalDialog';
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
  tls_fingerprint: string; public_key: string;
}

interface ProgressEvent {
  transfer_id: string; file_name: string; direction: string;
  status: string; progress: number; bytes_transferred: number; speed_mbps: number;
}

interface DeviceConnectedEvent {
  device_id: string; name: string; ip: string; tcp_port: number; platform: string;
}

function AppInner() {
  const { toast } = useToast();
  const [page, setPage] = useState<Page>('dashboard');
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('wasl.theme') === 'light' ? 'light' : 'dark'));
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfoResult | null>(null);
  const [approvalQueue, setApprovalQueue] = useState<TransferRequest[]>([]);
  const [booted, setBooted] = useState(false);

  // Toast is recreated on every render; keep a stable ref for event handlers so
  // the listeners are registered exactly once.
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('wasl.theme', theme);
  }, [theme]);

  useEffect(() => {
    void checkForUpdate().then(update => {
      if (update) toastRef.current(`يتوفر وصل ${update.version}. تجده في الإعدادات.`, 'info');
    });
  }, []);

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
        deviceName: '',
      })));
    } catch (e) { console.warn('[boot] snapshot not ready:', e); }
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
    } catch (e) { console.warn('[boot] snapshot not ready:', e); }
  }, []);

  // ── Boot: start the server, then load the initial snapshot once ─────────────
  useEffect(() => {
    invoke<SystemInfoResult>('start_link_server')
      .then(info => {
        setSystemInfo(info);
        toastRef.current('خادم وصل يعمل (مشفّر) · ' + info.ip, 'success');
      })
      .catch(err => {
        toastRef.current('تعذّر بدء الخادم: ' + String(err), 'error');
        invoke<SystemInfoResult>('get_system_info').then(setSystemInfo).catch(() => {});
      });

    Promise.allSettled([fetchTransfers(), fetchDevices()]).finally(() => setBooted(true));
  }, [fetchTransfers, fetchDevices]);

  // ── Live updates pushed from Rust — no polling ─────────────────────────────
  useEffect(() => {
    const unlisteners: Promise<UnlistenFn>[] = [];

    // A file is offered: queue it for the user's explicit consent.
    unlisteners.push(listen<TransferRequest>('transfer-request', event => {
      setApprovalQueue(queue =>
        queue.some(r => r.transfer_id === event.payload.transfer_id)
          ? queue
          : [...queue, event.payload]
      );
    }));

    unlisteners.push(listen<{ transfer_id: string }>('transfer-request-expired', event => {
      setApprovalQueue(queue => queue.filter(r => r.transfer_id !== event.payload.transfer_id));
      toastRef.current('انتهت مهلة طلب الاستلام — تم الرفض', 'info');
    }));

    // Progress arrives at ~2 Hz from the backend; patch the row in place.
    unlisteners.push(listen<ProgressEvent>('transfer-progress', event => {
      const p = event.payload;
      setTransfers(prev => {
        const next = prev.slice();
        const idx = next.findIndex(t => t.id === p.transfer_id);
        const row: Transfer = {
          id: p.transfer_id,
          fileName: p.file_name,
          fileSize: idx >= 0 ? next[idx].fileSize : p.bytes_transferred,
          direction: p.direction === 'INCOMING' ? 'receive' : 'send',
          status: p.status.toLowerCase() as Transfer['status'],
          progress: p.progress,
          speedMbps: p.speed_mbps,
          secsRemaining: 0,
          deviceName: idx >= 0 ? next[idx].deviceName : '',
        };
        if (idx >= 0) next[idx] = { ...next[idx], ...row };
        else next.unshift(row);
        return next;
      });
    }));

    unlisteners.push(listen<ProgressEvent>('transfer-completed', event => {
      toastRef.current(`اكتمل النقل: ${event.payload.file_name}`, 'success');
      fetchTransfers();
    }));

    unlisteners.push(listen<{ file_name: string }>('transfer-failed', event => {
      toastRef.current(`فشل النقل: ${event.payload.file_name}`, 'error');
      fetchTransfers();
    }));

    unlisteners.push(listen('transfer-cancelled', () => {
      toastRef.current('تم إلغاء النقل', 'info');
      fetchTransfers();
    }));

    unlisteners.push(listen<DeviceConnectedEvent>('device-connected', event => {
      const d = event.payload;
      setDevices(prev => {
        const without = prev.filter(x => x.id !== d.device_id);
        return [...without, {
          id: d.device_id,
          name: d.name,
          os: d.platform,
          type: (d.platform?.toLowerCase() === 'android' ? 'android' : 'desktop') as Device['type'],
          status: 'online' as const,
          ip: d.ip,
          tcpPort: d.tcp_port,
        }];
      });
      toastRef.current(`اتصل جهاز: ${d.name}`, 'success');
    }));

    unlisteners.push(listen<{ device_id: string }>('device-disconnected', event => {
      setDevices(prev => prev.filter(d => d.id !== event.payload.device_id));
    }));

    unlisteners.push(listen<{ message: string }>('security-alert', event => {
      toastRef.current(event.payload.message, 'error');
    }));

    unlisteners.push(listen<{ url: string }>('link-shared', event => {
      toastRef.current(`رابط مشارَك: ${event.payload.url}`, 'info');
    }));

    unlisteners.push(listen<{ scope: string; error: string }>('server-error', event => {
      toastRef.current(`خطأ في الخادم (${event.payload.scope}): ${event.payload.error}`, 'error');
    }));

    return () => {
      unlisteners.forEach(p => p.then(un => un()).catch(() => {}));
    };
  }, [fetchTransfers]);

  const respondToRequest = useCallback(async (transferId: string, accept: boolean) => {
    setApprovalQueue(queue => queue.filter(r => r.transfer_id !== transferId));
    try {
      await invoke<boolean>(accept ? 'approve_transfer' : 'deny_transfer', { transferId });
      toastRef.current(accept ? 'تم قبول الملف' : 'تم رفض الملف', accept ? 'success' : 'info');
    } catch (err) {
      toastRef.current('تعذّر إرسال القرار: ' + String(err), 'error');
    }
  }, []);

  const controlTransfer = useCallback(async (transferId: string, action: 'PAUSE' | 'RESUME' | 'CANCEL') => {
    // Optimistic: reflect the intent immediately, the backend confirms via events.
    setTransfers(prev => prev.map(t =>
      t.id === transferId
        ? { ...t, status: action === 'PAUSE' ? 'paused' : action === 'RESUME' ? 'transferring' : t.status }
        : t
    ));
    try {
      await invoke('control_transfer', { transferId, action });
    } catch (err) {
      toastRef.current('تعذّر تنفيذ الأمر: ' + String(err), 'error');
    }
  }, []);

  const openInternet = () => {
    invoke('open_internet', { theme }).catch(err => toast('تعذّر فتح النافذة: ' + String(err), 'error'));
  };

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
        onInternet={openInternet}
      />
      <main className="app-content">
        {page === 'dashboard' && (
          <Dashboard
            devices={devices}
            transfers={transfers}
            systemInfo={systemInfo}
            onRefresh={fetchTransfers}
            onControlTransfer={controlTransfer}
            onInternet={openInternet}
            loading={!booted}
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
              } catch {
                toast('فشل حذف السجل', 'error');
              }
            }}
          />
        )}
        {page === 'settings' && (
          <SettingsScreen theme={theme} onThemeChange={handleTheme} />
        )}
      </main>

      {approvalQueue.length > 0 && (
        <TransferApprovalDialog
          request={approvalQueue[0]}
          onApprove={id => respondToRequest(id, true)}
          onDeny={id => respondToRequest(id, false)}
        />
      )}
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
