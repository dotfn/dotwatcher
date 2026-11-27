import {
  LibraryItem,
  MediaCategory,
  SeasonMetadata,
  TmdbSearchResult,
  UserPreferences,
} from '../types/media';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

export function getTmdbImageUrl(
  path: string | null | undefined,
  size: 'w92' | 'w154' | 'w342' | 'w500' | 'w780' | 'original' = 'w500'
): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
}

function buildAuthFetchOptions(apiKey: string): {
  headers: Record<string, string>;
  queryParam: string;
} {
  const cleanKey = apiKey.trim();
  // TMDB v4 Read Access Token is a long JWT (> 60 chars)
  if (cleanKey.length > 60 || cleanKey.startsWith('eyJ')) {
    return {
      headers: {
        Authorization: `Bearer ${cleanKey}`,
        Accept: 'application/json',
      },
      queryParam: '',
    };
  }
  return {
    headers: {
      Accept: 'application/json',
    },
    queryParam: `&api_key=${encodeURIComponent(cleanKey)}`,
  };
}

export function inferCategory(
  tmdbType: 'movie' | 'tv',
  genreIdsOrNames: (number | string)[],
  originCountry: string[] = [],
  originalLanguage?: string
): MediaCategory {
  const isAnimation = genreIdsOrNames.some(
    (g) =>
      g === 16 ||
      (typeof g === 'string' &&
        (g.toLowerCase().includes('animación') ||
          g.toLowerCase().includes('animation') ||
          g.toLowerCase().includes('anime')))
  );
  const isAsianAnimeOrigin =
    originCountry.includes('JP') || originalLanguage === 'ja';

  if (isAnimation && isAsianAnimeOrigin) {
    return 'anime';
  }
  return tmdbType;
}

export async function verifyTmdbApiKey(
  apiKey: string,
  language: string = 'es-MX'
): Promise<{ ok: boolean; message: string }> {
  if (!apiKey.trim()) {
    return { ok: false, message: 'Ingresa una API Key o Read Access Token.' };
  }
  try {
    const { headers, queryParam } = buildAuthFetchOptions(apiKey);
    const url = `${TMDB_BASE_URL}/configuration?language=${encodeURIComponent(language)}${queryParam}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      if (res.status === 401) {
        return {
          ok: false,
          message: 'Credencial inválida (401). Verifica tu API Key de TMDB.',
        };
      }
      return {
        ok: false,
        message: `Error de servidor TMDB (${res.status}).`,
      };
    }
    return {
      ok: true,
      message: 'Conexión verificada correctamente con TheMovieDB.',
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Error de red: ${err.message}`
          : 'No se pudo conectar con TMDB.',
    };
  }
}

export async function searchTmdbMulti(
  query: string,
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage' | 'tmdbRegion'>,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  if (!prefs.tmdbApiKey.trim()) {
    throw new Error(
      'Falta configurar tu API Key de TMDB en la pestaña Configuración.'
    );
  }

  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const fetchEndpoint = async (
    endpoint: 'multi' | 'movie' | 'tv',
    lang: string,
    page: number
  ) => {
    const url = `${TMDB_BASE_URL}/search/${endpoint}?query=${encodeURIComponent(
      cleanQuery
    )}&include_adult=false&language=${encodeURIComponent(
      lang
    )}&region=${encodeURIComponent(prefs.tmdbRegion)}&page=${page}${queryParam}`;
    const res = await fetch(url, { headers, signal });
    if (!res.ok) {
      if (res.status === 401) {
        throw new Error('Tu API Key de TMDB no es válida o expiró (Error 401).');
      }
      throw new Error(`Error al consultar TMDB (HTTP ${res.status}).`);
    }
    const data = await res.json();
    const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
      ? data.results
      : [];
    return mapRawTmdbListToSearchResults(
      rawResults,
      endpoint === 'multi' ? undefined : endpoint
    );
  };

  // Query /search/movie and /search/tv directly (avoids /search/multi wasting slots on "person" results),
  // plus en-US /search/tv & /search/movie when UI language is non-English.
  const requests: Promise<TmdbSearchResult[]>[] = [
    fetchEndpoint('movie', prefs.tmdbLanguage, 1),
    fetchEndpoint('tv', prefs.tmdbLanguage, 1),
  ];
  if (prefs.tmdbLanguage !== 'en-US') {
    requests.push(fetchEndpoint('movie', 'en-US', 1).catch(() => []));
    requests.push(fetchEndpoint('tv', 'en-US', 1).catch(() => []));
  }

  const batches = await Promise.all(requests);
  const merged = new Map<string, TmdbSearchResult>();

  // Localized results first so localized title/overview win on deduplication
  for (const batch of batches) {
    for (const item of batch) {
      const key = `${item.tmdbType}-${item.tmdbId}`;
      if (!merged.has(key)) {
        merged.set(key, item);
      }
    }
  }

  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const qNorm = norm(cleanQuery);
  const qTokens = qNorm.split(' ').filter(Boolean);

  const scoreItem = (item: TmdbSearchResult): number => {
    const tNorm = norm(item.title);
    const oNorm = norm(item.originalTitle);
    let score = 0;

    if (tNorm === qNorm || oNorm === qNorm) score += 1000;
    else if (tNorm.startsWith(qNorm) || oNorm.startsWith(qNorm)) score += 450;
    else if (
      qTokens.length > 0 &&
      (qTokens.every((t) => tNorm.includes(t)) ||
        qTokens.every((t) => oNorm.includes(t)))
    ) {
      score += 240;
    }

    const pop = item.popularity ?? 0;
    const votes = item.voteCount ?? 0;
    score += Math.min(280, pop * 2.2);
    score += Math.min(180, Math.log10(votes + 1) * 50);
    if (item.posterPath) score += 40;
    return score;
  };

  return Array.from(merged.values()).sort((a, b) => scoreItem(b) - scoreItem(a));
}

