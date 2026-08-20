import { Wifi, WifiOff, ArrowUpDown, Pause, CheckCircle2, XCircle } from 'lucide-react';

type Status = 'online' | 'offline' | 'transferring' | 'paused' | 'completed' | 'failed' | 'cancelled';

const MAP: Record<Status, { cls: string; icon: React.ReactNode; label: string }> = {
  online:       { cls: 'badge-success', icon: <Wifi size={12} />,        label: 'متصل' },
  offline:      { cls: 'badge-neutral', icon: <WifiOff size={12} />,     label: 'غير متصل' },
  transferring: { cls: 'badge-info',    icon: <ArrowUpDown size={12} />, label: 'جارٍ النقل' },
  paused:       { cls: 'badge-warning', icon: <Pause size={12} />,       label: 'موقف' },
  completed:    { cls: 'badge-success', icon: <CheckCircle2 size={12} />,label: 'مكتمل' },
  failed:       { cls: 'badge-error',   icon: <XCircle size={12} />,     label: 'فشل' },
  cancelled:    { cls: 'badge-neutral', icon: <XCircle size={12} />,     label: 'ملغى' },
};

export function StatusBadge({ status }: { status: Status }) {
  const { cls, icon, label } = MAP[status] ?? MAP.offline;
  return (
    <span className={`badge ${cls}`}>
      {icon} {label}
    </span>
  );
}
