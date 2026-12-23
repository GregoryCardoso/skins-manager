'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import {
  EMPTY_CRAFT, addCatalog, buildDraft, contractItemIds, craftCapacity, groupEntries, pruneStores, removeEntries, setOutcomePrice, stateFromSaved, stateFromUnits,
  stockIds, toggleStock, updateEntries, draftSignature, withSnapshots, type CraftState,
} from '@/lib/craft';
import { formatDate } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, evaluateCraft, getCraft, getTradeUpCandidates, listStores } from '@/services/api';
import type { CraftEvaluation, CraftError, CraftInputView, CraftWarning, SavedCraft, TradeUpHangingLost } from '@/types/api';
import TradeUpHangingWarning from '../tradeUps/TradeUpHangingWarning';
import TradeUpInputPicker from '../tradeUps/TradeUpInputPicker';
import { reasonText } from '../tradeUps/tradeUpText';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Panel from '../ui/Panel';
import SegmentedControl from '../ui/SegmentedControl';
import Select from '../ui/Select';
import Spinner from '../ui/Spinner';
import { useToast } from '../ui/Toast';
import Badge from '../ui/Badge';
import CraftCatalogForm from './CraftCatalogForm';
import CraftInputList from './CraftInputList';
import CraftOutcomeTable from './CraftOutcomeTable';
import CraftPriceFetchButton from './CraftPriceFetchButton';
import CraftSaveModal from './CraftSaveModal';
import SavedCraftList from './SavedCraftList';
import CraftSummary from './CraftSummary';
import { craftErrorMessage } from './craftText';
import styles from './crafts.module.css';

interface Props {
  onUseInContract: (itemIds: number[]) => void;
  onDetach?: (itemId: number) => void;
  busyItemId?: number | null;
  // Unidades vindas das sugestões ("Testar"). `nonce` distingue dois pedidos iguais.
  incoming?: { nonce: number; itemIds: number[] } | null;
  onIncomingHandled?: () => void;
}

// O que substitui o craft atual: um craft salvo (`FOUND`: já carregado), as unidades de uma sugestão ou o craft vazio.
type Opening = { type: 'SAVED'; id: number } | { type: 'FOUND'; found: SavedCraft } | { type: 'UNITS'; itemIds: number[] } | { type: 'CLEAR' };

type Source = 'STOCK' | 'CATALOG';
const DEFAULT_STORE = 'DEFAULT';

