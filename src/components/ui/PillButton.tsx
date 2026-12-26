import React from 'react';
import styles from './PillButton.module.css';

export type PillButtonVariant =
  | 'glass'
  | 'heroGlass'
  | 'cta'
  | 'accent'
  | 'completed'
  | 'danger';

export type PillButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface PillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillButtonVariant;
  size?: PillButtonSize;
  iconOnly?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

/**
 * Reusable tactile pill/circle button with consistent 3D bevel, gradient, and elevation.
 */
export const PillButton: React.FC<PillButtonProps> = ({
  variant = 'glass',
  size = 'sm',
  iconOnly = false,
  className = '',
  type = 'button',
  children,
  ...rest
}) => {
  return (
    <button
      type={type}
      className={`${styles.pill} ${styles[`variant_${variant}`]} ${
        styles[`size_${size}`]
      } ${iconOnly ? styles.iconOnly : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
