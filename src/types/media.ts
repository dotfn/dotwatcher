export type WatchStatus = 'watching' | 'planned' | 'completed' | 'dropped';

export type MediaCategory = 'movie' | 'tv' | 'anime';

export type ThemeMode = 'dark' | 'light';
export type AccentName = 'amber' | 'crimson' | 'emerald' | 'cobalt';
export type GridDensity = 'comfortable' | 'compact';

export type AiProviderType =
  | 'ollama'
  | 'lmstudio'
  | 'openai'
  | 'openrouter'
  | 'anthropic'
  | 'gemini'
  | 'custom';

export interface AiGatewayConfig {
  provider: AiProviderType;
  endpointUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
}

export interface SeasonMetadata {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate?: string;
  posterPath?: string | null;
}

export interface WatchLogEntry {
  id: string;
  mediaId: string;
  mediaTitle: string;
  mediaCategory: MediaCategory;
  posterPath?: string | null;
  actionLabel: string; // e.g. "Visto S01·E04", "Completada", "Revisión"
  watchedAt: string; // ISO date string YYYY-MM-DD or full ISO
  ratingSnapshot?: number | null;
}

export interface LibraryItem {
  id: string; // e.g., "movie-550" or "tv-1399"
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  category: MediaCategory; // movie, tv, or anime (auto-detected if animation + JP or manually chosen)
  title: string;
  originalTitle?: string;
  releaseYear: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  genres: string[];
  directors?: string[];
  cast?: string[];
  runtimeMinutes: number; // Movie duration or average episode duration

  // Tracking fields
  status: WatchStatus;
  personalRating: number | null; // 1 to 10 (supports 0.5 increments or integers)
  favorite: boolean;
  tags: string[]; // Custom lists / tags e.g. ["Sci-Fi", "Con amigos", "Clásicos"]
  notes: string;

  // Series / Anime episodic progress
  currentSeason: number;
  currentEpisode: number;
  totalSeasons: number;
  totalEpisodes: number;
  seasons: SeasonMetadata[];
  watchedEpisodesMap: Record<string, boolean>; // key: "S01E01" -> true

  // Dates
  addedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  lastUpdatedAt: string;
}

export interface UserPreferences {
  tmdbApiKey: string;
  tmdbLanguage: 'es-MX' | 'es-ES' | 'en-US' | 'ja-JP';
  tmdbRegion: 'AR' | 'MX' | 'ES' | 'US' | 'JP';
  myStreamingProviders: number[];
  profileName: string;
  profileAvatar: string; // Initials or monograph icon key
  hideSpoilers: boolean;
  theme: ThemeMode;
  accent: AccentName;
  gridDensity: GridDensity;
  customLists: string[];
  aiConfig?: AiGatewayConfig;
  onboardingCompleted?: boolean;
}

export interface AiFeedbackEntry {
  mediaKey: string;
  title: string;
  category: MediaCategory;
  vote: 'like' | 'dislike';
  updatedAt: string;
}

export interface VaultDatabase {
  version: number;
  preferences: UserPreferences;
  library: LibraryItem[];
  history: WatchLogEntry[];
  aiFeedback?: AiFeedbackEntry[];
}

export interface TmdbSearchResult {
  tmdbId: number;
  tmdbType: 'movie' | 'tv';
  category: MediaCategory;
  title: string;
  originalTitle: string;
  releaseYear: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  voteAverage: number;
  voteCount?: number;
  popularity?: number;
  originCountry: string[];
  genreIds: number[];
}
