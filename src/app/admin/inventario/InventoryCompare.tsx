'use client';

import { Check, Download, Scale, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { updateInventorySheet } from '@/actions/inventory-sheet';
import type { InventoryProduct } from '@/actions/products';
import { generateInventoryCountPdf } from '@/actions/reports';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { CARD_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { downloadPdf } from '@/lib/download-pdf';
import { formatCurrency, formatProductLabel, getStoreDayKey } from '@/lib/format';
import type { InventoryCountEntry } from '@/lib/load-inventory-count';

interface Difference {
  product: InventoryProduct;
  counted: number;
  /** Positivo = falta; negativo = sobra. */
  gap: number;
}

/** Precio real del catalogo (costPrice del producto), siempre; no el costo propio del dueno ni el precio de venta. */
const realPriceOf = (product: InventoryProduct) => product.catalogCostPrice;

/** Compara lo contado fisicamente contra el stock del sistema. El dinero se valora al precio real, no al de venta. */
export function InventoryCompare({
  ownerId,
  products,
  canApply,
  onClose,
}: {
  ownerId: string;
  products: InventoryProduct[];
  /** Quien puede modificar este inventario puede aceptar el conteo y dejarlo como nuevo stock. */
  canApply: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const feedback = useFeedback();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [differences, setDifferences] = useState<Difference[] | null>(null);
  const [uncountedCount, setUncountedCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isPdfPending, startPdfTransition] = useTransition();
  const [from, setFrom] = useState(() => getStoreDayKey());
  const [to, setTo] = useState(() => getStoreDayKey());

  const handleCompare = () => {
    const result: Difference[] = [];
    let uncounted = 0;
    setErrorMessage(null);

    for (const product of products) {
      const raw = (counts[product.inventoryItemId] ?? '').trim();

      // Un producto sin cantidad escrita no se compara: no es lo mismo que tener 0.
      if (raw === '') {
        uncounted += 1;
        continue;
      }

      const counted = Number(raw);

      if (!Number.isInteger(counted) || counted < 0) {
        setDifferences(null);
        setErrorMessage(`La cantidad de "${product.name}" debe ser un entero de 0 o mas`);
        return;
      }

      const gap = product.stock - counted;

      if (gap !== 0) {
        result.push({ product, counted, gap });
      }
    }

    setDifferences(result);
    setUncountedCount(uncounted);
  };

  const handleApply = async () => {
    if (!differences || differences.length === 0) {
      return;
    }

    setErrorMessage(null);

    // La confirmacion va fuera de la transicion: dentro, React no llega a dibujar el cuadro y el boton queda en "Guardando...".
    const confirmed = await feedback.confirm({
      title: 'Dejar el conteo como nuevo stock',
      message: `El stock de ${differences.length} ${differences.length === 1 ? 'producto' : 'productos'} pasara a lo que contaste. Cada ajuste queda en el historial.`,
      confirmLabel: 'Dejar este stock',
    });

    if (!confirmed) {
      return;
    }

    startTransition(async () => {
      const result = await updateInventorySheet(
        ownerId,
        differences.map(({ product, counted }) => ({
          inventoryItemId: product.inventoryItemId,
          stock: { from: product.stock, to: counted },
        })),
        'Conteo fisico (comparar)',
      );

      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      feedback.success(`Stock actualizado en ${result.data.updatedCount} ${result.data.updatedCount === 1 ? 'producto' : 'productos'}`);
      router.refresh();
      onClose();
    });
  };

  const handleDownloadPdf = () => {
    setErrorMessage(null);
    const entries: InventoryCountEntry[] = [];

    for (const product of products) {
      const raw = (counts[product.inventoryItemId] ?? '').trim();

      if (raw === '') {
        continue;
      }

      const counted = Number(raw);

      if (!Number.isInteger(counted) || counted < 0) {
        setErrorMessage(`La cantidad de "${product.name}" debe ser un entero de 0 o mas`);
        return;
      }

      entries.push({ inventoryItemId: product.inventoryItemId, counted });
    }

    if (entries.length === 0) {
      setErrorMessage('Escribe la cantidad de al menos un producto para generar el informe');
      return;
    }

    startPdfTransition(async () => {
      const result = await generateInventoryCountPdf(ownerId, entries, { from, to });

      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      downloadPdf(result.data.filename, result.data.pdf);
      feedback.success('Informe generado');
    });
  };

  const missing = differences?.filter((difference) => difference.gap > 0) ?? [];
  const surplus = differences?.filter((difference) => difference.gap < 0) ?? [];
  const missingTotal = missing.reduce((sum, { product, gap }) => sum + gap * realPriceOf(product), 0);
  const surplusTotal = surplus.reduce((sum, { product, gap }) => sum + -gap * realPriceOf(product), 0);

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4">
        <p className="text-sm text-zinc-700 dark:text-zinc-200">
          <span className="font-semibold">Comparar inventario.</span> Escribe la cantidad que tienes de cada producto
          y pulsa Comparar. Los productos que dejes vacios no se comparan. Comparar no modifica el inventario; solo
          cambia si luego aceptas el resultado.
        </p>
        {errorMessage && <FeedbackMessage tone="error" message={errorMessage} />}
        <div className="flex gap-2">
          <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={handleCompare}>
            <Scale className="h-4 w-4" />
            Comparar
          </button>
          <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onClose}>
            <X className="h-4 w-4" />
            Cerrar
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-3 border-t border-indigo-500/20 pt-3">
          <p className="w-full text-sm text-zinc-700 dark:text-zinc-200">
            <span className="font-semibold">Informe PDF para entregar.</span> Usa lo que escribiste en &quot;Tengo&quot;:
            suma el efectivo del rango, resta los deliverys y suma lo que sacaste (lo que falta) al precio real.
          </p>
          <label>
            <span className={LABEL_CLASS}>Desde</span>
            <input type="date" value={from} max={to || undefined} className={INPUT_CLASS} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span className={LABEL_CLASS}>Hasta</span>
            <input type="date" value={to} min={from || undefined} className={INPUT_CLASS} onChange={(event) => setTo(event.target.value)} />
          </label>
          <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={isPdfPending} onClick={handleDownloadPdf}>
            <Download className="h-4 w-4" />
            {isPdfPending ? 'Generando...' : 'Descargar informe PDF'}
          </button>
        </div>
      </div>

      {differences && (
        <div className={`${CARD_CLASS} space-y-3`}>
          {differences.length === 0 ? (
            <p className="text-sm font-medium text-emerald-700">
              No hay diferencias: lo que tienes coincide con el inventario.
            </p>
          ) : (
            <>
              {missing.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-rose-700">
                    Hay faltante en {missing.length} {missing.length === 1 ? 'producto' : 'productos'}: {formatCurrency(missingTotal)}
                  </p>
                  <DifferenceList items={missing} tone="missing" />
                </div>
              )}
              {surplus.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-amber-700">
                    Hay sobrante en {surplus.length} {surplus.length === 1 ? 'producto' : 'productos'}: {formatCurrency(surplusTotal)}
                  </p>
                  <DifferenceList items={surplus} tone="surplus" />
                </div>
              )}
              {missing.length > 0 && surplus.length > 0 && (
                <p className="text-sm text-slate-600">
                  Diferencia neta (faltante menos sobrante): {formatCurrency(missingTotal - surplusTotal)}
                </p>
              )}
            </>
          )}
          {uncountedCount > 0 && (
            <p className="text-xs text-slate-500">
              {uncountedCount} {uncountedCount === 1 ? 'producto' : 'productos'} sin cantidad: no se compararon.
            </p>
          )}
          <p className="text-xs text-slate-500">Los montos se calculan con el precio real, no el de venta.</p>
          {canApply && differences.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
              <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={isPending} onClick={handleApply}>
                <Check className="h-4 w-4" />
                {isPending ? 'Guardando...' : 'Aceptar y dejar este stock'}
              </button>
              <p className="text-xs text-slate-500">El stock de los productos con diferencia pasa a lo que contaste.</p>
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
        <table className="w-full table-fixed border-collapse text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800/80 dark:bg-zinc-900/80">
            <tr>
              <th className="px-2 py-2 text-left font-medium sm:px-3">Producto - SKU</th>
              <th className="w-16 px-2 py-2 text-right font-medium sm:w-28 sm:px-3">Sistema</th>
              <th className="w-20 px-2 py-2 text-right font-medium sm:w-36 sm:px-3">Tengo</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.inventoryItemId} className="border-b border-zinc-200 last:border-b-0 dark:border-zinc-800/80">
                <td className="break-words px-2 py-2 font-medium text-zinc-900 sm:px-3 dark:text-white">{formatProductLabel(product)}</td>
                <td className="px-2 py-2 text-right tabular-nums text-zinc-600 sm:px-3 dark:text-zinc-300">{product.stock}</td>
                <td className="px-2 py-1 sm:px-3">
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    aria-label={`Cantidad que tengo de ${product.name}`}
                    value={counts[product.inventoryItemId] ?? ''}
                    onChange={(event) => {
                      setCounts((current) => ({ ...current, [product.inventoryItemId]: event.target.value }));
                      setDifferences(null);
                    }}
                    className={`${INPUT_CLASS} px-2 py-1.5 text-right tabular-nums`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DifferenceList({ items, tone }: { items: Difference[]; tone: 'missing' | 'surplus' }) {
  return (
    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-sm">
      {items.map(({ product, counted, gap }) => {
        const units = Math.abs(gap);

        return (
          <li key={product.inventoryItemId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2">
            <div>
              <p className="font-medium text-slate-900">{formatProductLabel(product)}</p>
              <p className="text-xs text-slate-500">
                Sistema {product.stock} - Tengo {counted} - {tone === 'missing' ? 'faltan' : 'sobran'} {units} x{' '}
                {formatCurrency(realPriceOf(product))} (precio real)
              </p>
            </div>
            <p className={`font-semibold tabular-nums ${tone === 'missing' ? 'text-rose-600' : 'text-amber-600'}`}>
              {formatCurrency(units * realPriceOf(product))}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
