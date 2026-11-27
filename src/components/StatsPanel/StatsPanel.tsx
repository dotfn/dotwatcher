import React from 'react';
import {
  Clock,
  Film,
  Sparkles,
  Star,
  Trash2,
  Tv,
} from 'lucide-react';
import {
  LibraryItem,
  UserPreferences,
  WatchLogEntry,
} from '../../types/media';
import { getTmdbImageUrl } from '../../services/tmdb';
import { PillButton } from '../ui';
import {
  countWatchedEpisodes,
  formatStarScore,
  getCategoryLabel,
  normalizeToFiveStarScale,
} from '../../utils/format';
import styles from './StatsPanel.module.css';

interface StatsPanelProps {
  library: LibraryItem[];
  history: WatchLogEntry[];
  preferences: UserPreferences;
  onSelectMediaId: (mediaId: string) => void;
  onDeleteLogEntry: (logId: string) => void;
}

const STAR_TIERS = [5, 4, 3, 2, 1];

export const StatsPanel: React.FC<StatsPanelProps> = ({
  library,
  history,
  onSelectMediaId,
  onDeleteLogEntry,
}) => {
  const moviesWatched = library.filter(
    (i) => i.category === 'movie' && i.status === 'completed'
  ).length;

  const seriesWatching = library.filter(
    (i) => i.category !== 'movie' && i.status === 'watching'
  ).length;

  const seriesCompleted = library.filter(
    (i) => i.category !== 'movie' && i.status === 'completed'
  ).length;

  const totalEpisodesWatched = library
    .filter((i) => i.tmdbType === 'tv')
    .reduce((acc, item) => acc + countWatchedEpisodes(item), 0);

  const totalMinutesWatched = library.reduce((acc, item) => {
    if (item.tmdbType === 'movie') {
      return item.status === 'completed'
        ? acc + (item.runtimeMinutes || 120)
        : acc;
    }
    const eps = countWatchedEpisodes(item);
    return acc + eps * (item.runtimeMinutes || 30);
  }, 0);

  const totalHoursWatched = Math.round((totalMinutesWatched / 60) * 10) / 10;
  const totalDaysWatched = Math.round((totalHoursWatched / 24) * 10) / 10;

  const ratedItems = library.filter((i) => i.personalRating !== null);
  const averageRating =
    ratedItems.length > 0
      ? (
          ratedItems.reduce(
            (acc, i) => acc + (normalizeToFiveStarScale(i.personalRating) || 0),
            0
          ) / ratedItems.length
        ).toFixed(1)
      : '—';

  const favorites = library
    .filter((i) => i.favorite)
    .sort((a, b) => (b.personalRating || 0) - (a.personalRating || 0));

  const libById = new Map(library.map((item) => [item.id, item]));

  return (
    <section className={styles.container}>
      {/* 1. Compact Visual KPI Cards with Icons */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={`${styles.kpiIcon} ${styles.iconBlue}`}>
              <Clock size={16} strokeWidth={2.2} />
            </span>
            <span className={styles.kpiLabel}>Tiempo en pantalla</span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>{totalHoursWatched}</strong>
            <span className={styles.kpiUnit}>h</span>
          </div>
          <span className={styles.kpiSub}>
            ≈ {totalDaysWatched} días completos
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={`${styles.kpiIcon} ${styles.iconGreen}`}>
              <Film size={16} strokeWidth={2.2} />
            </span>
            <span className={styles.kpiLabel}>Películas vistas</span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>{moviesWatched}</strong>
          </div>
          <span className={styles.kpiSub}>
            +{library.filter((i) => i.status === 'planned').length} en Por ver
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={`${styles.kpiIcon} ${styles.iconIndigo}`}>
              <Tv size={16} strokeWidth={2.2} />
            </span>
            <span className={styles.kpiLabel}>Episodios vistos</span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>{totalEpisodesWatched}</strong>
          </div>
          <span className={styles.kpiSub}>
            {seriesWatching} en curso · {seriesCompleted} completas
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiTop}>
            <span className={`${styles.kpiIcon} ${styles.iconOrange}`}>
              <Star size={16} strokeWidth={2.2} fill="currentColor" />
            </span>
            <span className={styles.kpiLabel}>Promedio personal</span>
          </div>
          <div className={styles.kpiValueRow}>
            <strong className={styles.kpiValue}>{averageRating}</strong>
            <span className={styles.kpiUnit}>/ 5</span>
          </div>
          <span className={styles.kpiSub}>
            {ratedItems.length} obras calificadas
          </span>
        </div>
      </div>

      {/* 2. Visual Favorites Poster Wall (No text buttons wrapping awkwardly) */}
      {favorites.length > 0 && (
        <section className={styles.sectionBlock}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Favoritas destacadas</h2>
            <span className={styles.countBadge}>{favorites.length}</span>
          </div>

          <div className={styles.favPosterRow}>
            {favorites.slice(0, 12).map((fav) => {
              const posterUrl = getTmdbImageUrl(fav.posterPath, 'w342');
              return (
                <button
                  key={fav.id}
                  type="button"
                  className={styles.favPosterCard}
                  onClick={() => onSelectMediaId(fav.id)}
                  title={`${fav.title} (${formatStarScore(
                    fav.personalRating
                  )}★)`}
                >
                  <div className={styles.favPosterWrap}>
                    {posterUrl ? (
                      <img
                        src={posterUrl}
                        alt={fav.title}
                        className={styles.favPosterImg}
                        loading="lazy"
                      />
                    ) : (
                      <div className={styles.favPosterFallback}>
                        <span>{fav.title}</span>
                      </div>
                    )}
                    {fav.personalRating !== null && (
                      <span className={styles.favCornerScore}>
                        <Star size={10} strokeWidth={2.5} fill="currentColor" />
                        <span>{formatStarScore(fav.personalRating)}</span>
                      </span>
                    )}
                  </div>
                  <span className={styles.favPosterTitle}>{fav.title}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Two-Column Visual Bottom: Activity Feed (Left) + Rating Histogram & Format Bars (Right) */}
      <div className={styles.twoColGrid}>
        <section className={styles.panel}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Actividad reciente</h2>
            <span className={styles.countBadge}>{history.length}</span>
          </div>

          {history.length === 0 ? (
            <p className={styles.emptyText}>
              Al avanzar episodios, marcar películas vistas o calificar, tu
              actividad aparecerá aquí.
            </p>
          ) : (
            <div className={styles.feedList}>
              {history.slice(0, 30).map((entry) => {
                const mediaItem = libById.get(entry.mediaId);
                const posterPath = entry.posterPath || mediaItem?.posterPath;
                const thumbUrl = getTmdbImageUrl(posterPath, 'w342');
                // Strip redundant "★ X.X/5" inside actionLabel because we already render the dedicated rating badge on the right
                const cleanAction = entry.actionLabel
                  .replace(/\s*★\s*[\d.]+\/\d+/g, '')
                  .trim();

                return (
                  <div key={entry.id} className={styles.feedCard}>
                    <button
                      type="button"
                      className={styles.feedThumbBtn}
                      onClick={() => onSelectMediaId(entry.mediaId)}
                      aria-label={`Abrir ${entry.mediaTitle}`}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt=""
                          className={styles.feedThumbImg}
                          loading="lazy"
                        />
                      ) : (
                        <div className={styles.feedThumbFallback}>
                          <Film size={14} strokeWidth={2} />
                        </div>
                      )}
                    </button>

                    <div className={styles.feedInfo}>
                      <button
                        type="button"
                        className={styles.feedTitleBtn}
                        onClick={() => onSelectMediaId(entry.mediaId)}
                      >
                        {entry.mediaTitle}
                      </button>
                      <div className={styles.feedMetaRow}>
                        <span className={styles.feedActionPill}>
                          {cleanAction}
                        </span>
                        <span className={styles.feedDate}>
                          {entry.watchedAt}
                        </span>
                      </div>
                    </div>

                    <div className={styles.feedRight}>
                      {entry.ratingSnapshot != null && (
                        <span className={styles.feedScoreBadge}>
                          <Star size={11} strokeWidth={2.4} fill="currentColor" />
                          <span>{formatStarScore(entry.ratingSnapshot)}</span>
                        </span>
                      )}

                      <span className={styles.removeLogWrap}>
                        <PillButton
                          iconOnly
                          size="xs"
                          variant="glass"
                          onClick={() => onDeleteLogEntry(entry.id)}
                          aria-label={`Eliminar registro de ${entry.mediaTitle}`}
                          title="Eliminar del historial"
                        >
                          <Trash2 size={13} strokeWidth={2.1} />
                        </PillButton>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className={styles.rightStack}>
          {/* Star Rating Distribution Histogram */}
          <section className={styles.panel}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Distribución de notas</h2>
            </div>

            <div className={styles.histogramList}>
              {STAR_TIERS.map((tier) => {
                const count = ratedItems.filter((item) => {
                  const s = normalizeToFiveStarScale(item.personalRating) || 0;
                  return Math.round(s) === tier;
                }).length;
                const pct =
                  ratedItems.length > 0
                    ? Math.round((count / ratedItems.length) * 100)
                    : 0;

                return (
                  <div key={tier} className={styles.histRow}>
                    <span className={styles.histLabel}>
                      <span>{tier}</span>
                      <Star size={11} strokeWidth={2.4} fill="currentColor" />
                    </span>
                    <div className={styles.barTrack}>
                      <div
                        className={styles.barFill}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className={styles.histCount}>{count}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Format Distribution */}
          <section className={styles.panel}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Formatos</h2>
            </div>

            <div className={styles.breakdownList}>
              {(['movie', 'tv', 'anime'] as const).map((cat) => {
                const count = library.filter((i) => i.category === cat).length;
                const pct =
                  library.length > 0
                    ? Math.round((count / library.length) * 100)
                    : 0;
                return (
                  <div key={cat} className={styles.breakdownRow}>
                    <div className={styles.breakdownTop}>
                      <span className={styles.breakdownName}>
                        {cat === 'movie' && <Film size={13} strokeWidth={2.2} />}
                        {cat === 'tv' && <Tv size={13} strokeWidth={2.2} />}
                        {cat === 'anime' && (
                          <Sparkles size={13} strokeWidth={2.2} />
                        )}
                        <span>{getCategoryLabel(cat)}</span>
                      </span>
                      <span className={styles.breakdownNumbers}>
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className={styles.barTrack}>
                      <div
                        className={styles.barFill}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
};
