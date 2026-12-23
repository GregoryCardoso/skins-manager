'use client';

import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useLocale, useT } from '@/i18n/I18nProvider';
import { CURRENCY_GROUP_IDS, currencySelectOptions } from '@/lib/currencies';
import { formatCentsInput, parseMoneyToCents } from '@/lib/numberInput';
import type { CraftPrice, Currency, Store } from '@/types/api';
import Button from '../ui/Button';
import NumberField from '../ui/NumberField';
import Select from '../ui/Select';
import styles from './crafts.module.css';

interface Props {
  // Nome acessível dos botões ("Alterar o preço de X").
  name: string;
  // Preço digitado em vigor; nulo = o sugerido.
  price: CraftPrice | null;
  // Moeda inicial de um preço novo.
  defaultCurrency: Currency;
  // Lojas de "onde achou" (só nas entradas); sem a lista, o campo não aparece.
  stores?: Store[];
  // Menor valor aceito (0 na compra, 1 na venda).
  min: 0 | 1;
  onChange: (price: CraftPrice | null) => void;
}

// Preço digitado de uma entrada ou resultado: abre no lugar, aplica de uma vez (uma avaliação por mudança) e volta ao sugerido.
export default function CraftPriceEditor({ name, price, defaultCurrency, stores, min, onChange }: Props) {
  const t = useT();
  const locale = useLocale();
  const language = useLanguage();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const [storeId, setStoreId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const options = useMemo(() => currencySelectOptions(locale), [locale]);
  const groups = useMemo(() => CURRENCY_GROUP_IDS.map((id) => ({ id, label: t(`currency.groups.${id}` as 'currency.groups.america') })), [t]);

  // Fechar o editor (ou voltar ao sugerido) tira do ar o elemento em foco: o foco volta para "Alterar preço".
  const editRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef(false);
  useEffect(() => {
    if (editing || !restoreRef.current) return;
    restoreRef.current = false;
    editRef.current?.focus();
  }, [editing]);
  const close = () => {
    restoreRef.current = true;
    setEditing(false);
  };

  const open = () => {
    const initial = price?.currency ?? defaultCurrency;
    setCurrency(initial);
    setText(price ? formatCentsInput(price.cents, language, initial) : '');
    setStoreId(price?.storeId ? String(price.storeId) : '');
    setError(null);
    setEditing(true);
  };

  if (!editing) {
    return (
      <span className={styles.actions}>
        <Button ref={editRef} size="sm" aria-label={t('crafts.price.editNamed', { name })} onClick={open}>{t('crafts.price.edit')}</Button>
        {price && (
          <Button size="sm" variant="ghost" aria-label={t('crafts.price.resetNamed', { name })} onClick={() => { editRef.current?.focus(); onChange(null); }}>{t('crafts.price.reset')}</Button>
        )}
      </span>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Lido do texto com a moeda atual: ela pode ter mudado depois da digitação.
    const cents = parseMoneyToCents(text, language, currency);
    if (cents === null || cents < min) {
      setError(t('crafts.price.invalid'));
      return;
    }
    close();
    onChange({ cents, currency, ...(stores ? { storeId: storeId === '' ? null : Number(storeId) } : {}) });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    close();
  };

  return (
    <form className={styles.editor} onSubmit={submit} onKeyDown={onKeyDown} aria-label={t('crafts.price.editNamed', { name })} noValidate>
      {stores && (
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
      )}
      <Select label={t('crafts.price.currency')} value={currency} options={options} groups={groups} onChange={(value) => setCurrency(value as Currency)} />
      <NumberField
        kind="money"
        currency={currency}
        label={t('crafts.price.value')}
        value={text}
        error={error}
        autoFocus
        onValueChange={(next) => {
          setText(next);
          setError(null);
        }}
      />
      <span className={styles.actions}>
        <Button type="submit" size="sm" variant="primary">{t('crafts.price.apply')}</Button>
        <Button size="sm" onClick={close}>{t('common.cancel')}</Button>
      </span>
    </form>
  );
}
