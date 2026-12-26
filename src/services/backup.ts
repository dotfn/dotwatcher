import { invoke } from '@tauri-apps/api/core';
import type { VaultDatabase } from '../types/media';
import { todayIsoDate } from '../utils/format';

export interface BackupFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: number | null;
  managed: boolean;
}

export interface BackupStatus {
  enabled: boolean;
  folder: string;
  folderIsDefault: boolean;
  defaultFolder: string;
  folderExists: boolean;
  retention: number;
  lastBackupAt: number | null;
  lastBackupFile: string | null;
  lastError: string | null;
  backups: BackupFileInfo[];
}

export type BackupOutcome =
  | 'written'
  | 'unchanged'
  | 'disabled'
  | 'skippedForeign';

export interface BackupRunResult {
  outcome: BackupOutcome;
  file: string | null;
  status: BackupStatus;
}

export const DEFAULT_BACKUP_RETENTION = 30;
const AUTO_BACKUP_DEBOUNCE_MS = 15_000;

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

type StatusListener = (status: BackupStatus) => void;
const listeners = new Set<StatusListener>();

/** Lets the Settings panel reflect automatic backups as they happen. */
export function subscribeBackupStatus(listener: StatusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(status: BackupStatus) {
  listeners.forEach((l) => l(status));
}

export async function getBackupStatus(): Promise<BackupStatus> {
  return invoke<BackupStatus>('backup_get_status');
}

export async function updateBackupConfig(config: {
  enabled: boolean;
  folder: string | null;
  retention: number;
}): Promise<BackupStatus> {
  const status = await invoke<BackupStatus>('backup_update_config', config);
  emit(status);
  return status;
}

export async function runBackup(manual: boolean): Promise<BackupRunResult> {
  const result = await invoke<BackupRunResult>('backup_run', {
    today: todayIsoDate(),
    manual,
  });
  emit(result.status);
  return result;
}

let autoTimer: number | null = null;

/**
 * Called after every successful vault save. Debounced so a burst of edits
 * produces a single write to the synced folder. The Rust side skips the
 * write when backups are off or the content did not change.
 */
export function scheduleAutoBackup(delayMs = AUTO_BACKUP_DEBOUNCE_MS): void {
  if (!isTauriRuntime()) return;
  if (autoTimer !== null) {
    window.clearTimeout(autoTimer);
  }
  autoTimer = window.setTimeout(() => {
    autoTimer = null;
    runBackup(false).catch((err) => {
      console.warn('Respaldo automático falló:', err);
      getBackupStatus().then(emit).catch(() => undefined);
    });
  }, delayMs);
}

export async function readBackupFile(path: string): Promise<string> {
  return invoke<string>('backup_read_file', { path });
}

export async function createRestorePoint(vault: VaultDatabase): Promise<string> {
  return invoke<string>('backup_create_restore_point', {
    payload: JSON.stringify(vault, null, 2),
  });
}

export interface BackupPreview {
  vault: Partial<VaultDatabase>;
  items: number;
  historyEntries: number;
  lastActivity: string | null;
}

const TMDB_TYPES = new Set(['movie', 'tv']);
const STATUSES = new Set(['watching', 'planned', 'completed', 'dropped']);

/**
 * Validates that a file is a DotWatcher vault before anything is replaced.
 * Throws a user-facing Spanish message on the first problem found.
 */
export function validateBackupPayload(raw: string): BackupPreview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El archivo no tiene el formato de un respaldo de DotWatcher.');
  }
  const data = parsed as Record<string, unknown>;

  if (typeof data.version !== 'number' || data.version > 1) {
    throw new Error(
      typeof data.version === 'number'
        ? `Este respaldo es de una versión más nueva (v${data.version}) de DotWatcher.`
        : 'Falta la versión del respaldo; no parece un archivo de DotWatcher.'
    );
  }
  if (!Array.isArray(data.library)) {
    throw new Error('El respaldo no contiene una biblioteca.');
  }
  if (data.history !== undefined && !Array.isArray(data.history)) {
    throw new Error('El historial del respaldo está dañado.');
  }
  if (
    data.preferences !== undefined &&
    (typeof data.preferences !== 'object' || data.preferences === null)
  ) {
    throw new Error('Las preferencias del respaldo están dañadas.');
  }

  data.library.forEach((item, idx) => {
    const it = item as Record<string, unknown> | null;
    const ok =
      it &&
      typeof it === 'object' &&
      typeof it.id === 'string' &&
      typeof it.tmdbId === 'number' &&
      typeof it.title === 'string' &&
      TMDB_TYPES.has(String(it.tmdbType)) &&
      STATUSES.has(String(it.status));
    if (!ok) {
      throw new Error(
        `La obra #${idx + 1} de la biblioteca está incompleta o dañada.`
      );
    }
  });

  const history = (data.history as Array<Record<string, unknown>>) || [];
  const lastActivity =
    history
      .map((h) => (typeof h?.watchedAt === 'string' ? h.watchedAt : ''))
      .filter(Boolean)
      .sort()
      .pop() || null;

  return {
    vault: data as Partial<VaultDatabase>,
    items: data.library.length,
    historyEntries: history.length,
    lastActivity,
  };
}

/**
 * Backups never carry API keys. When restoring, keep the keys the user
 * already has configured instead of wiping them.
 */
export function mergeRestoredSecrets(
  restored: Partial<VaultDatabase>,
  current: VaultDatabase
): Partial<VaultDatabase> {
  const prefs = restored.preferences;
  if (!prefs) {
    return { ...restored, preferences: current.preferences };
  }
  return {
    ...restored,
    preferences: {
      ...prefs,
      tmdbApiKey: prefs.tmdbApiKey?.trim()
        ? prefs.tmdbApiKey
        : current.preferences.tmdbApiKey,
      aiConfig: {
        ...(current.preferences.aiConfig || {}),
        ...(prefs.aiConfig || {}),
        apiKey: prefs.aiConfig?.apiKey?.trim()
          ? prefs.aiConfig.apiKey
          : current.preferences.aiConfig?.apiKey || '',
      } as VaultDatabase['preferences']['aiConfig'],
    },
  };
}
