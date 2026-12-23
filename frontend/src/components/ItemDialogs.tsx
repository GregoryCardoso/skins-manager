'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useInvalidate } from '@/lib/useInvalidate';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { ApiRequestError, deleteItem, markItemForSale, markItemOffSale, unsellItem } from '@/services/api';
import { itemDisplayName } from '@/lib/itemName';
import type { ItemView, OpeningContents, Store } from '@/types/api';
import ConfirmDialog from './ui/ConfirmDialog';
import ItemFormModal from './ItemFormModal';
import ApplyComponentModal from './ApplyComponentModal';
import DetachComponentModal from './DetachComponentModal';
import ConvertSouvenirModal from './ConvertSouvenirModal';
import SealSlabModal from './SealSlabModal';
import UnsealSlabModal from './UnsealSlabModal';
import OpenContainerModal from './OpenContainerModal';
import itemStyles from './item/item.module.css';
import ItemHistoryBox from './ItemHistoryBox';
import ItemOperationsList from './ItemOperationsList';
import SaleReleaseNote from './SaleReleaseNote';
import SellItemModal from './SellItemModal';
import UnsellDialog from './item/UnsellDialog';
import UiDialog from './ui/Dialog';
import Button from './ui/Button';

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; item: ItemView; focusComponents?: boolean }
  | { kind: 'sell'; item: ItemView; units?: ItemView[] }
  | { kind: 'delete'; item: ItemView }
  | { kind: 'unsell'; item: ItemView }
  | { kind: 'offSale'; item: ItemView }
  | { kind: 'apply'; item: ItemView }
  | { kind: 'open'; item: ItemView; contents?: OpeningContents | null }
  | { kind: 'convertSouvenir'; item: ItemView }
  | { kind: 'sealSlab'; item: ItemView }
  | { kind: 'unsealSlab'; item: ItemView }
  | { kind: 'detach'; item: ItemView; componentId?: number }
  | { kind: 'registerKey'; keyName: string }
  | { kind: 'history'; item: ItemView };

export interface ItemDialogsApi {
  openCreate: () => void;
  openEdit: (item: ItemView) => void;
  // Abre a edição já no painel "Componentes" (12.6a).
  openComponents: (item: ItemView) => void;
  // `units`: venda pela linha do grupo; o diálogo mostra o seletor de unidade (12.6b).
  openSell: (item: ItemView, units?: ItemView[]) => void;
  openUnsell: (item: ItemView) => void;
  openDelete: (item: ItemView) => void;
  // "Não está à venda" pede confirmação (o giro recomeça ao voltar); "Colocar à venda" age direto (D266).
  openOffSale: (item: ItemView) => void;
  // "Aplicar do estoque" (10.3, D362): sticker, chaveiro, Sticker Slab ou patch em estoque vira componente deste item.
  openApply: (item: ItemView) => void;
  // Abrir caixa, cápsula, pacote ou terminal (10.4, D363) e o atalho "Cadastrar chave" (cadastro em OUTRO com o nome sugerido).
  // `contents`: o que pode sair do recipiente (aba de abertura, 16.4); sem ele, o modal não mostra o atalho nem o aviso.
  openOpen: (item: ItemView, contents?: OpeningContents | null) => void;
  // "Separar chaveiro/slab" da arma (10.7, D366).
  openDetach: (item: ItemView, componentId?: number) => void;
  openRegisterKey: (keyName: string) => void;
  // Converter em lembrança (Souvenir-O-Matic; 15.2, D398).
  openConvertSouvenir: (item: ItemView) => void;
  // Selar no Sticker Slab (15.3, D407).
  openSealSlab: (item: ItemView) => void;
  // Retirar do slab (16.5, D431).
  openUnsealSlab: (item: ItemView) => void;
  putForSale: (item: ItemView) => void;
  // Id do item cujo "Colocar à venda" está em andamento (o botão fica desabilitado).
  forSalePendingId: number | null;
  openHistory: (item: ItemView) => void;
  notice: string | null;
  dismissNotice: () => void;
  // Os modais e confirmações; renderize uma vez na página.
  dialogs: ReactNode;
}

