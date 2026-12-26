import { invoke } from '@tauri-apps/api/core';
import {
  AiFeedbackEntry,
  AiGatewayConfig,
  LibraryItem,
  UserPreferences,
  VaultDatabase,
  WatchLogEntry,
} from '../types/media';
import {
  getHighestWatchedEpisode,
  hasReleasedEpisodesLeft,
  makeEpisodeMapKey,
  normalizeToFiveStarScale,
  todayIsoDate,
} from '../utils/format';
import { scheduleAutoBackup } from './backup';

const LOCAL_STORAGE_KEY = 'dotwatcher_vault_v1';

export const DEFAULT_AI_CONFIG: AiGatewayConfig = {
  provider: 'ollama',
  endpointUrl: 'http://localhost:11434',
  apiKey: '',
  model: '',
  temperature: 0.7,
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  tmdbApiKey: '',
  tmdbLanguage: 'es-MX',
  tmdbRegion: 'AR',
  myStreamingProviders: [],
  profileName: 'Mi Perfil',
  profileAvatar: 'D',
  hideSpoilers: false,
  theme: 'dark',
  accent: 'cobalt',
  gridDensity: 'comfortable',
  customLists: [],
  aiConfig: DEFAULT_AI_CONFIG,
  onboardingCompleted: false,
};

const LEGACY_SEED_IDS = new Set([
  'tv-1396',
  'anime-37854',
  'movie-843',
  'movie-693134',
]);

const LEGACY_SEED_LOG_IDS = new Set(['log-1', 'log-2', 'log-3']);

export function createInitialVault(): VaultDatabase {
  return {
    version: 1,
    preferences: DEFAULT_PREFERENCES,
    library: [],
    history: [],
    aiFeedback: [],
  };
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export async function loadVaultFromDisk(): Promise<{
  vault: VaultDatabase;
  storagePath: string;
}> {
  if (isTauriRuntime()) {
    try {
      const [rawJson, path] = await Promise.all([
        invoke<string | null>('load_vault'),
        invoke<string>('get_vault_path'),
      ]);
      if (rawJson) {
        const parsed = JSON.parse(rawJson) as Partial<VaultDatabase>;
        const cleaned = normalizeVault(parsed);
        await invoke('save_vault', {
          payload: JSON.stringify(cleaned, null, 2),
        });
        return {
          vault: cleaned,
          storagePath: path,
        };
      }
      const initial = createInitialVault();
      await invoke('save_vault', { payload: JSON.stringify(initial, null, 2) });
      return { vault: initial, storagePath: path };
    } catch (err) {
      console.warn('Fallback a localStorage tras error en Tauri invoke:', err);
    }
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const cleaned = normalizeVault(JSON.parse(raw));
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cleaned));
      return {
        vault: cleaned,
        storagePath: 'app_data_dir/dotwatcher_vault.json (Modo WebView Local)',
      };
    }
  } catch {
    // ignore storage read error
  }

  const initial = createInitialVault();
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(initial));
  } catch {
    // ignore
  }
  return {
    vault: initial,
    storagePath: 'app_data_dir/dotwatcher_vault.json',
  };
}

let pendingSaveTimer: number | null = null;
let latestPendingVault: VaultDatabase | null = null;

async function persistVaultNow(vault: VaultDatabase): Promise<void> {
  const payload = JSON.stringify(vault, null, 2);
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, payload);
  } catch {
    // ignore quota errors
  }

  if (isTauriRuntime()) {
    try {
      await invoke('save_vault', { payload });
      scheduleAutoBackup();
    } catch (err) {
      console.error('Error guardando archivo en Tauri:', err);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (latestPendingVault) {
      const toFlush = latestPendingVault;
      latestPendingVault = null;
      if (pendingSaveTimer !== null) {
        window.clearTimeout(pendingSaveTimer);
        pendingSaveTimer = null;
      }
      void persistVaultNow(toFlush);
    }
  });
}

export async function saveVaultToDisk(vault: VaultDatabase): Promise<void> {
  latestPendingVault = vault;
  if (pendingSaveTimer !== null) {
    window.clearTimeout(pendingSaveTimer);
  }
  pendingSaveTimer = window.setTimeout(() => {
    pendingSaveTimer = null;
    const target = latestPendingVault;
    latestPendingVault = null;
    if (target) {
      void persistVaultNow(target);
    }
  }, 280);
}

