import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  FolderOpen,
  History,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { VaultDatabase } from '../../types/media';
import {
  BackupPreview,
  BackupStatus,
  DEFAULT_BACKUP_RETENTION,
  createRestorePoint,
  getBackupStatus,
  isTauriRuntime,
  mergeRestoredSecrets,
  readBackupFile,
  runBackup,
  subscribeBackupStatus,
  updateBackupConfig,
  validateBackupPayload,
} from '../../services/backup';
import { CustomSelect, SelectOption } from '../CustomSelect/CustomSelect';
import { PillButton, SegmentedControl } from '../ui';
import styles from './SettingsPanel.module.css';

interface BackupSettingsGroupProps {
  vault: VaultDatabase;
  onImportVault: (imported: VaultDatabase) => void;
}

const RETENTION_OPTIONS: SelectOption[] = [7, 14, 30, 60, 90].map((n) => ({
  value: String(n),
  label: `Últimos ${n}`,
}));

type Feedback = { ok: boolean; message: string } | null;

interface PendingRestore extends BackupPreview {
  path: string;
  fileName: string;
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function prettyFolder(path: string): string {
  const icloud = path.match(/Mobile Documents\/com~apple~CloudDocs\/(.*)$/);
  if (icloud) return `iCloud Drive › ${icloud[1].split('/').join(' › ')}`;
  return path.replace(/^\/Users\/[^/]+/, '~');
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const time = d.toLocaleTimeString('es', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (d.toDateString() === now.toDateString()) return `hoy, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `ayer, ${time}`;
  return `${d.toLocaleDateString('es', { day: 'numeric', month: 'short' })}, ${time}`;
}

function formatDay(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}

function errorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  return fallback;
}

export const BackupSettingsGroup: React.FC<BackupSettingsGroupProps> = ({
  vault,
  onImportVault,
}) => {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'config' | 'backup' | 'restore'>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const restoreTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    getBackupStatus()
      .then((s) => alive && setStatus(s))
      .catch((err) =>
        alive && setLoadError(errorMessage(err, 'No se pudo leer la configuración de respaldo.'))
      );
    const unsubscribe = subscribeBackupStatus((s) => alive && setStatus(s));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (pending) confirmRef.current?.focus();
  }, [pending]);

  if (!isTauriRuntime()) return null;

  const folderArg = (s: BackupStatus) => (s.folderIsDefault ? null : s.folder);

  const applyConfig = async (next: {
    enabled: boolean;
    folder: string | null;
    retention: number;
  }) => {
    setBusy('config');
    setFeedback(null);
    try {
      const updated = await updateBackupConfig(next);
      setStatus(updated);
      if (next.enabled) {
        const result = await runBackup(false);
        setStatus(result.status);
        reportRun(result.outcome, result.file);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        message: errorMessage(err, 'No se pudo guardar la configuración de respaldo.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const reportRun = (outcome: string, file: string | null) => {
    const name = file ? fileNameOf(file) : '';
    if (outcome === 'written') {
      setFeedback({ ok: true, message: `Respaldo guardado: ${name}` });
    } else if (outcome === 'unchanged') {
      setFeedback({ ok: true, message: `El respaldo de hoy ya está al día (${name}).` });
    } else if (outcome === 'skippedForeign') {
      setFeedback({
        ok: false,
        message: `Ya existe ${name} y no lo creó DotWatcher, así que no se sobrescribe. El respaldo automático sigue mañana.`,
      });
    }
  };

  const handleToggle = (val: 'off' | 'on') => {
    if (!status) return;
    void applyConfig({
      enabled: val === 'on',
      folder: folderArg(status),
      retention: status.retention,
    });
  };

  const handlePickFolder = async () => {
    if (!status) return;
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: status.folder,
        title: 'Elegí la carpeta de respaldo',
      });
      if (typeof picked !== 'string') return;
      await applyConfig({
        enabled: status.enabled,
        folder: picked,
        retention: status.retention,
      });
    } catch (err) {
      setFeedback({ ok: false, message: errorMessage(err, 'No se pudo elegir la carpeta.') });
    }
  };

  const handleRetention = (val: string) => {
    if (!status) return;
    void applyConfig({
      enabled: status.enabled,
      folder: folderArg(status),
      retention: Number(val) || DEFAULT_BACKUP_RETENTION,
    });
  };

  const handleBackupNow = async () => {
    setBusy('backup');
    setFeedback(null);
    try {
      const result = await runBackup(true);
      setStatus(result.status);
      reportRun(result.outcome, result.file);
    } catch (err) {
      setFeedback({ ok: false, message: errorMessage(err, 'No se pudo crear el respaldo.') });
      getBackupStatus().then(setStatus).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };

  const handleChooseRestore = async () => {
    if (!status) return;
    setFeedback(null);
    try {
      const picked = await openDialog({
        multiple: false,
        directory: false,
        defaultPath: status.folderExists ? status.folder : undefined,
        title: 'Elegí un respaldo para restaurar',
        filters: [{ name: 'Respaldo de DotWatcher', extensions: ['json'] }],
      });
      if (typeof picked !== 'string') return;
      const raw = await readBackupFile(picked);
      const preview = validateBackupPayload(raw);
      setPending({ ...preview, path: picked, fileName: fileNameOf(picked) });
    } catch (err) {
      setPending(null);
      setFeedback({ ok: false, message: errorMessage(err, 'No se pudo leer el respaldo.') });
    }
  };

  const closeConfirm = () => {
    setPending(null);
    restoreTriggerRef.current?.focus();
  };

  const handleConfirmRestore = async () => {
    if (!pending) return;
    setBusy('restore');
    try {
      await createRestorePoint(vault);
      onImportVault(mergeRestoredSecrets(pending.vault, vault) as VaultDatabase);
      setFeedback({
        ok: true,
        message: `Restaurado ${pending.fileName} (${pending.items} obras). Tu biblioteca anterior quedó guardada como copia local.`,
      });
      setPending(null);
      restoreTriggerRef.current?.focus();
    } catch (err) {
      setFeedback({
        ok: false,
        message: errorMessage(err, 'No se pudo restaurar el respaldo. Tu biblioteca no cambió.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleReveal = async (path: string) => {
    try {
      await invoke('reveal_in_explorer', { path });
    } catch (err) {
      setFeedback({ ok: false, message: errorMessage(err, 'No se pudo abrir Finder.') });
    }
  };

  const backupCount = status?.backups.length ?? 0;
  const lastLine = status?.lastBackupAt
    ? `Último respaldo ${formatWhen(status.lastBackupAt)}`
    : 'Todavía no hay respaldos';
  const countLine =
    backupCount === 1 ? '1 copia en la carpeta' : `${backupCount} copias en la carpeta`;

  return (
    <section className={styles.insetGroup} aria-labelledby="backup-group-title">
      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconBlue}`}>
            <CloudUpload size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <span id="backup-group-title" className={styles.rowTitle}>
              Respaldo automático
            </span>
            <span className={styles.rowSub}>
              Una copia por día en una carpeta sincronizada. Sin API keys.
            </span>
          </div>
        </div>
        <SegmentedControl<'off' | 'on'>
          layoutId="settingsBackupPill"
          ariaLabel="Respaldo automático"
          value={status ? (status.enabled ? 'on' : 'off') : null}
          onChange={handleToggle}
          options={[
            { value: 'off', label: 'Desactivado' },
            { value: 'on', label: 'Activado', id: 'backup-enabled-toggle' },
          ]}
        />
      </div>

      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconGray}`}>
            <FolderOpen size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <span className={styles.rowTitle}>Carpeta de respaldo</span>
            {status ? (
              <span className={styles.backupFolderLine} title={status.folder}>
                <span className={styles.backupFolderName}>
                  {prettyFolder(status.folder)}
                </span>
                {status.folderIsDefault && (
                  <span className={styles.backupHint}>sugerida</span>
                )}
              </span>
            ) : (
              <span className={styles.rowSub}>
                {loadError ?? 'Cargando…'}
              </span>
            )}
          </div>
        </div>
        <div className={styles.rowRight}>
          {status?.folderExists && (
            <PillButton
              variant="glass"
              size="sm"
              onClick={() => handleReveal(status.folder)}
            >
              Mostrar en Finder
            </PillButton>
          )}
          <PillButton
            variant="glass"
            size="sm"
            onClick={handlePickFolder}
            disabled={!status || busy !== null}
          >
            Cambiar carpeta…
          </PillButton>
        </div>
      </div>

      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconIndigo}`}>
            <History size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <span className={styles.rowTitle}>Copias que se conservan</span>
            <span className={styles.rowSub}>
              Las más viejas se borran solas; las que pusiste a mano, nunca
            </span>
          </div>
        </div>
        <div className={styles.rowRight}>
          <CustomSelect
            id="backup-retention"
            value={String(status?.retention ?? DEFAULT_BACKUP_RETENTION)}
            options={
              status && !RETENTION_OPTIONS.some((o) => o.value === String(status.retention))
                ? [...RETENTION_OPTIONS, { value: String(status.retention), label: `Últimos ${status.retention}` }]
                : RETENTION_OPTIONS
            }
            ariaLabel="Copias que se conservan"
            onChange={handleRetention}
          />
        </div>
      </div>

      <div className={styles.insetRow}>
        <div className={styles.rowLeft}>
          <span className={`${styles.squircleIcon} ${styles.iconGreen}`}>
            <RotateCcw size={15} strokeWidth={2.2} />
          </span>
          <div className={styles.rowLabels}>
            <span className={styles.rowTitle}>{lastLine}</span>
            <span className={styles.rowSub}>
              {status?.lastError
                ? `Último error: ${status.lastError}`
                : status
                ? countLine
                : ' '}
            </span>
          </div>
        </div>
        <div className={styles.rowRight}>
          <PillButton
            ref={restoreTriggerRef}
            variant="glass"
            size="sm"
            onClick={handleChooseRestore}
            disabled={!status || busy !== null}
            aria-haspopup="dialog"
          >
            Restaurar desde respaldo…
          </PillButton>
          <PillButton
            variant="accent"
            size="sm"
            onClick={handleBackupNow}
            disabled={!status || busy !== null}
            aria-busy={busy === 'backup'}
          >
            {busy === 'backup' ? 'Respaldando…' : 'Respaldar ahora'}
          </PillButton>
        </div>
      </div>

      {pending && (
        <div
          ref={confirmRef}
          className={styles.restoreConfirm}
          role="alertdialog"
          aria-modal="false"
          aria-labelledby="restore-confirm-title"
          aria-describedby="restore-confirm-desc"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && busy !== 'restore') {
              e.stopPropagation();
              closeConfirm();
            }
          }}
        >
          <div className={styles.restoreConfirmHead}>
            <AlertTriangle size={16} strokeWidth={2.2} aria-hidden="true" />
            <span id="restore-confirm-title" className={styles.rowTitle}>
              ¿Reemplazar tu biblioteca con este respaldo?
            </span>
          </div>
          <dl className={styles.restoreFacts}>
            <div className={styles.restoreFactWide}>
              <dt>Archivo</dt>
              <dd title={pending.path}>{pending.fileName}</dd>
            </div>
            <div>
              <dt>Obras</dt>
              <dd className={styles.tabular}>
                {pending.items}
                <span className={styles.restoreDelta}>
                  {' '}(ahora {vault.library.length})
                </span>
              </dd>
            </div>
            <div>
              <dt>Historial</dt>
              <dd className={styles.tabular}>
                {pending.historyEntries === 1
                  ? '1 entrada'
                  : `${pending.historyEntries} entradas`}
              </dd>
            </div>
            {pending.lastActivity && (
              <div>
                <dt>Última actividad</dt>
                <dd>{formatDay(pending.lastActivity)}</dd>
              </div>
            )}
          </dl>
          <p id="restore-confirm-desc" className={styles.restoreNote}>
            Antes de restaurar se guarda una copia local de tu biblioteca
            actual. Tus API keys se mantienen.
          </p>
          <div className={styles.restoreActions}>
            <PillButton
              variant="glass"
              size="sm"
              onClick={closeConfirm}
              disabled={busy === 'restore'}
            >
              Cancelar
            </PillButton>
            <PillButton
              variant="danger"
              size="sm"
              onClick={handleConfirmRestore}
              disabled={busy === 'restore'}
              aria-busy={busy === 'restore'}
            >
              {busy === 'restore' ? 'Restaurando…' : 'Restaurar'}
            </PillButton>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`${styles.statusRow} ${styles.backupFeedback} ${
            feedback.ok ? styles.statusOk : styles.statusErr
          }`}
          role="status"
        >
          {feedback.ok ? (
            <CheckCircle2 size={15} strokeWidth={2.2} />
          ) : (
            <XCircle size={15} strokeWidth={2.2} />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </section>
  );
};
