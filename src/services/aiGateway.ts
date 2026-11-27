import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import {
  AiGatewayConfig,
  AiProviderType,
  TmdbSearchResult,
  VaultDatabase,
} from '../types/media';
import { fetchTmdbFullDetails, searchTmdbMulti } from './tmdb';
import {
  computeWeightedTasteProfile,
  resolveTopTasteKeywords,
  runTasteEngineRecommendations,
} from './tasteEngine';
import { DEFAULT_AI_CONFIG } from './vault';

export interface DetectedLocalProvider {
  provider: AiProviderType;
  label: string;
  endpointUrl: string;
  available: boolean;
  models: string[];
}

export interface OllamaPullProgress {
  model: string;
  status: string;
  completed?: number;
  total?: number;
}

export interface CuratedLocalModel {
  id: string;
  label: string;
  sizeLabel: string;
  description: string;
}

export const CURATED_OLLAMA_MODELS: CuratedLocalModel[] = [
  {
    id: 'qwen3:4b',
    label: 'Qwen 3 · 4B (Ligero)',
    sizeLabel: '~2.6 GB',
    description: 'Rápido, ideal para Macs de 8 GB RAM o respuestas instantáneas.',
  },
  {
    id: 'qwen3:8b',
    label: 'Qwen 3 · 8B (Equilibrado)',
    sizeLabel: '~5.2 GB',
    description: 'Excelente balance entre velocidad y criterio cinéfilo (16 GB RAM).',
  },
  {
    id: 'gemma3:12b',
    label: 'Gemma 3 · 12B (Cinéfilo)',
    sizeLabel: '~8.1 GB',
    description: 'Gran comprensión de matices, tono y recomendaciones en español.',
  },
  {
    id: 'qwen2.5:14b',
    label: 'Qwen 2.5 · 14B (Experto)',
    sizeLabel: '~9.0 GB',
    description: 'Muy sólido siguiendo JSON y conectando referencias (16–32 GB RAM).',
  },
];

export const AI_PROVIDER_DEFAULTS: Record<
  AiProviderType,
  {
    label: string;
    endpointUrl: string;
    needsKey: boolean;
    placeholderModel: string;
    recommendedModels: string[];
  }
> = {
  ollama: {
    label: 'Ollama (Local)',
    endpointUrl: 'http://127.0.0.1:11434',
    needsKey: false,
    placeholderModel: 'qwen3:8b',
    recommendedModels: [],
  },
  lmstudio: {
    label: 'LM Studio (Local)',
    endpointUrl: 'http://127.0.0.1:1234/v1',
    needsKey: false,
    placeholderModel: 'local-model',
    recommendedModels: [],
  },
  openai: {
    label: 'OpenAI (API)',
    endpointUrl: 'https://api.openai.com/v1',
    needsKey: true,
    placeholderModel: 'gpt-4o-mini',
    recommendedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  openrouter: {
    label: 'OpenRouter (Multi-modelo)',
    endpointUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    placeholderModel: 'anthropic/claude-3.5-sonnet',
    recommendedModels: [
      'anthropic/claude-3.5-sonnet',
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
    ],
  },
  anthropic: {
    label: 'Anthropic Claude (API)',
    endpointUrl: 'https://api.anthropic.com',
    needsKey: true,
    placeholderModel: 'claude-sonnet-4-20250514',
    recommendedModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
  },
  gemini: {
    label: 'Google Gemini (API)',
    endpointUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    placeholderModel: 'gemini-3.5-flash-lite',
    recommendedModels: [
      'gemini-3.5-flash-lite',
      'gemini-3.1-pro-preview',
    ],
  },
  custom: {
    label: 'OpenAI-Compatible (Custom)',
    endpointUrl: 'http://localhost:8080/v1',
    needsKey: false,
    placeholderModel: 'default',
    recommendedModels: [],
  },
};

export function inferProviderFromApiKey(rawKey: string): AiProviderType | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-')) return 'openai';
  return null;
}

