import { LibraryItem, MediaCategory, WatchStatus } from '../types/media';

export function formatEpisodeCode(season: number, episode: number): string {
  const s = String(Math.max(1, season)).padStart(2, '0');
  const e = String(Math.max(0, episode)).padStart(2, '0');
  return `S${s}·E${e}`;
}

export function makeEpisodeMapKey(season: number, episode: number): string {
  const s = String(Math.max(1, season)).padStart(2, '0');
  const e = String(Math.max(1, episode)).padStart(2, '0');
  return `S${s}E${e}`;
}

export function getHighestWatchedEpisode(
  watchedEpisodesMap?: Record<string, boolean>
): { season: number; episode: number } | null {
  if (!watchedEpisodesMap) return null;
  let best: { season: number; episode: number } | null = null;
  for (const [key, watched] of Object.entries(watchedEpisodesMap)) {
    if (!watched) continue;
    const match = /^S(\d+)E(\d+)$/i.exec(key);
    if (!match) continue;
    const season = Number(match[1]);
    const episode = Number(match[2]);
    if (
      !best ||
      season > best.season ||
      (season === best.season && episode > best.episode)
    ) {
      best = { season, episode };
    }
  }
  return best;
}

export function getNextEpisodeToWatch(item: LibraryItem): {
  season: number;
  episode: number;
} {
  const currentSeason = item.currentSeason || 1;
  const currentSeasonObj = item.seasons.find(
    (s) => s.seasonNumber === currentSeason
  );
  const maxEpInCurrentSeason =
    currentSeasonObj?.episodeCount || item.totalEpisodes || 12;

  let nextSeason = currentSeason;
  let nextEp = (item.currentEpisode || 0) + 1;

  if (nextEp > maxEpInCurrentSeason) {
    const followingSeason = item.seasons.find(
      (s) => s.seasonNumber === nextSeason + 1
    );
    if (followingSeason) {
      nextSeason = followingSeason.seasonNumber;
      nextEp = 1;
    } else {
      nextEp = maxEpInCurrentSeason;
    }
  }

  return { season: nextSeason, episode: nextEp };
}

export function countWatchedEpisodes(item: LibraryItem): number {
  if (item.tmdbType === 'movie') {
    return item.status === 'completed' ? 1 : 0;
  }
  const mapCount = Object.values(item.watchedEpisodesMap || {}).filter(
    Boolean
  ).length;
  if (mapCount > 0) return mapCount;
  return item.currentEpisode;
}

export function calculateProgressPercent(item: LibraryItem): number {
  if (item.tmdbType === 'movie') {
    return item.status === 'completed' ? 100 : 0;
  }
  const total = Math.max(1, item.totalEpisodes || 1);
  const watched = countWatchedEpisodes(item);
  return Math.min(100, Math.round((watched / total) * 100));
}

export interface SeasonProgressSlice {
  seasonNumber: number;
  name: string;
  watched: number;
  total: number;
  completed: boolean;
  isCurrent: boolean;
  percent: number;
}

export interface SeriesProgressSummary {
  seasons: SeasonProgressSlice[];
  nextSeason: number;
  nextEpisode: number;
  currentSeasonWatched: number;
  currentSeasonTotal: number;
  remainingInSeason: number;
  totalWatched: number;
  totalEpisodes: number;
  totalRemaining: number;
  totalPercent: number;
}

export function getSeriesProgressSummary(
  item: LibraryItem
): SeriesProgressSummary {
  const next = getNextEpisodeToWatch(item);
  const map = item.watchedEpisodesMap || {};
  const hasMapEntries = Object.values(map).some(Boolean);

  const rawSeasons =
    item.seasons && item.seasons.length > 0
      ? item.seasons
      : Array.from({ length: Math.max(1, item.totalSeasons || 1) }, (_, idx) => {
          const count = Math.max(
            1,
            Math.round((item.totalEpisodes || 12) / Math.max(1, item.totalSeasons || 1))
          );
          return {
            seasonNumber: idx + 1,
            name: `Temporada ${idx + 1}`,
            episodeCount: count,
          };
        });

  const seasons: SeasonProgressSlice[] = rawSeasons.map((s) => {
    const total = Math.max(1, s.episodeCount || 1);
    let watched = 0;
    if (hasMapEntries) {
      for (let ep = 1; ep <= total; ep++) {
        if (map[makeEpisodeMapKey(s.seasonNumber, ep)]) watched++;
      }
    } else if (s.seasonNumber < (item.currentSeason || 1)) {
      watched = total;
    } else if (s.seasonNumber === (item.currentSeason || 1)) {
      watched = Math.min(total, item.currentEpisode || 0);
    }

    const completed = watched >= total;
    return {
      seasonNumber: s.seasonNumber,
      name: s.name || `Temporada ${s.seasonNumber}`,
      watched,
      total,
      completed,
      isCurrent: s.seasonNumber === next.season,
      percent: Math.min(100, Math.round((watched / total) * 100)),
    };
  });

  const currentSlice =
    seasons.find((s) => s.seasonNumber === next.season) || seasons[0];
  const sumSeasonEps = seasons.reduce((acc, s) => acc + s.total, 0);
  const sumSeasonWatched = seasons.reduce((acc, s) => acc + s.watched, 0);
  const totalEpisodes = Math.max(1, item.totalEpisodes || sumSeasonEps);
  const totalWatched = Math.min(
    totalEpisodes,
    hasMapEntries ? countWatchedEpisodes(item) : sumSeasonWatched
  );
  const totalRemaining = Math.max(0, totalEpisodes - totalWatched);
  const currentSeasonWatched = currentSlice?.watched ?? 0;
  const currentSeasonTotal = currentSlice?.total ?? 1;
  const remainingInSeason = Math.max(0, currentSeasonTotal - currentSeasonWatched);

  return {
    seasons,
    nextSeason: next.season,
    nextEpisode: next.episode,
    currentSeasonWatched,
    currentSeasonTotal,
    remainingInSeason,
    totalWatched,
    totalEpisodes,
    totalRemaining,
    totalPercent: Math.min(100, Math.round((totalWatched / totalEpisodes) * 100)),
  };
}

