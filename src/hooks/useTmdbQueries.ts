import { useEffect, useState } from 'react';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  DiscoverMediaFilter,
  fetchLibraryOnAirHeroItems,
  fetchTmdbAcclaimedGems,
  fetchTmdbDiscoverCatalog,
  fetchTmdbFullDetails,
  fetchTmdbRegionProviders,
  fetchTmdbRelatedMedia,
  fetchTmdbSeasonEpisodes,
  fetchTmdbTrendingQuality,
  fetchTmdbUpcomingAndOnAir,
  fetchTmdbWatchProviders,
  searchTmdbMulti,
} from '../services/tmdb';
import { runTasteEngineRecommendations } from '../services/tasteEngine';
import {
  LibraryItem,
  TmdbSearchResult,
  WatchStatus,
} from '../types/media';
import { useVaultStore } from '../store/useVaultStore';
import { todayIsoDate } from '../utils/format';

/**
 * Smart Debounce Hook:
 * - Instant reset when cleared (`""`)
 * - Normalizes whitespace so trailing spaces don't trigger redundant API calls
 * - Returns `isPendingDebounce` so the UI knows the user is still typing
 */
export function useDebouncedSearch(rawValue: string, delayMs: number = 480) {
  const normalizedInput = rawValue.trim().replace(/\s+/g, ' ');
  const [debouncedValue, setDebouncedValue] = useState<string>(normalizedInput);

  useEffect(() => {
    if (!normalizedInput) {
      setDebouncedValue('');
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedValue(normalizedInput);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [normalizedInput, delayMs]);

  return {
    debouncedQuery: debouncedValue,
    isDebouncing:
      normalizedInput.length >= 2 && normalizedInput !== debouncedValue,
  };
}

export function useTmdbMultiSearchQuery(rawQuery: string) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const { debouncedQuery, isDebouncing } = useDebouncedSearch(rawQuery, 480);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());
  const normalizedKeyQuery = debouncedQuery.toLowerCase();

  const query = useQuery({
    queryKey: [
      'tmdb',
      'search-multi',
      normalizedKeyQuery,
      preferences.tmdbLanguage,
      preferences.tmdbRegion,
    ],
    queryFn: ({ signal }) =>
      searchTmdbMulti(debouncedQuery, preferences, signal),
    enabled: hasApiKey && normalizedKeyQuery.length >= 2,
    staleTime: 1000 * 60 * 15, // 15 min fresh cache
    gcTime: 1000 * 60 * 30, // 30 min garbage collection
    placeholderData: keepPreviousData, // Prevents grid flicker while typing next character
  });

  return {
    ...query,
    debouncedQuery,
    isDebouncing,
  };
}

export function useTmdbTrendingDiscoveryQuery() {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  const trendingQuery = useQuery({
    queryKey: ['tmdb', 'trending-week', preferences.tmdbLanguage],
    queryFn: ({ signal }) => fetchTmdbTrendingQuality(preferences, signal),
    enabled: hasApiKey,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });

  const acclaimedQuery = useQuery({
    queryKey: ['tmdb', 'acclaimed-gems', preferences.tmdbLanguage],
    queryFn: ({ signal }) => fetchTmdbAcclaimedGems(preferences, signal),
    enabled: hasApiKey,
    staleTime: 1000 * 60 * 60,
    gcTime: 1000 * 60 * 120,
  });

  return {
    trending: trendingQuery.data || [],
    acclaimed: acclaimedQuery.data || [],
    isLoading: trendingQuery.isLoading || acclaimedQuery.isLoading,
  };
}

