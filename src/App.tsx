import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownAZ,
  Bookmark,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Compass,
  Film,
  Flame,
  Folder,
  Home,
  KeyRound,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import { LibraryItem, TmdbSearchResult } from './types/media';
import {
  SortOrder,
  StatusFilter,
  useVaultStore,
} from './store/useVaultStore';
import {
  DISCOVER_GENRES,
  DiscoverMediaFilter,
  DiscoverMode,
  getTmdbImageUrl,
} from './services/tmdb';
import {
  useAddFromTmdbMutation,
  useLibraryOnAirHeroQuery,
  useRefreshTmdbMetadataMutation,
  useTmdbDiscoverCatalogQuery,
  useTmdbFullDetailsQuery,
  useTmdbMultiSearchQuery,
  useTmdbPersonalizedPicksQuery,
} from './hooks/useTmdbQueries';
import {
  calculateProgressPercent,
  formatEpisodeCode,
  formatTmdbFiveStar,
  getCategoryLabel,
  getNextEpisodeToWatch,
  getSeriesProgressSummary,
  getStatusLabel,
  hasReleasedEpisodesLeft,
  matchesFuzzyQuery,
  todayIsoDate,
} from './utils/format';
import { MediaCard } from './components/MediaCard/MediaCard';
import { DetailModal } from './components/DetailModal/DetailModal';
import { StatsPanel } from './components/StatsPanel/StatsPanel';
import { SettingsPanel } from './components/SettingsPanel/SettingsPanel';
import { QuickRatePopover } from './components/QuickRatePopover/QuickRatePopover';
import { AiRecommender } from './components/AiRecommender/AiRecommender';
import { OnboardingModal } from './components/OnboardingModal/OnboardingModal';
import {
  ContinueCardSkeleton,
  EmptyState,
  HeroBannerSkeleton,
  PillButton,
  PosterCardSkeleton,
} from './components/ui';
import styles from './App.module.css';

const VISUAL_SORT_ITEMS: {
  id: SortOrder;
  label: string;
  title: string;
  icon: 'clock' | 'star' | 'calendar' | 'az';
}[] = [
  {
    id: 'recent',
    label: 'Reciente',
    title: 'Ordenar por actividad reciente',
    icon: 'clock',
  },
  {
    id: 'rating',
    label: 'Nota',
    title: 'Ordenar por mejor calificación',
    icon: 'star',
  },
  {
    id: 'year',
    label: 'Año',
    title: 'Ordenar por año de estreno',
    icon: 'calendar',
  },
  {
    id: 'title',
    label: 'A–Z',
    title: 'Ordenar alfabéticamente (A–Z)',
    icon: 'az',
  },
];

const SPRING_PILL = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 36,
  mass: 0.7,
};

