import { invoke } from '@tauri-apps/api/core';

export const EXTERNAL_LINKS = {
  tmdbApi: 'https://www.themoviedb.org/settings/api',
  googleAiStudio: 'https://aistudio.google.com/apikey',
} as const;

export async function openExternalUrl(url: string): Promise<void> {
  const isTauri =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

  if (isTauri) {
    try {
      await invoke('open_external_url', { url });
      return;
    } catch {
      // Fallback to browser window.open
    }
  }

  window.open(url, '_blank', 'noopener,noreferrer');
}
