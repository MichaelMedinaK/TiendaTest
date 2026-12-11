'use client';

import { History, Minus, Pencil, Plus, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FormEvent, type ReactNode, useEffect, useMemo, useState, useTransition } from 'react';

import {
  type InventoryProduct,
  type MovementView,
  getMovements,
  registerMovement,
} from '@/actions/products';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import {
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/components/ui/styles';
import { LOW_STOCK_THRESHOLD } from '@/lib/constants';
import { formatCurrency, formatDateTime, formatProductLabel } from '@/lib/format';
import { MOVEMENT_TYPE_LABELS } from '@/lib/labels';
import { matchesSearch } from '@/lib/search-text';

import { SalePriceForm } from './SalePriceForm';

const COLUMN_COUNT = 5;

type Panel = 'ENTRY' | 'EXIT' | 'HISTORY' | 'PRICE';
type StockFilter = 'ALL' | 'LOW' | 'EMPTY';

const STOCK_FILTER_OPTIONS: { value: StockFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'LOW', label: 'Stock bajo' },
  { value: 'EMPTY', label: 'Sin stock' },
];

const MUTED_TEXT = 'text-zinc-500 dark:text-zinc-400';
const SHEET_BORDER = 'border-zinc-200 dark:border-zinc-800/80';
const SHEET_DIVIDERS = 'divide-x divide-zinc-200/70 dark:divide-zinc-800/50';
const HEAD_CELL_CLASS = `px-3 py-2 text-[11px] font-medium uppercase tracking-wider ${MUTED_TEXT}`;
const CELL_CLASS = 'px-3 py-2.5 align-middle';
const SEARCH_CONTROL_CLASS =
  'h-9 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500';
const ICON_BUTTON_CLASS =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition dark:text-zinc-400';

const isEmptyStock = (stock: number) => stock <= 0;
const isLowStock = (stock: number) => stock > 0 && stock <= LOW_STOCK_THRESHOLD;

