import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Clapperboard,
  Clock,
  ExternalLink,
  Eye,
  FolderPlus,
  Play,
  Plus,
  Star,
  Tv,
  X,
  XCircle,
} from 'lucide-react';
import {
  LibraryItem,
  MediaCategory,
  TmdbSearchResult,
  UserPreferences,
  WatchStatus,
} from '../../types/media';
import {
  expandEquivalentProviderIds,
  getTmdbImageUrl,
} from '../../services/tmdb';
import {
  useAddFromTmdbMutation,
  useTmdbRelatedMediaQuery,
  useTmdbSeasonEpisodesQuery,
  useTmdbWatchProvidersQuery,
} from '../../hooks/useTmdbQueries';
import { useVaultStore } from '../../store/useVaultStore';
import {
  EpisodeRowSkeleton,
  PosterCardSkeleton,
  ProviderChipsSkeleton,
} from '../ui';
import {
  countWatchedEpisodes,
  formatEpisodeCode,
  formatStarScore,
  formatTmdbFiveStar,
  getCategoryLabel,
  getHighestWatchedEpisode,
  getNextEpisodeToWatch,
  getStatusLabel,
  isSeasonReleased,
  makeEpisodeMapKey,
  todayIsoDate,
} from '../../utils/format';
import { QuickRatePopover } from '../QuickRatePopover/QuickRatePopover';
import { PillButton, SegmentedControl } from '../ui';
import styles from './DetailModal.module.css';

interface DetailModalProps {
  item: LibraryItem;
  preferences: UserPreferences;
  onClose: () => void;
  onUpdateItem: (updated: LibraryItem, logAction?: string) => void;
  onOpenRelated?: (result: TmdbSearchResult) => void;
}

const STATUS_ACTIONS: {
  value: WatchStatus;
  label: string;
  icon: 'play' | 'bookmark' | 'check' | 'drop';
}[] = [
  { value: 'watching', label: 'Viendo', icon: 'play' },
  { value: 'planned', label: 'Por ver', icon: 'bookmark' },
  { value: 'completed', label: 'Vista', icon: 'check' },
  { value: 'dropped', label: 'Dejada', icon: 'drop' },
];

const CATEGORY_CYCLE: MediaCategory[] = ['movie', 'tv', 'anime'];