function mapRawTmdbListToSearchResults(
  rawResults: Record<string, unknown>[],
  forcedType?: 'movie' | 'tv'
): TmdbSearchResult[] {
  return rawResults
    .filter(
      (item) =>
        forcedType ||
        item.media_type === 'movie' ||
        item.media_type === 'tv'
    )
    .map((item) => {
      const tmdbType =
        forcedType || (item.media_type as 'movie' | 'tv') || 'movie';
      const title =
        (tmdbType === 'movie'
          ? (item.title as string)
          : (item.name as string)) || 'Sin título';
      const originalTitle =
        (tmdbType === 'movie'
          ? (item.original_title as string)
          : (item.original_name as string)) || title;
      const rawDate =
        (tmdbType === 'movie'
          ? (item.release_date as string)
          : (item.first_air_date as string)) || '';
      const releaseYear = rawDate ? rawDate.slice(0, 4) : '—';
      const genreIds = Array.isArray(item.genre_ids)
        ? (item.genre_ids as number[])
        : [];
      const originCountry = Array.isArray(item.origin_country)
        ? (item.origin_country as string[])
        : [];
      const originalLanguage =
        typeof item.original_language === 'string'
          ? item.original_language
          : undefined;

      return {
        tmdbId: Number(item.id),
        tmdbType,
        category: inferCategory(
          tmdbType,
          genreIds,
          originCountry,
          originalLanguage
        ),
        title,
        originalTitle,
        releaseYear,
        overview:
          typeof item.overview === 'string' && item.overview.trim().length > 0
            ? item.overview
            : 'Sin sinopsis disponible en el idioma seleccionado.',
        posterPath:
          typeof item.poster_path === 'string' ? item.poster_path : null,
        backdropPath:
          typeof item.backdrop_path === 'string' ? item.backdrop_path : null,
        voteAverage:
          typeof item.vote_average === 'number'
            ? Math.round(item.vote_average * 10) / 10
            : 0,
        voteCount:
          typeof item.vote_count === 'number' ? item.vote_count : undefined,
        popularity:
          typeof item.popularity === 'number' ? item.popularity : undefined,
        originCountry,
        genreIds,
      };
    });
}

export async function fetchTmdbTrendingQuality(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/trending/all/week?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}${queryParam}`;

  const res = await fetch(url, { headers, signal });
  if (!res.ok) return [];
  const data = await res.json();
  const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
    ? data.results
    : [];

  return mapRawTmdbListToSearchResults(rawResults).filter(
    (item) => item.voteAverage >= 6.8 && Boolean(item.posterPath)
  );
}

export async function fetchTmdbAcclaimedGems(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage' | 'tmdbRegion'>,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/discover/movie?include_adult=false&language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}&sort_by=vote_average.desc&vote_count.gte=1500&vote_average.gte=8.0&page=1${queryParam}`;

  const res = await fetch(url, { headers, signal });
  if (!res.ok) return [];
  const data = await res.json();
  const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
    ? data.results
    : [];

  return mapRawTmdbListToSearchResults(rawResults, 'movie').filter((item) =>
    Boolean(item.posterPath)
  );
}

export interface LibraryOnAirHeroItem {
  item: LibraryItem;
  badgeLabel: string; // e.g. "En emisión" | "Próximo episodio" | "Próximo estreno"
  airDetail?: string; // e.g. "S02·E05 · 28 nov"
  sortDate: string;
}

function formatCompactDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic',
  ];
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12) return isoDate;
  return `${d} ${months[m - 1]}`;
}