// Aba "Testar craft" (17.2 e 17.3, D442): contrato hipotético com skins do estoque e do catálogo. A avaliação é do backend e refeita a cada
// mudança, com o resultado anterior visível durante a carga. Só "Salvar" grava (as escolhas, nunca os resultados).
export default function CraftTester({ onUseInContract, onDetach, busyItemId = null, incoming = null, onIncomingHandled }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const [craft, setCraft] = useState<CraftState>(EMPTY_CRAFT);
  const [source, setSource] = useState<Source>('STOCK');
  const toast = useToast();
  const invalidate = useInvalidate();
  // O craft salvo que está aberto e o corpo como foi gravado (para saber se há alterações).
  const [saved, setSaved] = useState<{ id: number; name: string; snapshot: string; lostStores: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<Opening | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(0);

  const candidatesQuery = useQuery({ queryKey: queryKeys.items.tradeUps.candidates, queryFn: ({ signal }) => getTradeUpCandidates(signal) });
  const storesQuery = useQuery({ queryKey: queryKeys.stores.all, queryFn: ({ signal }) => listStores(signal) });
  const stores = useMemo(() => storesQuery.data ?? [], [storesQuery.data]);
  const activeStores = useMemo(() => stores.filter((s) => s.isActive), [stores]);
  const saleStores = useMemo(() => activeStores.filter((s) => s.sellsHere !== false), [activeStores]);

  useEffect(() => {
    if (storesQuery.data) setCraft((current) => pruneStores(current, new Set(storesQuery.data.map((s) => s.id))));
  }, [storesQuery.data]);

  const draft = useMemo(() => buildDraft(craft), [craft]);
  // Para as respostas que chegam depois: o craft de agora e o número do último pedido de substituição.
  const craftRef = useRef(craft);
  craftRef.current = craft;
  const openSeq = useRef(0);
  const hasEntries = craft.entries.length > 0;
  // Guarda de quais linhas é a resposta: depois de remover uma, a anterior (ainda na tela) não troca os valores de lugar. As linhas entram
  // na chave: o mesmo corpo montado de novo (reabrir um craft) tem outras linhas.
  const uids = craft.entries.map((e) => e.uid);
  const evaluation = useQuery({
    queryKey: queryKeys.items.crafts.evaluate(draft, uids),
    queryFn: async ({ signal }) => ({ uids, result: await evaluateCraft(draft, signal) }),
    enabled: hasEntries,
    placeholderData: keepPreviousData,
  });
  const result: CraftEvaluation | null = hasEntries ? evaluation.data?.result ?? null : null;
  // Se a avaliação recusa a mudança (um preço digitado, por exemplo), a última boa mantém os resultados na tela para desfazer.
  const [lastGood, setLastGood] = useState<typeof evaluation.data>(undefined);
  useEffect(() => {
    if (!hasEntries) setLastGood(undefined);
    else if (evaluation.data && !evaluation.isPlaceholderData) setLastGood(evaluation.data);
  }, [hasEntries, evaluation.data, evaluation.isPlaceholderData]);
  const unsaved = hasEntries && (saved === null || draftSignature(draft) !== saved.snapshot);
  const shown = !hasEntries ? undefined : evaluation.data ?? (evaluation.error ? lastGood : undefined);
  const table = shown?.result ?? null;
  const current = result !== null && !evaluation.isPlaceholderData && !evaluation.error;
  const views = useMemo(() => {
    const out = new Map<number, CraftInputView>();
    shown?.uids.forEach((uid, index) => { const view = shown.result.inputs[index]; if (view) out.set(uid, view); });
    return out;
  }, [shown]);

  // Remover uma linha tira do ar o botão em foco: o foco vai para a linha que ficou no lugar (ou para o quadro, se não sobrou).
  const entriesRef = useRef<HTMLDivElement>(null);
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    const index = removedAt.current;
    if (index === null) return;
    removedAt.current = null;
    const buttons = entriesRef.current?.querySelectorAll<HTMLButtonElement>('[data-craft-remove]') ?? [];
    (buttons[Math.min(index, buttons.length - 1)] ?? entriesRef.current)?.focus();
  }, [craft.entries]);

  // Abrir por cima: o craft novo ocupa o lugar, e o foco vai para as entradas dele (depois de o diálogo devolver o foco).
  useEffect(() => {
    if (loaded === 0) return undefined;
    const timer = setTimeout(() => entriesRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [loaded]);
  const replaceCraft = (next: CraftState) => {
    setLastGood(undefined);
    setCraft(next);
    setLoaded((n) => n + 1);
  };
  const applySaved = (found: SavedCraft) => {
    const next = stateFromSaved(found, craftRef.current.nextUid);
    setSaved({ id: found.id, name: found.name, snapshot: draftSignature(buildDraft(next)), lostStores: found.lostStoreNames });
    replaceCraft(next);
  };
  // Só o último pedido vale: a resposta de um anterior é ignorada.
  const dropPending = () => {
    openSeq.current += 1;
    setOpeningId(null);
    return openSeq.current;
  };
  const open = (opening: Opening) => {
    setAsking(null);
    if (opening.type === 'FOUND') {
      applySaved(opening.found);
      return;
    }
    const seq = dropPending();
    if (opening.type === 'CLEAR') {
      removedAt.current = 0;
      setSaved(null);
      setCraft((state) => ({ ...EMPTY_CRAFT, nextUid: state.nextUid }));
      return;
    }
    if (opening.type === 'UNITS') {
      setSaved(null);
      replaceCraft(stateFromUnits(opening.itemIds, candidatesQuery.data?.units ?? [], craftRef.current.nextUid));
      return;
    }
    const before = craftRef.current;
    setOpeningId(opening.id);
    getCraft(opening.id)
      .then((found) => {
        if (seq !== openSeq.current) return;
        // Editado durante a carga: pergunta antes de substituir.
        if (craftRef.current !== before) setAsking({ type: 'FOUND', found });
        else applySaved(found);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiRequestError && err.code === 'CRAFT_NOT_FOUND') void invalidate('craft.delete');
        if (seq === openSeq.current) toast.show({ tone: 'danger', message: craftErrorMessage(err, tLoose, locale) });
      })
      .finally(() => { if (seq === openSeq.current) setOpeningId(null); });
  };
  const requestOpen = (opening: Opening) => (unsaved ? setAsking(opening) : open(opening));
  const gone = (entry: { uid: number; unit: { id: number | null } }) => views.get(entry.uid)?.unavailable === 'DELETED'
    || (candidatesQuery.data !== undefined && !candidatesQuery.data.units.some((u) => u.id === entry.unit.id));

  // "Testar" de uma sugestão: espera as candidatas (os dados das unidades).
  const candidateUnits = candidatesQuery.data?.units;
  useEffect(() => {
    if (!incoming || !candidateUnits) return;
    requestOpen({ type: 'UNITS', itemIds: incoming.itemIds });
    onIncomingHandled?.();
    // Só um pedido novo (ou a chegada das candidatas) dispara.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming?.nonce, candidateUnits]);

  const capacity = craftCapacity(craft.entries);
  const total = result?.requiredCount ?? capacity;
  const contractIds = current ? contractItemIds(craft.entries, result) : null;

  const nameOfKey = (inputKey: string | undefined): string => {
    const index = result?.inputs.findIndex((i) => i.inputKey === inputKey) ?? -1;
    const view = index < 0 ? null : result?.inputs[index] ?? null;
    // A unidade excluída vem sem nome: vale o da linha do craft.
    const entry = craft.entries.find((e) => e.uid === evaluation.data?.uids[index]);
    const skin = entry ? (entry.source === 'STOCK' ? entry.unit : entry.skin) : null;
    const name = view?.name ? localizedOrName(view.name, view.localizedName) : skin ? localizedOrName(skin.name, skin.localizedName) : '?';
    return t('crafts.inputs.entryName', { name, position: index + 1 });
  };
  const errorLine = (error: CraftError): string => {
    const reason = error.reason === 'INPUT_UNAVAILABLE' && error.unavailable
      ? t(`crafts.unavailable.${error.unavailable}`)
      : reasonText(tLoose, locale, error.reason, error.tradeUnlockAt);
    return error.inputKey ? t('tradeUps.simulation.itemError', { name: nameOfKey(error.inputKey), reason }) : reason;
  };
  const warningText = (warning: CraftWarning): string | null => {
    if (warning.type === 'AMBIGUOUS_GROUP') return t('tradeUps.warnings.AMBIGUOUS_GROUP');
    if (warning.type === 'FLOAT_UNAVAILABLE') return t('tradeUps.warnings.FLOAT_UNAVAILABLE');
    if (warning.type === 'STORE_NOT_FOR_SALE') return t('crafts.warnings.storeNotForSale', { name: stores.find((s) => s.id === warning.storeId)?.name ?? '' });
    return null;
  };
  const hangingLost: TradeUpHangingLost[] = result?.hangingLost ?? [];

  const defaultStore = result?.saleStore && result.saleStore.source !== 'CHOSEN' ? result.saleStore.name : null;
  const chosen = craft.saleStoreId;
  const saleOptions = chosen !== null && !saleStores.some((s) => s.id === chosen) ? [...saleStores, ...stores.filter((s) => s.id === chosen)] : saleStores;

  return (
    <div className={styles.layout}>
      <Banner tone="info" announce={false}>{t('crafts.disclaimer')}</Banner>
      <CraftSummary evaluation={result} />

      <div className={styles.columns}>
        <div className={styles.column}>
          <Panel title={t('crafts.add.title')}>
            <div className={styles.stack}>
              <SegmentedControl<Source>
                label={t('crafts.add.sourceLabel')}
                value={source}
                onChange={setSource}
                options={[{ value: 'STOCK', label: t('crafts.add.stock') }, { value: 'CATALOG', label: t('crafts.add.catalog') }]}
              />
              {source === 'STOCK' && (
                candidatesQuery.error ? (
                  <Banner tone="danger" onRetry={() => { void candidatesQuery.refetch(); }}>{craftErrorMessage(candidatesQuery.error, tLoose, locale)}</Banner>
                ) : (
                  <TradeUpInputPicker
                    craft
                    units={candidatesQuery.data?.units ?? []}
                    selectedIds={stockIds(craft.entries)}
                    // Sem vaga, só dá para remover.
                    capacity={stockIds(craft.entries).length + Math.max(0, capacity - craft.entries.length)}
                    loading={candidatesQuery.isPending}
                    catalogHasCollections={candidatesQuery.data?.catalogHasCollections ?? true}
                    onToggle={(id) => {
                      const unit = candidatesQuery.data?.units.find((u) => u.id === id);
                      if (unit) setCraft((state) => toggleStock(state, unit));
                    }}
                  />
                )
              )}
              {/* O formulário fica montado para não perder o que foi digitado ao trocar a origem. */}
              <div hidden={source !== 'CATALOG'}>
                <CraftCatalogForm entries={craft.entries} stores={activeStores} onAdd={(entry, quantity) => setCraft((state) => addCatalog(state, entry, quantity))} />
              </div>
            </div>
          </Panel>

          <Panel
            title={t('crafts.inputs.title', { count: craft.entries.length, total })}
            // Os `uid` continuam crescendo, para uma linha nova não herdar os valores da avaliação anterior.
            actions={hasEntries ? (
              <>
                <Button size="sm" variant="primary" onClick={() => setSaving(true)}>{t('crafts.save.button')}</Button>
                <Button size="sm" onClick={() => requestOpen({ type: 'CLEAR' })}>{t('crafts.inputs.clear')}</Button>
              </>
            ) : undefined}
          >
            <div ref={entriesRef} tabIndex={-1} className={styles.stack}>
            {saved && hasEntries && (
              <div className={styles.values}>
                <span className={styles.small}>{t('crafts.save.editing', { name: saved.name })}</span>
                {unsaved && <Badge tone="pending">{t('crafts.save.unsaved')}</Badge>}
              </div>
            )}
            {saved && hasEntries && saved.lostStores.length > 0 && (
              <Banner tone="warning" announce={false}>
                {t('crafts.lostStores', { names: saved.lostStores.join(', ') })}
                {result?.saleStore && ` ${t('crafts.lostStoresSale', { name: result.saleStore.name })}`}
              </Banner>
            )}
            {hasEntries ? (
              <CraftInputList
                entries={craft.entries}
                views={views}
                stores={activeStores}
                approxCurrency={result?.totals.approxCurrency ?? null}
                onRemove={(uids) => {
                  // Posição do cartão na lista (as repetidas do catálogo são um só).
                  removedAt.current = groupEntries(craft.entries).findIndex((group) => group.entries.some((entry) => uids.includes(entry.uid)));
                  setCraft((state) => removeEntries(state, uids));
                }}
                onPrice={(uids, price) => setCraft((state) => updateEntries(state, uids, { price }))}
                onFloat={(uids, floatValue) => setCraft((state) => updateEntries(state, uids, { floatValue }))}
              />
            ) : (
              <p className={styles.note}>{t('crafts.inputs.empty')}</p>
            )}
            </div>
          </Panel>
        </div>

        <div className={styles.column}>
          <Panel
            title={t('crafts.outcomes.title')}
            actions={contractIds ? <Button size="sm" variant="primary" onClick={() => onUseInContract(contractIds)}>{t('crafts.useInContract')}</Button> : undefined}
          >
            <div className={styles.stack} aria-busy={evaluation.isFetching}>
              <Select
                label={t('crafts.saleStore.label')}
                value={chosen === null ? DEFAULT_STORE : String(chosen)}
                onChange={(value) => setCraft((state) => ({ ...state, saleStoreId: value === DEFAULT_STORE ? null : Number(value) }))}
                options={[
                  { value: DEFAULT_STORE, label: defaultStore ? t('crafts.saleStore.defaultNamed', { name: defaultStore }) : t('crafts.saleStore.default') },
                  ...saleOptions.map((s) => ({ value: String(s.id), label: s.name })),
                ]}
                hint={t('crafts.saleStore.hint')}
              />
              {hasEntries && (
                <CraftPriceFetchButton
                  target={{ craft: draft }}
                  missing={result && !evaluation.error ? result.missingPriceCount : null}
                  stale={!current}
                />
              )}
              {!hasEntries && <p className={styles.note}>{t('crafts.outcomes.pickFirst')}</p>}
              {hasEntries && evaluation.error && (
                <Banner tone="danger" onRetry={() => { void evaluation.refetch(); }}>{craftErrorMessage(evaluation.error, tLoose, locale)}</Banner>
              )}
              {hasEntries && !result && !evaluation.error && <Spinner size="sm" label={t('crafts.outcomes.loading')} />}
              {result && (
                <>
                  {result.status === 'BLOCKED' && (
                    <Banner tone="danger" title={t('tradeUps.simulation.blockedTitle')} announce={false}>
                      <ul className={styles.plainList}>
                        {result.errors.map((error, index) => <li key={index}>{errorLine(error)}</li>)}
                      </ul>
                    </Banner>
                  )}
                  {result.status === 'PARTIAL' && <Banner tone="info" announce={false}>{t('crafts.outcomes.partial', { count: craft.entries.length, total })}</Banner>}
                  {result.possibleFrom && <Banner tone="warning" announce={false}>{t('crafts.outcomes.possibleFrom', { date: formatDate(result.possibleFrom, locale) })}</Banner>}
                  {result.warnings.map((warning, index) => {
                    const text = warningText(warning);
                    return text === null ? null : <Banner key={index} tone="warning" announce={false}>{text}</Banner>;
                  })}
                  <TradeUpHangingWarning hangingLost={hangingLost} onDetach={onDetach} busyItemId={busyItemId} />
                </>
              )}
              {/* Fora do bloco acima para não ser remontada (e perder o foco) quando a avaliação falha. */}
              {table && table.outcomes.length > 0 && (
                <CraftOutcomeTable
                  evaluation={table}
                  outcomePrices={craft.outcomePrices}
                  stores={saleStores}
                  allStores={stores}
                  onChange={(outcome, patch) => setCraft((state) => setOutcomePrice(state, outcome, table.stattrak === true, patch))}
                />
              )}
            </div>
          </Panel>
        </div>
      </div>

      <Panel title={t('crafts.saved.title')} hint={t('crafts.saved.hint')}>
        <SavedCraftList
          openId={saved?.id ?? null}
          openingId={openingId}
          onOpen={(id) => requestOpen({ type: 'SAVED', id })}
          onDeleted={(id) => {
            if (openingId === id) dropPending();
            setSaved((current) => (current?.id === id ? null : current));
          }}
        />
      </Panel>

      {saving && hasEntries && (
        <CraftSaveModal
          current={saved}
          draft={withSnapshots(draft, craft.entries, gone)}
          stores={saleOptions}
          defaultStoreName={defaultStore}
          onClose={() => setSaving(false)}
          onGone={() => setSaved(null)}
          onSaved={(found, sent) => {
            setSaving(false);
            setCraft((state) => ({ ...state, saleStoreId: sent.saleStoreId ?? null }));
            // As lojas excluídas saíram do corpo gravado: o aviso não vale mais.
            const { saleStoreId: _saleStoreId, ...rest } = draft;
            const written = sent.saleStoreId === undefined ? rest : { ...rest, saleStoreId: sent.saleStoreId };
            setSaved({ id: found.id, name: found.name, snapshot: draftSignature(written), lostStores: [] });
            toast.show({ tone: 'success', message: t('crafts.save.saved') });
          }}
        />
      )}
      {asking && (
        <ConfirmDialog
          title={t('crafts.discard.title')}
          message={t('crafts.discard.message')}
          confirmLabel={t(asking.type === 'CLEAR' ? 'crafts.discard.confirmClear' : 'crafts.discard.confirm')}
          tone="danger"
          onCancel={() => setAsking(null)}
          onConfirm={() => open(asking)}
        />
      )}
    </div>
  );
}
