'use client';

import { Plus } from 'lucide-react';

import { formatCurrency } from '@/lib/format';

import { hasOptions } from './cart';
import { ProductImage } from './ProductImage';
import { QuantityStepper } from './QuantityStepper';
import type { Product } from './types';

interface ProductCardProps {
  product: Product;
  /** Unidades de este producto sin opciones ni notas en el carrito (solo aplica a productos simples). */
  quantity: number;
  /** Unidades totales del producto en el carrito, con cualquier configuracion. */
  totalInCart: number;
  onOpen: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
  onQuantityChange: (product: Product, quantity: number) => void;
}

export function ProductCard({ product, quantity, totalInCart, onOpen, onQuickAdd, onQuantityChange }: ProductCardProps) {
  const isSimple = !hasOptions(product);
  const isSoldOut = product.soldOut === true;

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#181B20] transition ${
        isSoldOut ? 'opacity-50' : 'hover:border-white/20'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(product)}
        aria-label={`Ver detalle de ${product.name}`}
        className="relative block text-left outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
      >
        <ProductImage product={product} className={`aspect-[4/3] w-full ${isSoldOut ? 'grayscale' : ''}`} />

        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {isSoldOut ? (
            <span className="rounded-full bg-gray-900/90 px-2 py-0.5 text-[11px] font-semibold text-gray-300 ring-1 ring-white/10">
              Agotado
            </span>
          ) : (
            product.bestSeller && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-gray-950">
                Más vendido
              </span>
            )
          )}
        </div>

        {totalInCart > 0 && (
          <span className="absolute right-2 top-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-gray-950/90 px-1.5 text-xs font-semibold tabular-nums text-amber-400 ring-1 ring-amber-500/40">
            {totalInCart}
          </span>
        )}
      </button>

      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold leading-snug text-gray-100 sm:text-base">{product.name}</h3>
          <p className="line-clamp-2 text-xs leading-relaxed text-gray-400 sm:text-sm">{product.description}</p>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2">
          <p className="text-lg font-bold tabular-nums text-amber-400 sm:text-xl">{formatCurrency(product.price)}</p>

          {isSoldOut ? (
            <button
              type="button"
              disabled
              className="h-10 cursor-not-allowed rounded-xl border border-white/10 px-3 text-sm font-medium text-gray-500"
            >
              No disponible
            </button>
          ) : isSimple && quantity > 0 ? (
            <QuantityStepper
              label={`Cantidad de ${product.name}`}
              quantity={quantity}
              onChange={(next) => onQuantityChange(product, next)}
            />
          ) : (
            <button
              type="button"
              onClick={() => (isSimple ? onQuickAdd(product) : onOpen(product))}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-gray-950 transition hover:bg-amber-400 active:scale-95"
            >
              <Plus className="h-4 w-4" />
              {isSimple ? 'Agregar' : 'Elegir'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
