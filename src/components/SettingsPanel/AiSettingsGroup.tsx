import React, { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { AiGatewayConfig, AiProviderType, UserPreferences } from '../../types/media';
import {
  AI_PROVIDER_DEFAULTS,
  CURATED_OLLAMA_MODELS,
  DetectedLocalProvider,
  detectLocalAiProviders,
  inferProviderFromApiKey,
  listAiModels,
  OllamaPullProgress,
  pullOllamaModel,
  resolveAiConfig,
  sendAiGatewayChat,
} from '../../services/aiGateway';
import { EXTERNAL_LINKS, openExternalUrl } from '../../utils/externalLink';
import { CustomSelect, SelectOption } from '../CustomSelect/CustomSelect';
import { PillButton } from '../ui';
import styles from './SettingsPanel.module.css';

interface AiSettingsGroupProps {
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
}

const PROVIDER_OPTIONS: SelectOption<AiProviderType>[] = [
  { value: 'ollama', label: 'Ollama (Local)' },
  { value: 'lmstudio', label: 'LM Studio (Local)' },
  { value: 'openai', label: 'OpenAI (API)' },
  { value: 'anthropic', label: 'Anthropic Claude (API)' },
  { value: 'gemini', label: 'Google Gemini (API)' },
  { value: 'openrouter', label: 'OpenRouter (Multi-modelo)' },
  { value: 'custom', label: 'OpenAI-Compatible (Custom)' },
];

const MODEL_LABELS: Record<string, string> = {
  'gemini-3.5-flash-lite': 'gemini-3.5-flash-lite · Rápido y recomendado',
  'gemini-3.1-pro-preview': 'gemini-3.1-pro · Mayor criterio',
  'gpt-4o-mini': 'gpt-4o-mini · Rápido y económico',
  'gpt-4o': 'gpt-4o · Equilibrado',
  'gpt-4.1-mini': 'gpt-4.1-mini · Moderno y rápido',
  'gpt-4.1': 'gpt-4.1 · Mayor criterio',
  'claude-sonnet-4-20250514': 'claude-sonnet-4 · Recomendado',
  'claude-3-7-sonnet-latest': 'claude-3.7-sonnet · Clásico',
  'claude-3-5-haiku-latest': 'claude-3.5-haiku · Ultra rápido',
};

function formatErrorMsg(err: unknown, fallback: string): string {
  const raw =
    typeof err === 'string' && err.trim()
      ? err
      : err instanceof Error && err.message.trim()
      ? err.message
      : fallback;

  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { message?: string };
        message?: string;
      };
      const cleanMsg = parsed.error?.message || parsed.message;
      if (cleanMsg) {
        const prefix = raw.slice(0, jsonStart).trim();
        const firstLine = cleanMsg.split('\n')[0].trim();
        return prefix ? `${prefix} ${firstLine}` : firstLine;
      }
    } catch {
      // Fall back to raw string
    }
  }
  return raw;
}

