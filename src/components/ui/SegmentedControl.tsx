import React from 'react';
import { motion } from 'motion/react';
import styles from './SegmentedControl.module.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  id?: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel?: string;
  variant?: 'surface' | 'heroGlass';
  className?: string;
}

/**
 * Reusable animated segmented pill control with tactile 3D surface and spring active pill.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  variant = 'surface',
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`${styles.track} ${styles[`variant_${variant}`]} ${className}`}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            id={opt.id}
            type="button"
            className={`${styles.segmentBtn} ${
              isActive ? styles.activeText : ''
            }`}
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                className={styles.activeBg}
                transition={{
                  type: 'spring',
                  stiffness: 520,
                  damping: 36,
                  mass: 0.7,
                }}
              />
            )}
            <span className={styles.segmentBtnInner}>
              {opt.icon}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