export function normalizeVault(raw: Partial<VaultDatabase>): VaultDatabase {
  const rawLib: LibraryItem[] = Array.isArray(raw.library) ? raw.library : [];
  const rawHist: WatchLogEntry[] = Array.isArray(raw.history)
    ? raw.history
    : [];

  // Strip out any legacy hardcoded seed items that had no real posterPath
  // and normalize ratings to the 0.5..5.0 scale
  const cleanedLibrary = rawLib
    .filter((item) => !(LEGACY_SEED_IDS.has(item.id) && !item.posterPath))
    .map((item) => {
      const normalizedRating = normalizeToFiveStarScale(item.personalRating);
      const isRatedWhilePlanned =
        normalizedRating !== null && item.status === 'planned';
      const today = todayIsoDate();
      const watchedMapCount = Object.values(
        item.watchedEpisodesMap || {}
      ).filter(Boolean).length;
      const hasUnwatchedNewEpisodes =
        item.tmdbType === 'tv' &&
        item.status === 'completed' &&
        watchedMapCount > 0 &&
        hasReleasedEpisodesLeft(item, today);
      const highestWatched =
        item.tmdbType === 'tv'
          ? getHighestWatchedEpisode(item.watchedEpisodesMap)
          : null;
      const currentKey = makeEpisodeMapKey(
        item.currentSeason || 1,
        item.currentEpisode || 0
      );
      const shouldSyncCurrentEp =
        highestWatched !== null && !item.watchedEpisodesMap?.[currentKey];
      return {
        ...item,
        personalRating: normalizedRating,
        currentSeason: shouldSyncCurrentEp
          ? highestWatched.season
          : item.currentSeason,
        currentEpisode: shouldSyncCurrentEp
          ? highestWatched.episode
          : item.currentEpisode,
        status: isRatedWhilePlanned
          ? ('completed' as const)
          : hasUnwatchedNewEpisodes
          ? ('watching' as const)
          : item.status,
        completedAt: isRatedWhilePlanned
          ? item.completedAt || item.lastUpdatedAt || item.addedAt
          : hasUnwatchedNewEpisodes
          ? null
          : item.completedAt,
      };
    });
  const cleanedHistory = rawHist
    .filter(
      (entry) =>
        !LEGACY_SEED_LOG_IDS.has(entry.id) &&
        !LEGACY_SEED_IDS.has(entry.mediaId)
    )
    .map((entry) => ({
      ...entry,
      ratingSnapshot: normalizeToFiveStarScale(entry.ratingSnapshot),
    }));

  const hasExistingSetup =
    Boolean(raw.preferences?.tmdbApiKey?.trim()) || cleanedLibrary.length > 0;

  return {
    version: 1,
    preferences: {
      ...DEFAULT_PREFERENCES,
      ...(raw.preferences || {}),
      onboardingCompleted:
        typeof raw.preferences?.onboardingCompleted === 'boolean'
          ? raw.preferences.onboardingCompleted
          : hasExistingSetup,
      customLists: Array.isArray(raw.preferences?.customLists)
        ? raw.preferences!.customLists
        : DEFAULT_PREFERENCES.customLists,
      myStreamingProviders: Array.isArray(
        raw.preferences?.myStreamingProviders
      )
        ? raw.preferences!.myStreamingProviders.filter(
            (id): id is number => typeof id === 'number' && Number.isFinite(id)
          )
        : DEFAULT_PREFERENCES.myStreamingProviders,
      aiConfig: {
        ...DEFAULT_AI_CONFIG,
        ...(raw.preferences?.aiConfig || {}),
      },
    },
    library: cleanedLibrary,
    history: cleanedHistory,
    aiFeedback: Array.isArray(raw.aiFeedback)
      ? raw.aiFeedback.filter(
          (f): f is AiFeedbackEntry =>
            Boolean(f && typeof f.mediaKey === 'string' && (f.vote === 'like' || f.vote === 'dislike'))
        )
      : [],
  };
}
