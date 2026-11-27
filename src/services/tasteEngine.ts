import {
  LibraryItem,
  TmdbSearchResult,
  VaultDatabase,
} from '../types/media';
import {
  DISCOVER_GENRES,
  DiscoverMediaFilter,
  fetchTmdbDiscoverByKeywords,
  fetchTmdbKeywords,
  fetchTmdbPersonalizedPicks,
  TmdbKeyword,
} from './tmdb';

const keywordCache = new Map<string, TmdbKeyword[]>();

// Maps localized TMDB genre names to TMDB genre IDs for scoring candidate results
const GENRE_NAME_TO_IDS: Record<string, number[]> = {
  acción: [28, 10759],
  action: [28, 10759],
  aventura: [12, 10759],
  adventure: [12, 10759],
  'ciencia ficción': [878, 10765],
  'science fiction': [878, 10765],
  'sci-fi & fantasy': [10765, 878, 14],
  thriller: [53],
  suspense: [53],
  drama: [18],
  comedia: [35],
  comedy: [35],
  animación: [16],
  animation: [16],
  crimen: [80],
  crime: [80],
  misterio: [9648],
  mystery: [9648],
  terror: [27],
  horror: [27],
  fantasía: [14, 10765],
  fantasy: [14, 10765],
  romance: [10749],
  documental: [99],
  documentary: [99],
};

function computeTimeDecay(dateStr?: string | null): number {
  if (!dateStr) return 0.9;
  const ts = Date.parse(dateStr);
  if (!Number.isFinite(ts)) return 0.9;
  const daysAgo = Math.max(0, (Date.now() - ts) / (1000 * 60 * 60 * 24));
  if (daysAgo <= 90) return 1.3;
  if (daysAgo <= 365) return 1.0;
  return 0.75;
}

function computeItemWeight(item: LibraryItem): number {
  const decay = computeTimeDecay(item.completedAt || item.lastUpdatedAt || item.addedAt);
  let base = 0;

  if (item.status === 'dropped' || (item.personalRating !== null && item.personalRating <= 2.5)) {
    base = -1.8;
  } else if (item.favorite && item.personalRating !== null && item.personalRating >= 4.5) {
    base = 3.0;
  } else if (item.favorite) {
    base = 2.5;
  } else if (item.personalRating !== null) {
    if (item.personalRating >= 4.5) base = 2.0;
    else if (item.personalRating >= 4.0) base = 1.2;
    else if (item.personalRating >= 3.5) base = 0.4;
    else base = -0.3;
  } else if (item.status === 'watching') {
    base = 0.5;
  } else if (item.status === 'completed') {
    base = 0.3;
  }

  return base * decay;
}

export interface WeightedTasteProfile {
  genreNameWeights: Map<string, number>;
  genreIdWeights: Map<number, number>;
  topPositiveGenres: string[];
  topNegativeGenres: string[];
  dislikedKeys: Set<string>;
  libraryKeys: Set<string>;
  topAnchorItems: LibraryItem[];
}

export function computeWeightedTasteProfile(
  vault: VaultDatabase
): WeightedTasteProfile {
  const genreNameWeights = new Map<string, number>();
  const genreIdWeights = new Map<number, number>();
  const libraryKeys = new Set<string>();
  const dislikedKeys = new Set<string>();

  const scoredItems: { item: LibraryItem; weight: number }[] = [];

  for (const item of vault.library) {
    const key = `${item.tmdbType}-${item.tmdbId}`;
    libraryKeys.add(key);

    const w = computeItemWeight(item);
    scoredItems.push({ item, weight: w });

    if (w === 0) continue;
    for (const g of item.genres) {
      genreNameWeights.set(g, (genreNameWeights.get(g) || 0) + w);
      const ids = GENRE_NAME_TO_IDS[g.toLowerCase()] || [];
      for (const id of ids) {
        genreIdWeights.set(id, (genreIdWeights.get(id) || 0) + w);
      }
    }
  }

  for (const fb of vault.aiFeedback || []) {
    if (fb.vote === 'dislike') {
      dislikedKeys.add(fb.mediaKey);
    }
  }

  const sortedGenres = Array.from(genreNameWeights.entries()).sort(
    (a, b) => b[1] - a[1]
  );

  const topPositiveGenres = sortedGenres
    .filter(([, w]) => w > 0)
    .slice(0, 6)
    .map(([name]) => name);

  const topNegativeGenres = sortedGenres
    .filter(([, w]) => w < -0.5)
    .slice(-3)
    .map(([name]) => name);

  const topAnchorItems = scoredItems
    .filter((s) => s.weight > 0.8)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 12)
    .map((s) => s.item);

  return {
    genreNameWeights,
    genreIdWeights,
    topPositiveGenres,
    topNegativeGenres,
    dislikedKeys,
    libraryKeys,
    topAnchorItems,
  };
}

