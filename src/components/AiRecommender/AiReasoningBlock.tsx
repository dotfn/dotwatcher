import React, { useEffect, useState } from 'react';
import { Brain, ChevronDown, Sparkles } from 'lucide-react';
import styles from './AiRecommender.module.css';

interface AiReasoningBlockProps {
  reasoning: string;
  isStreaming?: boolean;
  phase?: 'thinking' | 'answering' | 'resolving_tmdb';
}

/**
 * Collapsible reasoning/thinking disclosure styled with DotWatcher OKLCH tokens.
 * Auto-expands while streaming live thoughts and smoothly collapses once complete.
 */
export const AiReasoningBlock: React.FC<AiReasoningBlockProps> = ({
  reasoning,
  isStreaming = false,
  phase,
}) => {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isStreaming && userExpanded === null) {
      // Remain collapsed by default once completed unless user opened it
    }
  }, [isStreaming, userExpanded]);

  const isOpen = userExpanded !== null ? userExpanded : isStreaming;

  if (!reasoning.trim() && !isStreaming) return null;

  const label = isStreaming
    ? phase === 'resolving_tmdb'
      ? 'Verificando carátulas en TMDB…'
      : phase === 'answering'
      ? 'Redactando recomendaciones…'
      : 'Razonando en vivo…'
    : userExpanded
    ? 'Ocultar razonamiento del modelo'
    : 'Ver razonamiento del modelo';

  return (
    <div className={styles.reasoningWrap}>
      <button
        type="button"
        className={styles.reasoningToggle}
        onClick={() => setUserExpanded(!isOpen)}
        aria-expanded={isOpen}
      >
        {isStreaming ? (
          <Sparkles size={12} strokeWidth={2.2} className={styles.pulseIcon} />
        ) : (
          <Brain size={12} strokeWidth={2.2} />
        )}
        <span>{label}</span>
        <ChevronDown
          size={12}
          strokeWidth={2.2}
          className={`${styles.reasoningChevron} ${
            isOpen ? styles.reasoningChevronOpen : ''
          }`}
        />
      </button>
      {isOpen && reasoning.trim() && (
        <pre className={styles.reasoningBody}>{reasoning.trim()}</pre>
      )}
    </div>
  );
};
