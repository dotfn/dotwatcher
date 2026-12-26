import type { CSSProperties } from 'react';
import styles from './Skeleton.module.css';

export type SkeletonRadius = 'sm' | 'md' | 'lg' | 'xl' | 'pill' | 'circle';

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: SkeletonRadius;
  tone?: 'default' | 'hero';
  className?: string;
  style?: CSSProperties;
}

const RADIUS_CLASS: Record<SkeletonRadius, string> = {
  sm: styles.radiusSm,
  md: styles.radiusMd,
  lg: styles.radiusLg,
  xl: styles.radiusXl,
  pill: styles.radiusPill,
  circle: styles.radiusCircle,
};

export function Skeleton({
  width,
  height,
  radius = 'md',
  tone = 'default',
  className = '',
  style,
}: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={`${styles.skeleton} ${RADIUS_CLASS[radius]} ${
        tone === 'hero' ? styles.toneHero : ''
      } ${className}`}
      style={{
        width,
        height,
        ...style,
      }}
    />
  );
}

export function PosterCardSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div className={styles.posterCard} aria-hidden="true">
      <Skeleton className={styles.posterBox} radius="lg" />
      <div className={styles.posterMeta}>
        <Skeleton width="78%" height={compact ? 12 : 14} radius="sm" />
        <Skeleton width="46%" height={compact ? 10 : 12} radius="sm" />
      </div>
    </div>
  );
}

export function HeroBannerSkeleton() {
  return (
    <section
      className={styles.heroBanner}
      aria-busy="true"
      aria-label="Cargando destacados en emisión"
    >
      <div className={styles.heroTopRow}>
        <Skeleton width={176} height={28} radius="pill" tone="hero" />
        <div className={styles.heroArrows}>
          <Skeleton width={34} height={34} radius="circle" tone="hero" />
          <Skeleton width={34} height={34} radius="circle" tone="hero" />
        </div>
      </div>

      <div className={styles.heroBottom}>
        <Skeleton width="68%" height={40} radius="md" tone="hero" />
        <div className={styles.heroMetaRow}>
          <Skeleton width={130} height={16} radius="sm" tone="hero" />
          <Skeleton width={46} height={18} radius="sm" tone="hero" />
          <Skeleton width={68} height={18} radius="sm" tone="hero" />
        </div>
        <Skeleton width="92%" height={14} radius="sm" tone="hero" />
        <Skeleton width="74%" height={14} radius="sm" tone="hero" />
        <div className={styles.heroActions}>
          <Skeleton width={190} height={44} radius="pill" tone="hero" />
          <Skeleton width={104} height={44} radius="pill" tone="hero" />
        </div>
      </div>
    </section>
  );
}

export function ContinueCardSkeleton() {
  return (
    <div className={styles.continueCard} aria-hidden="true">
      <Skeleton className={styles.continueThumb} radius="md" />
      <div className={styles.continueBody}>
        <div className={styles.continueTitleRow}>
          <Skeleton width="34%" height={16} radius="sm" />
          <Skeleton width={104} height={22} radius="pill" />
        </div>
        <Skeleton width="52%" height={12} radius="sm" />
        <Skeleton width="100%" height={7} radius="pill" />
      </div>
      <Skeleton width={74} height={32} radius="pill" />
    </div>
  );
}

export function EpisodeRowSkeleton() {
  return (
    <div className={styles.episodeRow} aria-hidden="true">
      <Skeleton width={30} height={30} radius="circle" />
      <Skeleton width={32} height={14} radius="sm" />
      <div className={styles.episodeInfo}>
        <Skeleton width="46%" height={14} radius="sm" />
        <Skeleton width="28%" height={11} radius="sm" />
      </div>
      <Skeleton width={68} height={26} radius="pill" />
    </div>
  );
}

export function ProviderChipsSkeleton({ count = 6 }: { count?: number }) {
  const widths = [74, 92, 68, 86, 62, 98, 78, 84, 70, 90];
  return (
    <div className={styles.providerRow} aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className={styles.providerChip}>
          <Skeleton width={22} height={22} radius="sm" />
          <Skeleton width={widths[idx % widths.length]} height={12} radius="sm" />
        </div>
      ))}
    </div>
  );
}

export function AiCardSkeleton() {
  return (
    <div className={styles.aiCard} aria-hidden="true">
      <Skeleton className={styles.aiPoster} radius="md" />
      <div className={styles.aiBody}>
        <div className={styles.aiMetaRow}>
          <Skeleton width={64} height={18} radius="pill" />
          <Skeleton width={38} height={14} radius="sm" />
          <Skeleton width={44} height={14} radius="sm" />
        </div>
        <Skeleton width="72%" height={18} radius="sm" />
        <Skeleton width="96%" height={12} radius="sm" />
        <Skeleton width="82%" height={12} radius="sm" />
        <div className={styles.aiFooter}>
          <Skeleton width={92} height={28} radius="pill" />
          <Skeleton width={64} height={28} radius="pill" />
        </div>
      </div>
    </div>
  );
}
