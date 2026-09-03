import { useState } from 'react';
import { Search, Filter, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { Transfer } from '../components/TransferCard';

interface Props { transfers: Transfer[]; onClear: () => void; }

type Tab = 'all' | 'send' | 'receive';
type FilterStatus = 'all' | 'completed' | 'failed' | 'cancelled';

function fmtSize(b: number) {
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  return `${(b / 1e3).toFixed(0)} KB`;
}

export function HistoryScreen({ transfers, onClear }: Props) {
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [showConfirm, setShowConfirm] = useState(false);

  const filtered = transfers.filter(t => {
    if (tab === 'send' && t.direction !== 'send') return false;
    if (tab === 'receive' && t.direction !== 'receive') return false;
    if (filterStatus !== 'all' && t.status !== filterStatus) return false;
    if (search && !t.fileName.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="history-screen">
      <div className="screen-header">
        <h1 className="screen-title">سجل النقل</h1>
        <button className="btn btn-sm btn-destructive" onClick={() => setShowConfirm(true)}>
          <Trash2 size={14} /> حذف الكل
        </button>
      </div>

      {/* Tabs */}
      <div className="tab-bar">
        {(['all', 'send', 'receive'] as Tab[]).map(t => (
          <button
            key={t}
            className={`tab-bar__item ${tab === t ? 'tab-bar__item--active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'all' ? 'الكل' : t === 'send' ? 'مُرسل' : 'مستقبَل'}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="history-filters">
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={16} style={{ position: 'absolute', insetInlineStart: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-secondary)' }} />
          <input
            className="input"
            style={{ paddingInlineStart: 36 }}
            placeholder="بحث في الملفات..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-chips">
          {(['all', 'completed', 'failed', 'cancelled'] as FilterStatus[]).map(s => (
            <button
              key={s}
              className={`filter-chip ${filterStatus === s ? 'filter-chip--active' : ''}`}
              onClick={() => setFilterStatus(s)}
            >
              <Filter size={12} />
              {s === 'all' ? 'الكل' : s === 'completed' ? 'مكتمل' : s === 'failed' ? 'فشل' : 'ملغى'}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">لا توجد نتائج</div>
          <div className="empty-state-desc">
            {search ? 'جرب كلمة بحث مختلفة' : 'لا توجد عمليات نقل في هذه الفئة'}
          </div>
        </div>
      ) : (
        <div className="history-table">
          <div className="history-table__head">
            <span>الملف</span>
            <span>الحجم</span>
            <span>الجهاز</span>
            <span>الاتجاه</span>
            <span>الحالة</span>
          </div>
          {filtered.map(t => (
            <div key={t.id} className="history-table__row">
              <span className="history-table__name">{t.fileName}</span>
              <span className="text-secondary">{fmtSize(t.fileSize)}</span>
              <span className="text-secondary">{t.deviceName}</span>
              <span>
                {t.direction === 'send'
                  ? <><ArrowUp size={12} style={{ color: 'var(--color-primary)' }} /> إرسال</>
                  : <><ArrowDown size={12} style={{ color: 'var(--color-secondary)' }} /> استقبال</>
                }
              </span>
              <StatusBadge status={t.status as any} />
            </div>
          ))}
        </div>
      )}

      {/* Confirm Dialog */}
      {showConfirm && (
        <div className="scrim" onClick={() => setShowConfirm(false)}>
          <div className="dialog" onClick={e => e.stopPropagation()}>
            <h3 style={{ font: 'var(--type-h3)', marginBottom: 8 }}>حذف السجل</h3>
            <p className="text-secondary">هل تريد حذف جميع سجلات النقل؟ لا يمكن التراجع.</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 24, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setShowConfirm(false)}>إلغاء</button>
              <button className="btn btn-destructive" onClick={() => { onClear(); setShowConfirm(false); }}>حذف</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
