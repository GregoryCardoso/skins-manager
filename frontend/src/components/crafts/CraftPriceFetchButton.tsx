'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDateTime } from '@/lib/format';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, fetchCraftPrices, fetchSuggestionPrices } from '@/services/api';
import type { CraftDraft, CraftPriceBlock } from '@/types/api';
import Button from '../ui/Button';
import { useMarketSummary } from '../useMarketSummary';
import { craftErrorMessage } from './craftText';
import styles from './crafts.module.css';

export type PriceTarget = { craft: CraftDraft } | { includeHolding: boolean };

interface Props {
  // O que está na tela: o craft do "Testar craft" ou as sugestões. Cada bloco leva o valor mais recente.
  target: PriceTarget;
  // Chaves que faltam ou têm mais de 24 h (`missingPriceCount`) da avaliação na tela; nulo = sem avaliação (sem o botão de busca).
  missing: number | null;
  // A avaliação da mudança atual ainda não chegou.
  stale: boolean;
}

interface Run {
  total: number;
  fetched: number;
  notFound: number;
  running: boolean;
}

// "Buscar preços (N)": repete os blocos do backend até buscar o N do clique, com progresso e "Parar" (que age entre blocos).
export default function CraftPriceFetchButton({ target, missing, stale }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const { summary } = useMarketSummary();
  const [run, setRun] = useState<Run | null>(null);
  const [message, setMessage] = useState<{ text: string; problem: boolean } | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);
  // Ao terminar, o "Parar" sai da tela: o foco vai para a mensagem do resultado, se estava aqui.
  const rootRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const restoreRef = useRef(false);
  useEffect(() => {
    if (run !== null || !restoreRef.current) return;
    restoreRef.current = false;
    statusRef.current?.focus({ preventScroll: true });
  }, [run]);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const stoppedText = (block: CraftPriceBlock): string => {
    if (block.stoppedBy === 'IMPORT_RATE_LIMITED') {
      return block.retryAt ? t('crafts.prices.rateLimitedUntil', { time: formatDateTime(block.retryAt, locale) }) : t('crafts.prices.rateLimited');
    }
    if (block.stoppedBy === 'VALUATION_FALLBACK_LIMIT') return t('crafts.prices.noLimitInfo');
    if (block.stoppedBy === 'VALUATION_DEADLINE') return t('crafts.prices.deadline');
    // Os textos de falha da fonte levam o nome dela (`{source}`).
    return errorMessageFor(new ApiRequestError(block.stoppedBy ?? '', '', 0, { params: { source: 'CSFLOAT' } }), tLoose, locale);
  };

  const start = async () => {
    const total = missing ?? 0;
    let fetched = 0;
    let notFound = 0;
    stopRef.current = false;
    setStopping(false);
    setMessage(null);
    setRun({ total, fetched, notFound, running: true });
    let end: { text: string; problem: boolean } | null = null;
    try {
      while (aliveRef.current) {
        const now = targetRef.current;
        // Craft esvaziado no meio da busca: não há mais o que pedir.
        if ('craft' in now && now.craft.inputs.length === 0) break;
        const block = 'craft' in now ? await fetchCraftPrices(now.craft) : await fetchSuggestionPrices(now.includeHolding);
        fetched += block.fetched;
        notFound += block.notFound;
        if (block.fetched > 0) void invalidate('craft.prices');
        if (!aliveRef.current) return;
        setRun({ total, fetched: Math.min(fetched, total), notFound, running: true });
        if (block.stoppedBy) {
          end = { text: stoppedText(block), problem: true };
          break;
        }
        // `fetched === 0` evita repetir sem fim.
        if (block.remaining <= 0 || fetched >= total || block.fetched === 0) break;
        if (stopRef.current) {
          end = { text: t('crafts.prices.stopped', { done: Math.min(fetched, total), total }), problem: false };
          break;
        }
      }
    } catch (err) {
      end = { text: craftErrorMessage(err, tLoose, locale), problem: true };
    }
    if (!aliveRef.current) return;
    restoreRef.current = document.activeElement === document.body || (rootRef.current?.contains(document.activeElement) ?? false);
    setRun(null);
    setMessage(end ?? { text: t('crafts.prices.done', { count: fetched, notFound }), problem: false });
  };

  const noKey = summary !== null && !summary.configured;
  const running = run?.running === true;
  const disabled = summary === null || noKey || summary.inProgress || stale || missing === null || missing === 0;

  return (
    <div ref={rootRef} className={styles.stack}>
      <div className={styles.actions}>
        {!running && missing !== null && (
          <Button icon="refresh" disabled={disabled} onClick={() => { void start(); }}>
            {missing === 0 ? t('crafts.prices.upToDate') : t('crafts.prices.fetch', { count: missing })}
          </Button>
        )}
        {running && (
          <>
            <Button loading disabled>{t('crafts.prices.progress', { done: run.fetched, total: run.total })}</Button>
            {/* aria-disabled (e não disabled) para o foco ficar no botão até o bloco em andamento terminar. */}
            <Button autoFocus aria-disabled={stopping} onClick={() => { stopRef.current = true; setStopping(true); }}>
              {t(stopping ? 'crafts.prices.stopping' : 'crafts.prices.stop')}
            </Button>
          </>
        )}
        {summary?.inProgress && !running && <span className={styles.small}>{t('crafts.prices.busy')}</span>}
      </div>
      {noKey && (
        <p className={styles.note}>
          {t('crafts.prices.noKey')}{' '}
          <Link prefetch={false} href="/settings/#csfloat">{t('prices.status.configureLink')}</Link>
        </p>
      )}
      <p ref={statusRef} tabIndex={-1} className={message?.problem ? styles.problem : styles.note} role="status" aria-live="polite">{message?.text ?? ''}</p>
    </div>
  );
}