export async function resolveTopTasteKeywords(
  vault: VaultDatabase,
  profile: WeightedTasteProfile,
  signal?: AbortSignal
): Promise<TmdbKeyword[]> {
  if (!vault.preferences.tmdbApiKey.trim()) return [];
  const anchors = profile.topAnchorItems.slice(0, 10);
  if (anchors.length === 0) return [];

  const keywordWeights = new Map<number, { id: number; name: string; weight: number }>();

  await Promise.allSettled(
    anchors.map(async (item, idx) => {
      const cacheKey = `${item.tmdbType}-${item.tmdbId}`;
      let kws = keywordCache.get(cacheKey);
      if (!kws) {
        kws = await fetchTmdbKeywords(
          item.tmdbId,
          item.tmdbType,
          vault.preferences,
          signal
        );
        keywordCache.set(cacheKey, kws);
      }
      const weight = idx < 4 ? 1.5 : 1.0;
      for (const kw of kws) {
        const prev = keywordWeights.get(kw.id);
        keywordWeights.set(kw.id, {
          id: kw.id,
          name: kw.name,
          weight: (prev?.weight || 0) + weight,
        });
      }
    })
  );

  return Array.from(keywordWeights.values())
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 8)
    .map(({ id, name }) => ({ id, name }));
}