export async function fetchLibraryOnAirHeroItems(
  library: LibraryItem[],
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<LibraryOnAirHeroItem[]> {
  if (!prefs.tmdbApiKey.trim()) return [];

  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const pastWindow = new Date(today);
  pastWindow.setDate(pastWindow.getDate() - 21);
  const pastWindowIso = pastWindow.toISOString().slice(0, 10);
  const futureWindow = new Date(today);
  futureWindow.setDate(futureWindow.getDate() + 14);
  const futureWindowIso = futureWindow.toISOString().slice(0, 10);

  const candidates = library
    .filter((i) => i.status === 'watching' || i.status === 'planned')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'watching' ? -1 : 1;
      return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
    })
    .slice(0, 24);

  if (candidates.length === 0) return [];

  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const lang = encodeURIComponent(prefs.tmdbLanguage);

  const settled = await Promise.allSettled(
    candidates.map(async (item): Promise<LibraryOnAirHeroItem | null> => {
      const url = `${TMDB_BASE_URL}/${item.tmdbType}/${item.tmdbId}?language=${lang}${queryParam}`;
      const res = await fetch(url, { headers, signal });
      if (!res.ok) return null;
      const d = await res.json();

      if (item.tmdbType === 'movie') {
        const relDate = typeof d.release_date === 'string' ? d.release_date : '';
        if (!relDate || relDate < pastWindowIso || relDate > futureWindowIso) {
          return null;
        }
        const isFuture = relDate > todayIso;
        return {
          item,
          badgeLabel: isFuture ? 'Estrena pronto' : 'Recién estrenada',
          airDetail: formatCompactDate(relDate),
          sortDate: relDate,
        };
      }

      // TV / Anime: only actively airing right now (next ep within 14 days OR last ep within 21 days)
      const nextEp = d.next_episode_to_air as
        | { air_date?: string; season_number?: number; episode_number?: number }
        | null
        | undefined;
      const lastEp = d.last_episode_to_air as
        | { air_date?: string; season_number?: number; episode_number?: number }
        | null
        | undefined;

      const hasRecentAiredEp = Boolean(
        lastEp?.air_date && lastEp.air_date >= pastWindowIso
      );
      const hasImminentNextEp = Boolean(
        nextEp?.air_date &&
          nextEp.air_date >= todayIso &&
          nextEp.air_date <= futureWindowIso
      );

      if (hasImminentNextEp && nextEp?.air_date) {
        const epCode =
          typeof nextEp.season_number === 'number' &&
          typeof nextEp.episode_number === 'number'
            ? `S${String(nextEp.season_number).padStart(2, '0')}·E${String(
                nextEp.episode_number
              ).padStart(2, '0')}`
            : '';
        const isNewSeasonPremiere =
          nextEp.episode_number === 1 && !hasRecentAiredEp;
        return {
          item,
          badgeLabel: isNewSeasonPremiere ? 'Estrena pronto' : 'En emisión',
          airDetail: epCode
            ? `Próximo ${epCode} · ${formatCompactDate(nextEp.air_date)}`
            : `Próximo · ${formatCompactDate(nextEp.air_date)}`,
          sortDate: nextEp.air_date,
        };
      }

      if (hasRecentAiredEp && lastEp?.air_date) {
        const epCode =
          typeof lastEp.season_number === 'number' &&
          typeof lastEp.episode_number === 'number'
            ? `S${String(lastEp.season_number).padStart(2, '0')}·E${String(
                lastEp.episode_number
              ).padStart(2, '0')}`
            : '';
        return {
          item,
          badgeLabel: 'En emisión',
          airDetail: epCode
            ? `Último ${epCode} · ${formatCompactDate(lastEp.air_date)}`
            : `Emitido · ${formatCompactDate(lastEp.air_date)}`,
          sortDate: lastEp.air_date,
        };
      }

      return null;
    })
  );

  const hits: LibraryOnAirHeroItem[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) {
      hits.push(r.value);
    }
  }

  // Sort: upcoming episodes/releases (nearest first), then recently aired (most recent first)
  return hits
    .sort((a, b) => {
      const aFuture = a.sortDate >= todayIso;
      const bFuture = b.sortDate >= todayIso;
      if (aFuture && !bFuture) return -1;
      if (!aFuture && bFuture) return 1;
      if (aFuture && bFuture) return a.sortDate.localeCompare(b.sortDate);
      return b.sortDate.localeCompare(a.sortDate);
    })
    .slice(0, 8);
}

export async function fetchTmdbUpcomingAndOnAir(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage' | 'tmdbRegion'>,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const lang = encodeURIComponent(prefs.tmdbLanguage);
  const region = encodeURIComponent(prefs.tmdbRegion);

  const upcomingMoviesUrl = `${TMDB_BASE_URL}/movie/upcoming?language=${lang}&region=${region}&page=1${queryParam}`;
  const onAirTvUrl = `${TMDB_BASE_URL}/tv/on_the_air?language=${lang}&page=1${queryParam}`;

  const [moviesRes, tvRes] = await Promise.allSettled([
    fetch(upcomingMoviesUrl, { headers, signal }),
    fetch(onAirTvUrl, { headers, signal }),
  ]);

  const currentYear = new Date().getFullYear();
  const minYear = currentYear - 1;

  const parseBatch = async (
    settled: PromiseSettledResult<Response>,
    type: 'movie' | 'tv'
  ): Promise<TmdbSearchResult[]> => {
    if (settled.status !== 'fulfilled' || !settled.value.ok) return [];
    const data = await settled.value.json();
    const raw: Record<string, unknown>[] = Array.isArray(data.results)
      ? data.results
      : [];
    return mapRawTmdbListToSearchResults(raw, type).filter((item) => {
      if (!item.backdropPath || !item.posterPath) return false;
      const y = Number(item.releaseYear);
      // For movies, ensure recent/upcoming year; TV on_the_air is actively airing new episodes now
      if (type === 'movie' && Number.isFinite(y) && y > 0 && y < minYear) {
        return false;
      }
      return true;
    });
  };

  const [movies, tvShows] = await Promise.all([
    parseBatch(moviesRes, 'movie'),
    parseBatch(tvRes, 'tv'),
  ]);

  // Interleave upcoming movies and actively airing series sorted by popularity
  const topMovies = movies
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, 4);
  const topTv = tvShows
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, 4);

  const interleaved: TmdbSearchResult[] = [];
  const maxLen = Math.max(topMovies.length, topTv.length);
  for (let i = 0; i < maxLen; i++) {
    if (topTv[i]) interleaved.push(topTv[i]);
    if (topMovies[i]) interleaved.push(topMovies[i]);
  }
  return interleaved.slice(0, 8);
}

export type DiscoverMode = 'foryou' | 'trending' | 'recent' | 'acclaimed';
export type DiscoverMediaFilter = 'all' | 'movie' | 'tv' | 'anime';

