import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Download, Upload, Archive, X } from 'lucide-react';
import {
  dismissTransfer,
  getTransfers,
  subscribeTransfers,
  type TransferProgress,
} from '../services/downloadManager';

export function TransferBanner() {
  const [items, setItems] = useState<TransferProgress[]>(() => getTransfers());

  useEffect(() => {
    setItems(getTransfers());
    return subscribeTransfers(() => setItems(getTransfers()));
  }, []);

  if (!items.length) return null;

  return (
    <div className="transfer-stack" role="region" aria-label="File transfers">
      {items.map((item) => {
        const Icon =
          item.error
            ? AlertCircle
            : item.done
              ? CheckCircle2
              : item.kind === 'restore'
                ? Upload
                : item.kind === 'export'
                  ? Archive
                  : Download;

        return (
          <div
            key={item.id}
            className={
              'transfer-card' +
              (item.done && !item.error ? ' is-done' : '') +
              (item.error ? ' is-error' : '')
            }
            role="status"
          >
            <div className="transfer-head">
              <span className="transfer-icon">
                <Icon size={18} />
              </span>
              <div className="transfer-meta">
                <strong className="transfer-title">{item.title}</strong>
                <span className="transfer-stage">
                  {item.error ? item.error : item.stage}
                  {item.detail ? ` · ${item.detail}` : ''}
                </span>
              </div>
              {item.percent >= 0 && (
                <span className="transfer-pct">{item.percent}%</span>
              )}
              {item.done && (
                <button
                  type="button"
                  className="icon-button transfer-close"
                  aria-label="Dismiss transfer"
                  onClick={() => dismissTransfer(item.id)}
                >
                  <X size={15} />
                </button>
              )}
            </div>
            {!item.error && (
              <div
                className="transfer-bar-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={item.percent >= 0 ? item.percent : undefined}
              >
                <div
                  className={
                    'transfer-bar-fill' + (item.percent < 0 ? ' is-indeterminate' : '')
                  }
                  style={item.percent >= 0 ? { width: `${item.percent}%` } : undefined}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