function candidateSimilarity(a: TmdbSearchResult, b: TmdbSearchResult): number {
  let sim = 0;
  if (a.category === b.category) sim += 0.25;
  const setA = new Set(a.genreIds);
  const setB = new Set(b.genreIds);
  if (setA.size > 0 && setB.size > 0) {
    let intersection = 0;
    for (const id of setA) {
      if (setB.has(id)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    if (union > 0) sim += 0.65 * (intersection / union);
  }
  const yA = Number(a.releaseYear);
  const yB = Number(b.releaseYear);
  if (Number.isFinite(yA) && Number.isFinite(yB) && Math.abs(yA - yB) <= 3) {
    sim += 0.1;
  }
  return Math.min(1, sim);
}

/**
 * Scores candidates using genre affinity + TMDB quality + keyword/seed source boost,
 * then applies Maximal Marginal Relevance (MMR) for relevance + diversity.
 */
export function scoreAndDiversifyWithMMR(
  candidates: { item: TmdbSearchResult; sourceBoost: number }[],
  profile: WeightedTasteProfile,
  lambda: number = 0.72,
  limit: number = 24
): TmdbSearchResult[] {
  if (candidates.length === 0) return [];

  const maxGenreWeight = Math.max(
    1,
    ...Array.from(profile.genreIdWeights.values()).map((v) => Math.abs(v))
  );

  const scored = candidates.map(({ item, sourceBoost }) => {
    let genreAffinity = 0;
    for (const gid of item.genreIds) {
      genreAffinity += (profile.genreIdWeights.get(gid) || 0) / maxGenreWeight;
    }
    if (item.genreIds.length > 0) {
      genreAffinity = genreAffinity / Math.sqrt(item.genreIds.length);
    }

    const qualityScore = Math.max(0, (item.voteAverage - 6.0) / 4.0);
    const totalScore = genreAffinity * 1.4 + qualityScore * 0.9 + sourceBoost;
    return { item, score: totalScore };
  });

  const minScore = Math.min(...scored.map((s) => s.score));
  const maxScore = Math.max(...scored.map((s) => s.score));
  const span = Math.max(0.001, maxScore - minScore);

  const pool = scored.map((s) => ({
    item: s.item,
    normScore: (s.score - minScore) / span,
  }));

  const selected: TmdbSearchResult[] = [];
  const remaining = [...pool];

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const maxSim =
        selected.length === 0
          ? 0
          : Math.max(...selected.map((s) => candidateSimilarity(cand.item, s)));
      const mmr = lambda * cand.normScore - (1 - lambda) * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    selected.push(remaining[bestIdx].item);
    remaining.splice(bestIdx, 1);
  }

  return selected;
}

export async function runTasteEngineRecommendations(
  vault: VaultDatabase,
  options: {
    seeds: { tmdbId: number; tmdbType: 'movie' | 'tv'; title: string }[];
    mediaType?: DiscoverMediaFilter;
    genreId?: number | null;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<{
  items: TmdbSearchResult[];
  profile: WeightedTasteProfile;
  keywords: TmdbKeyword[];
}> {
  const profile = computeWeightedTasteProfile(vault);
  const mediaType = options.mediaType ?? 'all';
  const genreId = options.genreId ?? null;
  const page = options.page ?? 1;
  const limit = options.limit ?? 24;

  const keywords = await resolveTopTasteKeywords(vault, profile, signal);
  const topKwIds = keywords.slice(0, 5).map((k) => k.id);

  const seedFetch = fetchTmdbPersonalizedPicks(
    vault.preferences,
    options.seeds,
    signal,
    { mediaType, genreId, page }
  );

  const kwBatches: Promise<TmdbSearchResult[]>[] = [];
  if (topKwIds.length > 0 && genreId === null && mediaType !== 'anime') {
    if (mediaType === 'movie' || mediaType === 'all') {
      kwBatches.push(
        fetchTmdbDiscoverByKeywords(vault.preferences, topKwIds, 'movie', page, signal)
      );
    }
    if (mediaType === 'tv' || mediaType === 'all') {
      kwBatches.push(
        fetchTmdbDiscoverByKeywords(vault.preferences, topKwIds, 'tv', page, signal)
      );
    }
  }

  const [seedResults, ...kwResults] = await Promise.allSettled([
    seedFetch,
    ...kwBatches,
  ]);

  const merged = new Map<string, { item: TmdbSearchResult; sourceBoost: number }>();

  const matchesFilter = (item: TmdbSearchResult) => {
    if (mediaType !== 'all' && item.category !== mediaType) return false;
    if (genreId !== null) {
      const match = DISCOVER_GENRES.find((g) => g.id === genreId);
      const validIds = [genreId, match?.tvId].filter(Boolean) as number[];
      if (!item.genreIds.some((gid) => validIds.includes(gid))) return false;
    }
    return true;
  };

  if (seedResults.status === 'fulfilled') {
    for (const item of seedResults.value) {
      const key = `${item.tmdbType}-${item.tmdbId}`;
      if (profile.libraryKeys.has(key) || profile.dislikedKeys.has(key)) continue;
      if (!matchesFilter(item)) continue;
      merged.set(key, { item, sourceBoost: 0.35 });
    }
  }

  for (const res of kwResults) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const key = `${item.tmdbType}-${item.tmdbId}`;
      if (profile.libraryKeys.has(key) || profile.dislikedKeys.has(key)) continue;
      if (!matchesFilter(item)) continue;
      const existing = merged.get(key);
      if (existing) {
        existing.sourceBoost += 0.3;
      } else {
        merged.set(key, { item, sourceBoost: 0.25 });
      }
    }
  }

  const items = scoreAndDiversifyWithMMR(
    Array.from(merged.values()),
    profile,
    0.72,
    limit
  );

  return { items, profile, keywords };
}