function getStockBadge(stock: number): { className: string; hint: string | null } {
  if (isEmptyStock(stock)) {
    return {
      className: 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-400',
      hint: stock < 0 ? 'por reponer' : 'sin stock',
    };
  }

  if (isLowStock(stock)) {
    return { className: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400', hint: 'bajo' };
  }

  return { className: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', hint: null };
}

export function InventoryTable({
  products,
  toolbarActions,
  readOnly = false,
}: {
  products: InventoryProduct[];
  /** Botones extra de la barra superior (p. ej. comparar o editar todo). */
  toolbarActions?: ReactNode;
  /** Solo mirar: queda unicamente el historial de cada producto. */
  readOnly?: boolean;
}) {
  const [searchText, setSearchText] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');

  const visibleProducts = useMemo(
    () =>
      products.filter((product) => {
        const matchesStock =
          stockFilter === 'ALL' ||
          (stockFilter === 'LOW' ? isLowStock(product.stock) : isEmptyStock(product.stock));

        return matchesStock && matchesSearch(searchText, product.name, product.sku);
      }),
    [products, searchText, stockFilter],
  );

  if (products.length === 0) {
    return <div className={`${CARD_CLASS} text-sm text-slate-500`}>Todavia no hay productos en este inventario.</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            aria-label="Buscar productos"
            placeholder="Buscar por nombre o SKU..."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className={SEARCH_CONTROL_CLASS}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Filtrar por stock" className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-700">
            {STOCK_FILTER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={stockFilter === option.value}
                className={`h-8 rounded-md px-3 text-sm font-medium transition ${
                  stockFilter === option.value
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
                onClick={() => setStockFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <p className={`text-xs tabular-nums ${MUTED_TEXT}`}>
            {visibleProducts.length} de {products.length}
          </p>

          {toolbarActions}
        </div>
      </div>

      <div className={`overflow-x-auto rounded-xl border bg-white dark:bg-zinc-900/40 ${SHEET_BORDER}`}>
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <thead className={`border-b bg-zinc-50 dark:bg-zinc-900/80 ${SHEET_BORDER}`}>
            <tr className={SHEET_DIVIDERS}>
              <th className={`${HEAD_CELL_CLASS} text-left`}>Producto / SKU</th>
              <th className={`${HEAD_CELL_CLASS} text-center`}>Stock</th>
              <th className={`${HEAD_CELL_CLASS} text-right`}>Precio real</th>
              <th className={`${HEAD_CELL_CLASS} text-right`}>Precio de venta</th>
              <th className={`${HEAD_CELL_CLASS} text-left`}>Acciones</th>
            </tr>
          </thead>
          {visibleProducts.map((product) => (
            <ProductRow key={product.inventoryItemId} product={product} readOnly={readOnly} />
          ))}
          {visibleProducts.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={COLUMN_COUNT} className={`px-3 py-8 text-center text-sm ${MUTED_TEXT}`}>
                  Ningun producto coincide con la busqueda.
                </td>
              </tr>
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}

function ProductRow({ product, readOnly }: { product: InventoryProduct; readOnly: boolean }) {
  const [panel, setPanel] = useState<Panel | null>(null);

  const stockBadge = getStockBadge(product.stock);
  const togglePanel = (next: Panel) => setPanel((current) => (current === next ? null : next));
  const closePanel = () => setPanel(null);
  const actionClass = (target: Panel, hoverClass: string) =>
    `${ICON_BUTTON_CLASS} ${panel === target ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-white' : ''} ${hoverClass}`;

  return (
    <tbody className={`border-b last:border-b-0 ${SHEET_BORDER}`}>
      <tr className={`${SHEET_DIVIDERS} hover:bg-zinc-50 dark:hover:bg-zinc-800/30`}>
        <td className={`${CELL_CLASS} min-w-[12rem]`}>
          <span className="font-semibold text-zinc-900 dark:text-white">{product.name}</span>
          {product.sku && (
            <span className="ml-2 rounded border border-zinc-200 bg-zinc-100 px-1.5 py-px text-xs text-zinc-500 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-400">
              {product.sku}
            </span>
          )}
        </td>

        <td className={`${CELL_CLASS} text-center`}>
          <span
            className={`inline-flex min-w-[2.5rem] items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${stockBadge.className}`}
            title={stockBadge.hint ?? undefined}
          >
            {product.stock}
          </span>
        </td>

        <td className={`${CELL_CLASS} text-right tabular-nums text-zinc-500 dark:text-zinc-400`}>
          {formatCurrency(product.costPrice)}
        </td>

        <td className={`${CELL_CLASS} text-right tabular-nums`}>
          <span className="font-medium text-zinc-900 dark:text-white">{formatCurrency(product.price)}</span>
          {product.customSalePrice === null && <span className={`block text-[11px] ${MUTED_TEXT}`}>del catalogo</span>}
        </td>

        <td className={CELL_CLASS}>
          <div className="flex gap-1">
            {!readOnly && (
              <>
                <button
                  type="button"
                  title="Entrada de stock"
                  aria-label={`Entrada de stock de ${product.name}`}
                  aria-expanded={panel === 'ENTRY'}
                  className={actionClass('ENTRY', 'hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400')}
                  onClick={() => togglePanel('ENTRY')}
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Salida de stock"
                  aria-label={`Salida de stock de ${product.name}`}
                  aria-expanded={panel === 'EXIT'}
                  className={actionClass('EXIT', 'hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400')}
                  onClick={() => togglePanel('EXIT')}
                >
                  <Minus className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              title="Historial de movimientos"
              aria-label={`Historial de ${product.name}`}
              aria-expanded={panel === 'HISTORY'}
              className={actionClass('HISTORY', 'hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white')}
              onClick={() => togglePanel('HISTORY')}
            >
              <History className="h-4 w-4" />
            </button>
            {!readOnly && (
              <button
                type="button"
                title="Editar precio de venta"
                aria-label={`Editar precio de venta de ${product.name}`}
                aria-expanded={panel === 'PRICE'}
                className={actionClass('PRICE', 'hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white')}
                onClick={() => togglePanel('PRICE')}
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
          </div>
        </td>
      </tr>

      {panel && (
        <tr className={`border-t bg-zinc-50 dark:bg-zinc-900/60 ${SHEET_BORDER}`}>
          <td colSpan={COLUMN_COUNT} className="p-4">
            {(panel === 'ENTRY' || panel === 'EXIT') && (
              <MovementForm product={product} type={panel} onFinished={closePanel} />
            )}
            {panel === 'HISTORY' && <HistoryList inventoryItemId={product.inventoryItemId} />}
            {panel === 'PRICE' && <SalePriceForm product={product} />}
          </td>
        </tr>
      )}
    </tbody>
  );
}

function MovementForm({
  product,
  type,
  onFinished,
}: {
  product: InventoryProduct;
  type: 'ENTRY' | 'EXIT';
  onFinished: () => void;
}) {
  const router = useRouter();
  const feedback = useFeedback();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isEntry = type === 'ENTRY';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setErrorMessage(null);

    startTransition(async () => {
      const result = await registerMovement(product.inventoryItemId, {
        type,
        quantity: Number(formData.get('quantity')),
        reason: String(formData.get('reason') ?? ''),
      });

      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      feedback.success(`${isEntry ? 'Entrada' : 'Salida'} registrada. "${product.name}" ahora tiene ${result.data.stock}`);
      router.refresh();
      onFinished();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <p className="text-sm font-semibold text-brand-600">
        {isEntry ? 'Entrada' : 'Salida'} de stock: {formatProductLabel(product)} (hay {product.stock})
      </p>

      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className={LABEL_CLASS} htmlFor={`quantity-${product.inventoryItemId}`}>
            Cantidad
          </label>
          <input
            id={`quantity-${product.inventoryItemId}`}
            name="quantity"
            type="number"
            min={1}
            step={1}
            required
            className={INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-3">
          <label className={LABEL_CLASS} htmlFor={`reason-${product.inventoryItemId}`}>
            Descripcion (obligatoria)
          </label>
          <input
            id={`reason-${product.inventoryItemId}`}
            name="reason"
            required
            maxLength={500}
            className={INPUT_CLASS}
            placeholder={isEntry ? 'Ej. Recibi mercancia de Juan' : 'Ej. Entregue 5 a Pedro'}
          />
        </div>
      </div>

      {errorMessage && <FeedbackMessage tone="error" message={errorMessage} />}

      <div className="flex gap-2">
        <button type="submit" className={PRIMARY_BUTTON_CLASS} disabled={isPending}>
          {isPending ? 'Guardando...' : `Registrar ${isEntry ? 'entrada' : 'salida'}`}
        </button>
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onFinished} disabled={isPending}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function HistoryList({ inventoryItemId }: { inventoryItemId: string }) {
  const [movements, setMovements] = useState<MovementView[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;

    getMovements(inventoryItemId).then((result) => {
      if (!isCurrent) {
        return;
      }

      if (result.success) {
        setMovements(result.data);
      } else {
        setErrorMessage(result.error);
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [inventoryItemId]);

  if (errorMessage) {
    return <FeedbackMessage tone="error" message={errorMessage} />;
  }

  if (!movements) {
    return <p className="text-sm text-slate-500">Cargando historial...</p>;
  }

  if (movements.length === 0) {
    return <p className="text-sm text-slate-500">Este producto todavia no tiene movimientos.</p>;
  }

  return (
    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-sm">
      {movements.map((movement) => (
        <li key={movement.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2">
          <div>
            <p className="font-medium text-slate-900">
              {MOVEMENT_TYPE_LABELS[movement.type]}{' '}
              <span className={movement.quantity > 0 ? 'text-emerald-600' : 'text-rose-600'}>
                {movement.quantity > 0 ? '+' : ''}
                {movement.quantity}
              </span>
            </p>
            <p className="text-xs text-slate-500">{movement.reason}</p>
          </div>
          <p className="text-xs text-slate-500">
            Stock {movement.stockAfter} - {movement.userName} - {formatDateTime(new Date(movement.createdAt))}
          </p>
        </li>
      ))}
    </ul>
  );
}
