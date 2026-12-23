'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, createCraft, updateCraft } from '@/services/api';
import type { CraftDraft, SavedCraft, Store } from '@/types/api';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Select from '../ui/Select';
import TextField from '../ui/TextField';
import { craftErrorMessage } from './craftText';
import styles from './crafts.module.css';

interface Props {
  // Craft salvo que está aberto; nulo = craft novo.
  current: { id: number; name: string } | null;
  draft: CraftDraft;
  stores: Store[];
  defaultStoreName: string | null;
  onClose: () => void;
  onSaved: (saved: SavedCraft, draft: CraftDraft) => void;
  // O craft aberto foi excluído em outro lugar: a próxima gravação cria um novo.
  onGone: () => void;
}

const DEFAULT_STORE = 'DEFAULT';
const MAX_NAME = 100;

// "Salvar craft" (17.3): nome e loja de venda. Com um craft aberto, atualiza ou salva como novo.
export default function CraftSaveModal({ current, draft, stores, defaultStoreName, onClose, onSaved, onGone }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const [name, setName] = useState(current?.name ?? '');
  const [storeId, setStoreId] = useState(draft.saleStoreId ? String(draft.saleStoreId) : DEFAULT_STORE);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'update' | 'create' | null>(null);

  const save = (mode: 'update' | 'create') => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setNameError(t('crafts.save.nameRequired'));
      return;
    }
    const { saleStoreId: _saleStoreId, ...rest } = draft;
    const body: CraftDraft = storeId === DEFAULT_STORE ? rest : { ...rest, saleStoreId: Number(storeId) };
    setBusy(mode);
    setError(null);
    (mode === 'update' && current ? updateCraft(current.id, trimmed, body) : createCraft(trimmed, body))
      .then((saved) => {
        void invalidate('craft.save');
        onSaved(saved, body);
      })
      .catch((err: unknown) => {
        setBusy(null);
        setError(craftErrorMessage(err, tLoose, locale));
        if (err instanceof ApiRequestError && err.code === 'CRAFT_NOT_FOUND') {
          void invalidate('craft.delete');
          onGone();
        }
      });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) save(current ? 'update' : 'create');
  };

  return (
    <Dialog
      title={t('crafts.save.title')}
      size="sm"
      busy={busy !== null}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy !== null}>{t('common.cancel')}</Button>
          {current && <Button loading={busy === 'create'} disabled={busy === 'update'} onClick={() => save('create')}>{t('crafts.save.createNew')}</Button>}
          <Button variant="primary" loading={busy !== null && busy === (current ? 'update' : 'create')} disabled={busy !== null && busy !== (current ? 'update' : 'create')} onClick={() => save(current ? 'update' : 'create')}>
            {t(current ? 'crafts.save.update' : 'crafts.save.create')}
          </Button>
        </>
      }
    >
      <form className={styles.stack} onSubmit={submit} noValidate>
        <TextField
          label={t('crafts.save.name')}
          value={name}
          maxLength={MAX_NAME}
          error={nameError}
          autoComplete="off"
          onChange={(value) => {
            setName(value);
            setNameError(null);
          }}
        />
        <Select
          label={t('crafts.saleStore.label')}
          value={storeId}
          onChange={setStoreId}
          options={[
            { value: DEFAULT_STORE, label: defaultStoreName ? t('crafts.saleStore.defaultNamed', { name: defaultStoreName }) : t('crafts.saleStore.default') },
            ...stores.map((s) => ({ value: String(s.id), label: s.name })),
          ]}
        />
        {error && <Banner tone="danger">{error}</Banner>}
      </form>
    </Dialog>
  );
}
