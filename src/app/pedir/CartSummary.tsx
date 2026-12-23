'use client';

import { ShoppingBag, Trash2 } from 'lucide-react';

import { formatCurrency } from '@/lib/format';

import { getLineTotal } from './cart';
import { QuantityStepper } from './QuantityStepper';
import type { CartLine } from './types';

interface CartSummaryProps {
  lines: CartLine[];
  onQuantityChange: (key: string, quantity: number) => void;
  onRemove: (key: string) => void;
}

/** Lista editable del carrito: suma, resta o elimina items sin recargar. */
export function CartSummary({ lines, onQuantityChange, onRemove }: CartSummaryProps) {
  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
        <ShoppingBag className="h-10 w-10 text-gray-600" strokeWidth={1.5} />
        <p className="text-sm font-medium text-gray-300">Tu pedido está vacío</p>
        <p className="text-xs text-gray-500">Agrega productos del catálogo para empezar.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-white/10">
      {lines.map((line) => (
        <li key={line.key} className="space-y-2 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-semibold leading-snug text-gray-100">{line.product.name}</p>
              {line.options.length > 0 && (
                <p className="text-xs text-gray-400">{line.options.map((option) => option.name).join(' · ')}</p>
              )}
              {line.notes && <p className="text-xs italic text-gray-500">“{line.notes}”</p>}
            </div>
            <p className="shrink-0 text-sm font-bold tabular-nums text-amber-400">{formatCurrency(getLineTotal(line))}</p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <QuantityStepper
              size="sm"
              label={`Cantidad de ${line.product.name}`}
              quantity={line.quantity}
              onChange={(next) => onQuantityChange(line.key, next)}
            />
            <button
              type="button"
              aria-label={`Quitar ${line.product.name}`}
              onClick={() => onRemove(line.key)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-red-500/10 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
