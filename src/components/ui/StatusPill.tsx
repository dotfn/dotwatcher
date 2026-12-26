import React from 'react';
import { Bookmark, Check, Play, XCircle } from 'lucide-react';
import { WatchStatus } from '../../types/media';
import { getStatusLabel } from '../../utils/format';
import styles from './StatusPill.module.css';

interface StatusPillProps {
  status: WatchStatus;
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
  className?: string;
}

/**
 * Reusable tactile status badge/button with consistent 3D bevel and status coloring.
 */
export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  onClick,
  title,
  className = '',
}) => {
  const icon =
    status === 'watching' ? (
      <Play size={10} strokeWidth={2.5} fill="currentColor" />
    ) : status === 'planned' ? (
      <Bookmark size={10} strokeWidth={2.5} fill="currentColor" />
    ) : status === 'completed' ? (
      <Check size={11} strokeWidth={2.7} />
    ) : (
      <XCircle size={10} strokeWidth={2.4} />
    );

  const label = getStatusLabel(status);

  if (onClick) {
    return (
      <button
        type="button"
        className={`${styles.statusPill} ${styles.statusPillBtn} ${styles[status]} ${className}`}
        onClick={onClick}
        title={title ?? label}
      >
        {icon}
        <span className={styles.statusPillLabel}>{label}</span>
      </button>
    );
  }

  return (
    <span
      className={`${styles.statusPill} ${styles[status]} ${className}`}
      title={title ?? label}
    >
      {icon}
      <span className={styles.statusPillLabel}>{label}</span>
    </span>
  );
};