export interface AiChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiRecommendationCard {
  title: string;
  originalTitle?: string;
  year?: string;
  type: 'movie' | 'tv';
  reason: string;
  tmdb?: TmdbSearchResult;
  alreadyInLibrary?: boolean;
}

export interface AiRecommenderResult {
  reply: string;
  reasoning?: string;
  recommendations: AiRecommendationCard[];
  followUps?: string[];
}

export interface AiGatewayChatResponse {
  content: string;
  reasoning?: string | null;
}

export interface AiStreamProgress {
  phase: 'thinking' | 'answering' | 'resolving_tmdb';
  liveReasoning: string;
  liveContent: string;
}

interface AiStreamChunkEvent {
  streamId: string;
  kind: 'reasoning' | 'content' | 'done' | 'error';
  delta?: string;
  error?: string;
}

export interface TasteProfileSummary {
  totalLibrary: number;
  favoritesCount: number;
  topGenres: string[];
  promptText: string;
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export function resolveAiConfig(raw?: AiGatewayConfig): AiGatewayConfig {
  return {
    ...DEFAULT_AI_CONFIG,
    ...(raw || {}),
  };
}

export async function detectLocalAiProviders(): Promise<DetectedLocalProvider[]> {
  if (isTauriRuntime()) {
    return invoke<DetectedLocalProvider[]>('detect_local_ai_providers');
  }
  return [
    {
      provider: 'ollama',
      label: 'Ollama (Local)',
      endpointUrl: 'http://127.0.0.1:11434',
      available: false,
      models: [],
    },
    {
      provider: 'lmstudio',
      label: 'LM Studio (Local)',
      endpointUrl: 'http://127.0.0.1:1234/v1',
      available: false,
      models: [],
    },
  ];
}

const NON_CHAT_MODEL_PATTERN =
  /(embedding|aqa|imagen|veo|audio|tts|-image|computer-use|deep-research|robotics|whisper|dall-e|moderation)/i;

export async function listAiModels(config: AiGatewayConfig): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const raw = await invoke<string[]>('ai_gateway_list_models', {
    provider: config.provider,
    endpointUrl: config.endpointUrl,
    apiKey: config.apiKey,
  });

