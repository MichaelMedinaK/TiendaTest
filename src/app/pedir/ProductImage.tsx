import { CupSoda, Cookie, Package, UtensilsCrossed } from 'lucide-react';

import type { Product, ProductCategory } from './types';

const CATEGORY_ICONS: Record<ProductCategory, typeof UtensilsCrossed> = {
  TEQUENOS: UtensilsCrossed,
  COMBOS: Package,
  BEBIDAS: CupSoda,
  DULCES: Cookie,
};

/** Foto del producto; sin foto muestra un placeholder con el icono de su categoria. */
export function ProductImage({ product, className = '' }: { product: Product; className?: string }) {
  if (product.imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={product.imageUrl} alt={product.name} loading="lazy" className={`object-cover ${className}`} />
    );
  }

  const Icon = CATEGORY_ICONS[product.category];

  return (
    <div
      role="img"
      aria-label={`Sin foto: ${product.name}`}
      className={`flex items-center justify-center bg-gradient-to-br from-white/[0.06] to-white/[0.02] text-gray-600 ${className}`}
    >
      <Icon className="h-10 w-10" strokeWidth={1.5} />
    </div>
  );
}
