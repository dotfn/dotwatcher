import React from 'react';
import { Check, Clapperboard, Plus, Star } from 'lucide-react';
import { LibraryItem, WatchStatus } from '../../types/media';
import { getTmdbImageUrl } from '../../services/tmdb';
import {
  calculateProgressPercent,
  countWatchedEpisodes,
  formatEpisodeCode,
  getCategoryLabel,
} from '../../utils/format';
import { QuickRatePopover } from '../QuickRatePopover/QuickRatePopover';
import { PillButton, StatusPill } from '../ui';
import styles from './MediaCard.module.css';

interface MediaCardProps {
  item: LibraryItem;
  onSelect: (item: LibraryItem) => void;
  onIncrementEpisode: (item: LibraryItem, e: React.MouseEvent) => void;
  onToggleFavorite: (item: LibraryItem, e: React.MouseEvent) => void;
  onToggleCompleted: (item: LibraryItem, e: React.MouseEvent) => void;
  onQuickSetStatus?: (
    item: LibraryItem,
    nextStatus: WatchStatus,
    e: React.MouseEvent
  ) => void;
  onQuickRate: (item: LibraryItem, rating: number | null) => void;
  hideStatusBadge?: boolean;
}

const MediaCardComponent: React.FC<MediaCardProps> = ({
  item,
  onSelect,
  onIncrementEpisode,
  onToggleFavorite,
  onToggleCompleted,
  onQuickSetStatus,
  onQuickRate,
  hideStatusBadge = false,
}) => {
  const posterUrl = getTmdbImageUrl(item.posterPath, 'w500');
  const isEpisodic = item.tmdbType === 'tv';
  const progressPct = calculateProgressPercent(item);
  const watchedCount = countWatchedEpisodes(item);
  const presetIndex = (item.tmdbId % 4) + 1;

  const isDone = item.status === 'completed';
  const isWatching = item.status === 'watching';
  const isPlanned = item.status === 'planned';

  const statusToneClass =
    item.status === 'completed'
      ? styles.cardCompleted
      : item.status === 'watching'
      ? styles.cardWatching
      : item.status === 'planned'
      ? styles.cardPlanned
      : styles.cardDropped;

  return (
    <article className={`${styles.card} ${statusToneClass}`}>
      <div className={`${styles.posterWrap} ${styles[`preset${presetIndex}`]}`}>
        <button
          type="button"
          className={styles.posterButton}
          onClick={() => onSelect(item)}
          aria-label={`Abrir ${item.title}`}
        >
          {posterUrl ? (
            <img
              src={posterUrl}
              alt={item.title}
              className={styles.posterImg}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <div className={styles.posterArtwork}>
              <div className={styles.artworkTop}>
                <span className={styles.appleTvTag}>
                  <Clapperboard size={13} strokeWidth={2.2} />
                  <span>{getCategoryLabel(item.category)}</span>
                </span>
              </div>
              <div className={styles.artworkBottom}>
                <span className={styles.artworkDisplayTitle}>{item.title}</span>
                {item.originalTitle && item.originalTitle !== item.title && (
                  <span className={styles.artworkOriginal}>
                    {item.originalTitle}
                  </span>
                )}
                <span className={styles.artworkSub}>
                  {item.releaseYear}
                  {item.genres.length > 0
                    ? ` · ${item.genres.slice(0, 2).join(' · ')}`
                    : ''}
                </span>
              </div>
            </div>
          )}
        </button>

        {/* Top Row: Clickable Status Pill (Left, hidden when Completed to avoid duplicating the ✓ button) + 2-Button Action Dock (Right) */}
        <div className={styles.posterTopRow}>
          {!hideStatusBadge && !isDone ? (
            <div className={styles.topBadgeRow}>
              {onQuickSetStatus && (isWatching || isPlanned) ? (
                <StatusPill
                  status={item.status}
                  onClick={(e) =>
                    onQuickSetStatus(
                      item,
                      isPlanned ? 'watching' : 'planned',
                      e
                    )
                  }
                  title={
                    isPlanned
                      ? 'En Por ver (clic para pasar a Viendo)'
                      : 'Viendo (clic para pasar a Por ver)'
                  }
                />
              ) : (
                <StatusPill status={item.status} />
              )}
            </div>
          ) : (
            <span />
          )}

          {/* Top-Right Visual Action Dock: Visto + Favorita (2 clean circles, zero redundancy) */}
          <div className={styles.topRightActions}>
            <PillButton
              size="xs"
              iconOnly
              variant={isDone ? 'completed' : 'heroGlass'}
              onClick={(e) => onToggleCompleted(item, e)}
              aria-label={
                isDone
                  ? `Desmarcar ${item.title} como vista`
                  : `Marcar ${item.title} como vista`
              }
              title={
                isDone ? 'Ya vista (clic para reabrir)' : 'Marcar como vista'
              }
            >
              <Check size={14} strokeWidth={2.6} />
            </PillButton>

            <PillButton
              size="xs"
              iconOnly
              variant={item.favorite ? 'accent' : 'heroGlass'}
              onClick={(e) => onToggleFavorite(item, e)}
              aria-label={
                item.favorite
                  ? `Quitar ${item.title} de favoritos`
                  : `Marcar ${item.title} como favorito`
              }
              title={item.favorite ? 'Favorito' : 'Marcar favorito'}
            >
              <Star
                size={13}
                strokeWidth={2.2}
                fill={item.favorite ? 'currentColor' : 'none'}
              />
            </PillButton>
          </div>
        </div>

        {/* Bottom Progress Bar (for Watching series) or Status Color Accent Strip */}
        {isEpisodic && !isDone ? (
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progreso de ${item.title}`}
          >
            <div
              className={styles.progressFill}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        ) : (
          <div
            className={`${styles.statusBottomStrip} ${
              styles[`strip_${item.status}`]
            }`}
            aria-hidden="true"
          />
        )}
      </div>

      <div className={styles.captionBar}>
        <div className={styles.captionTopRow}>
          <div className={styles.captionMain}>
            <button
              type="button"
              className={styles.titleBtn}
              onClick={() => onSelect(item)}
            >
              <h3 className={styles.title}>{item.title}</h3>
            </button>

            <div className={styles.subMetaRow}>
              {isEpisodic ? (
                <span className={styles.epMeta}>
                  {formatEpisodeCode(item.currentSeason, item.currentEpisode)} ·{' '}
                  {watchedCount}/{item.totalEpisodes}
                </span>
              ) : (
                <span className={styles.epMeta}>
                  {item.releaseYear} · {item.runtimeMinutes} min
                </span>
              )}
            </div>
          </div>

          {isEpisodic && !isDone && (
            <PillButton
              size="xs"
              variant="glass"
              className={styles.stepBtn}
              onClick={(e) => onIncrementEpisode(item, e)}
              aria-label={`Avanzar un episodio en ${item.title}`}
            >
              <Plus size={12} strokeWidth={2.5} />
              <span>1 EP</span>
            </PillButton>
          )}
        </div>

        <QuickRatePopover
          currentRating={item.personalRating}
          onSelectRating={(score) => onQuickRate(item, score)}
          title={`Calificar ${item.title}`}
        />
      </div>
    </article>
  );
};

export const MediaCard = React.memo(
  MediaCardComponent,
  (prev, next) =>
    prev.item === next.item && prev.hideStatusBadge === next.hideStatusBadge
);