export const DetailModal: React.FC<DetailModalProps> = ({
  item,
  preferences,
  onClose,
  onUpdateItem,
  onOpenRelated,
}) => {
  const library = useVaultStore((s) => s.vault.library);
  const isInLibrary = library.some((li) => li.id === item.id);
  const addFromTmdbMutation = useAddFromTmdbMutation();
  const [selectedSeason, setSelectedSeason] = useState<number>(
    item.currentSeason || 1
  );
  const [customTagInput, setCustomTagInput] = useState('');
  const [showTagInput, setShowTagInput] = useState(false);
  const [notesDraft, setNotesDraft] = useState(item.notes);
  const [revealSpoiler, setRevealSpoiler] = useState(!preferences.hideSpoilers);
  const [expandOverview, setExpandOverview] = useState(false);
  const [showAllProviders, setShowAllProviders] = useState(false);

  const { data: seasonEpisodes = [], isLoading: loadingSeason } =
    useTmdbSeasonEpisodesQuery(item.tmdbId, item.tmdbType, selectedSeason);

  const { data: relatedMedia = [], isLoading: relatedLoading } =
    useTmdbRelatedMediaQuery(item.tmdbId, item.tmdbType);

  const { data: watchProviders, isLoading: providersLoading } =
    useTmdbWatchProvidersQuery(item.tmdbId, item.tmdbType);

  useEffect(() => {
    setNotesDraft(item.notes);
    setExpandOverview(false);
    setShowAllProviders(false);
  }, [item.id, item.notes]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (expandOverview) {
          setExpandOverview(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, expandOverview]);

  const activeSeasonMeta =
    item.seasons.find((s) => s.seasonNumber === selectedSeason) ||
    item.seasons[0] || {
      seasonNumber: selectedSeason,
      name: `Temporada ${selectedSeason}`,
      episodeCount: Math.max(1, item.totalEpisodes || 12),
    };

  const episodeCountForSeason =
    seasonEpisodes.length > 0
      ? seasonEpisodes.length
      : activeSeasonMeta.episodeCount || 12;

  const handleToggleEpisode = (seasonNum: number, epNum: number) => {
    const key = makeEpisodeMapKey(seasonNum, epNum);
    const nextMap = { ...(item.watchedEpisodesMap || {}) };
    const wasWatched = Boolean(nextMap[key]);

    if (wasWatched) {
      delete nextMap[key];
    } else {
      nextMap[key] = true;
    }

    let nextSeason = item.currentSeason;
    let nextEpisode = item.currentEpisode;
    if (!wasWatched) {
      nextSeason = seasonNum;
      nextEpisode = epNum;
    } else {
      const highest = getHighestWatchedEpisode(nextMap);
      nextSeason = highest ? highest.season : 1;
      nextEpisode = highest ? highest.episode : 0;
    }

    const totalWatched = Object.values(nextMap).filter(Boolean).length;
    const isNowComplete =
      item.totalEpisodes > 0 && totalWatched >= item.totalEpisodes;

    let nextStatus = item.status;
    let nextCompletedAt = item.completedAt;
    if (isNowComplete) {
      nextStatus = 'completed';
      nextCompletedAt = item.completedAt || todayIsoDate();
    } else if (
      item.status === 'completed' ||
      (item.status === 'planned' && !wasWatched)
    ) {
      nextStatus = totalWatched > 0 ? 'watching' : 'planned';
      nextCompletedAt = null;
    }

    const updated: LibraryItem = {
      ...item,
      watchedEpisodesMap: nextMap,
      currentSeason: nextSeason,
      currentEpisode: nextEpisode,
      status: nextStatus,
      completedAt: nextCompletedAt,
    };

    onUpdateItem(
      updated,
      !wasWatched ? `Visto ${formatEpisodeCode(seasonNum, epNum)}` : undefined
    );
  };

  const handlePrimaryCta = () => {
    if (item.tmdbType === 'movie') {
      const nextStatus: WatchStatus =
        item.status === 'completed' ? 'watching' : 'completed';
      onUpdateItem(
        { ...item, status: nextStatus },
        nextStatus === 'completed' ? 'Película completada' : 'Revisión iniciada'
      );
      return;
    }
    const nextEp = Math.min(
      episodeCountForSeason,
      (item.currentEpisode || 0) + 1
    );
    handleToggleEpisode(item.currentSeason || 1, nextEp);
  };

  const handleMarkEntireSeason = (seasonNum: number, count: number) => {
    const nextMap = { ...(item.watchedEpisodesMap || {}) };
    let watchedInSeason = 0;
    for (let ep = 1; ep <= count; ep++) {
      if (nextMap[makeEpisodeMapKey(seasonNum, ep)]) watchedInSeason++;
    }
    const shouldUnmark = count > 0 && watchedInSeason === count;

    for (let ep = 1; ep <= count; ep++) {
      const key = makeEpisodeMapKey(seasonNum, ep);
      if (shouldUnmark) {
        delete nextMap[key];
      } else {
        nextMap[key] = true;
      }
    }

    const totalWatched = Object.values(nextMap).filter(Boolean).length;
    const isNowComplete =
      item.totalEpisodes > 0 && totalWatched >= item.totalEpisodes;

    onUpdateItem(
      {
        ...item,
        watchedEpisodesMap: nextMap,
        currentSeason: seasonNum,
        currentEpisode: shouldUnmark ? 0 : count,
        status: isNowComplete
          ? 'completed'
          : totalWatched > 0
          ? 'watching'
          : 'planned',
      },
      shouldUnmark
        ? `Temporada ${seasonNum} desmarcada`
        : `Temporada ${seasonNum} completada`
    );
  };

  const handleCycleCategory = () => {
    const idx = CATEGORY_CYCLE.indexOf(item.category);
    const nextCat = CATEGORY_CYCLE[(idx + 1) % CATEGORY_CYCLE.length];
    onUpdateItem({ ...item, category: nextCat });
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customTagInput.trim();
    if (!clean || item.tags.includes(clean)) {
      setCustomTagInput('');
      setShowTagInput(false);
      return;
    }
    onUpdateItem({
      ...item,
      tags: [...item.tags, clean],
    });
    setCustomTagInput('');
    setShowTagInput(false);
  };

  const handleToggleTag = (tag: string) => {
    const exists = item.tags.includes(tag);
    const nextTags = exists
      ? item.tags.filter((t) => t !== tag)
      : [...item.tags, tag];
    onUpdateItem({ ...item, tags: nextTags });
  };

  const backdropUrl =
    getTmdbImageUrl(item.backdropPath, 'w780') ||
    getTmdbImageUrl(item.posterPath, 'w780');
  const watchedTotal = countWatchedEpisodes(item);
  const allAvailableTags = Array.from(
    new Set([...preferences.customLists, ...item.tags])
  );
  const isLongOverview = (item.overview || '').length > 140;
  const nextEpisodeToWatch = getNextEpisodeToWatch(item);

  return (
    <article className={styles.inlinePage} aria-labelledby="detail-page-title">
      {/* Apple TV / Sequel Unified Hero Stage with Action Dock & Poster */}
      <header className={styles.heroStage}>
        {backdropUrl && (
          <img
            src={backdropUrl}
            alt=""
            className={styles.heroBackdropImg}
            aria-hidden="true"
          />
        )}
        <div className={styles.heroScrim} />

        {/* Main Hero Bottom-Aligned Content (Apple TV style) */}
        <div className={styles.heroMainGrid}>
          <div className={styles.heroContent}>
            <div className={styles.appleMetaLine}>
              <button
                type="button"
                className={styles.categoryChipBtn}
                onClick={handleCycleCategory}
                title="Clic para cambiar entre Película, Serie o Anime"
              >
                <Clapperboard size={13} strokeWidth={2.2} />
                <span>{getCategoryLabel(item.category)}</span>
              </button>

              {item.releaseYear && item.releaseYear !== '—' && (
                <span className={styles.specBox}>{item.releaseYear}</span>
              )}

              <span>· {item.runtimeMinutes} min</span>

              {item.genres.length > 0 && (
                <span>· {item.genres.slice(0, 3).join(' · ')}</span>
              )}

              {item.tmdbType === 'tv' && (
                <span className={styles.epCounterPill}>
                  {watchedTotal}/{item.totalEpisodes} ep
                </span>
              )}

              <span className={styles.specBox}>
                {isInLibrary ? 'En tu biblioteca' : 'No guardada'}
              </span>
            </div>

            <h1 id="detail-page-title" className={styles.heroTitle}>
              {item.title}
            </h1>

            {/* Compact 2-line Synopsis with zero-shift overlay for full text */}
            {revealSpoiler ? (
              <div className={styles.synopsisBlock}>
                <p className={`${styles.heroSynopsis} ${styles.synopsisClamped}`}>
                  {item.overview || 'Sin descripción registrada.'}
                </p>
                {isLongOverview && (
                  <button
                    type="button"
                    className={styles.moreToggleBtn}
                    onClick={() => setExpandOverview(true)}
                  >
                    MÁS
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.synopsisBlock}>
                <button
                  type="button"
                  className={styles.moreToggleBtn}
                  onClick={() => setRevealSpoiler(true)}
                >
                  <Eye size={13} strokeWidth={2.2} />
                  <span>MOSTRAR SINOPSIS</span>
                </button>
              </div>
            )}

            {/* Primary Visual Action Dock (Single-row Apple TV Dock) */}
            <div className={styles.actionDock}>
              {item.tmdbType === 'tv' && item.status !== 'completed' && (
                <PillButton
                  variant="cta"
                  size="md"
                  className={styles.nextEpCtaBtn}
                  onClick={handlePrimaryCta}
                >
                  <Play size={15} fill="currentColor" strokeWidth={2} />
                  <span>
                    S{nextEpisodeToWatch.season}·E{nextEpisodeToWatch.episode}
                  </span>
                </PillButton>
              )}

              {/* Visual Status Pill Switcher */}
              <SegmentedControl<WatchStatus>
                variant="heroGlass"
                layoutId="detailStatusDockActivePill"
                ariaLabel="Estado de la obra"
                value={isInLibrary ? item.status : null}
                onChange={(nextStatus) =>
                  onUpdateItem(
                    { ...item, status: nextStatus },
                    nextStatus === 'completed'
                      ? 'Marcada como vista'
                      : nextStatus === 'planned'
                      ? 'Guardada por ver'
                      : undefined
                  )
                }
                options={STATUS_ACTIONS.map((st) => {
                  const isActive = isInLibrary && item.status === st.value;
                  return {
                    value: st.value,
                    label: st.label,
                    icon:
                      st.icon === 'play' ? (
                        <Play
                          size={13}
                          strokeWidth={2.3}
                          fill={isActive ? 'currentColor' : 'none'}
                        />
                      ) : st.icon === 'bookmark' ? (
                        <Bookmark
                          size={13}
                          strokeWidth={2.3}
                          fill={isActive ? 'currentColor' : 'none'}
                        />
                      ) : st.icon === 'check' ? (
                        <Check size={14} strokeWidth={2.5} />
                      ) : (
                        <XCircle size={13} strokeWidth={2.3} />
                      ),
                  };
                })}
              />

              {/* 5-Star Half-Star Rating Pill right in the Dock */}
              <div className={styles.dockRatingWrap}>
                <QuickRatePopover
                  currentRating={item.personalRating}
                  onSelectRating={(score) => {
                    const isRated = score !== null;
                    const shouldPromoteToCompleted =
                      !isInLibrary && isRated;
                    onUpdateItem(
                      {
                        ...item,
                        personalRating: score,
                        status: shouldPromoteToCompleted
                          ? 'completed'
                          : item.status,
                        completedAt: shouldPromoteToCompleted
                          ? item.completedAt || todayIsoDate()
                          : item.completedAt,
                      },
                      isRated
                        ? `Calificada ★ ${formatStarScore(score)}/5`
                        : undefined
                    );
                  }}
                  title={`Calificar ${item.title}`}
                />
              </div>

              {/* Favorite Toggle Circle (Apple TV style) */}
              <PillButton
                iconOnly
                size="md"
                variant={item.favorite ? 'accent' : 'heroGlass'}
                onClick={() =>
                  onUpdateItem({ ...item, favorite: !item.favorite })
                }
                aria-label={
                  item.favorite ? 'Quitar de favoritos' : 'Destacar en favoritos'
                }
                title={item.favorite ? 'Favorita' : 'Marcar favorita'}
              >
                <Star
                  size={15}
                  strokeWidth={2.3}
                  fill={item.favorite ? 'currentColor' : 'none'}
                />
              </PillButton>
            </div>
          </div>
        </div>

        {/* Apple TV / macOS Centered Synopsis Modal (zero layout shift) */}
        {revealSpoiler && expandOverview && (
          <div
            className={styles.synopsisModalBackdrop}
            onClick={() => setExpandOverview(false)}
          >
            <div
              className={styles.synopsisModalCard}
              role="dialog"
              aria-modal="true"
              aria-label={`Sinopsis de ${item.title}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.synopsisOverlayHeader}>
                <div>
                  <h2 className={styles.synopsisOverlayTitle}>{item.title}</h2>
                  <p className={styles.synopsisOverlayMeta}>
                    {getCategoryLabel(item.category)}
                    {item.releaseYear && item.releaseYear !== '—'
                      ? ` · ${item.releaseYear}`
                      : ''}
                    {item.genres.length > 0
                      ? ` · ${item.genres.slice(0, 3).join(', ')}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className={styles.synopsisCloseBtn}
                  aria-label="Cerrar sinopsis"
                  onClick={() => setExpandOverview(false)}
                >
                  <X size={15} strokeWidth={2.3} />
                </button>
              </div>
              <p className={styles.synopsisOverlayBody}>
                {item.overview || 'Sin descripción registrada.'}
              </p>
            </div>
          </div>
        )}
      </header>

      {/* Series / Anime Episodes List (Clean rows, no empty thumbnails) */}
      {item.tmdbType === 'tv' &&
        (() => {
          const seasonsList =
            item.seasons.length > 0
              ? item.seasons
              : [
                  {
                    seasonNumber: 1,
                    name: 'Season 1',
                    episodeCount: item.totalEpisodes || 12,
                  },
                ];

          const countWatchedInSeason = (seasonNum: number, count: number) => {
            let watched = 0;
            for (let ep = 1; ep <= count; ep++) {
              if (item.watchedEpisodesMap?.[makeEpisodeMapKey(seasonNum, ep)]) {
                watched++;
              }
            }
            return watched;
          };

          const watchedInSelected = countWatchedInSeason(
            selectedSeason,
            episodeCountForSeason
          );
          const allSeasonWatched =
            episodeCountForSeason > 0 &&
            watchedInSelected === episodeCountForSeason;

          const today = todayIsoDate();
          const currentYear = Number(today.slice(0, 4));
          const hasTmdbSeasonData = seasonEpisodes.length > 0;

          const formatShortAirDate = (isoDate: string): string => {
            const [y, m, d] = isoDate.split('-').map(Number);
            if (!y || !m || !d) return isoDate;
            return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
              day: 'numeric',
              month: 'short',
              ...(y !== currentYear ? { year: 'numeric' } : {}),
            });
          };

          let foundFirstAvailable = false;

          return (
            <section className={styles.seasonSection}>
              <div className={styles.seasonHeader}>
                <div className={styles.seasonTabs}>
                  {seasonsList.map((s) => {
                    const sWatched = countWatchedInSeason(
                      s.seasonNumber,
                      s.episodeCount
                    );
                    const sDone =
                      s.episodeCount > 0 && sWatched === s.episodeCount;
                    const isActive = selectedSeason === s.seasonNumber;
                    return (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        className={`${styles.seasonTab} ${
                          isActive ? styles.seasonTabActive : ''
                        } ${sDone && !isActive ? styles.seasonTabDone : ''}`}
                        onClick={() => setSelectedSeason(s.seasonNumber)}
                      >
                        <span className={styles.seasonTabName}>
                          Season {s.seasonNumber}
                        </span>
                        <span className={styles.seasonTabRight}>
                          <span className={styles.seasonTabCount}>
                            {sWatched}/{s.episodeCount}
                          </span>
                          <span
                            className={`${styles.seasonTabCheck} ${
                              sDone ? styles.seasonTabCheckVisible : ''
                            }`}
                            aria-hidden="true"
                          >
                            <Check size={12} strokeWidth={2.6} />
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const seasonMeta = seasonsList.find(
                    (s) => s.seasonNumber === selectedSeason
                  );
                  const seasonReleased = seasonMeta
                    ? isSeasonReleased(seasonMeta, todayIsoDate())
                    : true;
                  return (
                    <div className={styles.seasonToolbar}>
                      <span className={styles.seasonToolbarSummary}>
                        <strong>Season {selectedSeason}</strong>
                        <span className={styles.seasonToolbarCount}>
                          {watchedInSelected}/{episodeCountForSeason} episodios vistos
                        </span>
                      </span>

                      <button
                        type="button"
                        className={`${styles.completeSeasonPill} ${
                          allSeasonWatched ? styles.completeSeasonPillDone : ''
                        }`}
                        disabled={!seasonReleased && !allSeasonWatched}
                        onClick={() =>
                          handleMarkEntireSeason(
                            selectedSeason,
                            episodeCountForSeason
                          )
                        }
                        title={
                          !seasonReleased && !allSeasonWatched
                            ? `Season ${selectedSeason} aún no se estrenó`
                            : allSeasonWatched
                            ? `Desmarcar todos los episodios de Season ${selectedSeason}`
                            : `Marcar toda la Season ${selectedSeason} como vista`
                        }
                      >
                        {seasonReleased || allSeasonWatched ? (
                          <Check size={13} strokeWidth={2.5} />
                        ) : (
                          <Clock size={13} strokeWidth={2.3} />
                        )}
                        <span>
                          {!seasonReleased && !allSeasonWatched
                            ? 'Próxima temporada'
                            : allSeasonWatched
                            ? `Season ${selectedSeason} completada`
                            : `Completar Season ${selectedSeason}`}
                        </span>
                      </button>
                    </div>
                  );
                })()}
              </div>

              {loadingSeason ? (
                <div
                  className={styles.episodeList}
                  aria-busy="true"
                  aria-label="Cargando episodios"
                >
                  {Array.from({ length: 6 }, (_, i) => (
                    <EpisodeRowSkeleton key={i} />
                  ))}
                </div>
              ) : (
                <div className={styles.episodeList} role="list">
                  {Array.from(
                    { length: episodeCountForSeason },
                    (_, idx) => idx + 1
                  ).map((epNum) => {
                    const epKey = makeEpisodeMapKey(selectedSeason, epNum);
                    const isChecked = Boolean(
                      item.watchedEpisodesMap?.[epKey]
                    );
                    const tmdbEp = seasonEpisodes.find(
                      (e) => e.episodeNumber === epNum
                    );
                    const isUpcoming =
                      !isChecked &&
                      hasTmdbSeasonData &&
                      (Boolean(tmdbEp?.airDate && tmdbEp.airDate > today) ||
                        (!tmdbEp?.airDate && tmdbEp?.runtime == null));
                    const isNextUp =
                      !isChecked && !isUpcoming && !foundFirstAvailable;
                    if (isNextUp) {
                      foundFirstAvailable = true;
                    }

                    const formattedAirDate = tmdbEp?.airDate
                      ? formatShortAirDate(tmdbEp.airDate)
                      : null;

                    const rowStateClass = isChecked
                      ? styles.epRowWatched
                      : isUpcoming
                      ? styles.epRowUpcoming
                      : isNextUp
                      ? styles.epRowNext
                      : styles.epRowAvailable;

                    return (
                      <button
                        key={epKey}
                        type="button"
                        role="listitem"
                        className={`${styles.epRow} ${rowStateClass}`}
                        onClick={() =>
                          handleToggleEpisode(selectedSeason, epNum)
                        }
                        title={
                          isChecked
                            ? 'Visto (clic para desmarcar)'
                            : isUpcoming
                            ? formattedAirDate
                              ? `Próximo a salir (${formattedAirDate})`
                              : 'Próximo a salir (fecha por anunciar)'
                            : isNextUp
                            ? 'Siguiente episodio por ver (clic para marcar como visto)'
                            : 'Ya salió · Por ver (clic para marcar como visto)'
                        }
                      >
                        <div className={styles.epRowLeft}>
                          <span
                            className={`${styles.epRowCircle} ${
                              isChecked
                                ? styles.epCircleWatched
                                : isNextUp
                                ? styles.epCircleNext
                                : isUpcoming
                                ? styles.epCircleUpcoming
                                : ''
                            }`}
                          >
                            {isChecked ? (
                              <Check size={13} strokeWidth={2.7} />
                            ) : isNextUp ? (
                              <Play
                                size={11}
                                strokeWidth={2.5}
                                fill="currentColor"
                              />
                            ) : isUpcoming ? (
                              <Clock size={13} strokeWidth={2.2} />
                            ) : (
                              <Plus size={13} strokeWidth={2.5} />
                            )}
                          </span>

                          <span className={styles.epRowCode}>
                            E{String(epNum).padStart(2, '0')}
                          </span>

                          <div className={styles.epRowInfo}>
                            <span className={styles.epRowTitle}>
                              {tmdbEp ? tmdbEp.name : `Episodio ${epNum}`}
                            </span>
                            <span className={styles.epRowSub}>
                              {formatEpisodeCode(selectedSeason, epNum)}
                              {tmdbEp?.runtime ? ` · ${tmdbEp.runtime}m` : ''}
                              {isUpcoming
                                ? formattedAirDate
                                  ? ` · Estreno ${formattedAirDate}`
                                  : ' · Por anunciar'
                                : formattedAirDate
                                ? ` · ${formattedAirDate}`
                                : ''}
                            </span>
                          </div>
                        </div>

                        <span
                          className={`${styles.epStatusPill} ${
                            isChecked
                              ? styles.epPillWatched
                              : isUpcoming
                              ? styles.epPillUpcoming
                              : isNextUp
                              ? styles.epPillNext
                              : styles.epPillAvailable
                          }`}
                        >
                          {isChecked ? (
                            <span>Visto</span>
                          ) : isUpcoming ? (
                            <span>
                              {formattedAirDate
                                ? `Estreno ${formattedAirDate}`
                                : 'Próximo'}
                            </span>
                          ) : isNextUp ? (
                            <span>Siguiente</span>
                          ) : (
                            <span>Por ver</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

      {/* Lightweight Visual Bottom Bar: Collections Chips + Quick Note */}
      <section className={styles.quickMetaGrid}>
        <div className={styles.metaCard}>
          <div className={styles.tagsFlow}>
            {allAvailableTags.map((tag) => {
              const active = item.tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className={`${styles.tagToggle} ${
                    active ? styles.tagToggleActive : ''
                  }`}
                  onClick={() => handleToggleTag(tag)}
                >
                  {active ? (
                    <Check size={12} strokeWidth={2.5} />
                  ) : (
                    <Plus size={12} strokeWidth={2.4} />
                  )}
                  <span>{tag}</span>
                </button>
              );
            })}

            {!showTagInput ? (
              <button
                type="button"
                className={styles.addTagTrigger}
                onClick={() => setShowTagInput(true)}
              >
                <FolderPlus size={13} strokeWidth={2.2} />
                <span>Nueva etiqueta</span>
              </button>
            ) : (
              <form onSubmit={handleAddTag} className={styles.inlineTagForm}>
                <input
                  type="text"
                  className={styles.compactTagInput}
                  placeholder="Etiqueta…"
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  autoFocus
                  onBlur={() => {
                    if (!customTagInput.trim()) setShowTagInput(false);
                  }}
                />
                <button type="submit" className={styles.tagSubmitBtn}>
                  OK
                </button>
              </form>
            )}
          </div>
        </div>

        <div className={styles.metaCard}>
          <textarea
            id="personal-notes"
            aria-label="Nota personal"
            className={styles.notesArea}
            rows={2}
            placeholder="Añadir una nota rápida o comentario personal…"
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={() => {
              if (notesDraft !== item.notes) {
                onUpdateItem({ ...item, notes: notesDraft });
              }
            }}
          />
        </div>
      </section>

      {/* Where to Watch (TMDB / JustWatch by configured region) */}
      {Boolean(preferences.tmdbApiKey.trim()) &&
        (() => {
          const myProviderIds = preferences.myStreamingProviders || [];
          const hasUserFilter = myProviderIds.length > 0;
          const activeFilter = hasUserFilter && !showAllProviders;
          const myProviderSet = expandEquivalentProviderIds(myProviderIds);

          const filterList = <T extends { providerId: number }>(list: T[]) =>
            activeFilter
              ? list.filter((p) => myProviderSet.has(p.providerId))
              : list;

          const allFreeAndAds = [
            ...(watchProviders?.free || []),
            ...(watchProviders?.ads || []),
          ].filter(
            (p, idx, arr) =>
              arr.findIndex((other) => other.providerId === p.providerId) ===
              idx
          );

          const flatrateAll = watchProviders?.flatrate || [];
          const flatrateItems = filterList(flatrateAll);
          const freeItems = filterList(allFreeAndAds);
          const rentItems = filterList(watchProviders?.rent || []);
          const buyItems = filterList(watchProviders?.buy || []);

          const totalUnfilteredCount =
            flatrateAll.length +
            allFreeAndAds.length +
            (watchProviders?.rent.length || 0) +
            (watchProviders?.buy.length || 0);

          const secondaryGroups = [
            { key: 'free', label: 'Gratis', items: freeItems },
            { key: 'rent', label: 'Alquiler', items: rentItems },
            { key: 'buy', label: 'Compra', items: buyItems },
          ].filter((g) => g.items.length > 0);

          const originSources = watchProviders?.originSources || [];

          return (
            <section className={styles.providersSection}>
              <div className={styles.providersHeader}>
                <div className={styles.providersTitleWrap}>
                  <Tv size={16} strokeWidth={2.2} />
                  <h2 className={styles.providersTitle}>Dónde ver</h2>
                  <span className={styles.providersRegionBadge}>
                    {preferences.tmdbRegion}
                  </span>
                </div>

                <div className={styles.providersActions}>
                  {hasUserFilter && totalUnfilteredCount > 0 && (
                    <button
                      type="button"
                      className={styles.providersFilterBtn}
                      onClick={() => setShowAllProviders((v) => !v)}
                    >
                      {showAllProviders
                        ? 'Solo mis plataformas'
                        : 'Ver todas'}
                    </button>
                  )}

                  {watchProviders?.link && (
                    <a
                      href={watchProviders.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.providersAttributionLink}
                    >
                      <span>JustWatch / TMDB</span>
                      <ExternalLink size={12} strokeWidth={2.2} />
                    </a>
                  )}
                </div>
              </div>

              {providersLoading ? (
                <div
                  className={styles.providersGroups}
                  aria-busy="true"
                  aria-label={`Buscando disponibilidad en ${preferences.tmdbRegion}`}
                >
                  <ProviderChipsSkeleton count={5} />
                </div>
              ) : (
                <div className={styles.providersGroups}>
                  <div className={styles.providerGroup}>
                    <span className={styles.providerGroupLabel}>
                      Suscripción
                    </span>
                    {flatrateItems.length > 0 ? (
                      <div className={styles.providerList}>
                        {flatrateItems.map((provider) => {
                          const logoUrl = getTmdbImageUrl(
                            provider.logoPath,
                            'w92'
                          );
                          return (
                            <span
                              key={provider.providerId}
                              className={styles.providerChip}
                            >
                              {logoUrl && (
                                <img
                                  src={logoUrl}
                                  alt={provider.providerName}
                                  className={styles.providerLogo}
                                  loading="lazy"
                                />
                              )}
                              <span>{provider.providerName}</span>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span className={styles.providersEmpty}>
                        {activeFilter && flatrateAll.length > 0
                          ? `No disponible en tus plataformas en ${preferences.tmdbRegion}`
                          : `No disponible en streaming por suscripción en ${preferences.tmdbRegion}`}
                      </span>
                    )}
                  </div>

                  {secondaryGroups.map((group) => (
                    <div key={group.key} className={styles.providerGroup}>
                      <span className={styles.providerGroupLabel}>
                        {group.label}
                      </span>
                      <div className={styles.providerList}>
                        {group.items.map((provider) => {
                          const logoUrl = getTmdbImageUrl(
                            provider.logoPath,
                            'w92'
                          );
                          return (
                            <span
                              key={provider.providerId}
                              className={styles.providerChip}
                            >
                              {logoUrl && (
                                <img
                                  src={logoUrl}
                                  alt={provider.providerName}
                                  className={styles.providerLogo}
                                  loading="lazy"
                                />
                              )}
                              <span>{provider.providerName}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {originSources.length > 0 && (
                    <div className={styles.providerGroup}>
                      <span className={styles.providerGroupLabel}>
                        {item.tmdbType === 'tv'
                          ? 'Emisión original'
                          : 'Producción'}
                      </span>
                      <div className={styles.providerList}>
                        {originSources.map((src) => (
                          <span
                            key={src.id}
                            className={styles.originSourceChip}
                          >
                            {src.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })()}

      {/* Related Movies / Series Shelf from TMDB */}
      {(relatedLoading || relatedMedia.length > 0) && (
        <section className={styles.relatedSection}>
          <div className={styles.relatedHeader}>
            <h2 className={styles.relatedTitle}>
              {item.tmdbType === 'movie'
                ? 'Películas relacionadas'
                : 'Series relacionadas'}
            </h2>
            {relatedLoading && (
              <span className={styles.relatedSub}>Buscando en TMDB…</span>
            )}
          </div>

          {relatedLoading ? (
            <div
              className={styles.relatedRow}
              aria-busy="true"
              aria-label="Cargando títulos relacionados"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <PosterCardSkeleton key={i} compact />
              ))}
            </div>
          ) : (
            relatedMedia.length > 0 && (
              <div className={styles.relatedRow}>
              {relatedMedia.map((rel) => {
                const relPoster = getTmdbImageUrl(rel.posterPath, 'w342');
                const existing = library.find(
                  (li) =>
                    li.tmdbId === rel.tmdbId && li.tmdbType === rel.tmdbType
                );
                const isPlanned = existing?.status === 'planned';
                const isDone = existing?.status === 'completed';
                const isDropped = existing?.status === 'dropped';

                return (
                  <article
                    key={`${rel.tmdbType}-${rel.tmdbId}`}
                    className={`${styles.relatedCard} ${
                      isDropped ? styles.relatedCardDropped : ''
                    }`}
                  >
                    <div className={styles.relatedPosterWrap}>
                      <button
                        type="button"
                        className={styles.relatedPosterClick}
                        onClick={() => onOpenRelated?.(rel)}
                        aria-label={`Ver ${rel.title}`}
                      >
                        {relPoster && (
                          <img
                            src={relPoster}
                            alt={rel.title}
                            className={styles.relatedPosterImg}
                            loading="lazy"
                          />
                        )}
                      </button>

                      <div className={styles.relatedTopRow}>
                        <span
                          className={`${styles.relatedBadge} ${
                            isDone
                              ? styles.relatedBadgeDone
                              : isPlanned
                              ? styles.relatedBadgePlanned
                              : ''
                          }`}
                          title={
                            existing
                              ? getStatusLabel(existing.status)
                              : rel.voteAverage > 0
                              ? formatTmdbFiveStar(rel.voteAverage)
                              : rel.releaseYear
                          }
                        >
                          {existing ? (
                            <span className={styles.relatedBadgeText}>
                              {getStatusLabel(existing.status)}
                            </span>
                          ) : rel.voteAverage > 0 ? (
                            <>
                              <Star
                                size={10}
                                strokeWidth={2.4}
                                fill="currentColor"
                              />
                              <span className={styles.relatedBadgeText}>
                                {formatTmdbFiveStar(rel.voteAverage)}
                              </span>
                            </>
                          ) : (
                            <span className={styles.relatedBadgeText}>
                              {rel.releaseYear}
                            </span>
                          )}
                        </span>

                        {!existing && (
                          <button
                            type="button"
                            className={styles.relatedActionBtn}
                            disabled={addFromTmdbMutation.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              addFromTmdbMutation.mutate({
                                result: rel,
                                initialStatus: 'planned',
                              });
                            }}
                            title="Guardar en Por ver"
                            aria-label={`Guardar ${rel.title} en Por ver`}
                          >
                            <Bookmark size={12} strokeWidth={2.3} />
                          </button>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className={styles.relatedTitleBtn}
                      onClick={() => onOpenRelated?.(rel)}
                    >
                      <span className={styles.relatedCardTitle}>
                        {rel.title}
                      </span>
                    </button>
                    <span className={styles.relatedCardYear}>
                      {rel.releaseYear}
                    </span>
                  </article>
                );
              })}
            </div>
            )
          )}
        </section>
      )}
    </article>
  );
};