export function useLibraryOnAirHeroQuery(enabled: boolean = true) {
  const vault = useVaultStore((s) => s.vault);
  const preferences = vault.preferences;
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());
  const activeSignature = vault.library
    .filter((i) => i.status === 'watching' || i.status === 'planned')
    .map((i) => `${i.id}:${i.status}`)
    .slice(0, 24)
    .join(',');

  return useQuery({
    queryKey: [
      'tmdb',
      'library-on-air-hero',
      activeSignature,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) =>
      fetchLibraryOnAirHeroItems(vault.library, preferences, signal),
    enabled: hasApiKey && enabled && activeSignature.length > 0,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbUpcomingHeroQuery(enabled: boolean = true) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'upcoming-on-air-hero',
      preferences.tmdbLanguage,
      preferences.tmdbRegion,
    ],
    queryFn: ({ signal }) => fetchTmdbUpcomingAndOnAir(preferences, signal),
    enabled: hasApiKey && enabled,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbDiscoverCatalogQuery(params: {
  mode: 'trending' | 'recent' | 'acclaimed';
  mediaType: DiscoverMediaFilter;
  genreId: number | null;
  enabled: boolean;
}) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useInfiniteQuery({
    queryKey: [
      'tmdb',
      'discover-catalog',
      params.mode,
      params.mediaType,
      params.genreId,
      preferences.tmdbLanguage,
    ],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      fetchTmdbDiscoverCatalog(
        preferences,
        {
          mode: params.mode,
          mediaType: params.mediaType,
          genreId: params.genreId,
          page: pageParam,
        },
        signal
      ),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length > 0 && allPages.length < 15
        ? allPages.length + 1
        : undefined,
    enabled: hasApiKey && params.enabled,
    staleTime: 1000 * 60 * 15,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbPersonalizedPicksQuery(
  seeds: { tmdbId: number; tmdbType: 'movie' | 'tv'; title: string }[],
  seedRotation: number,
  enabled: boolean,
  mediaType: DiscoverMediaFilter = 'all',
  genreId: number | null = null
) {
  const vault = useVaultStore((s) => s.vault);
  const preferences = vault.preferences;
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'personalized-picks',
      seedRotation,
      seeds.map((s) => `${s.tmdbType}-${s.tmdbId}`).join(','),
      mediaType,
      genreId,
      preferences.tmdbLanguage,
      (vault.aiFeedback || []).length,
    ],
    queryFn: async ({ signal }) => {
      const { items } = await runTasteEngineRecommendations(
        vault,
        {
          seeds,
          mediaType,
          genreId,
          page: (seedRotation % 3) + 1,
          limit: 24,
        },
        signal
      );
      return items;
    },
    enabled:
      hasApiKey &&
      enabled &&
      (seeds.length > 0 || genreId !== null || mediaType !== 'all'),
    staleTime: 1000 * 60 * 20,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbFullDetailsQuery(
  tmdbId: number | null,
  tmdbType: 'movie' | 'tv' | null
) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'full-details',
      tmdbType,
      tmdbId,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) =>
      fetchTmdbFullDetails(tmdbId!, tmdbType!, preferences, signal),
    enabled: hasApiKey && tmdbId !== null && tmdbType !== null,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbSeasonEpisodesQuery(
  tmdbId: number,
  tmdbType: 'movie' | 'tv',
  seasonNumber: number
) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'season-episodes',
      tmdbId,
      seasonNumber,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) =>
      fetchTmdbSeasonEpisodes(tmdbId, seasonNumber, preferences, signal),
    enabled: hasApiKey && tmdbType === 'tv' && seasonNumber > 0,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbRelatedMediaQuery(
  tmdbId: number,
  tmdbType: 'movie' | 'tv'
) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'related',
      tmdbType,
      tmdbId,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) =>
      fetchTmdbRelatedMedia(tmdbId, tmdbType, preferences, signal),
    enabled: hasApiKey && tmdbId > 0,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });
}

export function useTmdbWatchProvidersQuery(
  tmdbId: number,
  tmdbType: 'movie' | 'tv'
) {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'watch-providers',
      tmdbType,
      tmdbId,
      preferences.tmdbRegion,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) =>
      fetchTmdbWatchProviders(tmdbId, tmdbType, preferences, signal),
    enabled: hasApiKey && tmdbId > 0,
    staleTime: 1000 * 60 * 60,
    gcTime: 1000 * 60 * 120,
  });
}