  const cleaned = raw
    .map((m) => (config.provider === 'gemini' ? m.replace(/^models\//, '') : m))
    .filter((m) => !NON_CHAT_MODEL_PATTERN.test(m));

  const unique = Array.from(new Set(cleaned));
  if (config.provider === 'gemini') {
    const geminiChat = unique.filter((m) => m.startsWith('gemini-'));
    return geminiChat.length > 0 ? geminiChat : unique;
  }
  return unique;
}

export async function pullOllamaModel(
  endpointUrl: string,
  model: string,
  onProgress: (progress: OllamaPullProgress) => void
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('La descarga directa de modelos requiere la app de escritorio.');
  }
  let unlisten: UnlistenFn | null = null;
  try {
    unlisten = await listen<OllamaPullProgress>('ai-pull-progress', (event) => {
      if (event.payload.model === model) {
        onProgress(event.payload);
      }
    });
    await invoke('ollama_pull_model', { endpointUrl, model });
  } finally {
    if (unlisten) unlisten();
  }
}

export async function sendAiGatewayChat(
  config: AiGatewayConfig,
  messages: AiChatTurn[],
  options?: { jsonMode?: boolean }
): Promise<AiGatewayChatResponse> {
  if (!isTauriRuntime()) {
    throw new Error('El AI Gateway requiere ejecutar DotWatcher como app Tauri.');
  }
  return invoke<AiGatewayChatResponse>('ai_gateway_chat', {
    request: {
      provider: config.provider,
      endpointUrl: config.endpointUrl,
      apiKey: config.apiKey,
      model: config.model,
      messages,
      temperature: config.temperature ?? 0.7,
      jsonMode: options?.jsonMode ?? false,
    },
  });
}

export async function sendAiGatewayChatStream(
  config: AiGatewayConfig,
  messages: AiChatTurn[],
  options: {
    jsonMode?: boolean;
    onChunk?: (state: { liveReasoning: string; liveContent: string; phase: 'thinking' | 'answering' }) => void;
  }
): Promise<AiGatewayChatResponse> {
  if (!isTauriRuntime()) {
    throw new Error('El AI Gateway requiere ejecutar DotWatcher como app Tauri.');
  }
  const streamId = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let liveReasoning = '';
  let liveContent = '';
  let unlisten: UnlistenFn | null = null;

  try {
    unlisten = await listen<AiStreamChunkEvent>('ai-chat-stream', (event) => {
      const payload = event.payload;
      if (payload.streamId !== streamId) return;
      if (payload.kind === 'reasoning' && payload.delta) {
        liveReasoning += payload.delta;
        options.onChunk?.({ liveReasoning, liveContent, phase: 'thinking' });
      } else if (payload.kind === 'content' && payload.delta) {
        liveContent += payload.delta;
        options.onChunk?.({ liveReasoning, liveContent, phase: 'answering' });
      }
    });

    return await invoke<AiGatewayChatResponse>('ai_gateway_chat_stream', {
      streamId,
      request: {
        provider: config.provider,
        endpointUrl: config.endpointUrl,
        apiKey: config.apiKey,
        model: config.model,
        messages,
        temperature: config.temperature ?? 0.6,
        jsonMode: options.jsonMode ?? false,
      },
    });
  } finally {
    if (unlisten) unlisten();
  }
}

export function buildTasteProfile(vault: VaultDatabase): TasteProfileSummary {
  const { library, history } = vault;
  const genreCounts = new Map<string, number>();

  for (const item of library) {
    if (item.status === 'dropped') continue;
    const weight = item.favorite
      ? 3
      : item.personalRating && item.personalRating >= 4
      ? 2
      : 1;
    for (const g of item.genres) {
      genreCounts.set(g, (genreCounts.get(g) || 0) + weight);
    }
  }

  const topGenres = Array.from(genreCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([g]) => g);

  const favorites = library
    .filter((i) => i.favorite || (i.personalRating !== null && i.personalRating >= 4))
    .sort((a, b) => (b.personalRating ?? 0) - (a.personalRating ?? 0))
    .slice(0, 18)
    .map((i) => {
      const rating = i.personalRating ? ` ★${i.personalRating}/5` : '';
      const note = i.notes?.trim() ? ` (Nota: "${i.notes.trim().slice(0, 80)}")` : '';
      return `- ${i.title} (${i.releaseYear}, ${i.category}${rating}) [${i.genres.slice(0, 3).join(', ')}]${note}`;
    });

  const watching = library
    .filter((i) => i.status === 'watching')
    .slice(0, 8)
    .map((i) => `- ${i.title} (${i.category})`);

  const dropped = library
    .filter((i) => i.status === 'dropped')
    .slice(0, 8)
    .map((i) => `- ${i.title} (${i.category})`);

  const recentHistory = history
    .slice(0, 12)
    .map((h) => `- ${h.mediaTitle} (${h.actionLabel}, ${h.watchedAt})`);

  const feedback = vault.aiFeedback || [];
  const likedPicks = feedback
    .filter((f) => f.vote === 'like')
    .slice(0, 15)
    .map((f) => f.title);
  const dislikedPicks = feedback
    .filter((f) => f.vote === 'dislike')
    .slice(0, 15)
    .map((f) => f.title);

  const movieCount = library.filter((i) => i.category === 'movie').length;
  const tvCount = library.filter((i) => i.category === 'tv').length;
  const animeCount = library.filter((i) => i.category === 'anime').length;

  const lines = [
    `PERFIL DEL USUARIO EN DOTWATCHER:`,
    `Total en biblioteca: ${library.length} obras (${movieCount} películas, ${tvCount} series, ${animeCount} anime).`,
    topGenres.length > 0 ? `Géneros favoritos: ${topGenres.join(', ')}.` : '',
    favorites.length > 0 ? `\nObras favoritas o mejor puntuadas:\n${favorites.join('\n')}` : '',
    watching.length > 0 ? `\nViendo actualmente:\n${watching.join('\n')}` : '',
    recentHistory.length > 0 ? `\nActividad reciente:\n${recentHistory.join('\n')}` : '',
    dropped.length > 0 ? `\nObras abandonadas (evitar similares):\n${dropped.join('\n')}` : '',
    likedPicks.length > 0
      ? `\nRecomendaciones previas que le GUSTARON (👍 seguir esta línea): ${likedPicks.join(', ')}.`
      : '',
    dislikedPicks.length > 0
      ? `\nRecomendaciones previas que NO le gustaron (👎 evitar estos títulos y estilo): ${dislikedPicks.join(', ')}.`
      : '',
  ].filter(Boolean);

  return {
    totalLibrary: library.length,
    favoritesCount: library.filter((i) => i.favorite).length,
    topGenres,
    promptText: lines.join('\n'),
  };
}

function cleanTitleForTmdb(raw: string): string {
  return raw
    .replace(/\s*[\(\[]\d{4}[\)\]]\s*$/g, '')
    .replace(/^["'«»]+|["'«»]+$/g, '')
    .trim();
}

function parseAiStructuredResponse(raw: string): {
  reply: string;
  reasoning?: string;
  followUps?: string[];
  items: {
    candidateId?: string;
    title: string;
    originalTitle?: string;
    year?: string;
    type: 'movie' | 'tv';
    reason: string;
  }[];
} {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidateJson = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const sanitizeLlmJson = (str: string): string =>
    str
      .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
      .replace(/,\s*([}\]])/g, '$1');

  const tryParse = (str: string) => {
    let parsed: {
      reply?: unknown;
      reasoning?: unknown;
      followUps?: unknown;
      recommendations?: unknown;
    };
    try {
      parsed = JSON.parse(str);
    } catch {
      parsed = JSON.parse(sanitizeLlmJson(str));
    }
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Aquí tienes algunas recomendaciones pensadas para ti:';
    const reasoning =
      typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
        ? parsed.reasoning.trim()
        : undefined;
    const followUps = Array.isArray(parsed.followUps)
      ? parsed.followUps
          .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
          .map((f) => f.trim())
          .slice(0, 4)
      : undefined;
    const recs = Array.isArray(parsed.recommendations)
      ? parsed.recommendations
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => ({
            candidateId:
              typeof r.id === 'string' ? r.id.trim() : undefined,
            title:
              typeof r.title === 'string' ? cleanTitleForTmdb(r.title) : '',
            originalTitle:
              typeof r.originalTitle === 'string'
                ? cleanTitleForTmdb(r.originalTitle)
                : undefined,
            year:
              typeof r.year === 'string' || typeof r.year === 'number'
                ? String(r.year).trim()
                : undefined,
            type: (r.type === 'tv' ? 'tv' : 'movie') as 'movie' | 'tv',
            reason:
              typeof r.reason === 'string'
                ? r.reason.trim()
                : 'Coincide con tu historial y gustos.',
          }))
          .filter((r) => Boolean(r.candidateId) || r.title.length > 0)
      : [];
    return { reply, reasoning, followUps, items: recs };
  };

  try {
    return tryParse(candidateJson);
  } catch {
    const firstBrace = candidateJson.indexOf('{');
    const lastBrace = candidateJson.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return tryParse(candidateJson.slice(firstBrace, lastBrace + 1));
      } catch {
        // Fallback to plain text
      }
    }
  }

  // Do not run plain-text quote extraction on malformed/truncated JSON objects
  if (candidateJson.startsWith('{')) {
    return {
      reply:
        'La respuesta del modelo llegó incompleta. Tocá "Reintentar" para volver a generarla.',
      items: [],
    };
  }

  // Fallback: extract quoted or bolded titles from plain-text responses
  const extracted = new Set<string>();
  const quoteRegex = /["«]([^"»\n]{2,60})["»]|\*\*([^*\n]{2,60})\*\*/g;
  let match: RegExpExecArray | null;
  while ((match = quoteRegex.exec(trimmed)) !== null) {
    const title = cleanTitleForTmdb(match[1] || match[2] || '');
    if (title.length >= 2 && !extracted.has(title)) {
      extracted.add(title);
    }
  }

  return {
    reply: trimmed,
    items: Array.from(extracted).slice(0, 5).map((title) => ({
      title,
      type: 'movie' as const,
      reason: 'Sugerida en la respuesta.',
    })),
  };
}

