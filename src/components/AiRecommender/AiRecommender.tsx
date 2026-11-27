import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  Bot,
  Check,
  Copy,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  LibraryItem,
  TmdbSearchResult,
  VaultDatabase,
  WatchStatus,
} from '../../types/media';
import {
  AI_PROVIDER_DEFAULTS,
  AiStreamProgress,
  askAiRecommender,
  buildTasteProfile,
  resolveAiConfig,
} from '../../services/aiGateway';
import { useVaultStore } from '../../store/useVaultStore';
import { AiCardSkeleton, PillButton } from '../ui';
import { AiReasoningBlock } from './AiReasoningBlock';
import { AiRecommendationCardView } from './AiRecommendationCardView';
import styles from './AiRecommender.module.css';

interface AiRecommenderProps {
  vault: VaultDatabase;
  onOpenSettings: () => void;
  onPreviewTmdb: (result: TmdbSearchResult) => void;
  onOpenLibraryItem: (id: string) => void;
  onQuickAddTmdb: (result: TmdbSearchResult, status: WatchStatus) => void;
}

const STARTER_PROMPTS = [
  'Recomendame 4 títulos según mi historial y gustos',
  'Algo atrapante y corto para ver hoy a la noche',
  'Una serie de 1 o 2 temporadas parecida a mis favoritas',
  'Películas o anime con tono oscuro y buen guion',
];

const FOLLOWUP_CHIPS = [
  'Dame 4 opciones distintas',
  'Algo más actual',
  'Solo películas',
  'Solo series',
  'Algo más corto o ligero',
];