export interface DiscoverGenreOption {
  id: number;
  tvId?: number;
  label: string;
}

export const DISCOVER_GENRES: DiscoverGenreOption[] = [
  { id: 28, tvId: 10759, label: 'Acción' },
  { id: 878, tvId: 10765, label: 'Ciencia ficción' },
  { id: 53, label: 'Thriller' },
  { id: 18, label: 'Drama' },
  { id: 35, label: 'Comedia' },
  { id: 16, label: 'Animación' },
  { id: 80, label: 'Crimen' },
  { id: 27, label: 'Terror' },
  { id: 14, tvId: 10765, label: 'Fantasía' },
  { id: 99, label: 'Documental' },
];

function getGenreFilterParam(
  genreId: number | null,
  targetType: 'movie' | 'tv'
): string {
  if (!genreId) return '';
  const match = DISCOVER_GENRES.find((g) => g.id === genreId);
  if (!match) return `&with_genres=${genreId}`;
  const resolved = targetType === 'tv' && match.tvId ? match.tvId : match.id;
  return `&with_genres=${resolved}`;
}

export async function fetchTmdbDiscoverCatalog(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage' | 'tmdbRegion'>,
  params: {
    mode: 'trending' | 'recent' | 'acclaimed';
    mediaType: DiscoverMediaFilter;
    genreId: number | null;
    page: number;
  },
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const lang = encodeURIComponent(prefs.tmdbLanguage);
  const page = Math.max(1, params.page);

  if (params.mode === 'trending') {
    // When a genre is selected, /trending only returns 20 global items and often yields 0-2 matches.
    // Query /discover sorted by popularity so genre exploration returns rich results.
    if (params.genreId !== null || params.mediaType === 'anime') {
      const popExtra = `&sort_by=popularity.desc&vote_average.gte=6.5&vote_count.gte=150`;
      const fetchPopType = async (
        targetType: 'movie' | 'tv'
      ): Promise<TmdbSearchResult[]> => {
        const genreParam =
          params.mediaType === 'anime'
            ? '&with_genres=16&with_original_language=ja'
            : getGenreFilterParam(params.genreId, targetType);
        const url = `${TMDB_BASE_URL}/discover/${targetType}?include_adult=false&language=${lang}&page=${page}${genreParam}${popExtra}${queryParam}`;
        const res = await fetch(url, { headers, signal });
        if (!res.ok) return [];
        const data = await res.json();
        const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
          ? data.results
          : [];
        return mapRawTmdbListToSearchResults(rawResults, targetType).filter(
          (item) => Boolean(item.posterPath)
        );
      };

      if (params.mediaType === 'movie') return fetchPopType('movie');
      if (params.mediaType === 'tv' || params.mediaType === 'anime') {
        return fetchPopType('tv');
      }
      const [movies, tv] = await Promise.all([
        fetchPopType('movie'),
        fetchPopType('tv'),
      ]);
      return [...movies.slice(0, 12), ...tv.slice(0, 12)].sort(
        (a, b) => b.voteAverage - a.voteAverage
      );
    }

    const endpointType =
      params.mediaType === 'movie'
        ? 'movie'
        : params.mediaType === 'tv'
        ? 'tv'
        : 'all';
    const url = `${TMDB_BASE_URL}/trending/${endpointType}/week?language=${lang}&page=${page}${queryParam}`;
    const res = await fetch(url, { headers, signal });
    if (!res.ok) return [];
    const data = await res.json();
    const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
      ? data.results
      : [];
    return mapRawTmdbListToSearchResults(
      rawResults,
      endpointType === 'all' ? undefined : endpointType
    ).filter((item) => item.voteAverage >= 6.5 && Boolean(item.posterPath));
  }

  const fetchType = async (
    targetType: 'movie' | 'tv',
    extraParams: string
  ): Promise<TmdbSearchResult[]> => {
    const genreParam =
      params.mediaType === 'anime'
        ? '&with_genres=16&with_original_language=ja'
        : getGenreFilterParam(params.genreId, targetType);
    const url = `${TMDB_BASE_URL}/discover/${targetType}?include_adult=false&language=${lang}&page=${page}${genreParam}${extraParams}${queryParam}`;
    const res = await fetch(url, { headers, signal });
    if (!res.ok) return [];
    const data = await res.json();
    const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
      ? data.results
      : [];
    return mapRawTmdbListToSearchResults(rawResults, targetType).filter(
      (item) => Boolean(item.posterPath)
    );
  };

  let extra = '';
  if (params.mode === 'recent') {
    const d = new Date();
    d.setMonth(d.getMonth() - 8);
    const minDate = d.toISOString().slice(0, 10);
    const maxDate = new Date().toISOString().slice(0, 10);
    extra = `&sort_by=popularity.desc&vote_average.gte=6.7&vote_count.gte=120`;
    if (params.mediaType === 'movie') {
      return fetchType(
        'movie',
        `${extra}&primary_release_date.gte=${minDate}&primary_release_date.lte=${maxDate}`
      );
    }
    if (params.mediaType === 'tv' || params.mediaType === 'anime') {
      return fetchType(
        'tv',
        `${extra}&first_air_date.gte=${minDate}&first_air_date.lte=${maxDate}`
      );
    }
    const [movies, tv] = await Promise.all([
      fetchType(
        'movie',
        `${extra}&primary_release_date.gte=${minDate}&primary_release_date.lte=${maxDate}`
      ),
      fetchType(
        'tv',
        `${extra}&first_air_date.gte=${minDate}&first_air_date.lte=${maxDate}`
      ),
    ]);
    return [...movies.slice(0, 12), ...tv.slice(0, 12)].sort(
      (a, b) => b.voteAverage - a.voteAverage
    );
  }

  // Acclaimed 8.0+
  extra = `&sort_by=vote_average.desc&vote_average.gte=8.0&vote_count.gte=1200`;
  if (params.mediaType === 'movie') {
    return fetchType('movie', extra);
  }
  if (params.mediaType === 'tv' || params.mediaType === 'anime') {
    const tvExtra =
      params.mediaType === 'anime'
        ? `&sort_by=vote_average.desc&vote_average.gte=8.0&vote_count.gte=300`
        : `&sort_by=vote_average.desc&vote_average.gte=8.0&vote_count.gte=800`;
    return fetchType('tv', tvExtra);
  }
  const [movies, tv] = await Promise.all([
    fetchType('movie', extra),
    fetchType(
      'tv',
      `&sort_by=vote_average.desc&vote_average.gte=8.0&vote_count.gte=800`
    ),
  ]);
  return [...movies.slice(0, 12), ...tv.slice(0, 12)].sort(
    (a, b) => b.voteAverage - a.voteAverage
  );
}

