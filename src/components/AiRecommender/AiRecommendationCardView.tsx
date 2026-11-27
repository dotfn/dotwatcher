import React from 'react';
import { Check, Plus, Sparkles, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { LibraryItem, TmdbSearchResult, WatchStatus } from '../../types/media';
import { AiRecommendationCard } from '../../services/aiGateway';
import { getTmdbImageUrl } from '../../services/tmdb';
import { formatTmdbFiveStar, getCategoryLabel } from '../../utils/format';
import { PillButton } from '../ui';
import styles from './AiRecommender.module.css';

interface AiRecommendationCardViewProps {
  rec: AiRecommendationCard;
  existing?: LibraryItem;
  isTopPick?: boolean;
  feedbackVote?: 'like' | 'dislike' | null;
  onFeedback?: (vote: 'like' | 'dislike') => void;
  onOpenDetail: () => void;
  onQuickAdd: (tmdb: TmdbSearchResult, status: WatchStatus) => void;
}

/**
 * Editorial horizontal recommendation card (Apple TV / macOS OKLCH style):
 * Poster on the left, full untruncated reasoning and quick actions on the right.
 */
const AiRecommendationCardViewComponent: React.FC<
  AiRecommendationCardViewProps
> = ({
  rec,
  existing,
  isTopPick = false,
  feedbackVote = null,
  onFeedback,
  onOpenDetail,
  onQuickAdd,
}) => {
  const tmdb = rec.tmdb;
  const posterUrl = tmdb ? getTmdbImageUrl(tmdb.posterPath, 'w342') : null;

  return (
    <article
      className={`${styles.editorialCard} ${
        isTopPick ? styles.editorialCardTop : ''
      }`}
    >
      <button
        type="button"
        className={styles.editorialPosterBtn}
        onClick={onOpenDetail}
        disabled={!tmdb}
        aria-label={`Abrir ficha de ${tmdb?.title || rec.title}`}
      >
        {posterUrl ? (
          <img
            src={posterUrl}
            alt={tmdb?.title || rec.title}
            className={styles.recPosterImg}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className={styles.recPosterFallback}>
            <Sparkles size={20} strokeWidth={1.8} />
          </div>
        )}
      </button>

      <div className={styles.editorialBody}>
        <div className={styles.editorialMetaRow}>
          {isTopPick && (
            <span className={styles.topPickBadge}>
              <Sparkles size={10} strokeWidth={2.4} />
              <span>Recomendación principal</span>
            </span>
          )}
          <span className={styles.metaChip}>
            {tmdb
              ? getCategoryLabel(tmdb.category)
              : rec.type === 'tv'
              ? 'Serie'
              : 'Película'}
          </span>
          {(tmdb?.releaseYear || rec.year) && (
            <span className={styles.metaYear}>
              {tmdb?.releaseYear || rec.year}
            </span>
          )}
          {tmdb && tmdb.voteAverage > 0 && (
            <span className={styles.metaRating} title="Calificación TMDB (escala 5 estrellas)">
              <Star size={11} fill="currentColor" />
              <span>{formatTmdbFiveStar(tmdb.voteAverage)}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          className={styles.editorialTitleBtn}
          onClick={onOpenDetail}
          disabled={!tmdb}
        >
          <h4 className={styles.editorialTitle}>{tmdb?.title || rec.title}</h4>
        </button>

        <p className={styles.editorialReason}>{rec.reason}</p>

        {tmdb && (
          <div className={styles.recFooterRow}>
            <div className={styles.recActions}>
              {existing ? (
                <PillButton variant="glass" size="xs" onClick={onOpenDetail}>
                  <Check size={12} strokeWidth={2.4} />
                  <span>En biblioteca</span>
                </PillButton>
              ) : (
                <>
                  <PillButton
                    variant={isTopPick ? 'cta' : 'accent'}
                    size="xs"
                    onClick={() => onQuickAdd(tmdb, 'planned')}
                  >
                    <Plus size={12} strokeWidth={2.4} />
                    <span>Por ver</span>
                  </PillButton>
                  <PillButton variant="glass" size="xs" onClick={onOpenDetail}>
                    <span>Ver ficha</span>
                  </PillButton>
                </>
              )}
            </div>

            {onFeedback && (
              <div className={styles.feedbackGroup} role="group" aria-label="Valorar recomendación">
                <button
                  type="button"
                  className={`${styles.feedbackBtn} ${
                    feedbackVote === 'like' ? styles.feedbackLikeActive : ''
                  }`}
                  onClick={() => onFeedback('like')}
                  aria-pressed={feedbackVote === 'like'}
                  title="Buena recomendación (la IA lo recordará)"
                >
                  <ThumbsUp size={13} strokeWidth={2.1} />
                </button>
                <button
                  type="button"
                  className={`${styles.feedbackBtn} ${
                    feedbackVote === 'dislike' ? styles.feedbackDislikeActive : ''
                  }`}
                  onClick={() => onFeedback('dislike')}
                  aria-pressed={feedbackVote === 'dislike'}
                  title="No es para mí (la IA evitará similares)"
                >
                  <ThumbsDown size={13} strokeWidth={2.1} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
};

export const AiRecommendationCardView = React.memo(
  AiRecommendationCardViewComponent,
  (prev, next) =>
    prev.rec === next.rec &&
    prev.existing === next.existing &&
    prev.isTopPick === next.isTopPick &&
    prev.feedbackVote === next.feedbackVote
);
