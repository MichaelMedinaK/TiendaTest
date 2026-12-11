'use client';

import { Scale, X } from 'lucide-react';
import { useState } from 'react';

import type { InventoryProduct } from '@/actions/products';
import { CARD_CLASS, INPUT_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { formatCurrency, formatProductLabel } from '@/lib/format';

interface Difference {
  product: InventoryProduct;
  counted: number;
  /** Positivo = falta; negativo = sobra. */
  gap: number;
}

/** Compara lo contado fisicamente contra el stock del sistema. El dinero se valora al precio real, no al de venta. */
export function InventoryCompare({ products, onClose }: { products: InventoryProduct[]; onClose: () => void }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [differences, setDifferences] = useState<Difference[] | null>(null);
  const [uncountedCount, setUncountedCount] = useState(0);

  const handleCompare = () => {
    const result: Difference[] = [];
    let uncounted = 0;

    for (const product of products) {
      const raw = (counts[product.inventoryItemId] ?? '').trim();

      // Un producto sin cantidad escrita no se compara: no es lo mismo que tener 0.
      if (raw === '' || !Number.isFinite(Number(raw))) {
        uncounted += 1;
        continue;
      }

      const counted = Number(raw);
      const gap = product.stock - counted;

      if (gap !== 0) {
        result.push({ product, counted, gap });
      }
    }

    setDifferences(result);
    setUncountedCount(uncounted);
  };

  const missing = differences?.filter((difference) => difference.gap > 0) ?? [];
  const surplus = differences?.filter((difference) => difference.gap < 0) ?? [];
  const missingTotal = missing.reduce((sum, { product, gap }) => sum + gap * product.costPrice, 0);
  const surplusTotal = surplus.reduce((sum, { product, gap }) => sum + -gap * product.costPrice, 0);

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4">
        <p className="text-sm text-zinc-700 dark:text-zinc-200">
          <span className="font-semibold">Comparar inventario.</span> Escribe la cantidad que tienes de cada producto
          y pulsa Comparar. Los productos que dejes vacios no se comparan. Esto no modifica el inventario.
        </p>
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
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
        <table className="w-full min-w-[32rem] border-collapse text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800/80 dark:bg-zinc-900/80">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Producto - SKU</th>
              <th className="w-28 px-3 py-2 text-right font-medium">En sistema</th>
              <th className="w-36 px-3 py-2 text-right font-medium">Tengo</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.inventoryItemId} className="border-b border-zinc-200 last:border-b-0 dark:border-zinc-800/80">
                <td className="px-3 py-2 font-medium text-zinc-900 dark:text-white">{formatProductLabel(product)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-300">{product.stock}</td>
                <td className="px-3 py-1">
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
                    className={`${INPUT_CLASS} text-right tabular-nums`}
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
                Sistema {product.stock} - Tengo {counted} - {tone === 'missing' ? 'faltan' : 'sobran'} {units}
              </p>
            </div>
            <p className={`font-semibold tabular-nums ${tone === 'missing' ? 'text-rose-600' : 'text-amber-600'}`}>
              {formatCurrency(units * product.costPrice)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
