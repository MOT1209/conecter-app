import { useEffect, useState } from 'react';
import { FileDown, ShieldAlert } from 'lucide-react';

export interface TransferRequest {
  transfer_id: string;
  file_name: string;
  file_size: number;
  device_id: string;
  device_name: string;
  timeout_secs: number;
}

interface Props {
  request: TransferRequest;
  onApprove: (transferId: string) => void;
  onDeny: (transferId: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  const units = ['كيلوبايت', 'ميغابايت', 'غيغابايت'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * Blocking consent dialog. The backend writes nothing to disk until the user
 * presses "قبول" here — letting the countdown run out is a rejection.
 */
export function TransferApprovalDialog({ request, onApprove, onDeny }: Props) {
  const [remaining, setRemaining] = useState(request.timeout_secs);

  useEffect(() => {
    setRemaining(request.timeout_secs);
    const id = setInterval(() => {
      setRemaining(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [request.transfer_id, request.timeout_secs]);

  return (
    <div className="approval-overlay" role="dialog" aria-modal="true">
      <div className="approval-card">
        <div className="approval-icon">
          <FileDown size={28} />
        </div>

        <h2 className="approval-title">طلب استلام ملف</h2>

        <p className="approval-device">
          من جهاز: <strong>{request.device_name}</strong>
        </p>

        <div className="approval-file">
          <span className="approval-file-name" title={request.file_name}>
            {request.file_name}
          </span>
          <span className="approval-file-size">{formatSize(request.file_size)}</span>
        </div>

        <p className="approval-warning">
          <ShieldAlert size={14} />
          لا تقبل ملفات من أجهزة لا تعرفها.
        </p>

        <div className="approval-actions">
          <button
            className="approval-btn approval-btn-deny"
            onClick={() => onDeny(request.transfer_id)}
          >
            رفض
          </button>
          <button
            className="approval-btn approval-btn-accept"
            onClick={() => onApprove(request.transfer_id)}
          >
            قبول
          </button>
        </div>

        <p className="approval-timer">
          يُرفض تلقائياً خلال <strong>{remaining}</strong> ثانية
        </p>
      </div>
    </div>
  );
}