export function useTmdbRegionProvidersQuery() {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const hasApiKey = Boolean(preferences.tmdbApiKey.trim());

  return useQuery({
    queryKey: [
      'tmdb',
      'region-providers',
      preferences.tmdbRegion,
      preferences.tmdbLanguage,
    ],
    queryFn: ({ signal }) => fetchTmdbRegionProviders(preferences, signal),
    enabled: hasApiKey,
    staleTime: 1000 * 60 * 60 * 24,
    gcTime: 1000 * 60 * 60 * 24,
  });
}

export function useAddFromTmdbMutation() {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const addItem = useVaultStore((s) => s.addItem);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      result,
      initialStatus,
      initialRating = null,
    }: {
      result: TmdbSearchResult;
      initialStatus: WatchStatus;
      initialRating?: number | null;
    }) => {
      const key = `${result.tmdbType}-${result.tmdbId}`;
      let extra: Partial<LibraryItem> = {};
      try {
        extra = await queryClient.fetchQuery({
          queryKey: [
            'tmdb',
            'full-details',
            result.tmdbType,
            result.tmdbId,
            preferences.tmdbLanguage,
          ],
          queryFn: ({ signal }) =>
            fetchTmdbFullDetails(
              result.tmdbId,
              result.tmdbType,
              preferences,
              signal
            ),
          staleTime: 1000 * 60 * 30,
        });
      } catch {
        // fallback to search metadata
      }

      const today = todayIsoDate();
      const totalEpisodes =
        extra.totalEpisodes || (result.tmdbType === 'movie' ? 1 : 12);

      const newItem: LibraryItem = {
        id: key,
        tmdbId: result.tmdbId,
        tmdbType: result.tmdbType,
        category: extra.category || result.category,
        title: extra.title || result.title,
        originalTitle: extra.originalTitle || result.originalTitle,
        releaseYear: extra.releaseYear || result.releaseYear,
        overview: extra.overview || result.overview,
        posterPath: extra.posterPath ?? result.posterPath,
        backdropPath: extra.backdropPath ?? result.backdropPath,
        genres: extra.genres || [],
        runtimeMinutes:
          extra.runtimeMinutes ||
          (result.category === 'anime'
            ? 24
            : result.tmdbType === 'tv'
            ? 45
            : 120),
        status: initialStatus,
        personalRating: initialRating,
        favorite: false,
        tags: [],
        notes: '',
        currentSeason: 1,
        currentEpisode: initialStatus === 'completed' ? totalEpisodes : 0,
        totalSeasons: extra.totalSeasons || 1,
        totalEpisodes,
        seasons:
          extra.seasons && extra.seasons.length > 0
            ? extra.seasons
            : result.tmdbType === 'tv'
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
        startedAt: initialStatus === 'watching' ? today : null,
        completedAt: initialStatus === 'completed' ? today : null,
        lastUpdatedAt: today,
      };

      addItem(newItem, false);
      return newItem;
    },
  });
}

export function useRefreshTmdbMetadataMutation() {
  const preferences = useVaultStore((s) => s.vault.preferences);
  const updateItem = useVaultStore((s) => s.updateItem);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (item: LibraryItem) => {
      const fresh = await queryClient.fetchQuery({
        queryKey: [
          'tmdb',
          'full-details',
          item.tmdbType,
          item.tmdbId,
          preferences.tmdbLanguage,
        ],
        queryFn: ({ signal }) =>
          fetchTmdbFullDetails(item.tmdbId, item.tmdbType, preferences, signal),
        staleTime: 0,
      });
      const merged: LibraryItem = {
        ...item,
        ...fresh,
      };
      const watchedMapCount = Object.values(
        merged.watchedEpisodesMap || {}
      ).filter(Boolean).length;
      if (
        merged.tmdbType === 'tv' &&
        merged.status === 'completed' &&
        watchedMapCount > 0 &&
        merged.totalEpisodes > 0 &&
        watchedMapCount < merged.totalEpisodes
      ) {
        merged.status = 'watching';
        merged.completedAt = null;
      }
      updateItem(merged);
      return merged;
    },
  });
}