export async function fetchTmdbPersonalizedPicks(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  seeds: { tmdbId: number; tmdbType: 'movie' | 'tv'; title: string }[],
  signal?: AbortSignal,
  options?: {
    mediaType?: DiscoverMediaFilter;
    genreId?: number | null;
    page?: number;
  }
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const mediaType = options?.mediaType ?? 'all';
  const genreId = options?.genreId ?? null;
  const page = Math.max(1, options?.page ?? 1);

  const seedSettled =
    seeds.length > 0
      ? await Promise.allSettled(
          seeds.map((seed) =>
            fetchTmdbRelatedMedia(seed.tmdbId, seed.tmdbType, prefs, signal)
          )
        )
      : [];

  const deduped = new Map<string, TmdbSearchResult>();
  const matchesCriteria = (item: TmdbSearchResult) => {
    if (mediaType !== 'all' && item.category !== mediaType) return false;
    if (genreId !== null) {
      const match = DISCOVER_GENRES.find((g) => g.id === genreId);
      const validIds = [genreId, match?.tvId].filter(Boolean) as number[];
      if (!item.genreIds.some((gid) => validIds.includes(gid))) return false;
    }
    return true;
  };

  for (const res of seedSettled) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      if (item.voteAverage < 6.8 || !item.posterPath) continue;
      if (!matchesCriteria(item)) continue;
      const key = `${item.tmdbType}-${item.tmdbId}`;
      if (!deduped.has(key)) {
        deduped.set(key, item);
      }
    }
  }

  // When a specific genre or format is chosen, actively query TMDB /discover
  // so genre selection enhances search instead of only filtering seed picks.
  if (genreId !== null || mediaType !== 'all') {
    const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
    const lang = encodeURIComponent(prefs.tmdbLanguage);
    const fetchGenreDiscover = async (
      targetType: 'movie' | 'tv'
    ): Promise<TmdbSearchResult[]> => {
      const genreParam =
        mediaType === 'anime'
          ? '&with_genres=16&with_original_language=ja'
          : getGenreFilterParam(genreId, targetType);
      const minVotes = mediaType === 'anime' ? 120 : 250;
      const url = `${TMDB_BASE_URL}/discover/${targetType}?include_adult=false&language=${lang}&page=${page}&sort_by=popularity.desc&vote_average.gte=7.0&vote_count.gte=${minVotes}${genreParam}${queryParam}`;
      const res = await fetch(url, { headers, signal });
      if (!res.ok) return [];
      const data = await res.json();
      const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
        ? data.results
        : [];
      return mapRawTmdbListToSearchResults(rawResults, targetType).filter(
        (item) => Boolean(item.posterPath)
      );
    };

    const discoverBatches: Promise<TmdbSearchResult[]>[] = [];
    if (mediaType === 'movie') {
      discoverBatches.push(fetchGenreDiscover('movie'));
    } else if (mediaType === 'tv' || mediaType === 'anime') {
      discoverBatches.push(fetchGenreDiscover('tv'));
    } else {
      discoverBatches.push(
        fetchGenreDiscover('movie'),
        fetchGenreDiscover('tv')
      );
    }

    const discoverResults = await Promise.all(discoverBatches);
    for (const batch of discoverResults) {
      for (const item of batch) {
        if (!matchesCriteria(item)) continue;
        const key = `${item.tmdbType}-${item.tmdbId}`;
        if (!deduped.has(key)) {
          deduped.set(key, item);
        }
      }
    }
  }

  return Array.from(deduped.values()).sort(
    (a, b) => b.voteAverage - a.voteAverage
  );
}

export interface TmdbKeyword {
  id: number;
  name: string;
}