export const AiSettingsGroup: React.FC<AiSettingsGroupProps> = ({
  preferences,
  onUpdatePreferences,
}) => {
  const aiConfig = resolveAiConfig(preferences.aiConfig);
  const providerMeta = AI_PROVIDER_DEFAULTS[aiConfig.provider];

  const [detected, setDetected] = useState<DetectedLocalProvider[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [showAiKey, setShowAiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [pullProgress, setPullProgress] = useState<OllamaPullProgress | null>(null);
  const [pullingModel, setPullingModel] = useState<string | null>(null);

  const updateAiConfig = (patch: Partial<AiGatewayConfig>) => {
    onUpdatePreferences({
      ...preferences,
      aiConfig: {
        ...aiConfig,
        ...patch,
      },
    });
  };

  const handleDetectLocal = async () => {
    setDetecting(true);
    try {
      const res = await detectLocalAiProviders();
      setDetected(res);
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    handleDetectLocal();
  }, []);

  const handleProviderChange = (nextProvider: AiProviderType) => {
    const defaults = AI_PROVIDER_DEFAULTS[nextProvider];
    setAvailableModels([]);
    setAiStatus(null);
    updateAiConfig({
      provider: nextProvider,
      endpointUrl: defaults.endpointUrl,
      model: defaults.needsKey ? defaults.placeholderModel : '',
    });
  };

  const handleApiKeyChange = (rawKey: string) => {
    const inferred = inferProviderFromApiKey(rawKey);
    const nextProvider = inferred ?? aiConfig.provider;
    const defaults = AI_PROVIDER_DEFAULTS[nextProvider];
    const nextConfig: AiGatewayConfig = {
      ...aiConfig,
      apiKey: rawKey,
      provider: nextProvider,
      endpointUrl: inferred ? defaults.endpointUrl : aiConfig.endpointUrl,
      model:
        inferred || !aiConfig.model.trim()
          ? defaults.placeholderModel
          : aiConfig.model,
    };
    onUpdatePreferences({
      ...preferences,
      aiConfig: nextConfig,
    });
    setAiStatus(null);

    // Auto-test when a full key is pasted
    if (rawKey.trim().length >= 20 && nextConfig.model.trim()) {
      window.setTimeout(async () => {
        setTestingAi(true);
        try {
          await sendAiGatewayChat(nextConfig, [
            { role: 'user', content: 'Responde solo con: OK' },
          ]);
          setAiStatus({
            ok: true,
            message: `Listo: conectado a ${defaults.label} (${nextConfig.model}).`,
          });
        } catch (err) {
          setAiStatus({
            ok: false,
            message: formatErrorMsg(err, 'No se pudo validar la API Key.'),
          });
        } finally {
          setTestingAi(false);
        }
      }, 350);
    }
  };

  const handleRefreshModels = async () => {
    setLoadingModels(true);
    setAiStatus(null);
    try {
      const models = await listAiModels(aiConfig);
      setAvailableModels(models);
      if (models.length > 0 && !aiConfig.model.trim()) {
        updateAiConfig({ model: models[0] });
      }
      setAiStatus({
        ok: true,
        message:
          models.length > 0
            ? `${models.length} modelos disponibles encontrados.`
            : 'Conexión OK, pero no se encontraron modelos instalados.',
      });
    } catch (err) {
      setAiStatus({
        ok: false,
        message: formatErrorMsg(err, 'No se pudieron listar los modelos.'),
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingAi(true);
    setAiStatus(null);
    const cleanModel =
      aiConfig.provider === 'gemini'
        ? aiConfig.model.replace(/^models\//, '')
        : aiConfig.model;
    const testConfig =
      cleanModel !== aiConfig.model ? { ...aiConfig, model: cleanModel } : aiConfig;
    if (cleanModel !== aiConfig.model) {
      updateAiConfig({ model: cleanModel });
    }
    try {
      const res = await sendAiGatewayChat(testConfig, [
        { role: 'user', content: 'Responde solo con: OK' },
      ]);
      setAiStatus({
        ok: true,
        message: `Conexión exitosa (${testConfig.model}): "${res.content.slice(0, 60)}"`,
      });
    } catch (err) {
      setAiStatus({
        ok: false,
        message: formatErrorMsg(err, 'Error probando conexión con IA.'),
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handlePullOllama = async (modelId: string) => {
    setPullingModel(modelId);
    setPullProgress({ model: modelId, status: 'Iniciando descarga…' });
    setAiStatus(null);
    try {
      await pullOllamaModel(aiConfig.endpointUrl, modelId, (prog) => {
        setPullProgress(prog);
      });
      updateAiConfig({ provider: 'ollama', model: modelId });
      setAiStatus({
        ok: true,
        message: `Modelo ${modelId} descargado y seleccionado.`,
      });
      await handleDetectLocal();
    } catch (err) {
      setAiStatus({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo descargar el modelo en Ollama.',
      });
    } finally {
      setPullingModel(null);
      setPullProgress(null);
    }
  };

  const ollamaDetected = detected.find((d) => d.provider === 'ollama');
  const pullPercent =
    pullProgress?.total && pullProgress.completed
      ? Math.min(100, Math.round((pullProgress.completed / pullProgress.total) * 100))
      : null;

  const activeModelClean =
    aiConfig.provider === 'gemini'
      ? aiConfig.model.replace(/^models\//, '').trim()
      : aiConfig.model.trim();
  const useCuratedCloudOnly =
    aiConfig.provider === 'openai' ||
    aiConfig.provider === 'anthropic';
  const modelChoices = Array.from(
    new Set([
      ...providerMeta.recommendedModels,
      ...(useCuratedCloudOnly ? [] : availableModels),
      ...(activeModelClean ? [activeModelClean] : []),
    ])
  );
  const showModelSelect =
    modelChoices.length > 0 && aiConfig.provider !== 'custom';

  return (
    <section className={styles.insetGroup}>
      {/* Auto-detect local providers */}
      <div className={styles.insetRowColumn}>
        <div className={styles.aiHeaderRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconIndigo}`}>
              <Bot size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>AI Gateway (Local y API)</span>
              <span className={styles.rowSub}>
                Conecta una IA local corriendo, descarga un modelo o usa tu propia API Key
              </span>
            </div>
          </div>

          <PillButton
            variant="glass"
            size="sm"
            onClick={handleDetectLocal}
            disabled={detecting}
          >
            <RefreshCw size={12} strokeWidth={2.2} />
            <span>{detecting ? 'Buscando…' : 'Detectar IA local'}</span>
          </PillButton>
        </div>

        {detected.length > 0 && (
          <div className={styles.aiDetectedRow}>
            {detected.map((d) => (
              <button
                key={d.provider}
                type="button"
                className={`${styles.aiDetectedPill} ${
                  d.available ? styles.aiDetectedOnline : ''
                }`}
                onClick={() => {
                  if (!d.available) return;
                  setAvailableModels(d.models);
                  updateAiConfig({
                    provider: d.provider,
                    endpointUrl: d.endpointUrl,
                    model: d.models[0] || aiConfig.model,
                  });
                }}
                disabled={!d.available}
                title={
                  d.available
                    ? `Clic para usar ${d.label}`
                    : `${d.label} no detectado en ${d.endpointUrl}`
                }
              >
                <span
                  className={`${styles.aiDot} ${
                    d.available ? styles.aiDotOnline : ''
                  }`}
                />
                <span>
                  {d.label}:{' '}
                  {d.available
                    ? `${d.models.length} ${
                        d.models.length === 1 ? 'modelo' : 'modelos'
                      }`
                    : 'No detectado'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Provider */}
      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconBlue}`}>
            <Cpu size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <span className={styles.rowTitle}>Proveedor de IA</span>
            <span className={styles.rowSub}>Local (Ollama / LM Studio) o nube (BYOK)</span>
          </div>
        </div>
        <div className={styles.rowRight}>
          <CustomSelect<AiProviderType>
            id="ai-provider"
            value={aiConfig.provider}
            options={PROVIDER_OPTIONS}
            ariaLabel="Proveedor de IA"
            onChange={handleProviderChange}
          />
        </div>
      </div>

      {/* Endpoint URL (only shown for Custom OpenAI-Compatible) */}
      {aiConfig.provider === 'custom' && (
        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconGray}`}>
              <Link2 size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <label htmlFor="ai-endpoint" className={styles.rowTitle}>
                Endpoint URL
              </label>
            </div>
          </div>
          <div className={styles.rowRight}>
            <input
              id="ai-endpoint"
              type="text"
              className={styles.input}
              placeholder={providerMeta.endpointUrl}
              value={aiConfig.endpointUrl}
              onChange={(e) => updateAiConfig({ endpointUrl: e.target.value })}
            />
          </div>
        </div>
      )}

      {/* API Key (auto-detects OpenAI, Anthropic, Gemini, OpenRouter) */}
      {(providerMeta.needsKey || aiConfig.provider === 'custom') && (
        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconOrange}`}>
              <KeyRound size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <label htmlFor="ai-api-key" className={styles.rowTitle}>
                API Key ({providerMeta.label})
              </label>
              <span className={styles.rowSub}>
                Pega tu key (Gemini, OpenAI, Claude u OpenRouter) y se configura
                sola ·{' '}
                <button
                  type="button"
                  className={styles.inlineLinkBtn}
                  onClick={() => openExternalUrl(EXTERNAL_LINKS.googleAiStudio)}
                >
                  <span>Obtener gratis en Google AI Studio</span>
                  <ExternalLink size={11} strokeWidth={2.2} />
                </button>
              </span>
            </div>
          </div>
          <div className={styles.rowRight}>
            <input
              id="ai-api-key"
              type={showAiKey ? 'text' : 'password'}
              className={styles.input}
              placeholder="sk-ant-… / sk-… / AIza…"
              value={aiConfig.apiKey}
              onChange={(e) => handleApiKeyChange(e.target.value)}
              autoComplete="off"
            />
            <PillButton
              variant="glass"
              size="sm"
              onClick={() => setShowAiKey((v) => !v)}
            >
              {showAiKey ? 'Ocultar' : 'Mostrar'}
            </PillButton>
          </div>
        </div>
      )}

      {/* Model selection */}
      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconGreen}`}>
            <Sparkles size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <label htmlFor="ai-model-name" className={styles.rowTitle}>
              Modelo activo
            </label>
            <span className={styles.rowSub}>
              {showModelSelect
                ? 'Elegí el modelo o actualizá la lista'
                : `Ej: ${providerMeta.placeholderModel}`}
            </span>
          </div>
        </div>
        <div className={styles.rowRight}>
          {showModelSelect ? (
            <CustomSelect<string>
              id="ai-model-name"
              value={activeModelClean || modelChoices[0]}
              options={modelChoices.map((m) => ({
                value: m,
                label: MODEL_LABELS[m] || m,
              }))}
              ariaLabel="Modelo activo"
              onChange={(val) => updateAiConfig({ model: val })}
            />
          ) : (
            <input
              id="ai-model-name"
              type="text"
              className={styles.input}
              placeholder={providerMeta.placeholderModel}
              value={aiConfig.model}
              onChange={(e) => updateAiConfig({ model: e.target.value })}
            />
          )}
          {!useCuratedCloudOnly && (
            <PillButton
              variant="glass"
              size="sm"
              onClick={handleRefreshModels}
              disabled={loadingModels}
              title="Actualizar modelos disponibles"
            >
              <RefreshCw size={12} strokeWidth={2.2} />
              <span>{loadingModels ? 'Cargando…' : 'Actualizar'}</span>
            </PillButton>
          )}
          <PillButton
            variant="accent"
            size="sm"
            onClick={handleTestConnection}
            disabled={testingAi || !aiConfig.model.trim()}
          >
            {testingAi ? 'Probando…' : 'Probar'}
          </PillButton>
        </div>
      </div>

      {/* Curated Ollama Downloader */}
      {aiConfig.provider === 'ollama' && (
        <div className={styles.insetRowColumn}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconBlue}`}>
              <Download size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>
                Descargar modelo local recomendado (Ollama)
              </span>
              <span className={styles.rowSub}>
                {ollamaDetected?.available
                  ? 'Ollama está activo: elegí un modelo para descargarlo directo desde aquí'
                  : 'Instala y abre Ollama en tu Mac para descargar modelos con 1 clic'}
              </span>
            </div>
          </div>

          <div className={styles.aiCuratedGrid}>
            {CURATED_OLLAMA_MODELS.map((cm) => {
              const isInstalled = ollamaDetected?.models.some(
                (m) => m === cm.id || m.startsWith(`${cm.id}-`)
              );
              const isPulling = pullingModel === cm.id;
              return (
                <div key={cm.id} className={styles.aiCuratedCard}>
                  <div className={styles.aiCuratedTop}>
                    <span className={styles.aiCuratedTitle}>{cm.label}</span>
                    <span className={styles.aiCuratedSize}>{cm.sizeLabel}</span>
                  </div>
                  <p className={styles.aiCuratedDesc}>{cm.description}</p>
                  <div className={styles.aiCuratedActions}>
                    {isInstalled ? (
                      <PillButton
                        variant={aiConfig.model === cm.id ? 'accent' : 'glass'}
                        size="xs"
                        onClick={() => updateAiConfig({ model: cm.id })}
                      >
                        {aiConfig.model === cm.id ? 'Seleccionado' : 'Usar modelo'}
                      </PillButton>
                    ) : (
                      <PillButton
                        variant="glass"
                        size="xs"
                        disabled={!ollamaDetected?.available || Boolean(pullingModel)}
                        onClick={() => handlePullOllama(cm.id)}
                      >
                        <Download size={12} strokeWidth={2.2} />
                        <span>{isPulling ? 'Descargando…' : 'Descargar'}</span>
                      </PillButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {pullProgress && (
            <div className={styles.aiPullBarWrap}>
              <div className={styles.aiPullLabel}>
                <span>
                  {pullProgress.model}: {pullProgress.status}
                </span>
                {pullPercent !== null && <span>{pullPercent}%</span>}
              </div>
              <div className={styles.aiPullTrack}>
                <div
                  className={styles.aiPullFill}
                  style={{ width: `${pullPercent ?? 15}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {aiStatus && (
        <div
          className={`${styles.statusRow} ${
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
    </section>
  );
};