async function writeAiLog(entry: Record<string, unknown>): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('append_ai_log', {
      entry: JSON.stringify({
        ts: new Date().toISOString(),
        ...entry,
      }),
    });
  } catch {
    // Logging must never break recommendations
  }
}

const creditsMemoryCache = new Map<
  string,
  { directors: string[]; cast: string[] }
>();

async function buildCreditsProfileSummary(vault: VaultDatabase): Promise<string> {
  const { library, preferences } = vault;
  const topRated = library
    .filter(
      (i) =>
        i.status !== 'dropped' &&
        (i.favorite || (i.personalRating !== null && i.personalRating >= 4))
    )
    .sort((a, b) => (b.personalRating ?? 0) - (a.personalRating ?? 0))
    .slice(0, 14);

  if (topRated.length === 0) return '';

  const hasTmdb = Boolean(preferences.tmdbApiKey.trim());
  const directorCounts = new Map<string, number>();
  const castCounts = new Map<string, number>();

  await Promise.allSettled(
    topRated.map(async (item) => {
      let directors = item.directors || [];
      let cast = item.cast || [];

      if ((directors.length === 0 || cast.length === 0) && hasTmdb) {
        const cached = creditsMemoryCache.get(item.id);
        if (cached) {
          directors = cached.directors;
          cast = cached.cast;
        } else {
          const details = await fetchTmdbFullDetails(
            item.tmdbId,
            item.tmdbType,
            preferences
          );
          directors = details.directors || [];
          cast = details.cast || [];
          creditsMemoryCache.set(item.id, { directors, cast });
        }
      }

      const weight = item.favorite ? 2 : 1;
      for (const d of directors) {
        directorCounts.set(d, (directorCounts.get(d) || 0) + weight);
      }
      for (const actor of cast.slice(0, 4)) {
        castCounts.set(actor, (castCounts.get(actor) || 0) + weight);
      }
    })
  );

  const topDirectors = Array.from(directorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name]) => name);

  const topCast = Array.from(castCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name]) => name);

  const parts: string[] = [];
  if (topDirectors.length > 0) {
    parts.push(`Directores/creadores favoritos: ${topDirectors.join(', ')}.`);
  }
  if (topCast.length > 0) {
    parts.push(`Actores/actrices frecuentes en tus favoritas: ${topCast.join(', ')}.`);
  }
  return parts.join('\n');
}

