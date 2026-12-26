import { create } from 'zustand';
import {
  AiFeedbackEntry,
  LibraryItem,
  MediaCategory,
  TmdbSearchResult,
  UserPreferences,
  VaultDatabase,
  WatchLogEntry,
  WatchStatus,
} from '../types/media';
import type { AiRecommendationCard } from '../services/aiGateway';
import {
  createInitialVault,
  loadVaultFromDisk,
  normalizeVault,
  saveVaultToDisk,
} from '../services/vault';
import { scheduleAutoBackup } from '../services/backup';
import {
  countWatchedEpisodes,
  formatEpisodeCode,
  formatStarScore,
  getNextEpisodeToWatch,
  makeEpisodeMapKey,
  todayIsoDate,
} from '../utils/format';

export interface AiChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  recommendations?: AiRecommendationCard[];
  followUps?: string[];
  error?: boolean;
}

export type ActiveTab = 'library' | 'discover' | 'ai' | 'stats' | 'settings';
export type StatusFilter =
  | 'unwatched'
  | 'all'
  | WatchStatus
  | 'favorites';
export type CategoryFilter = 'all' | MediaCategory;
export type SortOrder = 'recent' | 'rating' | 'title' | 'year';

interface VaultStoreState {
  vault: VaultDatabase;
  storagePath: string;
  hydrated: boolean;

  // UI & Navigation state
  activeTab: ActiveTab;
  statusFilter: StatusFilter;
  categoryFilter: CategoryFilter;
  tagFilter: string;
  searchQuery: string;
  sortOrder: SortOrder;
  selectedItemId: string | null;
  previewTmdbResult: TmdbSearchResult | null;
  featuredIndex: number;
  aiChatMessages: AiChatMessageItem[];
  pendingAiPrompt: string | null;
  onboardingOpen: boolean;

  // Lifecycle
  hydrateVault: () => Promise<void>;

  // UI setters
  setActiveTab: (tab: ActiveTab) => void;
  setStatusFilter: (filter: StatusFilter) => void;
  setCategoryFilter: (filter: CategoryFilter) => void;
  setTagFilter: (tag: string) => void;
  setSearchQuery: (query: string) => void;
  setSortOrder: (order: SortOrder) => void;
  setSelectedItemId: (id: string | null) => void;
  setPreviewTmdbResult: (result: TmdbSearchResult | null) => void;
  setFeaturedIndex: (index: number) => void;
  setOnboardingOpen: (open: boolean) => void;
  resetFilters: () => void;
  appendAiChatMessage: (msg: AiChatMessageItem) => void;
  truncateAiChatFromIndex: (index: number) => void;
  clearAiChatMessages: () => void;
  openAiWithPrompt: (prompt: string) => void;
  clearPendingAiPrompt: () => void;
  setAiFeedback: (entry: Omit<AiFeedbackEntry, 'updatedAt'>) => void;

  // Vault Mutations (automatically persist to Tauri disk)
  updatePreferences: (nextPrefs: UserPreferences) => void;
  updateItem: (updated: LibraryItem, logAction?: string) => void;
  addItem: (newItem: LibraryItem, openModal?: boolean) => void;
  deleteItem: (id: string) => void;
  deleteLogEntry: (logId: string) => void;
  importVault: (imported: VaultDatabase) => void;

  // Domain Quick Actions
  incrementEpisode: (item: LibraryItem) => void;
  toggleFavorite: (item: LibraryItem) => void;
  toggleCompleted: (item: LibraryItem) => void;
  quickRateItem: (item: LibraryItem, rating: number | null) => void;
}