// Modais e confirmações de item compartilhados pelo inventário e pela página de vendas (D129).
// Sucesso -> fecha, mostra a mensagem e invalida as consultas (D259); ITEM_NOT_FOUND -> avisa e atualiza as telas.
export interface ItemDialogsOptions {
  // Com ele, as mensagens vão para o aviso rápido (Toast) da página em vez do `notice` (o inventário, D370 12.5a).
  notify?: (message: string, tone: 'success' | 'danger') => void;
}

export function useItemDialogs(stores: Store[], options: ItemDialogsOptions = {}): ItemDialogsApi {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [forSalePendingId, setForSalePendingId] = useState<number | null>(null);
  const forSalePendingRef = useRef<number | null>(null);
  const { notify } = options;

  const closeDialog = useCallback(() => {
    setDialog(null);
    setConfirmBusy(false);
    setConfirmError(null);
  }, []);

  const finish = useCallback(
    (message: string) => {
      closeDialog();
      if (notify) notify(message, 'success');
      else setNotice(message);
    },
    [closeDialog, notify],
  );

  const itemGone = useCallback(() => {
    invalidate('item.delete');
    finish(t('inventory.itemGone'));
  }, [finish, invalidate, t]);

  const runConfirm = (
    action: Promise<unknown>,
    doneMessage: string,
    invalidation: 'item.delete' | 'item.unsell' | 'item.offSale',
  ) => {
    setConfirmBusy(true);
    setConfirmError(null);
    action
      .then(() => {
        invalidate(invalidation);
        finish(doneMessage);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiRequestError && err.code === 'ITEM_NOT_FOUND') {
          itemGone();
          return;
        }
        // Já vendido em outra aba/janela: recarrega a lista e mostra a mensagem traduzida (adendo 4 da revisão 8.6/8.7).
        if (invalidation === 'item.offSale' && err instanceof ApiRequestError && err.code === 'ITEM_ALREADY_SOLD') {
          invalidate('item.offSale');
        }
        setConfirmBusy(false);
        setConfirmError(errorMessageFor(err, tLoose, locale));
      });
  };

  // Sem confirmação: voltar à venda é reversível. Erros viram o aviso da página.
  // O botão fica travado durante a requisição, para evitar clique duplo (adendo 4 da revisão 8.6/8.7).
  const putForSale = (item: ItemView) => {
    if (forSalePendingRef.current !== null) return;
    forSalePendingRef.current = item.id;
    setForSalePendingId(item.id);
    markItemForSale(item.id)
      .finally(() => {
        forSalePendingRef.current = null;
        setForSalePendingId(null);
      })
      .then(() => {
        invalidate('item.backOnSale');
        const message = t('inventory.forSaleDone', { name: itemDisplayName(item) });
        if (notify) notify(message, 'success');
        else setNotice(message);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiRequestError && err.code === 'ITEM_NOT_FOUND') {
          itemGone();
          return;
        }
        if (err instanceof ApiRequestError && err.code === 'ITEM_ALREADY_SOLD') invalidate('item.sell');
        const message = errorMessageFor(err, tLoose, locale);
        if (notify) notify(message, 'danger');
        else setNotice(message);
      });
  };

  const dialogs = (
    <>
      {dialog?.kind === 'create' && (
        <ItemFormModal stores={stores} onClose={closeDialog} onSaved={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'edit' && (
        <ItemFormModal
          item={dialog.item}
          stores={stores}
          focusComponents={dialog.focusComponents}
          onClose={closeDialog}
          onSaved={finish}
          onGone={itemGone}
          onDetach={(item, componentId) => setDialog({ kind: 'detach', item, componentId })}
          onApply={(item) => setDialog({ kind: 'apply', item })}
        />
      )}
      {dialog?.kind === 'sell' && (
        <SellItemModal item={dialog.item} units={dialog.units} stores={stores} onClose={closeDialog} onSold={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'history' && (
        <UiDialog
          title={t('history.title', { name: itemDisplayName(dialog.item) })}
          size="md"
          onClose={closeDialog}
          footer={<Button onClick={closeDialog}>{t('common.close')}</Button>}
        >
          <div className={itemStyles.historyStack}>
            <SaleReleaseNote item={dialog.item} />
            <ItemHistoryBox stats={dialog.item.stats} />
            <ItemOperationsList item={dialog.item} />
          </div>
        </UiDialog>
      )}
      {dialog?.kind === 'registerKey' && (
        <ItemFormModal preset={{ name: dialog.keyName }} stores={stores} onClose={closeDialog} onSaved={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'open' && (
        <OpenContainerModal
          item={dialog.item}
          contents={dialog.contents}
          stores={stores}
          onClose={closeDialog}
          onDone={finish}
          onGone={itemGone}
          onRegisterKey={(keyName) => setDialog({ kind: 'registerKey', keyName })}
        />
      )}
      {dialog?.kind === 'convertSouvenir' && (
        <ConvertSouvenirModal item={dialog.item} onClose={closeDialog} onDone={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'sealSlab' && (
        <SealSlabModal item={dialog.item} onClose={closeDialog} onDone={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'unsealSlab' && (
        <UnsealSlabModal item={dialog.item} onClose={closeDialog} onDone={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'detach' && (
        <DetachComponentModal item={dialog.item} componentId={dialog.componentId} onClose={closeDialog} onDone={finish} onGone={itemGone} />
      )}
      {dialog?.kind === 'apply' && (
        <ApplyComponentModal
          target={{ id: dialog.item.id, name: itemDisplayName(dialog.item) }}
          mode={{ type: 'stock' }}
          onClose={closeDialog}
          onDone={finish}
          onGone={itemGone}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={t('confirm.deleteTitle')}
          message={t('confirm.deleteMessage', { name: itemDisplayName(dialog.item) })}
          confirmLabel={t('confirm.confirmDelete')}
          tone="danger"
          busy={confirmBusy}
          error={confirmError}
          onCancel={closeDialog}
          onConfirm={() => runConfirm(deleteItem(dialog.item.id), t('confirm.deleted'), 'item.delete')}
        />
      )}
      {dialog?.kind === 'offSale' && (
        <ConfirmDialog
          title={t('inventory.offSaleConfirmTitle')}
          message={t('inventory.offSaleConfirmMessage')}
          confirmLabel={t('inventory.actions.offSale')}
          busy={confirmBusy}
          error={confirmError}
          onCancel={closeDialog}
          onConfirm={() => runConfirm(markItemOffSale(dialog.item.id), t('inventory.offSaleDone', { name: itemDisplayName(dialog.item) }), 'item.offSale')}
        />
      )}
      {dialog?.kind === 'unsell' && (
        <UnsellDialog
          item={dialog.item}
          busy={confirmBusy}
          error={confirmError}
          onCancel={closeDialog}
          onGone={itemGone}
          onConfirm={() => runConfirm(unsellItem(dialog.item.id), t('confirm.unsold'), 'item.unsell')}
        />
      )}
    </>
  );

  return {
    openCreate: () => setDialog({ kind: 'create' }),
    openEdit: (item) => setDialog({ kind: 'edit', item }),
    openComponents: (item) => setDialog({ kind: 'edit', item, focusComponents: true }),
    openSell: (item, units) => setDialog({ kind: 'sell', item, units }),
    openUnsell: (item) => setDialog({ kind: 'unsell', item }),
    openDelete: (item) => setDialog({ kind: 'delete', item }),
    openOffSale: (item) => setDialog({ kind: 'offSale', item }),
    openApply: (item) => setDialog({ kind: 'apply', item }),
    openOpen: (item, contents) => setDialog({ kind: 'open', item, contents }),
    openDetach: (item, componentId) => setDialog({ kind: 'detach', item, componentId }),
    openRegisterKey: (keyName) => setDialog({ kind: 'registerKey', keyName }),
    openConvertSouvenir: (item) => setDialog({ kind: 'convertSouvenir', item }),
    openSealSlab: (item) => setDialog({ kind: 'sealSlab', item }),
    openUnsealSlab: (item) => setDialog({ kind: 'unsealSlab', item }),
    putForSale,
    forSalePendingId,
    openHistory: (item) => setDialog({ kind: 'history', item }),
    notice,
    dismissNotice: () => setNotice(null),
    dialogs,
  };
}
