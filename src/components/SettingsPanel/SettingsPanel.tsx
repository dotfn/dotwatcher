import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  FolderHeart,
  Globe,
  HardDrive,
  KeyRound,
  LayoutGrid,
  MapPin,
  Palette,
  Search,
  Settings,
  Sparkles,
  SunMoon,
  Tv,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  AccentName,
  GridDensity,
  ThemeMode,
  UserPreferences,
  VaultDatabase,
} from '../../types/media';
import { getTmdbImageUrl, verifyTmdbApiKey } from '../../services/tmdb';
import { useTmdbRegionProvidersQuery } from '../../hooks/useTmdbQueries';
import { EXTERNAL_LINKS, openExternalUrl } from '../../utils/externalLink';
import { CustomSelect, SelectOption } from '../CustomSelect/CustomSelect';
import { PillButton, ProviderChipsSkeleton, SegmentedControl } from '../ui';
import { AiSettingsGroup } from './AiSettingsGroup';
import { BackupSettingsGroup } from './BackupSettingsGroup';
import styles from './SettingsPanel.module.css';

interface SettingsPanelProps {
  preferences: UserPreferences;
  vault: VaultDatabase;
  storagePath: string;
  onUpdatePreferences: (next: UserPreferences) => void;
  onImportVault: (imported: VaultDatabase) => void;
  onOpenOnboarding?: () => void;
}

const LANGUAGE_OPTIONS: SelectOption<UserPreferences['tmdbLanguage']>[] = [
  { value: 'es-MX', label: 'Español (Latinoamérica · es-MX)' },
  { value: 'es-ES', label: 'Español (España · es-ES)' },
  { value: 'en-US', label: 'English (Original · en-US)' },
  { value: 'ja-JP', label: '日本語 (ja-JP)' },
];

const REGION_OPTIONS: SelectOption<UserPreferences['tmdbRegion']>[] = [
  { value: 'AR', label: 'Argentina (AR)' },
  { value: 'MX', label: 'México (MX)' },
  { value: 'ES', label: 'España (ES)' },
  { value: 'US', label: 'Estados Unidos (US)' },
  { value: 'JP', label: 'Japón (JP)' },
];