export const App: React.FC = () => {
  const vault = useVaultStore((s) => s.vault);
  const storagePath = useVaultStore((s) => s.storagePath);
  const activeTab = useVaultStore((s) => s.activeTab);
  const statusFilter = useVaultStore((s) => s.statusFilter);
  const categoryFilter = useVaultStore((s) => s.categoryFilter);
  const tagFilter = useVaultStore((s) => s.tagFilter);
  const searchQuery = useVaultStore((s) => s.searchQuery);
  const sortOrder = useVaultStore((s) => s.sortOrder);
  const selectedItemId = useVaultStore((s) => s.selectedItemId);
  const previewTmdbResult = useVaultStore((s) => s.previewTmdbResult);
  const featuredIndex = useVaultStore((s) => s.featuredIndex);
  const onboardingOpen = useVaultStore((s) => s.onboardingOpen);

  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        sortMenuRef.current &&
        !sortMenuRef.current.contains(e.target as Node)
      ) {
        setSortMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [sortMenuOpen]);

  const activeSortItem =
    VISUAL_SORT_ITEMS.find((s) => s.id === sortOrder) ?? VISUAL_SORT_ITEMS[0];

  const renderSortIcon = (
    icon: 'clock' | 'star' | 'calendar' | 'az',
    active = false
  ) => {
    switch (icon) {
      case 'clock':
        return <Clock size={13} strokeWidth={2.2} />;
      case 'star':
        return (
          <Star
            size={13}
            strokeWidth={2.2}
            fill={active ? 'currentColor' : 'none'}
          />
        );
      case 'calendar':
        return <Calendar size={13} strokeWidth={2.2} />;
      case 'az':
        return <ArrowDownAZ size={13} strokeWidth={2.2} />;
    }
  };

  const hydrated = useVaultStore((s) => s.hydrated);
  const hydrateVault = useVaultStore((s) => s.hydrateVault);
  const setActiveTab = useVaultStore((s) => s.setActiveTab);
  const setStatusFilter = useVaultStore((s) => s.setStatusFilter);
  const setCategoryFilter = useVaultStore((s) => s.setCategoryFilter);
  const setTagFilter = useVaultStore((s) => s.setTagFilter);
  const setSearchQuery = useVaultStore((s) => s.setSearchQuery);
  const setSortOrder = useVaultStore((s) => s.setSortOrder);
  const setSelectedItemId = useVaultStore((s) => s.setSelectedItemId);
  const setPreviewTmdbResult = useVaultStore((s) => s.setPreviewTmdbResult);
  const setFeaturedIndex = useVaultStore((s) => s.setFeaturedIndex);
  const setOnboardingOpen = useVaultStore((s) => s.setOnboardingOpen);
  const resetFilters = useVaultStore((s) => s.resetFilters);

  const updatePreferences = useVaultStore((s) => s.updatePreferences);
  const updateItem = useVaultStore((s) => s.updateItem);
  const deleteItem = useVaultStore((s) => s.deleteItem);
  const openAiWithPrompt = useVaultStore((s) => s.openAiWithPrompt);
  const deleteLogEntry = useVaultStore((s) => s.deleteLogEntry);
  const importVault = useVaultStore((s) => s.importVault);
  const incrementEpisode = useVaultStore((s) => s.incrementEpisode);
  const toggleFavorite = useVaultStore((s) => s.toggleFavorite);
  const toggleCompleted = useVaultStore((s) => s.toggleCompleted);
  const quickRateItem = useVaultStore((s) => s.quickRateItem);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mainStageRef = useRef<HTMLElement | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [discoverMode, setDiscoverMode] = useState<DiscoverMode>('foryou');
  const [discoverMediaType, setDiscoverMediaType] =
    useState<DiscoverMediaFilter>('all');
  const [discoverGenreId, setDiscoverGenreId] = useState<number | null>(null);
  const [seedRotation, setSeedRotation] = useState(0);
  const discoverSentinelRef = useRef<HTMLDivElement | null>(null);
  const LIBRARY_PAGE_SIZE = 24;
  const [libraryVisibleCount, setLibraryVisibleCount] = useState(LIBRARY_PAGE_SIZE);
  const [heroDirection, setHeroDirection] = useState<1 | -1>(1);

  useEffect(() => {
    hydrateVault();
  }, [hydrateVault]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      vault.preferences.theme
    );
    document.documentElement.setAttribute(
      'data-accent',
      vault.preferences.accent
    );
  }, [vault.preferences.theme, vault.preferences.accent]);

  // Reset scroll when switching primary views
  useEffect(() => {
    if (mainStageRef.current) {
      mainStageRef.current.scrollTop = 0;
    }
    setIsScrolled(false);
  }, [
    activeTab,
    categoryFilter,
    tagFilter,
    selectedItemId,
    previewTmdbResult,
    discoverMode,
  ]);

  // Global keyboard shortcut Cmd+K / Cmd+F to focus the global Search bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'f')) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // TanStack Query: Live TMDB Multi Search + Add Mutation + Trending Discovery
  const {
    data: liveTmdbResults = [],
    isFetching: liveTmdbLoading,
    isDebouncing,
    debouncedQuery,
    error: liveTmdbError,
  } = useTmdbMultiSearchQuery(searchQuery);

  const addFromTmdbMutation = useAddFromTmdbMutation();
  const detailRefreshMutation = useRefreshTmdbMetadataMutation();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const personalSeedPool = useMemo(() => {
    const favoritesOrHigh = vault.library.filter(
      (i) => i.favorite || (i.personalRating !== null && i.personalRating >= 4)
    );
    return favoritesOrHigh.length > 0 ? favoritesOrHigh : vault.library;
  }, [vault.library]);

  const personalSeeds = useMemo(() => {
    if (personalSeedPool.length === 0) return [];
    const total = personalSeedPool.length;
    const count = Math.min(4, total);
    const start = (seedRotation * 4) % total;
    const picked: { tmdbId: number; tmdbType: 'movie' | 'tv'; title: string }[] =
      [];
    for (let i = 0; i < count; i++) {
      const item = personalSeedPool[(start + i) % total];
      picked.push({
        tmdbId: item.tmdbId,
        tmdbType: item.tmdbType,
        title: item.title,
      });
    }
    return picked;
  }, [personalSeedPool, seedRotation]);

  const { data: rawPersonalized = [], isFetching: loadingPersonalized } =
    useTmdbPersonalizedPicksQuery(
      personalSeeds,
      seedRotation,
      activeTab === 'discover' && discoverMode === 'foryou',
      discoverMediaType,
      discoverGenreId
    );

  const discoverCatalogQuery = useTmdbDiscoverCatalogQuery({
    mode: discoverMode === 'foryou' ? 'trending' : discoverMode,
    mediaType: discoverMediaType,
    genreId: discoverGenreId,
    enabled: activeTab === 'discover' && discoverMode !== 'foryou',
  });

  const loadingCatalog = discoverCatalogQuery.isLoading;
  const rawCatalog = useMemo(() => {
    const pages = discoverCatalogQuery.data?.pages || [];
    const seen = new Set<string>();
    const flat: TmdbSearchResult[] = [];
    for (const page of pages) {
      for (const item of page) {
        const key = `${item.tmdbType}-${item.tmdbId}`;
        if (!seen.has(key)) {
          seen.add(key);
          flat.push(item);
        }
      }
    }
    return flat;
  }, [discoverCatalogQuery.data]);

  const { data: previewFullDetails } = useTmdbFullDetailsQuery(
    previewTmdbResult?.tmdbId ?? null,
    previewTmdbResult?.tmdbType ?? null
  );

  const { data: onAirLibraryHero = [], isLoading: loadingOnAirHero } =
    useLibraryOnAirHeroQuery(activeTab === 'library');

  const selectedItem = useMemo<LibraryItem | null>(() => {
    if (selectedItemId) {
      return vault.library.find((i) => i.id === selectedItemId) || null;
    }
    if (previewTmdbResult) {
      const key = `${previewTmdbResult.tmdbType}-${previewTmdbResult.tmdbId}`;
      const existing = vault.library.find((i) => i.id === key);
      if (existing) return existing;

      const today = todayIsoDate();
      const totalEpisodes =
        previewFullDetails?.totalEpisodes ||
        (previewTmdbResult.tmdbType === 'movie' ? 1 : 12);

      return {
        id: key,
        tmdbId: previewTmdbResult.tmdbId,
        tmdbType: previewTmdbResult.tmdbType,
        category: previewFullDetails?.category || previewTmdbResult.category,
        title: previewFullDetails?.title || previewTmdbResult.title,
        originalTitle:
          previewFullDetails?.originalTitle || previewTmdbResult.originalTitle,
        releaseYear:
          previewFullDetails?.releaseYear || previewTmdbResult.releaseYear,
        overview: previewFullDetails?.overview || previewTmdbResult.overview,
        posterPath:
          previewFullDetails?.posterPath ?? previewTmdbResult.posterPath,
        backdropPath:
          previewFullDetails?.backdropPath ?? previewTmdbResult.backdropPath,
        genres: previewFullDetails?.genres || [],
        runtimeMinutes:
          previewFullDetails?.runtimeMinutes ||
          (previewTmdbResult.category === 'anime'
            ? 24
            : previewTmdbResult.tmdbType === 'tv'
            ? 45
            : 120),
        status: 'planned',
        personalRating: null,
        favorite: false,
        tags: [],
        notes: '',
        currentSeason: 1,
        currentEpisode: 0,
        totalSeasons: previewFullDetails?.totalSeasons || 1,
        totalEpisodes,
        seasons:
          previewFullDetails?.seasons && previewFullDetails.seasons.length > 0
            ? previewFullDetails.seasons
            : previewTmdbResult.tmdbType === 'tv'
            ? [
                {
                  seasonNumber: 1,
                  name: 'Temporada 1',
                  episodeCount: totalEpisodes,
                },
              ]
            : [],
        watchedEpisodesMap: {},
        addedAt: today,
        startedAt: null,
        completedAt: null,
        lastUpdatedAt: today,
      };
    }
    return null;
  }, [
    vault.library,
    selectedItemId,
    previewTmdbResult,
    previewFullDetails,
  ]);

  const watchingItems = useMemo(() => {
    const today = todayIsoDate();
    return vault.library.filter(
      (i) =>
        i.status === 'watching' &&
        (i.tmdbType !== 'tv' || hasReleasedEpisodesLeft(i, today))
    );
  }, [vault.library]);

  const isHomeSection =
    activeTab === 'library' &&
    categoryFilter === 'all' &&
    tagFilter === 'all' &&
    !searchQuery.trim();

  const isHomeOverview = isHomeSection;

  const statusCounts = useMemo(() => {
    const lib = vault.library;
    const scoped = lib.filter((item) => {
      if (isHomeSection && item.tmdbType === 'tv') {
        return false;
      }
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (tagFilter !== 'all' && !item.tags.includes(tagFilter)) {
        return false;
      }
      return true;
    });

    return {
      unwatched: scoped.filter(
        (i) => i.status === 'watching' || i.status === 'planned'
      ).length,
      all: scoped.length,
      watching: scoped.filter((i) => i.status === 'watching').length,
      planned: scoped.filter((i) => i.status === 'planned').length,
      completed: scoped.filter((i) => i.status === 'completed').length,
      favorites: scoped.filter((i) => i.favorite).length,
      movie: lib.filter((i) => i.category === 'movie').length,
      tv: lib.filter((i) => i.category === 'tv').length,
      anime: lib.filter((i) => i.category === 'anime').length,
    };
  }, [vault.library, isHomeSection, categoryFilter, tagFilter]);

  // Hero showcase shows ONLY items from your own watching/planned library
  // that are actively airing or have upcoming releases in real time.
  const activeOnAirHero =
    onAirLibraryHero.length > 0
      ? onAirLibraryHero[featuredIndex % onAirLibraryHero.length]
      : null;

  // Discovery items exclude anything already in your library
  const discoverItems = useMemo(() => {
    const libraryKeys = new Set(
      vault.library.map((i) => `${i.tmdbType}-${i.tmdbId}`)
    );
    const source =
      discoverMode === 'foryou' ? rawPersonalized : rawCatalog;

    return source.filter((r) => {
      if (libraryKeys.has(`${r.tmdbType}-${r.tmdbId}`)) return false;
      if (discoverMode === 'foryou') {
        if (discoverMediaType !== 'all' && r.category !== discoverMediaType) {
          return false;
        }
        if (discoverGenreId) {
          const match = DISCOVER_GENRES.find((g) => g.id === discoverGenreId);
          const validIds = [discoverGenreId, match?.tvId].filter(
            Boolean
          ) as number[];
          if (!r.genreIds.some((gid) => validIds.includes(gid))) {
            return false;
          }
        }
      }
      return true;
    });
  }, [
    vault.library,
    discoverMode,
    rawPersonalized,
    rawCatalog,
    discoverMediaType,
    discoverGenreId,
  ]);

  const discoverLoading =
    discoverMode === 'foryou' ? loadingPersonalized : loadingCatalog;

  const hasActiveDiscoverFilters =
    discoverMediaType !== 'all' || discoverGenreId !== null;

  const handleSurpriseDiscover = () => {
    if (discoverItems.length === 0) return;
    const pool = discoverItems.slice(0, Math.min(12, discoverItems.length));
    const randomPick = pool[Math.floor(Math.random() * pool.length)];
    if (randomPick) {
      setSelectedItemId(null);
      setPreviewTmdbResult(randomPick);
    }
  };

  const effectiveStatusFilter: StatusFilter =
    isHomeSection &&
    statusFilter !== 'unwatched' &&
    statusFilter !== 'watching' &&
    statusFilter !== 'planned'
      ? 'unwatched'
      : statusFilter;

  const filteredLibrary = useMemo(() => {
    return vault.library
      .filter((item) => {
        if (isHomeSection && item.tmdbType === 'tv') {
          return false;
        }

        if (effectiveStatusFilter === 'unwatched') {
          if (item.status !== 'watching' && item.status !== 'planned') {
            return false;
          }
        } else if (effectiveStatusFilter === 'favorites') {
          if (!item.favorite) return false;
        } else if (
          effectiveStatusFilter !== 'all' &&
          item.status !== effectiveStatusFilter
        ) {
          return false;
        }

        if (categoryFilter !== 'all' && item.category !== categoryFilter) {
          return false;
        }

        if (tagFilter !== 'all' && !item.tags.includes(tagFilter)) {
          return false;
        }

        if (searchQuery.trim()) {
          const matched = matchesFuzzyQuery(
            searchQuery,
            item.title,
            item.originalTitle,
            item.notes,
            item.releaseYear,
            ...item.genres,
            ...item.tags
          );
          if (!matched) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortOrder === 'rating') {
          return (b.personalRating || 0) - (a.personalRating || 0);
        }
        if (sortOrder === 'title') {
          return a.title.localeCompare(b.title);
        }
        if (sortOrder === 'year') {
          return b.releaseYear.localeCompare(a.releaseYear);
        }
        return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
      });
  }, [
    vault.library,
    isHomeSection,
    effectiveStatusFilter,
    categoryFilter,
    tagFilter,
    searchQuery,
    sortOrder,
  ]);

  useEffect(() => {
    setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
  }, [
    activeTab,
    effectiveStatusFilter,
    categoryFilter,
    tagFilter,
    searchQuery,
    sortOrder,
  ]);

  useEffect(() => {
    const scrollEl = mainStageRef.current;
    if (!scrollEl) return;

    const checkInfiniteScroll = () => {
      const distanceFromBottom =
        scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
      if (distanceFromBottom > 420) return;

      if (
        activeTab === 'discover' &&
        discoverMode !== 'foryou' &&
        discoverCatalogQuery.hasNextPage &&
        !discoverCatalogQuery.isFetchingNextPage
      ) {
        discoverCatalogQuery.fetchNextPage();
      } else if (activeTab === 'library' && !selectedItem) {
        setLibraryVisibleCount((prev) =>
          prev < filteredLibrary.length
            ? Math.min(filteredLibrary.length, prev + LIBRARY_PAGE_SIZE)
            : prev
        );
      }
    };

    checkInfiniteScroll();
    scrollEl.addEventListener('scroll', checkInfiniteScroll, { passive: true });
    return () => scrollEl.removeEventListener('scroll', checkInfiniteScroll);
  }, [
    activeTab,
    discoverMode,
    selectedItem,
    discoverCatalogQuery.hasNextPage,
    discoverCatalogQuery.isFetchingNextPage,
    discoverCatalogQuery.fetchNextPage,
    rawCatalog.length,
    filteredLibrary.length,
    libraryVisibleCount,
  ]);

  const paginatedLibrary = useMemo(
    () => filteredLibrary.slice(0, libraryVisibleCount),
    [filteredLibrary, libraryVisibleCount]
  );

  const currentSectionTitle = useMemo(() => {
    if (selectedItem) return selectedItem.title;
    if (activeTab === 'discover') return 'Descubrir';
    if (activeTab === 'ai') return 'Asistente IA';
    if (activeTab === 'stats') return 'Actividad';
    if (activeTab === 'settings') return 'Configuración';
    if (searchQuery.trim()) return `“${searchQuery.trim()}”`;
    if (tagFilter !== 'all') return tagFilter;
    if (categoryFilter === 'movie') return 'Movies';
    if (categoryFilter === 'tv') return 'TV Shows';
    if (categoryFilter === 'anime') return 'Anime';
    return 'Home';
  }, [
    selectedItem,
    activeTab,
    categoryFilter,
    tagFilter,
    searchQuery,
  ]);

  const handleStartWindowDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('a')
    ) {
      return;
    }
    try {
      if (
        typeof window !== 'undefined' &&
        ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
      ) {
        getCurrentWindow().startDragging();
      }
    } catch {
      // ignore if outside Tauri
    }
  };

  const focusGlobalSearch = () => {
    setActiveTab('library');
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  const handleMainScroll = (e: React.UIEvent<HTMLElement>) => {
    const top = e.currentTarget.scrollTop;
    const nextScrolled = top > 110;
    if (nextScrolled !== isScrolled) {
      setIsScrolled(nextScrolled);
    }
  };

  const activeNavKey = useMemo(() => {
    if (activeTab === 'discover') return 'nav-discover';
    if (activeTab === 'ai') return 'nav-ai';
    if (activeTab === 'stats') return 'nav-stats';
    if (activeTab === 'settings') return 'nav-settings';
    if (tagFilter !== 'all') return `nav-tag-${tagFilter}`;
    if (categoryFilter !== 'all') return `nav-cat-${categoryFilter}`;
    return 'nav-home';
  }, [activeTab, categoryFilter, tagFilter]);

  const renderTmdbDiscoveryCard = (r: TmdbSearchResult) => {
    const rKey = `${r.tmdbType}-${r.tmdbId}`;
    const existing = vault.library.find(
      (li) => li.tmdbId === r.tmdbId && li.tmdbType === r.tmdbType
    );
    const posterUrl = getTmdbImageUrl(r.posterPath, 'w500');
    const isAddingThis =
      addFromTmdbMutation.isPending &&
      addFromTmdbMutation.variables?.result.tmdbId === r.tmdbId;

    const presetIndex = (r.tmdbId % 4) + 1;
    const isCompleted = existing?.status === 'completed';
    const isPlanned = existing?.status === 'planned';
    const isDropped = existing?.status === 'dropped';

    const handleOpenResultDetail = () => {
      if (existing) {
        setSelectedItemId(existing.id);
      } else {
        setPreviewTmdbResult(r);
      }
    };

    return (
      <article
        key={rKey}
        className={`${styles.tmdbLiveCard} ${
          isDropped ? styles.tmdbCardDropped : ''
        }`}
      >
        <div
          className={`${styles.tmdbLivePosterWrap} ${
            styles[`preset${presetIndex}`]
          }`}
        >
          <button
            type="button"
            className={styles.tmdbPosterClickBtn}
            onClick={handleOpenResultDetail}
            aria-label={`Ver detalles de ${r.title}`}
          >
            {posterUrl ? (
              <img
                src={posterUrl}
                alt={r.title}
                className={styles.tmdbLivePosterImg}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <div className={styles.tmdbLiveFallback}>
                <span>{r.title}</span>
              </div>
            )}
          </button>

          <div className={styles.tmdbPosterTopRow}>
            <span
              className={styles.tmdbLiveTypeBadge}
              title={
                existing
                  ? getStatusLabel(existing.status)
                  : r.voteAverage > 0
                  ? formatTmdbFiveStar(r.voteAverage)
                  : getCategoryLabel(r.category)
              }
            >
              {existing ? (
                <span className={styles.tmdbLiveTypeBadgeText}>
                  {getStatusLabel(existing.status)}
                </span>
              ) : r.voteAverage > 0 ? (
                <>
                  <Star size={11} strokeWidth={2.4} fill="currentColor" />
                  <span className={styles.tmdbLiveTypeBadgeText}>
                    {formatTmdbFiveStar(r.voteAverage)}
                  </span>
                </>
              ) : (
                <span className={styles.tmdbLiveTypeBadgeText}>
                  {getCategoryLabel(r.category)}
                </span>
              )}
            </span>

            {/* Top-Right Visual Action Dock on Poster */}
            <div className={styles.tmdbOverlayDock}>
              <button
                type="button"
                className={`${styles.circleOverlayAction} ${
                  isCompleted ? styles.overlayCompletedActive : ''
                }`}
                disabled={isAddingThis}
                onClick={(e) => {
                  e.stopPropagation();
                  if (existing) {
                    toggleCompleted(existing);
                  } else {
                    addFromTmdbMutation.mutate({
                      result: r,
                      initialStatus: 'completed',
                    });
                  }
                }}
                title={
                  isCompleted
                    ? 'Vista (clic para cambiar)'
                    : 'Marcar como vista'
                }
                aria-label={`Marcar ${r.title} como vista`}
              >
                <Check size={14} strokeWidth={2.5} />
              </button>

              <button
                type="button"
                className={`${styles.circleOverlayAction} ${
                  isPlanned ? styles.overlayPlannedActive : ''
                }`}
                disabled={isAddingThis}
                onClick={(e) => {
                  e.stopPropagation();
                  if (existing) {
                    updateItem({
                      ...existing,
                      status: 'planned',
                    });
                  } else {
                    addFromTmdbMutation.mutate({
                      result: r,
                      initialStatus: 'planned',
                    });
                  }
                }}
                title="Guardar en Por ver"
                aria-label={`Guardar ${r.title} en Por ver`}
              >
                <Bookmark
                  size={13}
                  strokeWidth={2.3}
                  fill={isPlanned ? 'currentColor' : 'none'}
                />
              </button>
            </div>
          </div>
        </div>

        <div className={styles.tmdbLiveCaption}>
          <button
            type="button"
            className={styles.tmdbTitleBtn}
            onClick={handleOpenResultDetail}
          >
            <h4 className={styles.tmdbLiveTitle}>{r.title}</h4>
          </button>
          <span className={styles.tmdbLiveMeta}>
            {getCategoryLabel(r.category)}
            {r.releaseYear ? ` · ${r.releaseYear}` : ''}
          </span>

          <QuickRatePopover
            currentRating={existing ? existing.personalRating : null}
            onSelectRating={(score) => {
              if (existing) {
                quickRateItem(existing, score);
              } else if (score !== null) {
                addFromTmdbMutation.mutate({
                  result: r,
                  initialStatus: 'completed',
                  initialRating: score,
                });
              }
            }}
            title={`Calificar ${r.title}`}
          />
        </div>
      </article>
    );
  };

  return (
    <div className={styles.macWindow}>
      {/* Native macOS Split-View Sidebar */}
      <aside className={styles.floatingSidebar}>
        <div
          className={styles.windowTitlebarSlot}
          data-tauri-drag-region
          onMouseDown={handleStartWindowDrag}
          aria-hidden="true"
        />

        <div className={styles.sidebarSearchWrap}>
          <label htmlFor="sidebar-quick-search" className={styles.srOnly}>
            Buscar en biblioteca o TheMovieDB
          </label>
          <div className={styles.sidebarSearchField}>
            <Search
              size={14}
              strokeWidth={2.2}
              className={styles.sidebarSearchIcon}
            />
            <input
              ref={searchInputRef}
              id="sidebar-quick-search"
              type="search"
              className={styles.sidebarSearchInput}
              placeholder="Search (⌘K)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery.trim() && (
              <button
                type="button"
                className={styles.clearSearchBtn}
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
              >
                <X size={13} strokeWidth={2.3} />
              </button>
            )}
          </div>
        </div>

        <div className={styles.sidebarScrollArea}>
          <nav className={styles.navStack} aria-label="Navegación principal">
            {(
              [
                {
                  key: 'nav-home',
                  label: 'Home',
                  icon: Home,
                  onClick: () => {
                    setActiveTab('library');
                    resetFilters();
                  },
                },
                {
                  key: 'nav-discover',
                  label: 'Descubrir',
                  icon: Compass,
                  onClick: () => setActiveTab('discover'),
                },
                {
                  key: 'nav-ai',
                  label: 'Asistente IA',
                  icon: Bot,
                  onClick: () => setActiveTab('ai'),
                },
                {
                  key: 'nav-stats',
                  label: 'Actividad',
                  icon: Clock,
                  onClick: () => setActiveTab('stats'),
                },
              ] as const
            ).map((nav) => {
              const IconComp = nav.icon;
              const isActive = activeNavKey === nav.key;
              return (
                <button
                  key={nav.key}
                  type="button"
                  className={`${styles.navItem} ${
                    isActive ? styles.navItemActiveText : ''
                  }`}
                  onClick={nav.onClick}
                >
                  {isActive && (
                    <motion.span
                      layoutId="sidebarActivePill"
                      className={styles.sidebarActiveBg}
                      transition={SPRING_PILL}
                    />
                  )}
                  <span className={styles.navLabelGroup}>
                    <IconComp size={16} strokeWidth={2.1} />
                    <span>{nav.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className={styles.navGroupSection}>
            <span className={styles.sectionHeader}>Library</span>

            {(
              [
                {
                  key: 'nav-cat-movie',
                  cat: 'movie' as const,
                  label: 'Movies',
                  count: statusCounts.movie,
                  icon: Film,
                },
                {
                  key: 'nav-cat-tv',
                  cat: 'tv' as const,
                  label: 'TV Shows',
                  count: statusCounts.tv,
                  icon: Tv,
                },
                {
                  key: 'nav-cat-anime',
                  cat: 'anime' as const,
                  label: 'Anime',
                  count: statusCounts.anime,
                  icon: Sparkles,
                },
              ] as const
            ).map((item) => {
              const IconComp = item.icon;
              const isActive = activeNavKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`${styles.navItem} ${
                    isActive ? styles.navItemActiveText : ''
                  }`}
                  onClick={() => {
                    setActiveTab('library');
                    setCategoryFilter(item.cat);
                    setTagFilter('all');
                  }}
                >
                  {isActive && (
                    <motion.span
                      layoutId="sidebarActivePill"
                      className={styles.sidebarActiveBg}
                      transition={SPRING_PILL}
                    />
                  )}
                  <span className={styles.navLabelGroup}>
                    <IconComp size={16} strokeWidth={2.1} />
                    <span>{item.label}</span>
                  </span>
                  <span className={styles.navBadge}>{item.count}</span>
                </button>
              );
            })}
          </div>

          {vault.preferences.customLists.length > 0 && (
            <div className={styles.navGroupSection}>
              <span className={styles.sectionHeader}>Colecciones</span>
              {vault.preferences.customLists.map((listName) => {
                const key = `nav-tag-${listName}`;
                const isActive = activeNavKey === key;
                return (
                  <button
                    key={listName}
                    type="button"
                    className={`${styles.navItem} ${
                      isActive ? styles.navItemActiveText : ''
                    }`}
                    onClick={() => {
                      setActiveTab('library');
                      setStatusFilter('all');
                      setCategoryFilter('all');
                      setTagFilter(tagFilter === listName ? 'all' : listName);
                    }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="sidebarActivePill"
                        className={styles.sidebarActiveBg}
                        transition={SPRING_PILL}
                      />
                    )}
                    <span className={styles.navLabelGroup}>
                      <Folder size={15} strokeWidth={2.1} />
                      <span>{listName}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.sidebarFooterWrap}>
          <button
            type="button"
            className={`${styles.profileFooterBtn} ${
              activeNavKey === 'nav-settings'
                ? styles.profileFooterBtnActive
                : ''
            }`}
            onClick={() => setActiveTab('settings')}
          >
            {activeNavKey === 'nav-settings' && (
              <motion.span
                layoutId="sidebarActivePill"
                className={styles.sidebarActiveBg}
                transition={SPRING_PILL}
              />
            )}
            <span className={styles.profileFooterInner}>
              <span className={styles.profileAvatarCircle}>
                {vault.preferences.profileAvatar}
              </span>
              <span className={styles.profileNameText}>
                {vault.preferences.profileName}
              </span>
            </span>
            <Settings
              size={14}
              strokeWidth={2.1}
              className={styles.profileGearIcon}
            />
          </button>
        </div>
      </aside>

      {/* Right Column: Dedicated Solid 52px macOS Toolbar + Clean Scrollable Stage */}
      <div className={styles.mainColumn}>
        <header
          className={styles.stickyTopBar}
          data-tauri-drag-region
          onMouseDown={handleStartWindowDrag}
        >
          {activeTab === 'library' && !selectedItem ? (
            <div className={styles.topCommandDock} data-tauri-drag-region>
              {/* Left: Compact Section Title */}
              <div className={styles.titleStack} data-tauri-drag-region>
                <span
                  className={styles.headerSectionTitle}
                  data-tauri-drag-region
                >
                  {currentSectionTitle}
                </span>
                {isHomeSection && (
                  <span
                    className={styles.headerSectionSub}
                    data-tauri-drag-region
                  >
                    {filteredLibrary.length.toLocaleString()}{' '}
                    {filteredLibrary.length === 1 ? 'obra' : 'obras'}
                  </span>
                )}
              </div>

              {/* Center: Color-coded Status Segmented Bar */}
              <div
                className={styles.statusSegmentTrack}
                role="tablist"
                aria-label="Filtrar por estado"
              >
                {(
                  [
                    {
                      id: 'unwatched',
                      label: 'Pendientes',
                      count: statusCounts.unwatched,
                      tone: 'planned',
                    },
                    {
                      id: 'watching',
                      label: 'Viendo',
                      count: statusCounts.watching,
                      tone: 'watching',
                    },
                    {
                      id: 'planned',
                      label: 'Por ver',
                      count: statusCounts.planned,
                      tone: 'planned',
                    },
                    {
                      id: 'completed',
                      label: 'Vistas',
                      count: statusCounts.completed,
                      tone: 'completed',
                    },
                    {
                      id: 'favorites',
                      label: 'Favoritas',
                      count: statusCounts.favorites,
                      tone: 'favorites',
                    },
                    {
                      id: 'all',
                      label: 'Todo',
                      count: statusCounts.all,
                      tone: 'all',
                    },
                  ] as {
                    id: StatusFilter;
                    label: string;
                    count: number;
                    tone: string;
                  }[]
                )
                  .filter(
                    (tab) =>
                      !isHomeSection ||
                      tab.id === 'unwatched' ||
                      tab.id === 'watching' ||
                      tab.id === 'planned'
                  )
                  .map((tab) => {
                    const active = effectiveStatusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`${styles.statusSegmentBtn} ${
                        active ? styles.segmentBtnActiveText : ''
                      }`}
                      onClick={() => setStatusFilter(tab.id)}
                    >
                      {active && (
                        <motion.span
                          layoutId="statusSegmentActivePill"
                          className={`${styles.segmentActiveBg} ${
                            styles[`seg_${tab.tone}`]
                          }`}
                          transition={SPRING_PILL}
                        />
                      )}
                      <span className={styles.segmentBtnContent}>
                        {tab.id === 'unwatched' && (
                          <Sparkles size={12} strokeWidth={2.3} />
                        )}
                        {tab.id === 'all' && (
                          <Layers size={12} strokeWidth={2.2} />
                        )}
                        {tab.id === 'watching' && (
                          <Play
                            size={12}
                            strokeWidth={2.3}
                            fill={active ? 'currentColor' : 'none'}
                          />
                        )}
                        {tab.id === 'planned' && (
                          <Bookmark
                            size={12}
                            strokeWidth={2.3}
                            fill={active ? 'currentColor' : 'none'}
                          />
                        )}
                        {tab.id === 'completed' && (
                          <Check size={13} strokeWidth={2.6} />
                        )}
                        {tab.id === 'favorites' && (
                          <Star
                            size={12}
                            strokeWidth={2.3}
                            fill={active ? 'currentColor' : 'none'}
                          />
                        )}
                        <span>{tab.label}</span>
                        <span className={styles.segmentCount}>{tab.count}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right: Compact Sort Dropdown Pill */}
              <div className={styles.sortDropdown} ref={sortMenuRef}>
                <button
                  type="button"
                  className={`${styles.sortTriggerBtn} ${
                    sortMenuOpen ? styles.sortTriggerOpen : ''
                  }`}
                  onClick={() => setSortMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={sortMenuOpen}
                  aria-label={`Ordenar obras: ${activeSortItem.label}`}
                  title={activeSortItem.title}
                >
                  {renderSortIcon(activeSortItem.icon, true)}
                  <span>{activeSortItem.label}</span>
                  <ChevronDown
                    size={13}
                    strokeWidth={2.2}
                    className={styles.sortChevron}
                  />
                </button>

                {sortMenuOpen && (
                  <div
                    className={styles.sortMenu}
                    role="menu"
                    aria-label="Ordenar obras"
                  >
                    {VISUAL_SORT_ITEMS.map((srt) => {
                      const active = sortOrder === srt.id;
                      return (
                        <button
                          key={srt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={`${styles.sortMenuItem} ${
                            active ? styles.sortMenuItemActive : ''
                          }`}
                          onClick={() => {
                            setSortOrder(srt.id);
                            setSortMenuOpen(false);
                          }}
                          title={srt.title}
                        >
                          <span className={styles.sortMenuItemLeft}>
                            {renderSortIcon(srt.icon, active)}
                            <span>{srt.label}</span>
                          </span>
                          {active && <Check size={13} strokeWidth={2.5} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : activeTab === 'discover' && !selectedItem ? (
            <div className={styles.topCommandDock} data-tauri-drag-region>
              <div className={styles.titleStack} data-tauri-drag-region>
                <span
                  className={styles.headerSectionTitle}
                  data-tauri-drag-region
                >
                  Descubrir
                </span>
                <span
                  className={styles.headerSectionSub}
                  data-tauri-drag-region
                >
                  {discoverLoading
                    ? 'Explorando TMDB…'
                    : `${discoverItems.length} por descubrir`}
                </span>
              </div>

              <div
                className={styles.statusSegmentTrack}
                role="tablist"
                aria-label="Modo de descubrimiento"
              >
                {(
                  [
                    {
                      id: 'foryou',
                      label: 'Para ti',
                      tone: 'favorites',
                    },
                    {
                      id: 'trending',
                      label: 'Tendencias',
                      tone: 'planned',
                    },
                    {
                      id: 'recent',
                      label: 'Estrenos',
                      tone: 'watching',
                    },
                    {
                      id: 'acclaimed',
                      label: 'Aclamadas',
                      tone: 'completed',
                    },
                  ] as const
                ).map((tab) => {
                  const active = discoverMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`${styles.statusSegmentBtn} ${
                        active ? styles.segmentBtnActiveText : ''
                      }`}
                      onClick={() => {
                        setDiscoverMode(tab.id);
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="discoverSegmentActivePill"
                          className={`${styles.segmentActiveBg} ${
                            styles[`seg_${tab.tone}`]
                          }`}
                          transition={SPRING_PILL}
                        />
                      )}
                      <span className={styles.segmentBtnContent}>
                        {tab.id === 'foryou' && (
                          <Sparkles size={12} strokeWidth={2.3} />
                        )}
                        {tab.id === 'trending' && (
                          <Flame size={12} strokeWidth={2.3} />
                        )}
                        {tab.id === 'recent' && (
                          <Calendar size={12} strokeWidth={2.3} />
                        )}
                        {tab.id === 'acclaimed' && (
                          <Trophy size={12} strokeWidth={2.3} />
                        )}
                        <span>{tab.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <PillButton
                variant="glass"
                size="sm"
                disabled={discoverItems.length === 0}
                onClick={handleSurpriseDiscover}
                title="Elegir una recomendación al azar"
              >
                <Shuffle size={13} strokeWidth={2.3} />
                <span>Sorpréndeme</span>
              </PillButton>
            </div>
          ) : (
            <div className={styles.topMinimalTitle} data-tauri-drag-region>
              {selectedItem ? (
                <>
                  <div className={styles.detailHeaderLeft} data-tauri-drag-region>
                    <button
                      type="button"
                      className={styles.stickyBackBtn}
                      onClick={() => {
                        setSelectedItemId(null);
                        setPreviewTmdbResult(null);
                        setConfirmDeleteId(null);
                      }}
                      aria-label="Volver"
                      title="Volver (Esc)"
                    >
                      <ChevronLeft size={18} strokeWidth={2.3} />
                    </button>
                    <span
                      className={`${styles.detailTopTitle} ${
                        isScrolled ? styles.detailTopTitleVisible : ''
                      }`}
                      data-tauri-drag-region
                    >
                      {currentSectionTitle}
                    </span>
                  </div>

                  <div className={styles.detailHeaderActions}>
                    <button
                      type="button"
                      className={styles.headerActionPill}
                      onClick={() =>
                        openAiWithPrompt(
                          `Recomendame 4 obras en la línea de "${selectedItem.title}" (${selectedItem.releaseYear}) que no haya visto`
                        )
                      }
                      title="Pedir recomendaciones similares al Asistente IA"
                    >
                      <Sparkles size={13} strokeWidth={2.2} />
                      <span>Similares con IA</span>
                    </button>

                    {vault.preferences.tmdbApiKey.trim() && (
                      <button
                        type="button"
                        className={styles.headerActionPill}
                        onClick={() => detailRefreshMutation.mutate(selectedItem)}
                        disabled={detailRefreshMutation.isPending}
                        title="Actualizar metadatos desde TheMovieDB"
                      >
                        <RefreshCw
                          size={13}
                          strokeWidth={2.2}
                          className={
                            detailRefreshMutation.isPending ? styles.spinIcon : ''
                          }
                        />
                        <span>
                          {detailRefreshMutation.isPending
                            ? 'Actualizando…'
                            : 'TMDB'}
                        </span>
                      </button>
                    )}

                    {vault.library.some((li) => li.id === selectedItem.id) &&
                      (confirmDeleteId !== selectedItem.id ? (
                        <button
                          type="button"
                          className={styles.headerActionPill}
                          onClick={() => setConfirmDeleteId(selectedItem.id)}
                          aria-label="Quitar de mi biblioteca"
                          title="Quitar de mi biblioteca"
                        >
                          <Trash2 size={13} strokeWidth={2.2} />
                          <span>Quitar de lista</span>
                        </button>
                      ) : (
                        <div className={styles.headerConfirmGroup}>
                          <button
                            type="button"
                            className={styles.headerDangerPill}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              deleteItem(selectedItem.id);
                            }}
                          >
                            Confirmar quitar
                          </button>
                          <button
                            type="button"
                            className={styles.headerActionPill}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      ))}
                  </div>
                </>
              ) : (
                <span
                  className={styles.headerSectionTitle}
                  data-tauri-drag-region
                >
                  {currentSectionTitle}
                </span>
              )}
            </div>
          )}
        </header>

        <main
          ref={mainStageRef}
          className={styles.mainStage}
          onScroll={handleMainScroll}
        >
          <div className={styles.stageContent}>
            <AnimatePresence mode="wait">
              {selectedItem ? (
                <motion.div
                  key={`detail-${selectedItem.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                >
                  <DetailModal
                    item={selectedItem}
                    preferences={vault.preferences}
                    onClose={() => {
                      setSelectedItemId(null);
                      setPreviewTmdbResult(null);
                    }}
                    onUpdateItem={updateItem}
                    onOpenRelated={(rel) => {
                      const existing = vault.library.find(
                        (li) =>
                          li.tmdbId === rel.tmdbId &&
                          li.tmdbType === rel.tmdbType
                      );
                      if (existing) {
                        setPreviewTmdbResult(null);
                        setSelectedItemId(existing.id);
                      } else {
                        setSelectedItemId(null);
                        setPreviewTmdbResult(rel);
                      }
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key={`view-${activeTab}-${categoryFilter}-${tagFilter}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  {activeTab === 'library' && !hydrated && (
                    <div
                      className={styles.appleTvHome}
                      aria-busy="true"
                      aria-label="Cargando biblioteca"
                    >
                      <HeroBannerSkeleton />
                      <section className={styles.shelfSection}>
                        <div className={styles.continueRow}>
                          {Array.from({ length: 4 }, (_, i) => (
                            <ContinueCardSkeleton key={i} />
                          ))}
                        </div>
                      </section>
                      <section className={styles.shelfSection}>
                        <div
                          className={`${styles.posterGrid} ${
                            vault.preferences.gridDensity === 'compact'
                              ? styles.gridCompact
                              : styles.gridStandard
                          }`}
                        >
                          {Array.from({ length: 12 }, (_, i) => (
                            <PosterCardSkeleton key={i} />
                          ))}
                        </div>
                      </section>
                    </div>
                  )}

                  {activeTab === 'library' && hydrated && (
                    <div className={styles.appleTvHome}>
                      {/* Apple TV Featured Hero Showcase: Only actively airing / upcoming items from your own library */}
                      {isHomeOverview &&
                        !activeOnAirHero &&
                        loadingOnAirHero &&
                        Boolean(vault.preferences.tmdbApiKey.trim()) &&
                        watchingItems.length > 0 && <HeroBannerSkeleton />}

                      {isHomeOverview && activeOnAirHero && (() => {
                        const heroItem = activeOnAirHero.item;
                        const heroBackdrop =
                          getTmdbImageUrl(heroItem.backdropPath, 'w780') ||
                          getTmdbImageUrl(heroItem.posterPath, 'w780');
                        const isTvWithEps =
                          heroItem.tmdbType === 'tv' &&
                          hasReleasedEpisodesLeft(heroItem);
                        const nextEp = isTvWithEps
                          ? getNextEpisodeToWatch(heroItem)
                          : null;
                        const heroPct = calculateProgressPercent(heroItem);

                        return (
                          <section className={styles.heroBanner}>
                            <AnimatePresence initial={false} mode="sync">
                              {heroBackdrop && (
                                <motion.img
                                  key={`hero-bg-${heroItem.id}`}
                                  src={heroBackdrop}
                                  alt=""
                                  className={styles.heroImage}
                                  aria-hidden="true"
                                  initial={{ opacity: 0, scale: 1.04 }}
                                  animate={{ opacity: 0.52, scale: 1 }}
                                  exit={{ opacity: 0, scale: 1.01 }}
                                  transition={{
                                    duration: 0.55,
                                    ease: [0.22, 1, 0.36, 1],
                                  }}
                                />
                              )}
                            </AnimatePresence>
                            <div className={styles.heroGradient} />

                            {/* Top bar: Live status pill + prev/next arrows */}
                            <div className={styles.heroTopBar}>
                              <AnimatePresence initial={false} mode="wait">
                                <motion.span
                                  key={`hero-badge-${heroItem.id}`}
                                  className={styles.heroLiveBadge}
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.16, ease: 'easeOut' }}
                                >
                                  <span className={styles.heroLiveDot} />
                                  <span>{activeOnAirHero.badgeLabel}</span>
                                  {activeOnAirHero.airDetail && (
                                    <span className={styles.heroLiveDetail}>
                                      · {activeOnAirHero.airDetail}
                                    </span>
                                  )}
                                </motion.span>
                              </AnimatePresence>

                              {onAirLibraryHero.length > 1 && (
                                <div className={styles.heroNavArrows}>
                                  <button
                                    type="button"
                                    className={styles.heroArrowBtn}
                                    onClick={() => {
                                      setHeroDirection(-1);
                                      setFeaturedIndex(
                                        (featuredIndex - 1 + onAirLibraryHero.length) %
                                          onAirLibraryHero.length
                                      );
                                    }}
                                    aria-label="Anterior destacado"
                                  >
                                    <ChevronLeft size={16} strokeWidth={2.3} />
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.heroArrowBtn}
                                    onClick={() => {
                                      setHeroDirection(1);
                                      setFeaturedIndex(
                                        (featuredIndex + 1) %
                                          onAirLibraryHero.length
                                      );
                                    }}
                                    aria-label="Siguiente destacado"
                                  >
                                    <ChevronRight size={16} strokeWidth={2.3} />
                                  </button>
                                </div>
                              )}
                            </div>

                            <AnimatePresence
                              initial={false}
                              mode="sync"
                              custom={heroDirection}
                            >
                              <motion.div
                                key={`hero-content-${heroItem.id}`}
                                custom={heroDirection}
                                className={styles.heroOverlayContent}
                                variants={{
                                  enter: (dir: number) => ({
                                    opacity: 0,
                                    x: dir * 22,
                                  }),
                                  center: {
                                    opacity: 1,
                                    x: 0,
                                    transition: {
                                      duration: 0.36,
                                      delay: 0.06,
                                      ease: [0.22, 1, 0.36, 1],
                                    },
                                  },
                                  exit: (dir: number) => ({
                                    opacity: 0,
                                    x: dir * -14,
                                    transition: {
                                      duration: 0.16,
                                      ease: [0.4, 0, 1, 1],
                                    },
                                  }),
                                }}
                                initial="enter"
                                animate="center"
                                exit="exit"
                              >
                                <h1 className={styles.heroDisplayTitle}>
                                  {heroItem.title}
                                </h1>

                                <div className={styles.heroMetaRow}>
                                  <span className={styles.heroAppleBadge}>
                                    <Clapperboard size={14} strokeWidth={2.2} />
                                  </span>
                                  <span>
                                    {getCategoryLabel(heroItem.category)}
                                    {heroItem.genres.length > 0
                                      ? ` · ${heroItem.genres
                                          .slice(0, 2)
                                          .join(' · ')}`
                                      : ''}
                                  </span>
                                  <span className={styles.heroTvRating}>
                                    {heroItem.releaseYear}
                                  </span>
                                  {heroItem.tmdbType === 'tv' && (
                                    <span className={styles.heroTvRating}>
                                      {heroPct}% visto
                                    </span>
                                  )}
                                </div>

                                <p className={styles.heroOverview}>
                                  {heroItem.overview}
                                </p>

                                <div className={styles.heroActions}>
                                  {isTvWithEps && nextEp ? (
                                    <>
                                      <button
                                        type="button"
                                        className={styles.resumeWhitePill}
                                        onClick={() => incrementEpisode(heroItem)}
                                      >
                                        <Check size={15} strokeWidth={2.6} />
                                        <span>
                                          Marcar{' '}
                                          {formatEpisodeCode(
                                            nextEp.season,
                                            nextEp.episode
                                          )}{' '}
                                          visto
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        className={styles.heroSecondaryPill}
                                        onClick={() =>
                                          setSelectedItemId(heroItem.id)
                                        }
                                      >
                                        <span>Ver ficha</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className={styles.resumeWhitePill}
                                      onClick={() => setSelectedItemId(heroItem.id)}
                                    >
                                      <span>Ver ficha completa</span>
                                    </button>
                                  )}
                                </div>
                              </motion.div>
                            </AnimatePresence>

                            {onAirLibraryHero.length > 1 && (
                              <div
                                className={styles.heroDots}
                                role="group"
                                aria-label="Tus obras en emisión y próximos estrenos"
                              >
                                {onAirLibraryHero.map((entry, idx) => (
                                  <button
                                    key={entry.item.id}
                                    type="button"
                                    className={`${styles.heroDotBtn} ${
                                      idx ===
                                      featuredIndex % onAirLibraryHero.length
                                        ? styles.heroDotActive
                                        : ''
                                    }`}
                                    onClick={() => {
                                      const currentIdx =
                                        featuredIndex % onAirLibraryHero.length;
                                      setHeroDirection(idx >= currentIdx ? 1 : -1);
                                      setFeaturedIndex(idx);
                                    }}
                                    aria-label={`Destacar ${entry.item.title}`}
                                  >
                                    <span className={styles.heroDotVisual} />
                                  </button>
                                ))}
                              </div>
                            )}
                          </section>
                        );
                      })()}

                      {/* Stacked Continue Watching Progress List */}
                      {isHomeOverview && watchingItems.length > 0 && (
                        <section className={styles.shelfSection}>
                          <div className={styles.shelfHeader}>
                            <h2 className={styles.shelfTitle}>
                              <span>Continue Watching</span>
                              <span className={styles.shelfCountPill}>
                                {watchingItems.length}
                              </span>
                              <ChevronRight
                                size={18}
                                strokeWidth={2.3}
                                className={styles.chevron}
                              />
                            </h2>
                          </div>

                          <div className={styles.continueRow}>
                            {watchingItems.map((item, idx) => {
                              const backdrop =
                                getTmdbImageUrl(item.backdropPath, 'w500') ||
                                getTmdbImageUrl(item.posterPath, 'w500');
                              const preset = ((idx + 1) % 4) + 1;
                              const isTv = item.tmdbType === 'tv';
                              const summary = isTv
                                ? getSeriesProgressSummary(item)
                                : null;
                              const nextCode = summary
                                ? formatEpisodeCode(
                                    summary.nextSeason,
                                    summary.nextEpisode
                                  )
                                : null;
                              const showSeasonLabels =
                                summary !== null && summary.seasons.length <= 8;

                              return (
                                <article
                                  key={item.id}
                                  className={styles.continueCard}
                                >
                                  <button
                                    type="button"
                                    className={styles.continueCardMain}
                                    onClick={() => setSelectedItemId(item.id)}
                                  >
                                    <div
                                      className={`${styles.continueThumb} ${
                                        styles[`continuePreset${preset}`]
                                      }`}
                                    >
                                      {backdrop ? (
                                        <img
                                          src={backdrop}
                                          alt=""
                                          className={styles.continueImg}
                                          loading="lazy"
                                          decoding="async"
                                        />
                                      ) : (
                                        <span
                                          className={styles.continueThumbFallback}
                                          aria-hidden="true"
                                        >
                                          <Film size={18} strokeWidth={2} />
                                        </span>
                                      )}
                                    </div>

                                    <div className={styles.continueBody}>
                                      <div className={styles.continueHeaderRow}>
                                        <span className={styles.continueTitle}>
                                          {item.title}
                                        </span>
                                        {summary && nextCode ? (
                                          <span className={styles.continueNextPill}>
                                            <Play
                                              size={10}
                                              strokeWidth={2.5}
                                              fill="currentColor"
                                            />
                                            <span>Siguiente {nextCode}</span>
                                          </span>
                                        ) : (
                                          <span className={styles.continueNextPill}>
                                            <span>
                                              {getCategoryLabel(item.category)} ·{' '}
                                              {item.runtimeMinutes} min
                                            </span>
                                          </span>
                                        )}
                                      </div>

                                      {summary ? (
                                        <>
                                          <div className={styles.continueMetaRow}>
                                            <span className={styles.continueSeasonMeta}>
                                              Temp {summary.nextSeason} de{' '}
                                              {summary.seasons.length} ·{' '}
                                              <strong>
                                                {summary.currentSeasonWatched}/
                                                {summary.currentSeasonTotal}
                                              </strong>{' '}
                                              en T{summary.nextSeason}
                                              {summary.remainingInSeason === 1
                                                ? ' · Último de temp'
                                                : ` · Faltan ${summary.remainingInSeason}`}
                                            </span>
                                            <span className={styles.continueTotalMeta}>
                                              {summary.totalWatched}/
                                              {summary.totalEpisodes} eps ·{' '}
                                              <strong>{summary.totalPercent}%</strong>
                                            </span>
                                          </div>

                                          <div
                                            className={styles.continueSeasonProgress}
                                            aria-label={`Progreso por temporada de ${item.title}: ${summary.totalPercent}%`}
                                          >
                                            <div
                                              className={
                                                styles.continueSeasonTrack
                                              }
                                            >
                                              {summary.seasons.map((s) => (
                                                <div
                                                  key={s.seasonNumber}
                                                  className={`${
                                                    styles.continueSeasonSeg
                                                  } ${
                                                    s.isCurrent
                                                      ? styles.continueSeasonSegCurrent
                                                      : ''
                                                  } ${
                                                    s.completed
                                                      ? styles.continueSeasonSegDone
                                                      : ''
                                                  }`}
                                                  style={{
                                                    flexGrow: s.total,
                                                  }}
                                                  title={`Temporada ${s.seasonNumber}: ${s.watched}/${s.total} eps (${s.percent}%)`}
                                                >
                                                  <div
                                                    className={`${
                                                      styles.continueSeasonFill
                                                    } ${
                                                      s.completed
                                                        ? styles.continueSeasonFillDone
                                                        : s.isCurrent
                                                        ? styles.continueSeasonFillCurrent
                                                        : ''
                                                    }`}
                                                    style={{
                                                      width: `${s.percent}%`,
                                                    }}
                                                  />
                                                </div>
                                              ))}
                                            </div>

                                            {showSeasonLabels && (
                                              <div
                                                className={
                                                  styles.continueSeasonLabels
                                                }
                                              >
                                                {summary.seasons.map((s) => (
                                                  <span
                                                    key={s.seasonNumber}
                                                    className={`${
                                                      styles.continueSeasonLabel
                                                    } ${
                                                      s.isCurrent
                                                        ? styles.continueSeasonLabelCurrent
                                                        : s.completed
                                                        ? styles.continueSeasonLabelDone
                                                        : ''
                                                    }`}
                                                    style={{
                                                      flexGrow: s.total,
                                                    }}
                                                  >
                                                    T{s.seasonNumber}
                                                    {s.completed ? ' ✓' : ''}
                                                  </span>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        </>
                                      ) : (
                                        <div className={styles.continueMetaRow}>
                                          <span className={styles.continueSeasonMeta}>
                                            En curso · {item.releaseYear}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </button>

                                  {isTv && (
                                    <div className={styles.continueActionCol}>
                                      <PillButton
                                        variant="cta"
                                        size="sm"
                                        className={styles.continueStepBtn}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          incrementEpisode(item);
                                        }}
                                        aria-label={`Marcar ${nextCode || 'siguiente episodio'} de ${item.title} como visto`}
                                        title={
                                          nextCode
                                            ? `Marcar ${nextCode} como visto`
                                            : `Sumar episodio a ${item.title}`
                                        }
                                      >
                                        <Plus size={13} strokeWidth={2.7} />
                                        <span>1 EP</span>
                                      </PillButton>
                                    </div>
                                  )}
                                </article>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* Library Grid Section (Non-episodic queue on Home: movies, documentaries, etc.) */}
                      <section className={styles.shelfSection}>
                        {isHomeOverview && filteredLibrary.length > 0 && (
                          <div className={styles.shelfHeader}>
                            <h2 className={styles.shelfTitle}>
                              <Bookmark size={17} strokeWidth={2.3} />
                              <span>
                                {effectiveStatusFilter === 'unwatched'
                                  ? 'Tu cola pendiente por ver'
                                  : effectiveStatusFilter === 'watching'
                                  ? 'Viendo ahora'
                                  : effectiveStatusFilter === 'planned'
                                  ? 'Por ver'
                                  : 'En tu biblioteca'}
                              </span>
                              <span className={styles.shelfCountPill}>
                                {filteredLibrary.length}
                              </span>
                            </h2>
                          </div>
                        )}

                        {filteredLibrary.length === 0 ? (
                          isHomeOverview && watchingItems.length > 0 ? null : (
                          <EmptyState
                            icon={<Film size={20} strokeWidth={2} />}
                            title={
                              searchQuery.trim()
                                ? `No tienes “${searchQuery}” en tu biblioteca local`
                                : tagFilter !== 'all' &&
                                  effectiveStatusFilter === 'all'
                                ? `No hay obras en “${tagFilter}”`
                                : effectiveStatusFilter === 'all'
                                ? 'Tu biblioteca está vacía'
                                : 'Sin obras en esta sección'
                            }
                            description={
                              searchQuery.trim()
                                ? vault.preferences.tmdbApiKey.trim()
                                  ? 'Abajo tienes los resultados de TheMovieDB en vivo listos para marcar como vistos o calificar.'
                                  : 'Configura tu API Key de TMDB en Configuración para buscar obras en vivo.'
                                : 'Explora la sección Descubrir en el menú lateral o usa Search (⌘K) para sumar títulos.'
                            }
                            actions={
                              <>
                                {(effectiveStatusFilter !== 'unwatched' ||
                                  categoryFilter !== 'all' ||
                                  tagFilter !== 'all' ||
                                  searchQuery.trim()) && (
                                  <PillButton
                                    variant="glass"
                                    size="md"
                                    onClick={resetFilters}
                                  >
                                    {effectiveStatusFilter === 'all' ||
                                    tagFilter !== 'all'
                                      ? 'Ver toda la biblioteca'
                                      : 'Volver a pendientes'}
                                  </PillButton>
                                )}
                                {!vault.preferences.tmdbApiKey.trim() ? (
                                  <PillButton
                                    variant="accent"
                                    size="md"
                                    onClick={() => setActiveTab('settings')}
                                  >
                                    Configurar API Key TMDB
                                  </PillButton>
                                ) : (
                                  !searchQuery.trim() && (
                                    <PillButton
                                      variant="accent"
                                      size="md"
                                      onClick={focusGlobalSearch}
                                    >
                                      Buscar en TMDB (⌘K)
                                    </PillButton>
                                  )
                                )}
                              </>
                            }
                          />
                          )
                        ) : (
                          <>
                            <motion.div
                              key={`grid-${effectiveStatusFilter}-${sortOrder}`}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              transition={{ duration: 0.14 }}
                              className={`${styles.posterGrid} ${
                                vault.preferences.gridDensity === 'compact'
                                  ? styles.gridCompact
                                  : styles.gridStandard
                              }`}
                            >
                              {paginatedLibrary.map((item) => (
                                <MediaCard
                                  key={item.id}
                                  item={item}
                                  onSelect={(it) => setSelectedItemId(it.id)}
                                  onIncrementEpisode={(it, e) => {
                                    e.stopPropagation();
                                    incrementEpisode(it);
                                  }}
                                  onToggleFavorite={(it, e) => {
                                    e.stopPropagation();
                                    toggleFavorite(it);
                                  }}
                                  onToggleCompleted={(it, e) => {
                                    e.stopPropagation();
                                    toggleCompleted(it);
                                  }}
                                  onQuickSetStatus={(it, nextStatus, e) => {
                                    e.stopPropagation();
                                    updateItem(
                                      { ...it, status: nextStatus },
                                      nextStatus === 'planned'
                                        ? 'Movida a Por ver'
                                        : 'Movida a Viendo'
                                    );
                                  }}
                                  onQuickRate={(it, score) =>
                                    quickRateItem(it, score)
                                  }
                                  hideStatusBadge={
                                    effectiveStatusFilter === 'watching' ||
                                    effectiveStatusFilter === 'planned' ||
                                    effectiveStatusFilter === 'completed'
                                  }
                                />
                              ))}
                            </motion.div>

                            {filteredLibrary.length > libraryVisibleCount && (
                              <div className={styles.paginationBar}>
                                <span className={styles.paginationInfo}>
                                  Mostrando {paginatedLibrary.length} de{' '}
                                  {filteredLibrary.length} · Desliza para cargar más
                                </span>
                              </div>
                            )}
                          </>
                        )}

                        {/* Unified Global Search TMDB Discovery Shelf */}
                        {searchQuery.trim().length >= 2 && (
                          <div className={styles.liveTmdbSection}>
                            <div className={styles.liveTmdbHeader}>
                              <h3 className={styles.shelfTitle}>
                                <span>
                                  Resultados en TheMovieDB para “
                                  {debouncedQuery || searchQuery.trim()}”
                                </span>
                              </h3>
                              {(isDebouncing || liveTmdbLoading) && (
                                <span className={styles.liveStatusText}>
                                  {isDebouncing
                                    ? 'Esperando escritura…'
                                    : 'Consultando TMDB…'}
                                </span>
                              )}
                            </div>

                            {!vault.preferences.tmdbApiKey.trim() ? (
                              <EmptyState
                                icon={<KeyRound size={20} strokeWidth={2} />}
                                title="Conecta tu API Key de TheMovieDB"
                                description="Para buscar en el catálogo global de TheMovieDB, agrega tu API Key en Configuración."
                                actions={
                                  <PillButton
                                    variant="accent"
                                    size="md"
                                    onClick={() => setActiveTab('settings')}
                                  >
                                    <Settings size={14} strokeWidth={2.2} />
                                    <span>Ir a Configuración</span>
                                  </PillButton>
                                }
                              />
                            ) : liveTmdbError ? (
                              <p className={styles.liveStatusText}>
                                {liveTmdbError instanceof Error
                                  ? liveTmdbError.message
                                  : 'Error al consultar TMDB.'}
                              </p>
                            ) : (isDebouncing || liveTmdbLoading) &&
                              liveTmdbResults.length === 0 ? (
                              <div
                                className={`${styles.posterGrid} ${
                                  vault.preferences.gridDensity === 'compact'
                                    ? styles.gridCompact
                                    : styles.gridStandard
                                }`}
                                aria-busy="true"
                                aria-label="Buscando en TheMovieDB"
                              >
                                {Array.from({ length: 6 }, (_, i) => (
                                  <PosterCardSkeleton key={i} />
                                ))}
                              </div>
                            ) : !liveTmdbLoading &&
                              liveTmdbResults.length === 0 ? (
                              <p className={styles.liveStatusText}>
                                Sin coincidencias en TheMovieDB.
                              </p>
                            ) : (
                              <div
                                className={`${styles.posterGrid} ${
                                  vault.preferences.gridDensity === 'compact'
                                    ? styles.gridCompact
                                    : styles.gridStandard
                                }`}
                              >
                                {liveTmdbResults.map((r) =>
                                  renderTmdbDiscoveryCard(r)
                                )}
                              </div>
                            )}
                          </div>
                        )}

                      </section>
                    </div>
                  )}

                  {activeTab === 'discover' && (
                    <div className={styles.appleTvHome}>
                      {!vault.preferences.tmdbApiKey.trim() ? (
                        <EmptyState
                          icon={<KeyRound size={20} strokeWidth={2} />}
                          title="Configura tu API Key de TheMovieDB"
                          description="Para explorar tendencias semanales y recomendaciones aclamadas fuera de tu historial, agrega tu API Key en Configuración."
                          actions={
                            <PillButton
                              variant="accent"
                              size="md"
                              onClick={() => setActiveTab('settings')}
                            >
                              <Settings size={14} strokeWidth={2.2} />
                              <span>Ir a Configuración</span>
                            </PillButton>
                          }
                        />
                      ) : (
                        <section className={styles.shelfSection}>
                          {/* Compact Visual Filter Bar: Format + Context/Rotation + Single-Row Genres */}
                          <div className={styles.discoverFilterBar}>
                            <div className={styles.discoverFilterTop}>
                              <div className={styles.discoverFilterLeft}>
                                <div
                                  className={styles.discoverTypeTrack}
                                  role="group"
                                  aria-label="Filtrar por formato"
                                >
                                  {(
                                    [
                                      { id: 'all', label: 'Todo' },
                                      { id: 'movie', label: 'Películas' },
                                      { id: 'tv', label: 'Series' },
                                      { id: 'anime', label: 'Anime' },
                                    ] as const
                                  ).map((mt) => (
                                    <button
                                      key={mt.id}
                                      type="button"
                                      className={`${styles.discoverTypeBtn} ${
                                        discoverMediaType === mt.id
                                          ? styles.discoverTypeActive
                                          : ''
                                      }`}
                                      onClick={() => {
                                        setDiscoverMediaType(mt.id);
                                      }}
                                    >
                                      {mt.label}
                                    </button>
                                  ))}
                                </div>

                                {hasActiveDiscoverFilters && (
                                  <button
                                    type="button"
                                    className={styles.discoverResetBtn}
                                    onClick={() => {
                                      setDiscoverMediaType('all');
                                      setDiscoverGenreId(null);
                                    }}
                                    title="Restablecer filtros de formato y género"
                                  >
                                    <X size={12} strokeWidth={2.4} />
                                    <span>Limpiar</span>
                                  </button>
                                )}
                              </div>

                              {discoverMode === 'foryou' &&
                                personalSeeds.length > 0 && (
                                  <div className={styles.discoverActionGroup}>
                                    <div
                                      className={styles.discoverSeedContext}
                                      title={`Recomendaciones basadas en: ${personalSeeds
                                        .map((s) => s.title)
                                        .join(', ')}`}
                                    >
                                      <Sparkles
                                        size={12}
                                        strokeWidth={2.2}
                                        className={styles.discoverSeedIcon}
                                      />
                                      <span className={styles.discoverSeedLabel}>
                                        Basado en
                                      </span>
                                      <div className={styles.discoverSeedList}>
                                        {personalSeeds
                                          .slice(0, 2)
                                          .map((seed) => (
                                            <span
                                              key={`${seed.tmdbType}-${seed.tmdbId}`}
                                              className={styles.discoverSeedPill}
                                            >
                                              {seed.title}
                                            </span>
                                          ))}
                                        {personalSeeds.length > 2 && (
                                          <span
                                            className={styles.discoverSeedMore}
                                          >
                                            +{personalSeeds.length - 2}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <PillButton
                                      variant="glass"
                                      size="xs"
                                      onClick={() =>
                                        setSeedRotation((r) => r + 1)
                                      }
                                      title="Cambiar títulos de inspiración"
                                    >
                                      <RefreshCw size={12} strokeWidth={2.3} />
                                      <span>Rotar gustos</span>
                                    </PillButton>
                                  </div>
                                )}
                            </div>

                            {discoverMediaType !== 'anime' && (
                              <div
                                className={styles.discoverGenreRow}
                                role="group"
                                aria-label="Filtrar por género"
                              >
                                <button
                                  type="button"
                                  aria-label="Todos los géneros"
                                  className={`${styles.discoverGenreChip} ${
                                    discoverGenreId === null
                                      ? styles.discoverGenreDefaultActive
                                      : ''
                                  }`}
                                  onClick={() => {
                                    setDiscoverGenreId(null);
                                  }}
                                >
                                  Todos
                                </button>
                                {DISCOVER_GENRES.map((genre) => {
                                  const active = discoverGenreId === genre.id;

                                  return (
                                    <button
                                      key={genre.id}
                                      type="button"
                                      className={`${styles.discoverGenreChip} ${
                                        active ? styles.discoverGenreActive : ''
                                      }`}
                                      onClick={() => {
                                        setDiscoverGenreId(
                                          active ? null : genre.id
                                        );
                                      }}
                                      title={`Explorar ${genre.label} en TMDB`}
                                    >
                                      {genre.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <motion.div
                            key={`discover-${discoverMode}-${discoverMediaType}-${discoverGenreId}-${seedRotation}`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.16 }}
                          >
                            {discoverLoading ? (
                              <div
                                className={`${styles.posterGrid} ${
                                  vault.preferences.gridDensity === 'compact'
                                    ? styles.gridCompact
                                    : styles.gridStandard
                                }`}
                                aria-busy="true"
                                aria-label="Cargando recomendaciones de TMDB"
                              >
                                {Array.from({ length: 12 }, (_, i) => (
                                  <PosterCardSkeleton key={i} />
                                ))}
                              </div>
                            ) : discoverItems.length === 0 ? (
                              <EmptyState
                                icon={<Compass size={20} strokeWidth={2} />}
                                title="Sin resultados nuevos con estos filtros"
                                description={
                                  discoverMode === 'foryou'
                                    ? 'Prueba limpiar los filtros o rotar tus gustos para explorar otras recomendaciones.'
                                    : 'Prueba cambiar el género, el formato o pasar a la siguiente página.'
                                }
                                actions={
                                  <>
                                    {hasActiveDiscoverFilters && (
                                      <PillButton
                                        variant="glass"
                                        size="md"
                                        onClick={() => {
                                          setDiscoverMediaType('all');
                                          setDiscoverGenreId(null);
                                        }}
                                      >
                                        <X size={14} strokeWidth={2.3} />
                                        <span>Limpiar filtros</span>
                                      </PillButton>
                                    )}
                                    {discoverMode === 'foryou' &&
                                      personalSeeds.length > 0 && (
                                        <PillButton
                                          variant="accent"
                                          size="md"
                                          onClick={() =>
                                            setSeedRotation((r) => r + 1)
                                          }
                                        >
                                          <RefreshCw size={14} strokeWidth={2.2} />
                                          <span>Rotar gustos</span>
                                        </PillButton>
                                      )}
                                  </>
                                }
                              />
                            ) : (
                              <div
                                className={`${styles.posterGrid} ${
                                  vault.preferences.gridDensity === 'compact'
                                    ? styles.gridCompact
                                    : styles.gridStandard
                                }`}
                              >
                                {discoverItems.map((r) =>
                                  renderTmdbDiscoveryCard(r)
                                )}
                              </div>
                            )}
                          </motion.div>

                          {discoverMode !== 'foryou' && (
                            <>
                              {discoverCatalogQuery.isFetchingNextPage && (
                                <div
                                  className={`${styles.posterGrid} ${
                                    vault.preferences.gridDensity === 'compact'
                                      ? styles.gridCompact
                                      : styles.gridStandard
                                  }`}
                                  aria-busy="true"
                                  aria-label="Cargando más títulos"
                                >
                                  {Array.from({ length: 6 }, (_, i) => (
                                    <PosterCardSkeleton key={i} />
                                  ))}
                                </div>
                              )}
                              <div
                                ref={discoverSentinelRef}
                                className={styles.paginationBar}
                                aria-live="polite"
                              >
                                {discoverCatalogQuery.isFetchingNextPage ? (
                                  <span className={styles.paginationInfo}>
                                    Cargando más títulos de TMDB…
                                  </span>
                                ) : discoverCatalogQuery.hasNextPage ? (
                                  <span className={styles.paginationInfo}>
                                    Desliza para cargar más
                                  </span>
                                ) : rawCatalog.length > 0 ? (
                                  <span className={styles.paginationInfo}>
                                    Fin del catálogo cargado
                                  </span>
                                ) : null}
                              </div>
                            </>
                          )}
                        </section>
                      )}
                    </div>
                  )}

                  {activeTab === 'ai' && (
                    <AiRecommender
                      vault={vault}
                      onOpenSettings={() => setActiveTab('settings')}
                      onPreviewTmdb={(res) => {
                        setSelectedItemId(null);
                        setPreviewTmdbResult(res);
                      }}
                      onOpenLibraryItem={(id) => {
                        setPreviewTmdbResult(null);
                        setSelectedItemId(id);
                      }}
                      onQuickAddTmdb={(res, initialStatus) =>
                        addFromTmdbMutation.mutate({
                          result: res,
                          initialStatus,
                        })
                      }
                    />
                  )}

                  {activeTab === 'stats' && (
                    <StatsPanel
                      library={vault.library}
                      history={vault.history}
                      preferences={vault.preferences}
                      onSelectMediaId={(mediaId) => {
                        const exists = vault.library.some(
                          (i) => i.id === mediaId
                        );
                        if (exists) setSelectedItemId(mediaId);
                      }}
                      onDeleteLogEntry={deleteLogEntry}
                    />
                  )}

                  {activeTab === 'settings' && (
                    <SettingsPanel
                      preferences={vault.preferences}
                      vault={vault}
                      storagePath={storagePath}
                      onUpdatePreferences={updatePreferences}
                      onImportVault={importVault}
                      onOpenOnboarding={() => setOnboardingOpen(true)}
                    />
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>

      <OnboardingModal
        open={onboardingOpen}
        preferences={vault.preferences}
        onUpdatePreferences={updatePreferences}
        onFinish={() => setOnboardingOpen(false)}
      />
    </div>
  );
};