export async function askAiRecommender(
  vault: VaultDatabase,
  conversation: { role: 'user' | 'assistant'; content: string }[],
  userPrompt: string,
  onStream?: (progress: AiStreamProgress) => void,
  excludeKeys: string[] = []
): Promise<AiRecommenderResult> {
  const startedAt = Date.now();
  const config = resolveAiConfig(vault.preferences.aiConfig);
  const hasTmdbKey = Boolean(vault.preferences.tmdbApiKey.trim());
  const dislikedKeys = new Set(
    (vault.aiFeedback || [])
      .filter((f) => f.vote === 'dislike')
      .map((f) => f.mediaKey)
  );
  const excludeKeySet = new Set([...excludeKeys, ...dislikedKeys]);
  const weightedProfile = computeWeightedTasteProfile(vault);
  const anchorSeeds = weightedProfile.topAnchorItems.slice(0, 5).map((i) => ({
    tmdbId: i.tmdbId,
    tmdbType: i.tmdbType,
    title: i.title,
  }));

  const [profile, creditsSummary, tasteKeywords, radarResult] = await Promise.all([
    Promise.resolve(buildTasteProfile(vault)),
    buildCreditsProfileSummary(vault),
    resolveTopTasteKeywords(vault, weightedProfile).catch(() => []),
    hasTmdbKey && anchorSeeds.length > 0
      ? runTasteEngineRecommendations(vault, {
          seeds: anchorSeeds,
          limit: 10,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const radarNotes: string[] = [];
  if (tasteKeywords.length > 0) {
    radarNotes.push(
      `Temas/keywords recurrentes en tus favoritas (TMDB): ${tasteKeywords
        .map((k) => k.name)
        .join(', ')}.`
    );
  }
  if (weightedProfile.topNegativeGenres.length > 0) {
    radarNotes.push(
      `Géneros con señal negativa reciente (evitar salvo pedido): ${weightedProfile.topNegativeGenres.join(', ')}.`
    );
  }
  if (radarResult && radarResult.items.length > 0) {
    const radarSample = radarResult.items
      .filter((i) => !excludeKeySet.has(`${i.tmdbType}-${i.tmdbId}`))
      .slice(0, 8)
      .map((i) => `${i.title} (${i.releaseYear}, ${i.category})`);
    if (radarSample.length > 0) {
      radarNotes.push(
        `Radar de afinidad MMR (ideas opcionales no vistas, puedes usarlas o elegir otras mejores según el pedido): ${radarSample.join('; ')}.`
      );
    }
  }
  const radarBlock = radarNotes.join('\n');
  const alreadyShownTitles = conversation
    .filter((m) => m.role === 'assistant')
    .flatMap((m) => {
      const match = m.content.match(/\[Títulos mostrados al usuario: ([^\]]+)\]/);
      return match ? match[1].split(',').map((s) => s.trim()) : [];
    })
    .filter(Boolean);

  const excludeNote =
    alreadyShownTitles.length > 0
      ? `\nTítulos ya mostrados en esta charla (NO repetir): ${alreadyShownTitles.join(', ')}.`
      : '';

  const systemPrompt = [
    `Eres el asistente recomendador experto de DotWatcher (cine, series y anime).`,
    `Tu trabajo es hacer un análisis inteligente y profundo del gusto real del usuario (sus favoritas, notas, géneros, ritmo y lo que abandonó) cruzado con su estado de ánimo o pedido actual.`,
    `PRIORIZA EL ESTADO DE ÁNIMO O PEDIDO ACTUAL: si está triste/bajón o pide algo ligero, busca obras cálidas, humanas, ingeniosas o reconfortantes que conecten con su sensibilidad estética.`,
    `ESTÁNDAR DE CALIDAD: el usuario tiene muy buen criterio cinéfilo. NUNCA caigas en comedias genéricas, melodramas blandos ni películas infantiles solo por buscar algo "alegre" o "luminoso". Si ya vio los clásicos de un estilo, pivotea con inteligencia (por ejemplo hacia humor inteligente, sátira cálida, dramedias de autor o series ágiles) manteniendo siempre el nivel de su biblioteca.`,
    `En "reply", escribe una introducción breve y natural (1-2 frases) explicando tu criterio según su estado de ánimo y gustos, SIN enumerar los títulos (se mostrarán como tarjetas visuales debajo).`,
    `En cada "reason", explica con criterio cinéfilo por qué esa obra concreta encaja con lo que le gustó antes y con lo que pidió hoy.`,
    ``,
    profile.promptText,
    creditsSummary,
    radarBlock,
    excludeNote,
    ``,
    `FORMATO DE RESPUESTA OBLIGATORIO (JSON válido, sin texto fuera del JSON):`,
    `{`,
    `  "reasoning": "Análisis breve (2-4 frases) de cómo cruzaste su perfil de gustos con su pedido actual.",`,
    `  "reply": "Introducción breve (1-2 frases) del criterio elegido, sin listar los títulos.",`,
    `  "recommendations": [`,
    `    { "title": "Título en español sin año", "originalTitle": "Original or English title without year", "year": "2013", "type": "movie" | "tv", "reason": "Por qué encaja con su gusto y momento actual (1-2 frases)" }`,
    `  ],`,
    `  "followUps": ["3 o 4 sugerencias cortas (3-6 palabras) contextuales para seguir afinando esta charla, ej. 'Algo más oscuro', 'Más de este director', 'En formato miniserie'"]`,
    `}`,
    `Reglas:`,
    `- Si pide recomendaciones, propón 6 opciones reales, reconocibles y bien valoradas (pedimos 6 para que al filtrar en TMDB las que ya vio queden 4 impecables).`,
    `- NO pongas el año dentro de "title" ni de "originalTitle"; el año va solo en "year".`,
    `- Si hace una pregunta conversacional o sobre recomendaciones anteriores (ej. "por qué me recomendaste esas?"), responde directo y devuelve "recommendations": [].`,
  ].join('\n');

  const messages: AiChatTurn[] = [
    { role: 'system', content: systemPrompt },
    ...conversation.slice(-8),
    { role: 'user', content: userPrompt },
  ];

  const isThinkingModel =
    config.provider === 'ollama' &&
    (config.model.toLowerCase().includes('qwen3') ||
      config.model.toLowerCase().includes('deepseek-r1'));

  const runModelTurn = async (turnMessages: AiChatTurn[]) => {
    const res = onStream
      ? await sendAiGatewayChatStream(config, turnMessages, {
          jsonMode: !isThinkingModel,
          onChunk: ({ liveReasoning, liveContent, phase }) => {
            onStream({ phase, liveReasoning, liveContent });
          },
        })
      : await sendAiGatewayChat(config, turnMessages, {
          jsonMode: !isThinkingModel,
        });
    return res;
  };

  let rawResponse = '';
  let nativeReasoning: string | null | undefined = null;
  try {
    let res = await runModelTurn(messages);
    const trimmedContent = res.content.trim();
    let looksTruncatedJson = trimmedContent.length < 15;
    if (!looksTruncatedJson && trimmedContent.startsWith('{')) {
      try {
        JSON.parse(trimmedContent);
      } catch {
        looksTruncatedJson = true;
      }
    }
    if (looksTruncatedJson) {
      res = await sendAiGatewayChat(config, messages, {
        jsonMode: !isThinkingModel,
      });
    }
    rawResponse = res.content;
    nativeReasoning = res.reasoning;
    onStream?.({
      phase: 'resolving_tmdb',
      liveReasoning: nativeReasoning || '',
      liveContent: rawResponse,
    });
  } catch (err) {
    await writeAiLog({
      provider: config.provider,
      model: config.model,
      userPrompt,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }

  let parsed = parseAiStructuredResponse(rawResponse);

  const libraryTitleSet = new Set(
    vault.library.flatMap((i) =>
      [i.title, i.originalTitle]
        .filter((t): t is string => Boolean(t?.trim()))
        .map((t) => t.toLowerCase().trim())
    )
  );

  const tmdbTrace: Record<string, unknown>[] = [];

  const resolveItemsAgainstTmdb = async (
    items: typeof parsed.items
  ): Promise<AiRecommendationCard[]> =>
    Promise.all(
      items.slice(0, 8).map(async (rec) => {
        const base: AiRecommendationCard = {
          title: rec.title,
          originalTitle: rec.originalTitle,
          year: rec.year,
          type: rec.type,
          reason: rec.reason,
          alreadyInLibrary:
            libraryTitleSet.has(rec.title.toLowerCase()) ||
            (rec.originalTitle
              ? libraryTitleSet.has(rec.originalTitle.toLowerCase())
              : false),
        };
        if (!hasTmdbKey) {
          tmdbTrace.push({ title: rec.title, skipped: 'no_tmdb_key' });
          return base;
        }

        const queries = Array.from(
          new Set(
            [rec.originalTitle, rec.title].filter((q): q is string =>
              Boolean(q?.trim())
            )
          )
        );

        for (const query of queries) {
          try {
            const results = await searchTmdbMulti(query, vault.preferences);
            const qualityResults = results.filter(
              (r) =>
                Boolean(r.posterPath) &&
                (r.voteCount === undefined || r.voteCount >= 30)
            );
            const pool = qualityResults.length > 0 ? qualityResults : results;
            if (pool.length === 0) continue;

            const match =
              pool.find(
                (r) =>
                  r.tmdbType === rec.type &&
                  (!rec.year || r.releaseYear === rec.year)
              ) ||
              pool.find((r) => r.tmdbType === rec.type) ||
              pool[0];

            if (!match.posterPath && (match.voteCount ?? 0) < 25) {
              continue;
            }

            const key = `${match.tmdbType}-${match.tmdbId}`;
            const inLib =
              excludeKeySet.has(key) ||
              vault.library.some(
                (li) => li.tmdbId === match.tmdbId && li.tmdbType === match.tmdbType
              );
            tmdbTrace.push({
              title: rec.title,
              originalTitle: rec.originalTitle,
              matchedQuery: query,
              tmdbId: match.tmdbId,
              tmdbTitle: match.title,
              tmdbYear: match.releaseYear,
              alreadyInLibrary: inLib,
            });
            return {
              ...base,
              tmdb: match,
              alreadyInLibrary: inLib,
            };
          } catch (e) {
            tmdbTrace.push({
              title: rec.title,
              query,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }

        tmdbTrace.push({
          title: rec.title,
          originalTitle: rec.originalTitle,
          queriesTried: queries,
          matched: false,
        });
        return base;
      })
    );

  let resolvedRecs = await resolveItemsAgainstTmdb(parsed.items);
  let verifiedRecs = hasTmdbKey
    ? resolvedRecs.filter((r) => Boolean(r.tmdb))
    : resolvedRecs;
  let freshRecs = verifiedRecs.filter((r) => !r.alreadyInLibrary);

  // If the model picked recommendations that are ALL already in the user's library,
  // automatically retry once explicitly excluding those titles so we never show already-watched items.
  if (parsed.items.length > 0 && freshRecs.length === 0) {
    const excluded = resolvedRecs
      .map((r) => r.tmdb?.title || r.title)
      .join(', ');
    try {
      const retryRes = await runModelTurn([
        ...messages,
        { role: 'assistant', content: rawResponse },
        {
          role: 'user',
          content: `Todos esos títulos (${excluded}) YA los vi y están en mi biblioteca. Recomiéndame 4 títulos COMPLETAMENTE NUEVOS que NO estén en mi biblioteca, manteniendo el mismo formato JSON.`,
        },
      ]);
      const retryParsed = parseAiStructuredResponse(retryRes.content);
      if (retryParsed.items.length > 0) {
        parsed = retryParsed;
        rawResponse = retryRes.content;
        nativeReasoning = retryRes.reasoning || nativeReasoning;
        resolvedRecs = await resolveItemsAgainstTmdb(parsed.items);
        verifiedRecs = hasTmdbKey
          ? resolvedRecs.filter((r) => Boolean(r.tmdb))
          : resolvedRecs;
        freshRecs = verifiedRecs.filter((r) => !r.alreadyInLibrary);
      }
    } catch {
      // Keep original reply if retry fails
    }
  }

  const finalRecs = freshRecs.slice(0, 4);

  const combinedReasoning = [nativeReasoning, parsed.reasoning]
    .filter((s): s is string => Boolean(s && s.trim()))
    .join('\n\n');

  await writeAiLog({
    provider: config.provider,
    model: config.model,
    userPrompt,
    latencyMs: Date.now() - startedAt,
    rawResponse,
    reasoning: combinedReasoning || undefined,
    parsedCount: parsed.items.length,
    verifiedCount: finalRecs.filter((r) => Boolean(r.tmdb)).length,
    tmdbTrace,
  });

  return {
    reply: parsed.reply,
    reasoning: combinedReasoning || undefined,
    recommendations: finalRecs,
    followUps: parsed.followUps,
  };
}
