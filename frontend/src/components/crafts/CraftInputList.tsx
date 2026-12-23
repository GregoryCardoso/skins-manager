'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLanguage, useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { groupEntries, type CraftEntry } from '@/lib/craft';
import { formatDate, formatMoney } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { formatDecimalInput, parseFloatInput } from '@/lib/numberInput';
import { formatFloatShort } from '@/lib/tradeUp';
import type { CraftInputView, CraftPrice, Currency, Store } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import NumberField from '../ui/NumberField';
import CraftPriceEditor from './CraftPriceEditor';
import styles from './crafts.module.css';
import { missingText, priceSourceText, usdText } from './craftText';

interface Props {
  entries: readonly CraftEntry[];
  // Avaliação de cada linha, por `uid` (pode faltar enquanto a nova não chega).
  views: ReadonlyMap<number, CraftInputView>;
  stores: Store[];
  approxCurrency: Currency | null;
  // Recebem as linhas do cartão (uma, ou as repetidas do catálogo).
  onRemove: (uids: number[]) => void;
  onPrice: (uids: number[], price: CraftPrice | null) => void;
  onFloat: (uids: number[], floatValue: number) => void;
}

function FloatEditor({ name, value, min, max, onChange }: { name: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const t = useT();
  const locale = useLocale();
  const language = useLanguage();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Fechar o editor tira do ar o elemento em foco: o foco volta para "Alterar float".
  const editRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef(false);
  useEffect(() => {
    if (text !== null || !restoreRef.current) return;
    restoreRef.current = false;
    editRef.current?.focus();
  }, [text]);
  const close = () => {
    restoreRef.current = true;
    setText(null);
  };
  if (text === null) {
    return (
      <Button
        ref={editRef}
        size="sm"
        aria-label={t('crafts.inputs.editFloatNamed', { name })}
        onClick={() => {
          setError(null);
          setText(formatDecimalInput(value, language));
        }}
      >
        {t('crafts.inputs.editFloat')}
      </Button>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseFloatInput(text, language);
    if (parsed === null || parsed < min || parsed > max) {
      setError(t('crafts.add.floatRange', { min: formatFloatShort(min, locale), max: formatFloatShort(max, locale) }));
      return;
    }
    close();
    onChange(parsed);
  };
  return (
    <form className={styles.editor} onSubmit={submit} noValidate aria-label={t('crafts.inputs.editFloatNamed', { name })} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <NumberField kind="float" label={t('crafts.add.float')} value={text} error={error} autoFocus onValueChange={(next) => { setText(next); setError(null); }} />
      <span className={styles.actions}>
        <Button type="submit" size="sm" variant="primary">{t('crafts.price.apply')}</Button>
        <Button size="sm" onClick={close}>{t('common.cancel')}</Button>
      </span>
    </form>
  );
}

// As entradas do craft, na ordem em que entraram, com o custo, o valor de venda (unidades do estoque) e o que falta. As iguais do catálogo
// viram um cartão só, com "×N".
export default function CraftInputList({ entries, views, stores, approxCurrency, onRemove, onPrice, onFloat }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  return (
    <ol className={styles.list} aria-label={t('crafts.inputs.label')}>
      {groupEntries(entries).map((group) => {
        const [entry] = group.entries;
        const { index } = group;
        const uids = group.entries.map((e) => e.uid);
        const count = uids.length;
        const view = views.get(entry.uid) ?? null;
        const stock = entry.source === 'STOCK';
        const skin = entry.source === 'STOCK' ? entry.unit : entry.skin;
        const name = localizedOrName(view?.name ?? skin.name, view?.localizedName ?? skin.localizedName);
        // O nome acessível leva a posição: a mesma skin pode se repetir.
        const label = count > 1 ? t('crafts.inputs.groupName', { name, count }) : t('crafts.inputs.entryName', { name, position: index + 1 });
        const floatValue = entry.source === 'STOCK' ? view?.floatValue ?? entry.unit.floatValue : entry.floatValue;
        const variant = entry.source === 'STOCK' ? view?.variant ?? entry.unit.variant : entry.variant;
        const exterior = view?.exterior ?? (entry.source === 'STOCK' ? entry.unit.exterior : null);
        const details = [
          variant && variant !== 'NORMAL' ? tLoose(`enums.variant.${variant}`) : null,
          exterior ? tLoose(`enums.exteriorShort.${exterior}`) : null,
          floatValue !== null ? `float ${formatFloatShort(floatValue, locale)}` : null,
        ].filter(Boolean).join(' · ');
        const locked = view?.tradeUnlockAt && Date.parse(view.tradeUnlockAt) > Date.now();
        const storeName = entry.price?.storeId ? stores.find((s) => s.id === entry.price?.storeId)?.name : undefined;
        // Skin do catálogo que a variante ou a faixa de float atual não aceita: o float pode ser corrigido aqui mesmo.
        const fixable = view?.unavailable === 'NOT_VALID_IN_CATALOG' && entry.source === 'CATALOG';
        const cost = view?.cost ?? null;
        const sale = view?.sale ?? null;
        return (
          <li key={entry.uid} className={`${styles.entry} ${view?.unavailable ? styles.entryOff : ''}`}>
            <div className={styles.entryHead}>
              <ItemImage category="SKIN" url={view?.imageUrl ?? skin.imageUrl} size={36} />
              <div className={styles.grow}>
                <strong className={styles.name}>{name}</strong>
                {details && <div className={styles.small}>{details}</div>}
                <div className={styles.tags}>
                  <Badge tone="neutral">{t(stock ? 'crafts.inputs.fromStock' : 'crafts.inputs.fromCatalog')}</Badge>
                  {count > 1 && <Badge tone="info">{`×${count}`}</Badge>}
                  {locked && view?.tradeUnlockAt && <Badge tone="lock" icon="lock">{t('tradeUps.picker.tradeLockUntil', { date: formatDate(view.tradeUnlockAt, locale) })}</Badge>}
                  {view?.saleState === 'OFF_SALE' && <Badge tone="holding">{t('tradeUps.picker.holding')}</Badge>}
                  {view?.unavailable && <Badge tone="stuck" icon="alert">{t(`crafts.unavailable.${view.unavailable}`)}</Badge>}
                </div>
              </div>
              <IconButton
                data-craft-remove
                icon="close"
                size="sm"
                label={count > 1 ? t('crafts.inputs.removeOneNamed', { name }) : t('crafts.inputs.removeNamed', { name: label })}
                // Com repetidas, sai a última: o cartão continua o mesmo.
                onClick={() => onRemove(count > 1 ? [uids[count - 1]] : uids)}
              />
            </div>

            {cost && !view?.unavailable && (
              <div className={styles.values}>
                <span>
                  <span className={styles.small}>{t(count > 1 ? 'crafts.inputs.costEach' : 'crafts.inputs.cost')} </span>
                  <strong className={styles.mono}>{usdText(tLoose, locale, cost.usdCents, cost.approxCents, approxCurrency)}</strong>
                </span>
                <span className={styles.small}>
                  {cost.usdCents === null && missingText(tLoose, cost.missingReason)}
                  {cost.origin === 'EFFECTIVE' && t('crafts.inputs.effectiveCost')}
                  {cost.origin === 'CSFLOAT' && priceSourceText(tLoose, locale, { origin: 'CSFLOAT', pricedAt: cost.pricedAt, isStale: cost.isStale })}
                  {cost.origin === 'MANUAL' && cost.native && [t('crafts.price.typed'), formatMoney(cost.native.cents, cost.native.currency, locale), storeName].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}

            {stock && sale && !view?.unavailable && (
              <div className={styles.values}>
                <span>
                  <span className={styles.small}>{t('crafts.inputs.saleValue')} </span>
                  <strong className={styles.mono}>{sale.priceCents === null ? t('crafts.unavailableValue') : formatMoney(sale.priceCents, sale.currency, locale)}</strong>
                </span>
                <span className={styles.small}>
                  {[
                    sale.priceCents === null ? null : priceSourceText(tLoose, locale, sale),
                    sale.netUsdCents === null ? missingText(tLoose, sale.missingReason) : t('crafts.inputs.net', { value: formatMoney(sale.netUsdCents, 'USD', locale) }),
                  ].filter(Boolean).join(' · ')}
                </span>
              </div>
            )}

            {view?.unavailable && <p className={styles.note}>{t(fixable ? 'crafts.inputs.notValidHint' : 'crafts.inputs.unavailableHint')}</p>}

            {(count > 1 || !view?.unavailable || fixable) && (
              <div className={styles.actions}>
                {!view?.unavailable && (
                    <CraftPriceEditor
                      name={label}
                      price={entry.price}
                      defaultCurrency="USD"
                      // A loja "onde achou" é da compra: só nas skins do catálogo.
                      stores={stock ? undefined : stores}
                      min={stock ? 1 : 0}
                      onChange={(price) => onPrice(uids, price)}
                    />
                )}
                {entry.source === 'CATALOG' && (!view?.unavailable || fixable) && (
                  <FloatEditor name={label} value={entry.floatValue} min={view?.minFloat ?? entry.skin.minFloat ?? 0} max={view?.maxFloat ?? entry.skin.maxFloat ?? 1} onChange={(value) => onFloat(uids, value)} />
                )}
                {count > 1 && (
                  <Button size="sm" variant="ghost" aria-label={t('crafts.inputs.removeAllNamed', { name })} onClick={() => onRemove(uids)}>
                    {t('crafts.inputs.removeAll')}
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
