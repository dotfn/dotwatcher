import { useState } from 'react';
import { Star } from 'lucide-react';
import {
  formatStarScore,
  normalizeToFiveStarScale,
} from '../../utils/format';
import styles from './QuickRatePopover.module.css';

interface InlineStarRatingProps {
  currentRating: number | null;
  onSelectRating: (rating: number | null) => void;
  title?: string;
}

const STARS = [1, 2, 3, 4, 5];

export function QuickRatePopover({
  currentRating,
  onSelectRating,
  title = 'Calificar obra',
}: InlineStarRatingProps) {
  const [hoveredScore, setHoveredScore] = useState<number | null>(null);

  const normalizedCurrent = normalizeToFiveStarScale(currentRating);
  const activeScore = hoveredScore ?? normalizedCurrent ?? 0;

  const computeScoreFromMouse = (
    starIndex: number,
    e: React.MouseEvent<HTMLButtonElement>
  ): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const isLeftHalf = offsetX < rect.width / 2;
    return isLeftHalf ? starIndex - 0.5 : starIndex;
  };

  const handleMouseMove = (
    starIndex: number,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    const next = computeScoreFromMouse(starIndex, e);
    if (next !== hoveredScore) {
      setHoveredScore(next);
    }
  };

  const handleStarClick = (
    starIndex: number,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    const clickedScore = computeScoreFromMouse(starIndex, e);
    if (normalizedCurrent === clickedScore) {
      onSelectRating(null);
    } else {
      onSelectRating(clickedScore);
    }
  };

  return (
    <div
      className={styles.inlineBar}
      role="radiogroup"
      aria-label={title}
      onMouseLeave={() => setHoveredScore(null)}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.starsRow}>
        {STARS.map((star) => {
          const isFull = activeScore >= star;
          const isHalf = !isFull && activeScore >= star - 0.5;

          return (
            <button
              key={star}
              type="button"
              className={styles.starBtn}
              onMouseMove={(e) => handleMouseMove(star, e)}
              onFocus={() => setHoveredScore(star)}
              onClick={(e) => handleStarClick(star, e)}
              aria-label={`Calificar con ${star} de 5 estrellas`}
            >
              {/* Base outline star */}
              <Star
                size={14}
                strokeWidth={2.1}
                fill="none"
                className={styles.starOutline}
              />

              {/* Full or half filled overlay star */}
              {(isFull || isHalf) && (
                <span
                  className={`${styles.starFillLayer} ${
                    isHalf ? styles.starFillHalf : styles.starFillFull
                  }`}
                  aria-hidden="true"
                >
                  <Star size={14} strokeWidth={2.1} fill="currentColor" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <span className={styles.scoreText}>
        {hoveredScore !== null
          ? `${formatStarScore(hoveredScore)}/5`
          : normalizedCurrent !== null
          ? `${formatStarScore(normalizedCurrent)}/5`
          : '—/5'}
      </span>
    </div>
  );
}
