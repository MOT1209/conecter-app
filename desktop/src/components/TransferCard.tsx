import { Pause, Play, X, FileText, Image, Video, Music, Archive, Code, File } from 'lucide-react';
import { fmtSize, fmtSpeed, fmtDuration, etaSeconds } from '../lib/format';

export interface Transfer {
  id: string;
  fileName: string;
  fileSize: number;
  direction: 'send' | 'receive';
  status: 'pending' | 'transferring' | 'paused' | 'completed' | 'failed' | 'cancelled';
  progress: number; // 0–1
  speedMbps: number;
  secsRemaining: number;
  deviceName: string;
}

function FileIcon({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return <Image size={20} />;
  if (['mp4','mov','avi','mkv','webm'].includes(ext)) return <Video size={20} />;
  if (['mp3','wav','flac','aac'].includes(ext)) return <Music size={20} />;
  if (['zip','tar','gz','rar','7z'].includes(ext)) return <Archive size={20} />;
  if (['js','ts','py','rs','kt','go','java','c','cpp'].includes(ext)) return <Code size={20} />;
  if (['pdf','doc','docx','txt','md'].includes(ext)) return <FileText size={20} />;
  return <File size={20} />;
}

interface Props {
  transfer: Transfer;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
}

export function TransferCard({ transfer, onPause, onResume, onCancel }: Props) {
  const pct = Math.round(transfer.progress * 100);
  const isActive = transfer.status === 'transferring' || transfer.status === 'paused';
  const eta = transfer.status === 'transferring'
    ? etaSeconds(transfer.fileSize, transfer.progress, transfer.speedMbps)
    : null;

  return (
    <div className="card transfer-card">
      <div className="transfer-card__header">
        <div className="transfer-card__file">
          <span className="transfer-card__icon text-secondary">
            <FileIcon name={transfer.fileName} />
          </span>
          <div>
            <div className="transfer-card__name">{transfer.fileName}</div>
            <div className="transfer-card__meta text-secondary">
              {fmtSize(transfer.fileSize)}{transfer.deviceName ? ` · ${transfer.deviceName}` : ''}
            </div>
          </div>
        </div>
        {isActive && (
          <div className="transfer-card__pct">{pct}%</div>
        )}
        {transfer.status === 'completed' && <span className="badge badge-success">مكتمل</span>}
        {transfer.status === 'failed'    && <span className="badge badge-error">فشل</span>}
        {transfer.status === 'cancelled' && <span className="badge badge-neutral">ملغى</span>}
      </div>

      {isActive && (
        <>
          <div className="progress-track" style={{ marginTop: 12 }}>
            <div
              className={`progress-fill ${transfer.status === 'paused' ? 'warning' : ''}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="transfer-card__stats">
            <span className="text-secondary">
              {fmtSize(transfer.fileSize * transfer.progress)} / {fmtSize(transfer.fileSize)}
            </span>
            <span className="text-secondary">
              {transfer.status === 'paused'
                ? 'موقف مؤقتاً'
                : `${fmtSpeed(transfer.speedMbps)} · ${fmtDuration(eta)}`}
            </span>
          </div>
          <div className="transfer-card__actions">
            {transfer.status === 'transferring' && onPause && (
              <button className="btn btn-sm btn-secondary" onClick={onPause}>
                <Pause size={14} /> إيقاف
              </button>
            )}
            {transfer.status === 'paused' && onResume && (
              <button className="btn btn-sm btn-primary" onClick={onResume}>
                <Play size={14} /> استئناف
              </button>
            )}
            {onCancel && (
              <button className="btn btn-sm btn-destructive" onClick={onCancel}>
                <X size={14} /> إلغاء
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