export const AiRecommender: React.FC<AiRecommenderProps> = ({
  vault,
  onOpenSettings,
  onPreviewTmdb,
  onOpenLibraryItem,
  onQuickAddTmdb,
}) => {
  const messages = useVaultStore((s) => s.aiChatMessages);
  const appendMessage = useVaultStore((s) => s.appendAiChatMessage);
  const truncateFromIndex = useVaultStore((s) => s.truncateAiChatFromIndex);
  const clearMessages = useVaultStore((s) => s.clearAiChatMessages);
  const setAiFeedback = useVaultStore((s) => s.setAiFeedback);
  const pendingAiPrompt = useVaultStore((s) => s.pendingAiPrompt);
  const clearPendingAiPrompt = useVaultStore((s) => s.clearPendingAiPrompt);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [streamState, setStreamState] = useState<AiStreamProgress | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    window.requestAnimationFrame(() => {
      threadEndRef.current?.scrollIntoView({ behavior, block: 'end' });
    });
  };

  useEffect(() => {
    const anchor = threadEndRef.current;
    const scrollRoot = anchor?.closest('main');
    if (!anchor || !scrollRoot) return;

    const handleScroll = () => {
      const distanceFromBottom =
        scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight;
      setShowScrollToBottom(distanceFromBottom > 140);
    };

    handleScroll();
    scrollRoot.addEventListener('scroll', handleScroll, { passive: true });
    return () => scrollRoot.removeEventListener('scroll', handleScroll);
  }, [messages.length, loading]);

  const aiConfig = useMemo(
    () => resolveAiConfig(vault.preferences.aiConfig),
    [vault.preferences.aiConfig]
  );

  const profile = useMemo(() => buildTasteProfile(vault), [vault]);

  const isConfigured = Boolean(aiConfig.model.trim());

  useEffect(() => {
    if (pendingAiPrompt && isConfigured && !loading) {
      const prompt = pendingAiPrompt;
      clearPendingAiPrompt();
      handleSend(prompt);
    }
  }, [pendingAiPrompt, isConfigured]);

  useEffect(() => {
    if (messages.length > 0 || loading) {
      scrollToBottom('smooth');
    }
  }, [messages.length, loading, streamState?.phase, streamState?.liveReasoning.length]);

  const handleCopyMessage = async (
    id: string,
    content: string,
    recommendations?: { title: string; year?: string; reason: string; tmdb?: { title: string; releaseYear: string } }[]
  ) => {
    const recText =
      recommendations && recommendations.length > 0
        ? '\n\n' +
          recommendations
            .map(
              (r) =>
                `• ${r.tmdb?.title || r.title} (${r.tmdb?.releaseYear || r.year || '—'}): ${r.reason}`
            )
            .join('\n')
        : '';
    try {
      await navigator.clipboard.writeText(`${content}${recText}`);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const providerLabel =
    AI_PROVIDER_DEFAULTS[aiConfig.provider]?.label || aiConfig.provider;

  const findLibraryMatch = (tmdb: TmdbSearchResult): LibraryItem | undefined =>
    vault.library.find(
      (li) => li.tmdbId === tmdb.tmdbId && li.tmdbType === tmdb.tmdbType
    );

  const runAssistantTurn = async (
    baseMessages: typeof messages,
    promptText: string
  ) => {
    setLoading(true);
    setStreamState({
      phase: 'thinking',
      liveReasoning: '',
      liveContent: '',
    });

    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 40);

    try {
      const historyForModel = baseMessages.slice(0, -1).map((m) => {
        if (
          m.role === 'assistant' &&
          m.recommendations &&
          m.recommendations.length > 0
        ) {
          const titles = m.recommendations
            .map((r) => r.tmdb?.title || r.title)
            .join(', ');
          return {
            role: m.role,
            content: `${m.content}\n[Títulos mostrados al usuario: ${titles}]`,
          };
        }
        return {
          role: m.role,
          content: m.content,
        };
      });

      const alreadyShownKeys = baseMessages
        .slice(0, -1)
        .flatMap((m) => m.recommendations || [])
        .filter((r) => Boolean(r.tmdb))
        .map((r) => `${r.tmdb!.tmdbType}-${r.tmdb!.tmdbId}`);

      const res = await askAiRecommender(
        vault,
        historyForModel,
        promptText,
        (progress) => {
          setStreamState(progress);
        },
        alreadyShownKeys
      );

      appendMessage({
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        reasoning: res.reasoning,
        recommendations: res.recommendations,
        followUps: res.followUps,
      });
    } catch (err) {
      const rawErr =
        typeof err === 'string' && err.trim()
          ? err
          : err instanceof Error && err.message.trim()
          ? err.message
          : 'No se pudo obtener respuesta del proveedor de IA.';
      let cleanErr = rawErr;
      const jsonStart = rawErr.indexOf('{');
      const bracketStart = rawErr.indexOf('[');
      const startIdx =
        jsonStart !== -1 && (bracketStart === -1 || jsonStart < bracketStart)
          ? jsonStart
          : bracketStart;
      if (startIdx !== -1) {
        try {
          const parsed = JSON.parse(rawErr.slice(startIdx)) as
            | { error?: { message?: string }; message?: string }
            | { error?: { message?: string }; message?: string }[];
          const item = Array.isArray(parsed) ? parsed[0] : parsed;
          const msg = item?.error?.message || item?.message;
          if (msg) {
            const prefix = rawErr.slice(0, startIdx).trim();
            cleanErr = prefix ? `${prefix} ${msg.split('\n')[0]}` : msg.split('\n')[0];
          }
        } catch {
          // keep rawErr
        }
      }
      appendMessage({
        id: `e-${Date.now()}`,
        role: 'assistant',
        content: cleanErr,
        error: true,
      });
    } finally {
      setLoading(false);
      setStreamState(null);
      window.setTimeout(() => {
        threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
    }
  };

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? draft).trim();
    if (!text || loading) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user' as const,
      content: text,
    };

    const nextMessages = [...messages, userMsg];
    appendMessage(userMsg);
    if (!promptText) setDraft('');
    await runAssistantTurn(nextMessages, text);
  };

  const handleRetryMessage = async (assistantIndex: number) => {
    if (loading) return;
    let userIdx = -1;
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;
    const promptText = messages[userIdx].content;
    const baseMessages = messages.slice(0, userIdx + 1);
    truncateFromIndex(userIdx + 1);
    await runAssistantTurn(baseMessages, promptText);
  };

  return (
    <section className={styles.aiStage}>
      {/* Top Status Bar */}
      <div className={styles.aiHeaderBar}>
        <div className={styles.aiContextInfo}>
          <span className={styles.aiBadge}>
            <Bot size={14} strokeWidth={2.2} />
            <span>
              {isConfigured
                ? `${providerLabel} · ${aiConfig.model}`
                : 'Sin modelo configurado'}
            </span>
          </span>
          <span className={styles.profileSummary}>
            {profile.totalLibrary} en biblioteca · {profile.favoritesCount} favoritas
            {profile.topGenres.length > 0
              ? ` · ${profile.topGenres.slice(0, 3).join(', ')}`
              : ''}
          </span>
        </div>

        <div className={styles.aiHeaderActions}>
          {messages.length > 0 && (
            <PillButton
              variant="glass"
              size="xs"
              onClick={clearMessages}
              title="Limpiar conversación"
            >
              <Trash2 size={12} strokeWidth={2.2} />
              <span>Nueva charla</span>
            </PillButton>
          )}
          <PillButton
            variant="glass"
            size="xs"
            onClick={onOpenSettings}
            title="Configurar IA local o API"
          >
            <Settings size={12} strokeWidth={2.2} />
            <span>Configurar IA</span>
          </PillButton>
        </div>
      </div>

      {!isConfigured ? (
        <div className={styles.setupCard}>
          <div className={styles.setupIcon}>
            <Sparkles size={24} strokeWidth={2} />
          </div>
          <h3 className={styles.setupTitle}>Conecta tu IA local o tu API</h3>
          <p className={styles.setupDesc}>
            Elegí un modelo local (Ollama o LM Studio con autodetección y
            descarga integrada) o conectá OpenAI, OpenRouter o Anthropic desde
            Configuración para chatear sobre qué ver según tu historial.
          </p>
          <PillButton variant="accent" size="md" onClick={onOpenSettings}>
            <Settings size={14} strokeWidth={2.2} />
            <span>Configurar AI Gateway</span>
          </PillButton>
        </div>
      ) : (
        <>
          {/* Chat Thread */}
          <div className={styles.thread}>
            {messages.length === 0 ? (
              <div className={styles.welcomeBox}>
                <div className={styles.welcomeHeader}>
                  <span className={styles.welcomeIcon}>
                    <Sparkles size={18} strokeWidth={2.2} />
                  </span>
                  <div>
                    <p className={styles.welcomeTitle}>
                      Contame qué tenés ganas de ver hoy
                    </p>
                    <p className={styles.welcomeSub}>
                      Uso tus {profile.totalLibrary} obras guardadas, tus notas,
                      favoritas y lo que abandonaste para recomendarte títulos reales.
                    </p>
                  </div>
                </div>
                <div className={styles.starterGrid}>
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className={styles.starterChip}
                      onClick={() => handleSend(prompt)}
                      disabled={loading}
                    >
                      <Sparkles size={13} strokeWidth={2.2} />
                      <span>{prompt}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, msgIdx) => (
                <div
                  key={msg.id}
                  className={`${styles.msgRow} ${
                    msg.role === 'user' ? styles.msgUser : styles.msgAssistant
                  }`}
                >
                  {msg.role === 'assistant' && msg.reasoning && (
                    <AiReasoningBlock reasoning={msg.reasoning} />
                  )}

                  <div
                    className={`${styles.msgBubble} ${
                      msg.error ? styles.msgError : ''
                    }`}
                  >
                    <p className={styles.msgText}>{msg.content}</p>
                  </div>

                  <div className={styles.msgActionBar}>
                    <button
                      type="button"
                      className={styles.msgActionBtn}
                      onClick={() =>
                        handleCopyMessage(msg.id, msg.content, msg.recommendations)
                      }
                      title="Copiar mensaje"
                    >
                      {copiedId === msg.id ? (
                        <Check size={12} strokeWidth={2.3} />
                      ) : (
                        <Copy size={12} strokeWidth={2.1} />
                      )}
                      <span>{copiedId === msg.id ? 'Copiado' : 'Copiar'}</span>
                    </button>

                    {msg.role === 'assistant' && !loading && (
                      <button
                        type="button"
                        className={styles.msgActionBtn}
                        onClick={() => handleRetryMessage(msgIdx)}
                        title="Reintentar esta respuesta"
                      >
                        <RotateCcw size={12} strokeWidth={2.1} />
                        <span>Reintentar</span>
                      </button>
                    )}
                  </div>

                  {msg.recommendations && msg.recommendations.length > 0 && (
                    <>
                      <div className={styles.editorialGrid}>
                        {msg.recommendations.map((rec, idx) => {
                          const tmdb = rec.tmdb;
                          const existing = tmdb ? findLibraryMatch(tmdb) : undefined;
                          const mediaKey = tmdb
                            ? `${tmdb.tmdbType}-${tmdb.tmdbId}`
                            : rec.title.toLowerCase();
                          const vote =
                            (vault.aiFeedback || []).find(
                              (f) => f.mediaKey === mediaKey
                            )?.vote ?? null;
                          return (
                            <AiRecommendationCardView
                              key={`${msg.id}-rec-${idx}-${rec.title}`}
                              rec={rec}
                              existing={existing}
                              isTopPick={idx === 0}
                              feedbackVote={vote}
                              onFeedback={(nextVote) =>
                                setAiFeedback({
                                  mediaKey,
                                  title: tmdb?.title || rec.title,
                                  category:
                                    tmdb?.category ||
                                    (rec.type === 'tv' ? 'tv' : 'movie'),
                                  vote: nextVote,
                                })
                              }
                              onOpenDetail={() => {
                                if (existing) onOpenLibraryItem(existing.id);
                                else if (tmdb) onPreviewTmdb(tmdb);
                              }}
                              onQuickAdd={(item, status) =>
                                onQuickAddTmdb(item, status)
                              }
                            />
                          );
                        })}
                      </div>

                      {!loading && msg.id === messages[messages.length - 1]?.id && (
                        <div className={styles.refineRow}>
                          {(msg.followUps && msg.followUps.length > 0
                            ? msg.followUps
                            : FOLLOWUP_CHIPS
                          ).map((chip) => (
                            <PillButton
                              key={chip}
                              variant="glass"
                              size="xs"
                              onClick={() => handleSend(chip)}
                            >
                              <Sparkles size={11} strokeWidth={2.2} />
                              <span>{chip}</span>
                            </PillButton>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))
            )}

            {loading && streamState && (
              <div className={`${styles.msgRow} ${styles.msgAssistant}`}>
                <div className={`${styles.msgBubble} ${styles.msgLiveBubble}`}>
                  <div className={styles.msgLoading}>
                    <Sparkles
                      size={14}
                      strokeWidth={2.2}
                      className={styles.pulseIcon}
                    />
                    <span>
                      {streamState.phase === 'resolving_tmdb'
                        ? 'Buscando carátulas verificadas en TMDB…'
                        : streamState.phase === 'answering'
                        ? 'Armando recomendaciones para vos…'
                        : 'Analizando tu historial y razonando…'}
                    </span>
                  </div>
                  <AiReasoningBlock
                    reasoning={streamState.liveReasoning}
                    isStreaming
                    phase={streamState.phase}
                  />
                </div>
                {(streamState.phase === 'answering' ||
                  streamState.phase === 'resolving_tmdb') && (
                  <div
                    className={styles.editorialGrid}
                    aria-busy="true"
                    aria-label="Preparando recomendaciones"
                  >
                    <AiCardSkeleton />
                    <AiCardSkeleton />
                  </div>
                )}
              </div>
            )}
            <div ref={threadEndRef} className={styles.threadEndAnchor} />
          </div>

          {/* Floating Scroll-to-Bottom Pill (DotWatcher glass + Motion) */}
          <AnimatePresence>
            {showScrollToBottom && messages.length > 0 && (
              <motion.div
                className={styles.scrollBottomDock}
                initial={{ opacity: 0, y: 10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.92 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                <PillButton
                  variant="glass"
                  size="sm"
                  iconOnly
                  onClick={() => scrollToBottom('smooth')}
                  aria-label="Ir al final de la conversación"
                  title="Ir abajo"
                >
                  <ArrowDown size={15} strokeWidth={2.3} />
                </PillButton>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Composer */}
          <form
            className={styles.composer}
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
          >
            <input
              type="text"
              className={styles.composerInput}
              placeholder="Ej: Quiero una miniserie policial tipo True Detective…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={loading}
            />
            <PillButton
              type="submit"
              variant="accent"
              size="md"
              disabled={loading || !draft.trim()}
            >
              <Send size={14} strokeWidth={2.2} />
              <span>Enviar</span>
            </PillButton>
          </form>
        </>
      )}
    </section>
  );
};
