import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Film,
  KeyRound,
  Lock,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { AiGatewayConfig, UserPreferences } from '../../types/media';
import { verifyTmdbApiKey } from '../../services/tmdb';
import {
  AI_PROVIDER_DEFAULTS,
  DetectedLocalProvider,
  detectLocalAiProviders,
  inferProviderFromApiKey,
  resolveAiConfig,
  sendAiGatewayChat,
} from '../../services/aiGateway';
import { EXTERNAL_LINKS, openExternalUrl } from '../../utils/externalLink';
import { CustomSelect, SelectOption } from '../CustomSelect/CustomSelect';
import { PillButton } from '../ui';
import styles from './OnboardingModal.module.css';

interface OnboardingModalProps {
  open: boolean;
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
  onFinish: () => void;
}

type OnboardingStep = 0 | 1 | 2;

const LANGUAGE_OPTIONS: SelectOption<UserPreferences['tmdbLanguage']>[] = [
  { value: 'es-MX', label: 'Español (Latam · es-MX)' },
  { value: 'es-ES', label: 'Español (España · es-ES)' },
  { value: 'en-US', label: 'English (en-US)' },
  { value: 'ja-JP', label: '日本語 (ja-JP)' },
];

const REGION_OPTIONS: SelectOption<UserPreferences['tmdbRegion']>[] = [
  { value: 'AR', label: 'Argentina (AR)' },
  { value: 'MX', label: 'México (MX)' },
  { value: 'ES', label: 'España (ES)' },
  { value: 'US', label: 'Estados Unidos (US)' },
  { value: 'JP', label: 'Japón (JP)' },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  preferences,
  onUpdatePreferences,
  onFinish,
}) => {
  const [step, setStep] = useState<OnboardingStep>(0);

  // Step 2: TMDB draft & verification
  const [tmdbDraft, setTmdbDraft] = useState(preferences.tmdbApiKey);
  const [showTmdbKey, setShowTmdbKey] = useState(false);
  const [testingTmdb, setTestingTmdb] = useState(false);
  const [tmdbStatus, setTmdbStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Step 3: AI draft & verification
  const currentAi = resolveAiConfig(preferences.aiConfig);
  const [aiKeyDraft, setAiKeyDraft] = useState(currentAi.apiKey);
  const [showAiKey, setShowAiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [localProviders, setLocalProviders] = useState<DetectedLocalProvider[]>(
    []
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setTmdbDraft(preferences.tmdbApiKey);
    setAiKeyDraft(resolveAiConfig(preferences.aiConfig).apiKey);
    setTmdbStatus(
      preferences.tmdbApiKey.trim()
        ? { ok: true, message: 'Ya tienes una API Key de TMDB guardada.' }
        : null
    );
    setAiStatus(null);
    detectLocalAiProviders()
      .then(setLocalProviders)
      .catch(() => setLocalProviders([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleComplete();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, preferences]);

  const handleComplete = () => {
    onUpdatePreferences({
      ...preferences,
      onboardingCompleted: true,
    });
    onFinish();
  };

  const handleVerifyTmdb = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = tmdbDraft.trim();
    onUpdatePreferences({
      ...preferences,
      tmdbApiKey: cleaned,
    });
    if (!cleaned) {
      setTmdbStatus({
        ok: false,
        message: 'Pega tu API Key v3 o Read Access Token v4 de TMDB.',
      });
      return;
    }
    setTestingTmdb(true);
    const res = await verifyTmdbApiKey(cleaned, preferences.tmdbLanguage);
    setTmdbStatus(res);
    setTestingTmdb(false);
  };

  const applyAiKeyDraft = (rawKey: string): AiGatewayConfig => {
    const trimmed = rawKey.trim();
    const inferred = inferProviderFromApiKey(trimmed) ?? 'gemini';
    const defaults = AI_PROVIDER_DEFAULTS[inferred];
    const nextAi: AiGatewayConfig = {
      ...currentAi,
      provider: inferred,
      endpointUrl: defaults.endpointUrl,
      apiKey: trimmed,
      model:
        inferred === currentAi.provider && currentAi.model.trim()
          ? currentAi.model
          : defaults.placeholderModel,
    };
    onUpdatePreferences({
      ...preferences,
      aiConfig: nextAi,
    });
    return nextAi;
  };

  const handleAiKeyChange = (val: string) => {
    setAiKeyDraft(val);
    setAiStatus(null);
    if (val.trim()) {
      applyAiKeyDraft(val);
    } else {
      onUpdatePreferences({
        ...preferences,
        aiConfig: {
          ...currentAi,
          apiKey: '',
        },
      });
    }
  };

  const handleTestAi = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!aiKeyDraft.trim()) {
      setAiStatus({
        ok: false,
        message: 'Pega primero tu API Key (por ejemplo de Google AI Studio).',
      });
      return;
    }
    const nextAi = applyAiKeyDraft(aiKeyDraft);
    const meta = AI_PROVIDER_DEFAULTS[nextAi.provider];
    setTestingAi(true);
    setAiStatus(null);
    try {
      await sendAiGatewayChat(nextAi, [
        { role: 'user', content: 'Responde solo con: OK' },
      ]);
      setAiStatus({
        ok: true,
        message: `Conectado a ${meta.label} (${nextAi.model}).`,
      });
    } catch (err) {
      const msg =
        typeof err === 'string'
          ? err
          : err instanceof Error
          ? err.message
          : 'No se pudo validar la API Key.';
      setAiStatus({
        ok: false,
        message: msg,
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handlePickLocalProvider = (d: DetectedLocalProvider) => {
    const pickedModel = d.models[0] || AI_PROVIDER_DEFAULTS[d.provider].placeholderModel;
    setAiKeyDraft('');
    onUpdatePreferences({
      ...preferences,
      aiConfig: {
        ...currentAi,
        provider: d.provider,
        endpointUrl: d.endpointUrl,
        apiKey: '',
        model: pickedModel,
      },
    });
    setAiStatus({
      ok: true,
      message: `${d.label} seleccionado (${pickedModel}).`,
    });
  };

  const inferredProvider = inferProviderFromApiKey(aiKeyDraft);
  const availableLocal = localProviders.filter((p) => p.available);
  const tmdbReady = Boolean(preferences.tmdbApiKey.trim());
  const aiReady = Boolean(
    currentAi.apiKey.trim() ||
      ((currentAi.provider === 'ollama' || currentAi.provider === 'lmstudio') &&
        currentAi.model.trim())
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={styles.backdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-label="Configuración inicial de DotWatcher"
        >
          <motion.div
            className={styles.sheet}
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Top progress bar */}
            <header className={styles.topBar}>
              <nav className={styles.stepNav} aria-label="Pasos de configuración">
                {(
                  [
                    { idx: 0 as const, label: 'Bienvenida', done: step > 0 },
                    { idx: 1 as const, label: 'Catálogo TMDB', done: tmdbReady },
                    { idx: 2 as const, label: 'Asistente IA', done: aiReady },
                  ] as const
                ).map((item) => {
                  const isActive = step === item.idx;
                  return (
                    <button
                      key={item.idx}
                      type="button"
                      className={`${styles.stepPill} ${
                        isActive
                          ? styles.stepPillActive
                          : item.done
                          ? styles.stepPillDone
                          : ''
                      }`}
                      onClick={() => setStep(item.idx)}
                    >
                      <span className={styles.stepNum}>
                        {item.done && !isActive ? (
                          <Check size={10} strokeWidth={3} />
                        ) : (
                          item.idx + 1
                        )}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                className={styles.closeBtn}
                onClick={handleComplete}
                aria-label="Cerrar guía de inicio"
                title="Configurar después"
              >
                <X size={15} strokeWidth={2.3} />
              </button>
            </header>

            {/* Step Body */}
            <div className={styles.body}>
              <AnimatePresence mode="wait">
                {step === 0 && (
                  <motion.div
                    key="step-welcome"
                    className={styles.stepContent}
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className={styles.welcomeHero}>
                      <div className={styles.appIconFrame}>
                        <img
                          src="/icon-512.png"
                          alt="DotWatcher"
                          className={styles.appIconImg}
                        />
                      </div>
                      <h2 className={styles.stepTitle}>
                        Bienvenido a DotWatcher
                      </h2>
                      <p className={styles.stepSubtitle}>
                        Tu filmoteca personal de películas, series y anime.
                        Funciona 100% en tu equipo usando tus propias
                        credenciales gratuitas.
                      </p>
                    </div>

                    <div className={styles.pillarsGrid}>
                      <div className={styles.pillarCard}>
                        <span
                          className={`${styles.squircleIcon} ${styles.iconGreen}`}
                        >
                          <Lock size={15} strokeWidth={2.2} />
                        </span>
                        <h3 className={styles.pillarTitle}>Privacidad local</h3>
                        <p className={styles.pillarDesc}>
                          Sin servidores ni cuentas externas. Tu historial y tus
                          API Keys solo viven en tu máquina.
                        </p>
                      </div>

                      <div className={styles.pillarCard}>
                        <span
                          className={`${styles.squircleIcon} ${styles.iconBlue}`}
                        >
                          <Film size={15} strokeWidth={2.2} />
                        </span>
                        <h3 className={styles.pillarTitle}>Catálogo TMDB</h3>
                        <p className={styles.pillarDesc}>
                          Pósters en alta calidad, seguimiento de episodios y
                          dónde ver en tu país con tu key gratuita.
                        </p>
                      </div>

                      <div className={styles.pillarCard}>
                        <span
                          className={`${styles.squircleIcon} ${styles.iconIndigo}`}
                        >
                          <Sparkles size={15} strokeWidth={2.2} />
                        </span>
                        <h3 className={styles.pillarTitle}>Asistente IA</h3>
                        <p className={styles.pillarDesc}>
                          Recomendaciones a medida con Google AI Studio gratis,
                          otras APIs o modelos locales (Ollama).
                        </p>
                      </div>
                    </div>

                    <div className={styles.insetBox}>
                      <div className={styles.insetRow}>
                        <div className={styles.rowLabelGroup}>
                          <span className={styles.rowTitle}>Tu perfil</span>
                          <span className={styles.rowSub}>
                            Nombre e iniciales en la barra lateral
                          </span>
                        </div>
                        <div className={styles.rowControls}>
                          <input
                            type="text"
                            className={styles.inputPlain}
                            aria-label="Nombre de perfil"
                            placeholder="Mi Perfil"
                            value={preferences.profileName}
                            onChange={(e) =>
                              onUpdatePreferences({
                                ...preferences,
                                profileName: e.target.value,
                              })
                            }
                          />
                          <input
                            type="text"
                            maxLength={2}
                            className={styles.inputMini}
                            aria-label="Iniciales de avatar"
                            value={preferences.profileAvatar}
                            onChange={(e) =>
                              onUpdatePreferences({
                                ...preferences,
                                profileAvatar: e.target.value.toUpperCase(),
                              })
                            }
                          />
                        </div>
                      </div>

                      <div className={styles.insetRow}>
                        <div className={styles.rowLabelGroup}>
                          <span className={styles.rowTitle}>
                            Idioma y región
                          </span>
                          <span className={styles.rowSub}>
                            Para títulos, sinopsis y plataformas de streaming
                          </span>
                        </div>
                        <div className={styles.rowControls}>
                          <CustomSelect<UserPreferences['tmdbLanguage']>
                            value={preferences.tmdbLanguage}
                            options={LANGUAGE_OPTIONS}
                            ariaLabel="Idioma de metadatos"
                            onChange={(val) =>
                              onUpdatePreferences({
                                ...preferences,
                                tmdbLanguage: val,
                              })
                            }
                          />
                          <CustomSelect<UserPreferences['tmdbRegion']>
                            value={preferences.tmdbRegion}
                            options={REGION_OPTIONS}
                            ariaLabel="Región"
                            onChange={(val) =>
                              onUpdatePreferences({
                                ...preferences,
                                tmdbRegion: val,
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {step === 1 && (
                  <motion.div
                    key="step-tmdb"
                    className={styles.stepContent}
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className={styles.stepHeaderRow}>
                      <span
                        className={`${styles.squircleIcon} ${styles.squircleLg} ${styles.iconBlue}`}
                      >
                        <KeyRound size={20} strokeWidth={2.1} />
                      </span>
                      <div className={styles.stepHeaderText}>
                        <div className={styles.titleBadgeRow}>
                          <h2 className={styles.stepHeading}>
                            Conecta TheMovieDB (TMDB)
                          </h2>
                          <span className={styles.badgeRequired}>
                            Requerido para buscar
                          </span>
                        </div>
                        <p className={styles.guideDesc}>
                          DotWatcher usa la API gratuita de TMDB (base de datos
                          abierta de cine, series y anime, equivalente a IMDb)
                          para cargar carátulas, episodios y disponibilidad en
                          streaming.
                        </p>
                      </div>
                    </div>

                    <div className={styles.guideCard}>
                      <div className={styles.guideTopRow}>
                        <div className={styles.guideTopLeft}>
                          <h3 className={styles.guideTitle}>
                            Consigue tu clave gratis en 1 minuto
                          </h3>
                          <p className={styles.guideDesc}>
                            No pide tarjeta de crédito. Solo necesitas una
                            cuenta gratuita en themoviedb.org.
                          </p>
                        </div>
                        <PillButton
                          variant="glass"
                          size="sm"
                          onClick={() => openExternalUrl(EXTERNAL_LINKS.tmdbApi)}
                        >
                          <span>Abrir TMDB API</span>
                          <ExternalLink size={13} strokeWidth={2.2} />
                        </PillButton>
                      </div>

                      <ol className={styles.miniSteps}>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>1</span>
                          <span>
                            Inicia sesión o crea una cuenta gratis en{' '}
                            <strong>themoviedb.org</strong>.
                          </span>
                        </li>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>2</span>
                          <span>
                            En <strong>Ajustes → API</strong>, solicita una
                            clave para uso personal (Developer).
                          </span>
                        </li>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>3</span>
                          <span>
                            Copia tu <strong>API Key (v3)</strong> o tu{' '}
                            <strong>Read Access Token (v4)</strong> y pégala
                            aquí abajo.
                          </span>
                        </li>
                      </ol>
                    </div>

                    <form onSubmit={handleVerifyTmdb} className={styles.fieldBlock}>
                      <label htmlFor="onboarding-tmdb-key" className={styles.fieldLabel}>
                        API Key o Read Access Token de TMDB
                      </label>
                      <div className={styles.inputRow}>
                        <input
                          id="onboarding-tmdb-key"
                          type={showTmdbKey ? 'text' : 'password'}
                          className={styles.input}
                          placeholder="Pega tu API Key v3 o Token eyJ…"
                          value={tmdbDraft}
                          onChange={(e) => {
                            setTmdbDraft(e.target.value);
                            setTmdbStatus(null);
                          }}
                          autoComplete="off"
                        />
                        <PillButton
                          variant="glass"
                          size="sm"
                          onClick={() => setShowTmdbKey((v) => !v)}
                        >
                          {showTmdbKey ? 'Ocultar' : 'Mostrar'}
                        </PillButton>
                        <PillButton
                          type="submit"
                          variant="accent"
                          size="sm"
                          disabled={testingTmdb || !tmdbDraft.trim()}
                        >
                          {testingTmdb ? 'Verificando…' : 'Verificar'}
                        </PillButton>
                      </div>
                      <span className={styles.fieldHint}>
                        Se guarda únicamente en tu disco local y nunca se
                        comparte con terceros.
                      </span>
                    </form>

                    {tmdbStatus && (
                      <div
                        className={`${styles.statusBanner} ${
                          tmdbStatus.ok ? styles.statusOk : styles.statusErr
                        }`}
                        role="status"
                      >
                        {tmdbStatus.ok ? (
                          <CheckCircle2 size={15} strokeWidth={2.2} />
                        ) : (
                          <XCircle size={15} strokeWidth={2.2} />
                        )}
                        <span>{tmdbStatus.message}</span>
                      </div>
                    )}
                  </motion.div>
                )}

                {step === 2 && (
                  <motion.div
                    key="step-ai"
                    className={styles.stepContent}
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className={styles.stepHeaderRow}>
                      <span
                        className={`${styles.squircleIcon} ${styles.squircleLg} ${styles.iconIndigo}`}
                      >
                        <Bot size={20} strokeWidth={2.1} />
                      </span>
                      <div className={styles.stepHeaderText}>
                        <div className={styles.titleBadgeRow}>
                          <h2 className={styles.stepHeading}>
                            Conecta tu Asistente de IA
                          </h2>
                          <span className={styles.badgeOptional}>Opcional</span>
                        </div>
                        <p className={styles.guideDesc}>
                          Chatea con la IA para recibir recomendaciones según tu
                          biblioteca, calificaciones y estado de ánimo.
                        </p>
                      </div>
                    </div>

                    {/* Highlighted Google AI Studio recommendation */}
                    <div
                      className={`${styles.guideCard} ${styles.guideCardRecommended}`}
                    >
                      <div className={styles.guideTopRow}>
                        <div className={styles.guideTopLeft}>
                          <span className={styles.recommendedTag}>
                            <Sparkles size={11} strokeWidth={2.4} />
                            <span>Recomendado · Gratis para empezar</span>
                          </span>
                          <h3 className={styles.guideTitle}>
                            Google AI Studio (Gemini)
                          </h3>
                          <p className={styles.guideDesc}>
                            Es la opción más rápida y sin instalar nada: entra a
                            Google AI Studio con tu cuenta de Google, genera una
                            API Key gratuita y pégala abajo.
                          </p>
                        </div>
                        <PillButton
                          variant="cta"
                          size="sm"
                          onClick={() =>
                            openExternalUrl(EXTERNAL_LINKS.googleAiStudio)
                          }
                        >
                          <span>Abrir Google AI Studio</span>
                          <ExternalLink size={13} strokeWidth={2.3} />
                        </PillButton>
                      </div>

                      <ol className={styles.miniSteps}>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>1</span>
                          <span>
                            Abre <strong>aistudio.google.com/apikey</strong> e
                            inicia sesión con Google.
                          </span>
                        </li>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>2</span>
                          <span>
                            Haz clic en <strong>Create API key</strong> y copia
                            la clave que empieza con <code>AIza…</code>.
                          </span>
                        </li>
                        <li className={styles.miniStepItem}>
                          <span className={styles.miniStepDot}>3</span>
                          <span>
                            Pégala abajo: DotWatcher detecta automáticamente
                            Gemini (o también OpenAI, Claude y OpenRouter).
                          </span>
                        </li>
                      </ol>
                    </div>

                    <form onSubmit={handleTestAi} className={styles.fieldBlock}>
                      <div className={styles.fieldLabelRow}>
                        <label
                          htmlFor="onboarding-ai-key"
                          className={styles.fieldLabel}
                        >
                          API Key de IA (Google AI Studio, OpenAI, Claude u
                          OpenRouter)
                        </label>
                        {inferredProvider && (
                          <span className={styles.detectedProviderChip}>
                            <Check size={11} strokeWidth={2.8} />
                            <span>
                              {AI_PROVIDER_DEFAULTS[inferredProvider].label}
                            </span>
                          </span>
                        )}
                      </div>
                      <div className={styles.inputRow}>
                        <input
                          id="onboarding-ai-key"
                          type={showAiKey ? 'text' : 'password'}
                          className={styles.input}
                          placeholder="AIza… (Google AI Studio) · sk-… · sk-ant-…"
                          value={aiKeyDraft}
                          onChange={(e) => handleAiKeyChange(e.target.value)}
                          autoComplete="off"
                        />
                        <PillButton
                          variant="glass"
                          size="sm"
                          onClick={() => setShowAiKey((v) => !v)}
                        >
                          {showAiKey ? 'Ocultar' : 'Mostrar'}
                        </PillButton>
                        <PillButton
                          type="submit"
                          variant="accent"
                          size="sm"
                          disabled={testingAi || !aiKeyDraft.trim()}
                        >
                          {testingAi ? 'Probando…' : 'Probar'}
                        </PillButton>
                      </div>
                    </form>

                    {aiStatus && (
                      <div
                        className={`${styles.statusBanner} ${
                          aiStatus.ok ? styles.statusOk : styles.statusErr
                        }`}
                        role="status"
                      >
                        {aiStatus.ok ? (
                          <CheckCircle2 size={15} strokeWidth={2.2} />
                        ) : (
                          <XCircle size={15} strokeWidth={2.2} />
                        )}
                        <span>{aiStatus.message}</span>
                      </div>
                    )}

                    <div className={styles.localAiBox}>
                      <div className={styles.localAiHeader}>
                        <Cpu size={14} strokeWidth={2.2} />
                        <span>¿Prefieres IA local 100% offline?</span>
                      </div>
                      {availableLocal.length > 0 ? (
                        <div className={styles.localAiPills}>
                          {availableLocal.map((d) => {
                            const selected =
                              currentAi.provider === d.provider &&
                              !aiKeyDraft.trim();
                            return (
                              <button
                                key={d.provider}
                                type="button"
                                className={`${styles.localAiPill} ${
                                  selected ? styles.localAiPillActive : ''
                                }`}
                                onClick={() => handlePickLocalProvider(d)}
                              >
                                <span className={styles.onlineDot} />
                                <span>
                                  Usar {d.label} ({d.models.length}{' '}
                                  {d.models.length === 1
                                    ? 'modelo'
                                    : 'modelos'}
                                  )
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className={styles.fieldHint}>
                          También puedes usar Ollama o LM Studio sin API Key
                          desde <strong>Configuración → AI Gateway</strong> en
                          cualquier momento.
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer */}
            <footer className={styles.footer}>
              <button
                type="button"
                className={styles.skipLink}
                onClick={handleComplete}
              >
                Configurar después
              </button>

              <div className={styles.footerActions}>
                {step > 0 && (
                  <PillButton
                    variant="glass"
                    size="sm"
                    onClick={() => setStep((s) => (s - 1) as OnboardingStep)}
                  >
                    <ArrowLeft size={14} strokeWidth={2.2} />
                    <span>Atrás</span>
                  </PillButton>
                )}

                {step < 2 ? (
                  <PillButton
                    variant="accent"
                    size="sm"
                    onClick={() => {
                      if (step === 1 && tmdbDraft.trim() !== preferences.tmdbApiKey) {
                        onUpdatePreferences({
                          ...preferences,
                          tmdbApiKey: tmdbDraft.trim(),
                        });
                      }
                      setStep((s) => (s + 1) as OnboardingStep);
                    }}
                  >
                    <span>
                      {step === 0
                        ? 'Comenzar'
                        : tmdbReady || tmdbDraft.trim()
                        ? 'Continuar'
                        : 'Saltar por ahora'}
                    </span>
                    <ArrowRight size={14} strokeWidth={2.2} />
                  </PillButton>
                ) : (
                  <PillButton
                    variant="cta"
                    size="sm"
                    onClick={handleComplete}
                  >
                    <Check size={14} strokeWidth={2.6} />
                    <span>Empezar a usar DotWatcher</span>
                  </PillButton>
                )}
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
