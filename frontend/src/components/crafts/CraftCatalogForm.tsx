'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useLanguage, useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { CURRENCY_GROUP_IDS, currencySelectOptions } from '@/lib/currencies';
import { freeSlotsFor, type CatalogEntry, type CraftEntry } from '@/lib/craft';
import { catalogDisplayName } from '@/lib/itemName';
import { parseFloatInput, parseIntegerInput, parseMoneyToCents } from '@/lib/numberInput';
import { formatFloatShort } from '@/lib/tradeUp';
import type { CatalogItem, Currency, Store, Variant } from '@/types/api';
import CatalogCombobox from '../item/CatalogCombobox';
import ItemImage from '../ItemImage';
import Button from '../ui/Button';
import NumberField from '../ui/NumberField';
import Select from '../ui/Select';
import styles from './crafts.module.css';
import { rarityText } from '../tradeUps/tradeUpText';

interface Props {
  entries: readonly CraftEntry[];
  stores: Store[];
  onAdd: (entry: Omit<CatalogEntry, 'uid' | 'source'>, quantity: number) => void;
}

// Skin do catálogo que o usuário não tem: variante, float (obrigatório, na faixa da skin), preço e loja opcionais e "repetir ×N".
export default function CraftCatalogForm({ entries, stores, onAdd }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const language = useLanguage();
  const [skin, setSkin] = useState<CatalogItem | null>(null);
  // Depois de adicionar ou de "Trocar skin", a busca volta já com o foco (o formulário que o tinha sai da tela).
  const [returning, setReturning] = useState(false);
  const [variant, setVariant] = useState<Variant>('NORMAL');
  const [floatText, setFloatText] = useState('');
  const [priceText, setPriceText] = useState('');
  const [storeId, setStoreId] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [quantityText, setQuantityText] = useState('1');
  const [errors, setErrors] = useState<{ float?: string; price?: string; quantity?: string }>({});
  const options = useMemo(() => currencySelectOptions(locale), [locale]);
  const groups = useMemo(() => CURRENCY_GROUP_IDS.map((id) => ({ id, label: t(`currency.groups.${id}` as 'currency.groups.america') })), [t]);

  const free = skin ? freeSlotsFor(entries, skin.rarity) : 0;
  const min = skin?.minFloat ?? 0;
  const max = skin?.maxFloat ?? 1;

  const pick = (picked: CatalogItem) => {
    setSkin(picked);
    setVariant('NORMAL');
    setFloatText('');
    setErrors({});
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!skin) return;
    const floatValue = parseFloatInput(floatText, language);
    const price = priceText.trim() === '' ? null : parseMoneyToCents(priceText, language, currency);
    const quantity = parseIntegerInput(quantityText);
    const next: typeof errors = {};
    if (floatValue === null) next.float = t('crafts.add.floatRequired');
    else if (floatValue < min || floatValue > max) next.float = t('crafts.add.floatRange', { min: formatFloatShort(min, locale), max: formatFloatShort(max, locale) });
    if (priceText.trim() !== '' && price === null) next.price = t('crafts.price.invalid');
    // A loja só vale junto do preço: sem ele, ela sumiria sem aviso.
    else if (price === null && storeId !== '') next.price = t('crafts.add.priceForStore');
    if (quantity === null || quantity < 1 || quantity > free) next.quantity = t('crafts.add.quantityRange', { max: free });
    setErrors(next);
    if (Object.keys(next).length > 0 || floatValue === null || quantity === null) return;
    onAdd({ skin, variant, floatValue, price: price === null ? null : { cents: price, currency, storeId: storeId === '' ? null : Number(storeId) } }, quantity);
    setReturning(true);
    setSkin(null);
    setFloatText('');
    setPriceText('');
    setQuantityText('1');
  };

  if (!skin) {
    return (
      <div className={styles.stack}>
        <CatalogCombobox label={t('crafts.add.search')} fixedCategory="SKIN" hideRefresh autoFocus={returning} onSelect={pick} />
        <p className={styles.small}>{t('crafts.add.hint')}</p>
      </div>
    );
  }

  const variants: Variant[] = ['NORMAL', ...(skin.hasStattrak ? (['STATTRAK'] as const) : []), ...(skin.hasSouvenir ? (['SOUVENIR'] as const) : [])];

  return (
    <form className={styles.stack} onSubmit={submit} noValidate aria-label={t('crafts.add.formLabel')}>
      <div className={styles.chosen}>
        <ItemImage category="SKIN" url={skin.imageUrl} size={40} />
        <div className={styles.grow}>
          <strong>{catalogDisplayName(skin)}</strong>
          {skin.rarity && <div className={styles.small}>{rarityText(tLoose, skin.rarity)}</div>}
        </div>
        <Button size="sm" onClick={() => { setReturning(true); setSkin(null); }}>{t('crafts.add.change')}</Button>
      </div>
      <div className={styles.formGrid}>
        <Select
          label={t('crafts.add.variant')}
          value={variant}
          onChange={(value) => setVariant(value as Variant)}
          options={variants.map((value) => ({ value, label: tLoose(`enums.variant.${value}`) }))}
        />
        <NumberField
          kind="float"
          autoFocus
          label={t('crafts.add.float')}
          value={floatText}
          error={errors.float}
          hint={t('crafts.add.floatHint', { min: formatFloatShort(min, locale), max: formatFloatShort(max, locale) })}
          onValueChange={(text) => {
            setFloatText(text);
            setErrors((current) => ({ ...current, float: undefined }));
          }}
        />
        <Select
          label={t('crafts.price.store')}
          value={storeId === '' ? 'NONE' : storeId}
          onChange={(value) => {
            const next = value === 'NONE' ? '' : value;
            setStoreId(next);
            const store = stores.find((s) => String(s.id) === next);
            if (store) setCurrency(store.currency);
          }}
          options={[{ value: 'NONE', label: t('crafts.price.noStore') }, ...stores.map((s) => ({ value: String(s.id), label: s.name }))]}
        />
        <Select label={t('crafts.price.currency')} value={currency} options={options} groups={groups} onChange={(value) => setCurrency(value as Currency)} />
        <NumberField
          kind="money"
          currency={currency}
          optional
          label={t('crafts.add.price')}
          value={priceText}
          error={errors.price}
          onValueChange={(text) => {
            setPriceText(text);
            setErrors((current) => ({ ...current, price: undefined }));
          }}
        />
        <NumberField
          kind="integer"
          label={t('crafts.add.quantity')}
          value={quantityText}
          error={errors.quantity}
          onValueChange={(text) => {
            setQuantityText(text);
            setErrors((current) => ({ ...current, quantity: undefined }));
          }}
        />
      </div>
      <p className={styles.small}>{t('crafts.add.priceBlank')}</p>
      {free === 0 && <p className={styles.small} role="status">{t('crafts.add.full')}</p>}
      <span className={styles.actions}>
        <Button type="submit" variant="primary" disabled={free === 0}>{t('crafts.add.submit')}</Button>
      </span>
    </form>
  );
}