const ACCENT_OPTIONS: { value: AccentName; label: string }[] = [
  { value: 'cobalt', label: 'Azul Apple' },
  { value: 'amber', label: 'Ámbar' },
  { value: 'crimson', label: 'Carmesí' },
  { value: 'emerald', label: 'Esmeralda' },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  preferences,
  vault,
  storagePath,
  onUpdatePreferences,
  onImportVault,
  onOpenOnboarding,
}) => {
  const [apiKeyDraft, setApiKeyDraft] = useState(preferences.tmdbApiKey);
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [newListDraft, setNewListDraft] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [lastExportedPath, setLastExportedPath] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [providerSearch, setProviderSearch] = useState('');
  const [showAllRegionProviders, setShowAllRegionProviders] = useState(false);

  const { data: regionProviders = [], isLoading: loadingProviders } =
    useTmdbRegionProvidersQuery();

  const handleToggleProvider = (providerId: number) => {
    const current = preferences.myStreamingProviders || [];
    const exists = current.includes(providerId);
    const next = exists
      ? current.filter((id) => id !== providerId)
      : [...current, providerId];
    onUpdatePreferences({
      ...preferences,
      myStreamingProviders: next,
    });
  };

  const handleSaveAndTestKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = apiKeyDraft.trim();
    onUpdatePreferences({
      ...preferences,
      tmdbApiKey: cleaned,
    });
    if (!cleaned) {
      setKeyStatus({
        ok: false,
        message: 'API Key eliminada de la configuración local.',
      });
      return;
    }
    setTestingKey(true);
    const result = await verifyTmdbApiKey(cleaned, preferences.tmdbLanguage);
    setKeyStatus(result);
    setTestingKey(false);
  };

  const handleAddCustomList = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newListDraft.trim();
    if (!clean || preferences.customLists.includes(clean)) {
      setNewListDraft('');
      return;
    }
    onUpdatePreferences({
      ...preferences,
      customLists: [...preferences.customLists, clean],
    });
    setNewListDraft('');
  };

  const handleRemoveCustomList = (name: string) => {
    onUpdatePreferences({
      ...preferences,
      customLists: preferences.customLists.filter((l) => l !== name),
    });
  };

  const handleExportJson = async () => {
    const filename = `dotwatcher-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const payload = JSON.stringify(vault, null, 2);
    const isTauri =
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

    if (isTauri) {
      try {
        const savedPath = await invoke<string | null>('export_vault', {
          filename,
          payload,
        });
        if (!savedPath) {
          return;
        }
        setLastExportedPath(savedPath);
        setImportFeedback(`Respaldo exportado en: ${savedPath}`);
      } catch (err) {
        setLastExportedPath(null);
        setImportFeedback(
          err instanceof Error
            ? err.message
            : 'No se pudo exportar el respaldo JSON.'
        );
      }
      return;
    }

    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setLastExportedPath(null);
    setImportFeedback(`Respaldo descargado: ${filename}`);
  };

  const handleRevealInExplorer = async (targetPath: string) => {
    try {
      await invoke('reveal_in_explorer', { path: targetPath });
    } catch (err) {
      setImportFeedback(
        err instanceof Error
          ? err.message
          : 'No se pudo abrir el explorador del sistema.'
      );
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as VaultDatabase;
        if (!Array.isArray(parsed.library)) {
          throw new Error('El archivo JSON no contiene una biblioteca válida.');
        }
        onImportVault(parsed);
        setApiKeyDraft(parsed.preferences?.tmdbApiKey || '');
        setImportFeedback(
          `Respaldo restaurado correctamente (${parsed.library.length} obras).`
        );
      } catch (err) {
        setImportFeedback(
          err instanceof Error
            ? err.message
            : 'No se pudo leer el archivo JSON.'
        );
      }
    };
    reader.readAsText(file);
  };

  return (
    <section className={styles.settingsColumn}>
      {/* macOS System Settings Centered Header Card */}
      <header className={styles.heroCard}>
        <div className={styles.heroIconBadge} aria-hidden="true">
          <Settings size={28} strokeWidth={2} />
        </div>
        <h1 className={styles.heroTitle}>General y Cuenta TMDB</h1>
        <p className={styles.heroDesc}>
          Administra tu credencial personal de TheMovieDB, idioma de metadatos,
          apariencia de sala y almacenamiento local.
        </p>
        {onOpenOnboarding && (
          <div className={styles.heroActions}>
            <PillButton variant="glass" size="xs" onClick={onOpenOnboarding}>
              <Sparkles size={12} strokeWidth={2.2} />
              <span>Abrir guía de inicio</span>
            </PillButton>
          </div>
        )}
      </header>

      {/* Group 1: TMDB API Key & Language/Region */}
      <section className={styles.insetGroup}>
        <form onSubmit={handleSaveAndTestKey} className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconBlue}`}>
              <KeyRound size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <label htmlFor="tmdb-api-key" className={styles.rowTitle}>
                API Key de TheMovieDB
              </label>
              <span className={styles.rowSub}>
                Soporta API Key v3 o Read Access Token v4 ·{' '}
                <button
                  type="button"
                  className={styles.inlineLinkBtn}
                  onClick={() => openExternalUrl(EXTERNAL_LINKS.tmdbApi)}
                >
                  <span>Obtener gratis</span>
                  <ExternalLink size={11} strokeWidth={2.2} />
                </button>
              </span>
            </div>
          </div>

          <div className={styles.rowRight}>
            <input
              id="tmdb-api-key"
              type={showKey ? 'text' : 'password'}
              className={styles.input}
              placeholder="Pegar API Key o Token…"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              autoComplete="off"
            />
            <PillButton
              variant="glass"
              size="sm"
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? 'Ocultar' : 'Mostrar'}
            </PillButton>
            <PillButton
              type="submit"
              variant="accent"
              size="sm"
              disabled={testingKey}
            >
              {testingKey ? 'Probando…' : 'Verificar'}
            </PillButton>
          </div>
        </form>

        {keyStatus && (
          <div
            className={`${styles.statusRow} ${
              keyStatus.ok ? styles.statusOk : styles.statusErr
            }`}
            role="status"
          >
            {keyStatus.ok ? (
              <CheckCircle2 size={15} strokeWidth={2.2} />
            ) : (
              <XCircle size={15} strokeWidth={2.2} />
            )}
            <span>{keyStatus.message}</span>
          </div>
        )}

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconIndigo}`}>
              <Globe size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Idioma de metadatos</span>
              <span className={styles.rowSub}>
                Títulos, pósters y sinopsis descargadas de TMDB
              </span>
            </div>
          </div>
          <div className={styles.rowRight}>
            <CustomSelect<UserPreferences['tmdbLanguage']>
              id="tmdb-lang"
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
          </div>
        </div>

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconGreen}`}>
              <MapPin size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Región de cartelera</span>
            </div>
          </div>
          <div className={styles.rowRight}>
            <CustomSelect<UserPreferences['tmdbRegion']>
              id="tmdb-region"
              value={preferences.tmdbRegion}
              options={REGION_OPTIONS}
              ariaLabel="Región de cartelera"
              onChange={(val) =>
                onUpdatePreferences({
                  ...preferences,
                  tmdbRegion: val,
                })
              }
            />
          </div>
        </div>

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconIndigo}`}>
              <Tv size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Mis plataformas de streaming</span>
              <span className={styles.rowSub}>
                {preferences.myStreamingProviders.length === 0
                  ? 'Mostrando todas las plataformas disponibles'
                  : `${preferences.myStreamingProviders.length} ${
                      preferences.myStreamingProviders.length === 1
                        ? 'plataforma seleccionada'
                        : 'plataformas seleccionadas'
                    } para filtrar en Dónde ver`}
              </span>
            </div>
          </div>
          {preferences.myStreamingProviders.length > 0 && (
            <PillButton
              variant="glass"
              size="sm"
              onClick={() =>
                onUpdatePreferences({
                  ...preferences,
                  myStreamingProviders: [],
                })
              }
            >
              Mostrar todas
            </PillButton>
          )}
        </div>

        <div className={styles.providerPickerBlock}>
          {!preferences.tmdbApiKey.trim() ? (
            <p className={styles.providerHintText}>
              Configurá tu API Key de TMDB para cargar las plataformas de{' '}
              {preferences.tmdbRegion}.
            </p>
          ) : loadingProviders ? (
            <div
              aria-busy="true"
              aria-label={`Cargando plataformas de ${preferences.tmdbRegion}`}
            >
              <ProviderChipsSkeleton count={10} />
            </div>
          ) : regionProviders.length === 0 ? (
            <p className={styles.providerHintText}>
              No se encontraron plataformas para {preferences.tmdbRegion}.
            </p>
          ) : (
            (() => {
              const q = providerSearch.trim().toLowerCase();
              const matchesSearch = (name: string) => {
                if (!q) return true;
                const lower = name.toLowerCase();
                if (lower.includes(q)) return true;
                // Alias matching: HBO <-> Max, Prime <-> Amazon
                if (q.includes('hbo') && lower.includes('max')) return true;
                if (q.includes('max') && lower.includes('hbo')) return true;
                if (q.includes('amazon') && lower.includes('prime')) return true;
                return false;
              };

              const visibleProviders = q
                ? regionProviders.filter((p) => matchesSearch(p.providerName))
                : showAllRegionProviders
                ? regionProviders
                : regionProviders.filter(
                    (p, idx) =>
                      idx < 12 ||
                      preferences.myStreamingProviders.includes(p.providerId)
                  );

              return (
                <>
                  <div className={styles.providerToolbar}>
                    <div className={styles.providerSearchWrap}>
                      <Search
                        size={14}
                        strokeWidth={2.2}
                        className={styles.providerSearchIcon}
                      />
                      <input
                        type="text"
                        className={styles.providerSearchInput}
                        placeholder="Buscar plataforma (ej. HBO, Max, Crunchyroll…)"
                        value={providerSearch}
                        onChange={(e) => setProviderSearch(e.target.value)}
                      />
                      {providerSearch && (
                        <button
                          type="button"
                          className={styles.providerSearchClear}
                          aria-label="Limpiar búsqueda"
                          onClick={() => setProviderSearch('')}
                        >
                          <X size={12} strokeWidth={2.4} />
                        </button>
                      )}
                    </div>
                    {!q && regionProviders.length > 12 && (
                      <PillButton
                        variant="glass"
                        size="sm"
                        onClick={() => setShowAllRegionProviders((v) => !v)}
                      >
                        {showAllRegionProviders
                          ? 'Ver principales'
                          : `Ver todas (${regionProviders.length})`}
                      </PillButton>
                    )}
                  </div>

                  {visibleProviders.length === 0 ? (
                    <p className={styles.providerHintText}>
                      No hay plataformas que coincidan con “{providerSearch}”.
                    </p>
                  ) : (
                    <div className={styles.providerPickerGrid}>
                      {visibleProviders.map((provider) => {
                        const isSelected =
                          preferences.myStreamingProviders.includes(
                            provider.providerId
                          );
                        const logoUrl = getTmdbImageUrl(
                          provider.logoPath,
                          'w92'
                        );
                        return (
                          <button
                            key={provider.providerId}
                            type="button"
                            className={`${styles.providerOptionChip} ${
                              isSelected ? styles.providerOptionActive : ''
                            }`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              handleToggleProvider(provider.providerId)
                            }
                          >
                            <span className={styles.providerOptionMain}>
                              {logoUrl && (
                                <img
                                  src={logoUrl}
                                  alt=""
                                  className={styles.providerOptionLogo}
                                  loading="lazy"
                                />
                              )}
                              <span className={styles.providerOptionName}>
                                {provider.providerName}
                              </span>
                            </span>
                            <span
                              className={styles.providerCheckBadge}
                              aria-hidden="true"
                            >
                              <Check size={11} strokeWidth={3} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()
          )}
        </div>
      </section>

      {/* Group 1.5: AI Gateway (Local & API) */}
      <AiSettingsGroup
        preferences={preferences}
        onUpdatePreferences={onUpdatePreferences}
      />

      {/* Group 2: Appearance & Visual Preferences */}
      <section className={styles.insetGroup}>
        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconGray}`}>
              <SunMoon size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Apariencia</span>
              <span className={styles.rowSub}>
                Modo oscuro de sala o modo claro
              </span>
            </div>
          </div>
          <SegmentedControl<ThemeMode>
            layoutId="settingsThemePill"
            ariaLabel="Apariencia"
            value={preferences.theme}
            onChange={(theme) =>
              onUpdatePreferences({ ...preferences, theme })
            }
            options={[
              { value: 'dark', label: 'Oscuro' },
              { value: 'light', label: 'Claro' },
            ]}
          />
        </div>

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconOrange}`}>
              <Palette size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Color de acento</span>
            </div>
          </div>
          <SegmentedControl<AccentName>
            layoutId="settingsAccentPill"
            ariaLabel="Color de acento"
            value={preferences.accent}
            onChange={(accent) =>
              onUpdatePreferences({ ...preferences, accent })
            }
            options={ACCENT_OPTIONS}
          />
        </div>

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconBlue}`}>
              <LayoutGrid size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Tamaño de pósters</span>
            </div>
          </div>
          <SegmentedControl<GridDensity>
            layoutId="settingsDensityPill"
            ariaLabel="Tamaño de pósters"
            value={preferences.gridDensity}
            onChange={(gridDensity) =>
              onUpdatePreferences({ ...preferences, gridDensity })
            }
            options={[
              { value: 'comfortable', label: 'Estándar' },
              { value: 'compact', label: 'Compacto' },
            ]}
          />
        </div>

        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconCrimson}`}>
              <EyeOff size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Protección anti-spoilers</span>
              <span className={styles.rowSub}>
                Oculta la sinopsis en la ficha hasta que decidas mostrarla
              </span>
            </div>
          </div>
          <SegmentedControl<'off' | 'on'>
            layoutId="settingsSpoilersPill"
            ariaLabel="Protección anti-spoilers"
            value={preferences.hideSpoilers ? 'on' : 'off'}
            onChange={(val) =>
              onUpdatePreferences({
                ...preferences,
                hideSpoilers: val === 'on',
              })
            }
            options={[
              { value: 'off', label: 'Desactivado' },
              { value: 'on', label: 'Activado', id: 'hide-spoilers-toggle' },
            ]}
          />
        </div>
      </section>

      {/* Group 3: Profile & Custom Lists */}
      <section className={styles.insetGroup}>
        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconGreen}`}>
              <User size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <label htmlFor="profile-name" className={styles.rowTitle}>
                Nombre en barra lateral
              </label>
            </div>
          </div>
          <div className={styles.rowRight}>
            <input
              id="profile-name"
              type="text"
              className={styles.inputSmall}
              value={preferences.profileName}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  profileName: e.target.value,
                })
              }
            />
            <label htmlFor="profile-avatar" className={styles.srOnly}>
              Iniciales de avatar
            </label>
            <input
              id="profile-avatar"
              type="text"
              maxLength={2}
              className={styles.inputMini}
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

        <div className={styles.insetRowColumn}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconIndigo}`}>
              <FolderHeart size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Colecciones personales</span>
              <span className={styles.rowSub}>
                Aparecen en la barra lateral para filtrar tu biblioteca
              </span>
            </div>
          </div>

          <div className={styles.tagList}>
            {preferences.customLists.map((list) => (
              <span key={list} className={styles.listChip}>
                <span>{list}</span>
                <button
                  type="button"
                  className={styles.chipRemove}
                  onClick={() => handleRemoveCustomList(list)}
                  aria-label={`Eliminar colección ${list}`}
                >
                  <X size={13} strokeWidth={2.3} />
                </button>
              </span>
            ))}
          </div>

          <form onSubmit={handleAddCustomList} className={styles.inlineAddRow}>
            <label htmlFor="new-custom-list" className={styles.srOnly}>
              Nueva colección
            </label>
            <input
              id="new-custom-list"
              type="text"
              className={styles.input}
              placeholder="Añadir colección (ej. Ghibli, Sci-Fi)…"
              value={newListDraft}
              onChange={(e) => setNewListDraft(e.target.value)}
            />
            <PillButton type="submit" variant="glass" size="sm">
              Añadir
            </PillButton>
          </form>
        </div>
      </section>

      {/* Group 4: Storage & JSON Backup */}
      <section className={styles.insetGroup}>
        <div className={styles.insetRow}>
          <div className={styles.rowLeft}>
            <span className={`${styles.squircleIcon} ${styles.iconGray}`}>
              <HardDrive size={15} strokeWidth={2.2} />
            </span>
            <div className={styles.rowLabels}>
              <span className={styles.rowTitle}>Archivo de base de datos</span>
              <code className={styles.pathCode}>{storagePath}</code>
            </div>
          </div>
          <div className={styles.rowRight}>
            <PillButton
              variant="glass"
              size="sm"
              onClick={handleExportJson}
            >
              Exportar JSON
            </PillButton>
            <PillButton
              variant="glass"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Importar JSON
            </PillButton>
            <input
              ref={fileInputRef}
              id="import-json-input"
              type="file"
              accept="application/json"
              className={styles.hiddenFile}
              onChange={handleImportFile}
            />
          </div>
        </div>
        {importFeedback && (
          <div className={styles.statusRow}>
            <span>{importFeedback}</span>
            {lastExportedPath && (
              <PillButton
                variant="glass"
                size="sm"
                onClick={() => handleRevealInExplorer(lastExportedPath)}
              >
                Mostrar en Finder
              </PillButton>
            )}
          </div>
        )}
      </section>

      {/* Group 5: Automatic backup to a synced folder */}
      <BackupSettingsGroup vault={vault} onImportVault={onImportVault} />
    </section>
  );
};
