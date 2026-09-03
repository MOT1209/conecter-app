import { Monitor, Smartphone, ChevronRight } from 'lucide-react';
import { StatusBadge } from './StatusBadge';

export interface Device {
  id: string;
  name: string;
  os: string;
  type: 'windows' | 'android';
  status: 'online' | 'offline';
  ip?: string;
  tcpPort?: number;
}

interface Props {
  device: Device;
  selected?: boolean;
  onConnect?: () => void;
  progress?: number; // 0–1 during transfer
}

export function DeviceCard({ device, selected, onConnect, progress }: Props) {
  const Icon = device.type === 'windows' ? Monitor : Smartphone;
  return (
    <div
      className={`device-card card ${selected ? 'device-card--selected' : ''}`}
      onClick={onConnect}
      style={{ cursor: onConnect ? 'pointer' : 'default' }}
    >
      <div className="device-card__left">
        <div className="device-card__icon">
          <Icon size={22} />
        </div>
        <div className="device-card__info">
          <span className="device-card__name">{device.name}</span>
          <span className="device-card__os text-secondary">{device.os}</span>
        </div>
      </div>
      <div className="device-card__right">
        <StatusBadge status={device.status} />
        {onConnect && device.status === 'online' && (
          <ChevronRight size={16} className="text-secondary icon-flip-rtl" />
        )}
      </div>
      {progress !== undefined && progress > 0 && (
        <div className="device-card__progress" style={{ gridColumn: '1/-1' }}>
          <div className="progress-track" style={{ marginTop: 8 }}>
            <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
