import { Globe, Home, History, Settings, Monitor, Smartphone, Plus } from 'lucide-react';
import waslLogo from '../assets/logo.png';
import { Device } from './DeviceCard';

type Page = 'dashboard' | 'history' | 'settings';

interface Props {
  currentPage: Page;
  onNavigate: (p: Page) => void;
  connectedDevices: Device[];
  onAddDevice: () => void;
  /** Send to any device, not just phones paired on this network. */
  onInternet: () => void;
}

const NAV = [
  { id: 'dashboard', label: 'الرئيسية',  Icon: Home },
  { id: 'history',   label: 'السجل',     Icon: History },
  { id: 'settings',  label: 'الإعدادات', Icon: Settings },
] as const;

export function Sidebar({ currentPage, onNavigate, connectedDevices, onAddDevice, onInternet }: Props) {
  return (
    <aside className="sidebar">
      {/* Logo */}
      <div className="sidebar__logo">
        {/* Same mark as the window/installer icon, not a generic glyph. */}
        <div className="sidebar__logo-icon">
          <img src={waslLogo} alt="" width={22} height={22} />
        </div>
        <span className="sidebar__logo-text">وصل</span>
      </div>

      <div className="divider" style={{ margin: '0 0 8px' }} />

      {/* Navigation */}
      <nav className="sidebar__nav">
        {NAV.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`sidebar__nav-item ${currentPage === id ? 'sidebar__nav-item--active' : ''}`}
            onClick={() => onNavigate(id as Page)}
          >
            <Icon size={18} />
            <span>{label}</span>
          </button>
        ))}
        <button className="sidebar__nav-item" onClick={onInternet}>
          <Globe size={18} />
          <span>عبر الإنترنت</span>
        </button>
      </nav>

      <div className="divider" />

      {/* Devices */}
      <div className="sidebar__section-label">الأجهزة</div>
      <div className="sidebar__devices">
        {connectedDevices.map(d => {
          const Icon = d.type === 'windows' ? Monitor : Smartphone;
          return (
            <div key={d.id} className="sidebar__device-item">
              <Icon size={15} />
              <span className="sidebar__device-name">{d.name}</span>
              <span className={`sidebar__device-dot ${d.status === 'online' ? 'online' : ''}`} />
            </div>
          );
        })}
      </div>

      <button className="sidebar__add-btn btn btn-secondary btn-sm" onClick={onAddDevice}>
        <Plus size={15} /> إضافة جهاز
      </button>
    </aside>
  );
}