export const useVaultStore = create<VaultStoreState>((set, get) => ({
  vault: createInitialVault(),
  storagePath: 'Cargando…',
  hydrated: false,

  activeTab: 'library',
  statusFilter: 'unwatched',
  categoryFilter: 'all',
  tagFilter: 'all',
  searchQuery: '',
  sortOrder: 'recent',
  selectedItemId: null,
  previewTmdbResult: null,
  featuredIndex: 0,
  aiChatMessages: [],
  pendingAiPrompt: null,
  onboardingOpen: false,

  hydrateVault: async () => {
    const { vault: loaded, storagePath: path } = await loadVaultFromDisk();
    set({
      vault: loaded,
      storagePath: path,
      hydrated: true,
      onboardingOpen: !loaded.preferences.onboardingCompleted,
    });
    // Daily backup on launch (no-op when disabled or already up to date).
    scheduleAutoBackup(3_000);
  },

  setActiveTab: (activeTab) =>
    set({ activeTab, selectedItemId: null, previewTmdbResult: null }),
  setStatusFilter: (statusFilter) =>
    set({ statusFilter, selectedItemId: null, previewTmdbResult: null }),
  setCategoryFilter: (categoryFilter) =>
    set({ categoryFilter, selectedItemId: null, previewTmdbResult: null }),
  setTagFilter: (tagFilter) =>
    set({ tagFilter, selectedItemId: null, previewTmdbResult: null }),
  setSearchQuery: (searchQuery) =>
    set((state) => ({
      searchQuery,
      selectedItemId: null,
      previewTmdbResult: null,
      activeTab: state.activeTab !== 'library' ? 'library' : state.activeTab,
    })),
  setSortOrder: (sortOrder) => set({ sortOrder }),
  setSelectedItemId: (selectedItemId) =>
    set({ selectedItemId, previewTmdbResult: null }),
  setPreviewTmdbResult: (previewTmdbResult) =>
    set({ previewTmdbResult, selectedItemId: null }),
  setFeaturedIndex: (featuredIndex) => set({ featuredIndex }),
  setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),
  appendAiChatMessage: (msg) =>
    set((state) => ({ aiChatMessages: [...state.aiChatMessages, msg] })),
  truncateAiChatFromIndex: (index) =>
    set((state) => ({
      aiChatMessages: state.aiChatMessages.slice(0, Math.max(0, index)),
    })),
  clearAiChatMessages: () => set({ aiChatMessages: [] }),
  openAiWithPrompt: (prompt) =>
    set({
      activeTab: 'ai',
      selectedItemId: null,
      previewTmdbResult: null,
      pendingAiPrompt: prompt,
    }),
  clearPendingAiPrompt: () => set({ pendingAiPrompt: null }),
  setAiFeedback: (entry) => {
    const today = todayIsoDate();
    set((state) => {
      const current = state.vault.aiFeedback || [];
      const existing = current.find((f) => f.mediaKey === entry.mediaKey);
      const nextFeedback =
        existing && existing.vote === entry.vote
          ? current.filter((f) => f.mediaKey !== entry.mediaKey)
          : [
              { ...entry, updatedAt: today },
              ...current.filter((f) => f.mediaKey !== entry.mediaKey),
            ];
      const nextVault: VaultDatabase = {
        ...state.vault,
        aiFeedback: nextFeedback,
      };
      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }
      return { vault: nextVault };
    });
  },
  resetFilters: () =>
    set({
      statusFilter: 'unwatched',
      categoryFilter: 'all',
      tagFilter: 'all',
      searchQuery: '',
      selectedItemId: null,
      previewTmdbResult: null,
    }),

  updatePreferences: (nextPrefs) => {
    set((state) => {
      const nextVault: VaultDatabase = {
        ...state.vault,
        preferences: nextPrefs,
      };
      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }
      return { vault: nextVault };
    });
  },

  updateItem: (updated, logAction) => {
    const today = todayIsoDate();
    set((state) => {
      const existsInLib = state.vault.library.some((i) => i.id === updated.id);
      const nextLibrary = existsInLib
        ? state.vault.library.map((item) =>
            item.id === updated.id
              ? {
                  ...updated,
                  lastUpdatedAt: today,
                  completedAt:
                    updated.status === 'completed'
                      ? updated.completedAt || today
                      : updated.completedAt,
                }
              : item
          )
        : [
            {
              ...updated,
              addedAt: today,
              lastUpdatedAt: today,
              completedAt:
                updated.status === 'completed'
                  ? updated.completedAt || today
                  : updated.completedAt,
            },
            ...state.vault.library,
          ];

      let nextHistory = state.vault.history;
      if (logAction) {
        const entry: WatchLogEntry = {
          id: `log-${Date.now()}`,
          mediaId: updated.id,
          mediaTitle: updated.title,
          mediaCategory: updated.category,
          posterPath: updated.posterPath,
          actionLabel: logAction,
          watchedAt: today,
          ratingSnapshot: updated.personalRating,
        };
        nextHistory = [entry, ...state.vault.history];
      }

      const nextVault: VaultDatabase = {
        ...state.vault,
        library: nextLibrary,
        history: nextHistory,
      };
      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }
      return {
        vault: nextVault,
        ...(state.previewTmdbResult &&
        `${state.previewTmdbResult.tmdbType}-${state.previewTmdbResult.tmdbId}` ===
          updated.id
          ? { selectedItemId: updated.id, previewTmdbResult: null }
          : {}),
      };
    });
  },

  addItem: (newItem, openModal = false) => {
    const today = todayIsoDate();
    set((state) => {
      const exists = state.vault.library.some((i) => i.id === newItem.id);
      let nextVault: VaultDatabase;

      if (exists) {
        nextVault = {
          ...state.vault,
          library: state.vault.library.map((i) =>
            i.id === newItem.id ? { ...i, ...newItem, lastUpdatedAt: today } : i
          ),
        };
      } else {
        const entry: WatchLogEntry = {
          id: `log-${Date.now()}`,
          mediaId: newItem.id,
          mediaTitle: newItem.title,
          mediaCategory: newItem.category,
          posterPath: newItem.posterPath,
          actionLabel:
            newItem.status === 'completed'
              ? 'Vista'
              : newItem.status === 'watching'
              ? 'Empezada a ver'
              : 'Guardada por ver',
          watchedAt: today,
          ratingSnapshot: newItem.personalRating,
        };
        nextVault = {
          ...state.vault,
          library: [newItem, ...state.vault.library],
          history: [entry, ...state.vault.history],
        };
      }

      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }

      return {
        vault: nextVault,
        ...(openModal
          ? { activeTab: 'library' as ActiveTab, selectedItemId: newItem.id }
          : {}),
      };
    });
  },

  deleteItem: (id) => {
    set((state) => {
      const nextVault: VaultDatabase = {
        ...state.vault,
        library: state.vault.library.filter((i) => i.id !== id),
      };
      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }
      return {
        vault: nextVault,
        selectedItemId:
          state.selectedItemId === id ? null : state.selectedItemId,
      };
    });
  },

  deleteLogEntry: (logId) => {
    set((state) => {
      const nextVault: VaultDatabase = {
        ...state.vault,
        history: state.vault.history.filter((h) => h.id !== logId),
      };
      if (state.hydrated) {
        saveVaultToDisk(nextVault);
      }
      return { vault: nextVault };
    });
  },

  importVault: (imported) => {
    const normalized = normalizeVault(imported);
    set((state) => {
      if (state.hydrated) {
        saveVaultToDisk(normalized);
      }
      return { vault: normalized };
    });
  },

  incrementEpisode: (item) => {
    if (item.tmdbType !== 'tv') return;

    const { season: nextSeason, episode: nextEp } =
      getNextEpisodeToWatch(item);

    const epKey = makeEpisodeMapKey(nextSeason, nextEp);
    const nextMap = {
      ...(item.watchedEpisodesMap || {}),
      [epKey]: true,
    };

    const tempUpdated: LibraryItem = {
      ...item,
      currentSeason: nextSeason,
      currentEpisode: nextEp,
      watchedEpisodesMap: nextMap,
    };

    const watchedCount = countWatchedEpisodes(tempUpdated);
    const isFinished =
      item.totalEpisodes > 0 && watchedCount >= item.totalEpisodes;

    const finalUpdated: LibraryItem = {
      ...tempUpdated,
      status: isFinished
        ? 'completed'
        : item.status === 'planned' || item.status === 'completed'
        ? 'watching'
        : item.status,
      completedAt: isFinished
        ? todayIsoDate()
        : item.status === 'completed'
        ? null
        : item.completedAt,
    };

    get().updateItem(
      finalUpdated,
      `Visto ${formatEpisodeCode(nextSeason, nextEp)}`
    );
  },

  toggleFavorite: (item) => {
    get().updateItem({
      ...item,
      favorite: !item.favorite,
    });
  },

  toggleCompleted: (item) => {
    const isNowComplete = item.status !== 'completed';
    if (item.tmdbType === 'tv' && isNowComplete) {
      const nextMap = { ...(item.watchedEpisodesMap || {}) };
      const seasonsList =
        item.seasons.length > 0
          ? item.seasons
          : [
              {
                seasonNumber: 1,
                name: 'Temporada 1',
                episodeCount: item.totalEpisodes || 12,
              },
            ];
      for (const s of seasonsList) {
        for (let ep = 1; ep <= s.episodeCount; ep++) {
          nextMap[makeEpisodeMapKey(s.seasonNumber, ep)] = true;
        }
      }
      const lastS = seasonsList[seasonsList.length - 1];
      get().updateItem(
        {
          ...item,
          status: 'completed',
          currentSeason: lastS.seasonNumber,
          currentEpisode: lastS.episodeCount,
          watchedEpisodesMap: nextMap,
          completedAt: todayIsoDate(),
        },
        'Marcada como vista'
      );
      return;
    }

    get().updateItem(
      {
        ...item,
        status: isNowComplete ? 'completed' : 'watching',
        completedAt: isNowComplete ? todayIsoDate() : null,
      },
      isNowComplete ? 'Marcada como vista' : 'Reabierta en curso'
    );
  },

  quickRateItem: (item, rating) => {
    const isRated = rating !== null;
    get().updateItem(
      {
        ...item,
        personalRating: rating,
      },
      isRated ? `Calificada ★ ${formatStarScore(rating)}/5` : undefined
    );
  },
}));