export function getStatusLabel(status: WatchStatus): string {
  switch (status) {
    case 'watching':
      return 'Viendo';
    case 'planned':
      return 'Por ver';
    case 'completed':
      return 'Vista';
    case 'dropped':
      return 'Dejada';
  }
}

export function getCategoryLabel(category: MediaCategory): string {
  switch (category) {
    case 'movie':
      return 'Película';
    case 'tv':
      return 'Serie';
    case 'anime':
      return 'Anime';
  }
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Normalizes any stored rating (including legacy 6..10 scores) into the 0.5..5.0 scale
 * in 0.5 increments.
 */
export function normalizeToFiveStarScale(
  rating: number | null | undefined
): number | null {
  if (rating === null || rating === undefined || Number.isNaN(rating)) {
    return null;
  }
  const scaled = rating > 5 ? rating / 2 : rating;
  const roundedHalf = Math.round(scaled * 2) / 2;
  return Math.min(5, Math.max(0.5, roundedHalf));
}

export function formatStarScore(rating: number | null | undefined): string {
  const norm = normalizeToFiveStarScale(rating);
  if (norm === null) return '—';
  return Number.isInteger(norm) ? `${norm}.0` : `${norm.toFixed(1)}`;
}

/** Converts TMDB's 0–10 voteAverage into the unified 0–5 star scale. */
export function formatTmdbFiveStar(voteAverage: number): string {
  const scaled = Math.max(0, Math.min(5, voteAverage / 2));
  return scaled.toFixed(1);
}

export function isSeasonReleased(
  season: { seasonNumber: number; episodeCount: number; airDate?: string },
  today: string = todayIsoDate()
): boolean {
  if (season.airDate && season.airDate > today) return false;
  if (!season.airDate && season.seasonNumber > 1 && season.episodeCount <= 1) {
    return false;
  }
  return true;
}

export function hasReleasedEpisodesLeft(
  item: LibraryItem,
  today: string = todayIsoDate()
): boolean {
  if (item.tmdbType !== 'tv') return true;
  if (!item.seasons || item.seasons.length === 0) {
    const watched = Object.values(item.watchedEpisodesMap || {}).filter(Boolean).length;
    return item.totalEpisodes === 0 || watched < item.totalEpisodes;
  }
  const map = item.watchedEpisodesMap || {};
  for (const s of item.seasons) {
    if (!isSeasonReleased(s, today)) continue;
    for (let ep = 1; ep <= s.episodeCount; ep++) {
      if (!map[makeEpisodeMapKey(s.seasonNumber, ep)]) {
        return true;
      }
    }
  }
  return false;
}

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_:.,·'’"()[\]]+/g, '')
    .replace(/\s+/g, '');
}

export function matchesFuzzyQuery(
  query: string,
  ...candidates: (string | undefined | null)[]
): boolean {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return true;
  const qTokens = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[\s\-_:.,]+/)
    .filter(Boolean);

  for (const cand of candidates) {
    if (!cand) continue;
    const cNorm = normalizeSearchText(cand);
    if (cNorm.includes(qNorm)) return true;

    const cPlain = cand
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (qTokens.length > 0 && qTokens.every((t) => cPlain.includes(t))) {
      return true;
    }

    // Subsequence fallback for minor typos (e.g. "avngers" -> "avengers")
    if (qNorm.length >= 4) {
      let qi = 0;
      for (let ci = 0; ci < cNorm.length && qi < qNorm.length; ci++) {
        if (cNorm[ci] === qNorm[qi]) qi++;
      }
      if (qi === qNorm.length) return true;
    }
  }
  return false;
}