export async function fetchTmdbKeywords(
  tmdbId: number,
  tmdbType: 'movie' | 'tv',
  prefs: Pick<UserPreferences, 'tmdbApiKey'>,
  signal?: AbortSignal
): Promise<TmdbKeyword[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/${tmdbType}/${tmdbId}/keywords?${queryParam.replace(/^&/, '')}`;
  const res = await fetch(url, { headers, signal });
  if (!res.ok) return [];
  const data = await res.json();
  const raw = Array.isArray(data.keywords)
    ? data.keywords
    : Array.isArray(data.results)
    ? data.results
    : [];
  return raw
    .filter(
      (k: unknown): k is { id: number; name: string } =>
        Boolean(
          k &&
            typeof k === 'object' &&
            typeof (k as { id?: unknown }).id === 'number' &&
            typeof (k as { name?: unknown }).name === 'string'
        )
    )
    .slice(0, 10);
}

export async function fetchTmdbDiscoverByKeywords(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  keywordIds: number[],
  targetType: 'movie' | 'tv',
  page: number = 1,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim() || keywordIds.length === 0) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const lang = encodeURIComponent(prefs.tmdbLanguage);
  const kwParam = encodeURIComponent(keywordIds.slice(0, 6).join('|'));
  const url = `${TMDB_BASE_URL}/discover/${targetType}?include_adult=false&language=${lang}&page=${page}&sort_by=popularity.desc&vote_average.gte=7.0&vote_count.gte=250&with_keywords=${kwParam}${queryParam}`;
  const res = await fetch(url, { headers, signal });
  if (!res.ok) return [];
  const data = await res.json();
  const rawResults: Record<string, unknown>[] = Array.isArray(data.results)
    ? data.results
    : [];
  return mapRawTmdbListToSearchResults(rawResults, targetType).filter((item) =>
    Boolean(item.posterPath)
  );
}

export async function fetchTmdbRelatedMedia(
  tmdbId: number,
  tmdbType: 'movie' | 'tv',
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<TmdbSearchResult[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);

  const recUrl = `${TMDB_BASE_URL}/${tmdbType}/${tmdbId}/recommendations?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}&page=1${queryParam}`;

  const recRes = await fetch(recUrl, { headers, signal });
  if (recRes.ok) {
    const recData = await recRes.json();
    const recRaw: Record<string, unknown>[] = Array.isArray(recData.results)
      ? recData.results
      : [];
    const mapped = mapRawTmdbListToSearchResults(recRaw, tmdbType).filter(
      (item) => Boolean(item.posterPath) && item.tmdbId !== tmdbId
    );
    if (mapped.length > 0) {
      return mapped.slice(0, 12);
    }
  }

  const simUrl = `${TMDB_BASE_URL}/${tmdbType}/${tmdbId}/similar?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}&page=1${queryParam}`;
  const simRes = await fetch(simUrl, { headers, signal });
  if (!simRes.ok) return [];
  const simData = await simRes.json();
  const simRaw: Record<string, unknown>[] = Array.isArray(simData.results)
    ? simData.results
    : [];
  return mapRawTmdbListToSearchResults(simRaw, tmdbType)
    .filter((item) => Boolean(item.posterPath) && item.tmdbId !== tmdbId)
    .slice(0, 12);
}

export async function fetchTmdbFullDetails(
  tmdbId: number,
  tmdbType: 'movie' | 'tv',
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<Partial<LibraryItem>> {
  if (!prefs.tmdbApiKey.trim()) {
    return {};
  }

  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/${tmdbType}/${tmdbId}?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}&append_to_response=credits${queryParam}`;

  const res = await fetch(url, { headers, signal });
  if (!res.ok) {
    throw new Error(`No se pudo obtener el detalle de TMDB (${res.status}).`);
  }

  const d = await res.json();
  const genres: string[] = Array.isArray(d.genres)
    ? d.genres.map((g: { name: string }) => g.name)
    : [];
  const crew: { job?: string; name?: string }[] = Array.isArray(d.credits?.crew)
    ? d.credits.crew
    : [];
  const createdBy: { name?: string }[] = Array.isArray(d.created_by)
    ? d.created_by
    : [];
  const directorsFromCrew = crew
    .filter((c) => c.job === 'Director' && typeof c.name === 'string')
    .map((c) => c.name as string);
  const directors = Array.from(
    new Set(
      tmdbType === 'tv' && createdBy.length > 0
        ? createdBy.map((c) => c.name).filter((n): n is string => Boolean(n))
        : directorsFromCrew
    )
  ).slice(0, 3);
  const cast: string[] = Array.isArray(d.credits?.cast)
    ? d.credits.cast
        .slice(0, 5)
        .map((c: { name?: string }) => c.name)
        .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
    : [];
  const originCountry: string[] = Array.isArray(d.origin_country)
    ? d.origin_country
    : [];
  const category = inferCategory(
    tmdbType,
    genres,
    originCountry,
    d.original_language
  );

  if (tmdbType === 'movie') {
    const rawDate = typeof d.release_date === 'string' ? d.release_date : '';
    return {
      title: d.title || d.original_title || 'Sin título',
      originalTitle: d.original_title || d.title,
      releaseYear: rawDate ? rawDate.slice(0, 4) : '—',
      overview: d.overview || '',
      posterPath: d.poster_path || null,
      backdropPath: d.backdrop_path || null,
      genres,
      directors,
      cast,
      category,
      runtimeMinutes:
        typeof d.runtime === 'number' && d.runtime > 0 ? d.runtime : 120,
      totalSeasons: 1,
      totalEpisodes: 1,
      seasons: [],
    };
  }

  // TV / Anime series details
  const rawDate = typeof d.first_air_date === 'string' ? d.first_air_date : '';
  const epRunTimes: number[] = Array.isArray(d.episode_run_time)
    ? d.episode_run_time
    : [];
  const avgRuntime =
    epRunTimes.length > 0 && epRunTimes[0] > 0
      ? epRunTimes[0]
      : category === 'anime'
      ? 24
      : 45;

  const seasons: SeasonMetadata[] = Array.isArray(d.seasons)
    ? d.seasons
        .filter(
          (s: { season_number: number; episode_count: number }) =>
            s.season_number > 0 && s.episode_count > 0
        )
        .map(
          (s: {
            season_number: number;
            name: string;
            episode_count: number;
            air_date?: string;
            poster_path?: string | null;
          }) => ({
            seasonNumber: s.season_number,
            name: s.name || `Temporada ${s.season_number}`,
            episodeCount: s.episode_count,
            airDate: s.air_date,
            posterPath: s.poster_path || null,
          })
        )
    : [];

  const totalEpisodesFromSeasons = seasons.reduce(
    (acc, s) => acc + s.episodeCount,
    0
  );

  return {
    title: d.name || d.original_name || 'Sin título',
    originalTitle: d.original_name || d.name,
    releaseYear: rawDate ? rawDate.slice(0, 4) : '—',
    overview: d.overview || '',
    posterPath: d.poster_path || null,
    backdropPath: d.backdrop_path || null,
    genres,
    directors,
    cast,
    category,
    runtimeMinutes: avgRuntime,
    totalSeasons:
      seasons.length ||
      (typeof d.number_of_seasons === 'number' ? d.number_of_seasons : 1),
    totalEpisodes:
      totalEpisodesFromSeasons ||
      (typeof d.number_of_episodes === 'number' ? d.number_of_episodes : 12),
    seasons:
      seasons.length > 0
        ? seasons
        : [
            {
              seasonNumber: 1,
              name: 'Temporada 1',
              episodeCount:
                typeof d.number_of_episodes === 'number' &&
                d.number_of_episodes > 0
                  ? d.number_of_episodes
                  : 12,
            },
          ],
  };
}

export interface TmdbEpisodeDetail {
  episodeNumber: number;
  seasonNumber: number;
  name: string;
  airDate: string;
  runtime: number | null;
  overview: string;
}

export async function fetchTmdbSeasonEpisodes(
  tmdbId: number,
  seasonNumber: number,
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<TmdbEpisodeDetail[]> {
  if (!prefs.tmdbApiKey.trim()) return [];
  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/tv/${tmdbId}/season/${seasonNumber}?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}${queryParam}`;

  const res = await fetch(url, { headers, signal });
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data.episodes)) return [];

  return data.episodes.map((ep: Record<string, unknown>) => ({
    episodeNumber: Number(ep.episode_number),
    seasonNumber: Number(ep.season_number || seasonNumber),
    name:
      typeof ep.name === 'string' && ep.name.trim()
        ? ep.name
        : `Episodio ${ep.episode_number}`,
    airDate: typeof ep.air_date === 'string' ? ep.air_date : '',
    runtime: typeof ep.runtime === 'number' ? ep.runtime : null,
    overview: typeof ep.overview === 'string' ? ep.overview : '',
  }));
}

export interface TmdbWatchProvider {
  providerId: number;
  providerName: string;
  logoPath: string | null;
  displayPriority: number;
}

export interface TmdbOriginSource {
  id: number;
  name: string;
  logoPath: string | null;
}

export interface TmdbWatchProvidersResult {
  region: string;
  link: string | null;
  flatrate: TmdbWatchProvider[];
  free: TmdbWatchProvider[];
  ads: TmdbWatchProvider[];
  rent: TmdbWatchProvider[];
  buy: TmdbWatchProvider[];
  originSources: TmdbOriginSource[];
}

function mapProviderList(
  raw: unknown,
  regionCode?: string
): TmdbWatchProvider[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const mapped: TmdbWatchProvider[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const providerId = Number(rec.provider_id);
    if (!Number.isFinite(providerId) || seen.has(providerId)) continue;
    seen.add(providerId);

    const regionPriorities =
      rec.display_priorities && typeof rec.display_priorities === 'object'
        ? (rec.display_priorities as Record<string, unknown>)
        : null;
    const regionPrio =
      regionCode && regionPriorities && typeof regionPriorities[regionCode] === 'number'
        ? (regionPriorities[regionCode] as number)
        : null;

    mapped.push({
      providerId,
      providerName:
        typeof rec.provider_name === 'string' ? rec.provider_name : 'Plataforma',
      logoPath: typeof rec.logo_path === 'string' ? rec.logo_path : null,
      displayPriority:
        regionPrio ??
        (typeof rec.display_priority === 'number' ? rec.display_priority : 999),
    });
  }

  return mapped.sort((a, b) => a.displayPriority - b.displayPriority);
}

function mapOriginSources(raw: unknown, limit: number = 3): TmdbOriginSource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const sources: TmdbOriginSource[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id = Number(rec.id);
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!Number.isFinite(id) || !name || seen.has(id)) continue;
    seen.add(id);
    sources.push({
      id,
      name,
      logoPath: typeof rec.logo_path === 'string' ? rec.logo_path : null,
    });
    if (sources.length >= limit) break;
  }

  return sources;
}

export async function fetchTmdbWatchProviders(
  tmdbId: number,
  tmdbType: 'movie' | 'tv',
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbRegion' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<TmdbWatchProvidersResult | null> {
  if (!prefs.tmdbApiKey.trim()) return null;

  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const url = `${TMDB_BASE_URL}/${tmdbType}/${tmdbId}?language=${encodeURIComponent(
    prefs.tmdbLanguage
  )}&append_to_response=watch/providers${queryParam}`;

  const res = await fetch(url, { headers, signal });
  if (!res.ok) return null;

  const data = await res.json();
  const regionCode = prefs.tmdbRegion || 'AR';
  const regionData = data?.['watch/providers']?.results?.[regionCode];

  const originSources =
    tmdbType === 'tv'
      ? mapOriginSources(data?.networks, 3)
      : mapOriginSources(data?.production_companies, 3);

  if (!regionData || typeof regionData !== 'object') {
    return {
      region: regionCode,
      link: null,
      flatrate: [],
      free: [],
      ads: [],
      rent: [],
      buy: [],
      originSources,
    };
  }

  return {
    region: regionCode,
    link: typeof regionData.link === 'string' ? regionData.link : null,
    flatrate: mapProviderList(regionData.flatrate, regionCode),
    free: mapProviderList(regionData.free, regionCode),
    ads: mapProviderList(regionData.ads, regionCode),
    rent: mapProviderList(regionData.rent, regionCode),
    buy: mapProviderList(regionData.buy, regionCode),
    originSources,
  };
}

const POPULAR_PROVIDER_BOOST: Record<number, number> = {
  8: 1, // Netflix
  1899: 2, // Max
  384: 3, // HBO Max
  119: 4, // Amazon Prime Video
  9: 5, // Amazon Video
  337: 6, // Disney Plus
  350: 7, // Apple TV+
  2: 8, // Apple TV
  531: 9, // Paramount Plus
  283: 10, // Crunchyroll
  11: 11, // MUBI
  167: 12, // Claro video
  339: 13, // MovistarTV
  467: 14, // DIRECTV GO
  2043: 15, // Mercado Play
  300: 16, // Pluto TV
  457: 17, // VIX
};

const HBO_MAX_PROVIDER_IDS = [1899, 384] as const;

export function expandEquivalentProviderIds(providerIds: number[]): Set<number> {
  const expanded = new Set(providerIds);
  if (HBO_MAX_PROVIDER_IDS.some((id) => expanded.has(id))) {
    for (const id of HBO_MAX_PROVIDER_IDS) {
      expanded.add(id);
    }
  }
  return expanded;
}

function hasHboOrMaxProvider(providers: TmdbWatchProvider[]): boolean {
  return providers.some(
    (p) =>
      (HBO_MAX_PROVIDER_IDS as readonly number[]).includes(p.providerId) ||
      /\b(hbo|max)\b/i.test(p.providerName)
  );
}

export async function fetchTmdbRegionProviders(
  prefs: Pick<UserPreferences, 'tmdbApiKey' | 'tmdbRegion' | 'tmdbLanguage'>,
  signal?: AbortSignal
): Promise<TmdbWatchProvider[]> {
  if (!prefs.tmdbApiKey.trim()) return [];

  const { headers, queryParam } = buildAuthFetchOptions(prefs.tmdbApiKey);
  const region = prefs.tmdbRegion || 'AR';
  const lang = encodeURIComponent(prefs.tmdbLanguage);

  const [movieRes, tvRes] = await Promise.all([
    fetch(
      `${TMDB_BASE_URL}/watch/providers/movie?language=${lang}&watch_region=${encodeURIComponent(
        region
      )}${queryParam}`,
      { headers, signal }
    ),
    fetch(
      `${TMDB_BASE_URL}/watch/providers/tv?language=${lang}&watch_region=${encodeURIComponent(
        region
      )}${queryParam}`,
      { headers, signal }
    ),
  ]);

  const combinedRaw: unknown[] = [];
  if (movieRes.ok) {
    const mData = await movieRes.json();
    if (Array.isArray(mData.results)) combinedRaw.push(...mData.results);
  }
  if (tvRes.ok) {
    const tData = await tvRes.json();
    if (Array.isArray(tData.results)) combinedRaw.push(...tData.results);
  }

  const mapped = mapProviderList(combinedRaw, region);

  // TMDB's watch_region directory can omit Max / HBO Max (1899 / 384) even when
  // individual titles in that region return it; recover from the global catalog.
  if (mapped.length > 0 && !hasHboOrMaxProvider(mapped)) {
    let recovered: TmdbWatchProvider | null = null;
    try {
      const globalRes = await fetch(
        `${TMDB_BASE_URL}/watch/providers/movie?language=${lang}${queryParam}`,
        { headers, signal }
      );
      if (globalRes.ok) {
        const gData = await globalRes.json();
        if (Array.isArray(gData.results)) {
          const globalMapped = mapProviderList(gData.results, region);
          recovered =
            globalMapped.find((p) => p.providerId === 1899) ??
            globalMapped.find((p) => p.providerId === 384) ??
            null;
        }
      }
    } catch {
      // Fall back to static entry below if global lookup fails
    }

    mapped.push(
      recovered ?? {
        providerId: 1899,
        providerName: 'HBO Max',
        logoPath: null,
        displayPriority: 2,
      }
    );
  }

  return mapped.sort((a, b) => {
    const boostA = POPULAR_PROVIDER_BOOST[a.providerId] ?? 1000;
    const boostB = POPULAR_PROVIDER_BOOST[b.providerId] ?? 1000;
    if (boostA !== boostB) return boostA - boostB;
    return a.displayPriority - b.displayPriority;
  });
}
