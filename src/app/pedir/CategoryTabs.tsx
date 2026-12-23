'use client';

import type { CategoryId } from './types';

export const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'BEST', label: 'Más pedidos' },
  { id: 'TEQUENOS', label: 'Tequeños' },
  { id: 'COMBOS', label: 'Combos' },
  { id: 'BEBIDAS', label: 'Bebidas' },
  { id: 'DULCES', label: 'Dulces' },
];

interface CategoryTabsProps {
  active: CategoryId;
  onChange: (category: CategoryId) => void;
}

/** Pills horizontales deslizables; la categoria activa se resalta en ambar. */
export function CategoryTabs({ active, onChange }: CategoryTabsProps) {
  return (
    <nav
      aria-label="Categorías"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {CATEGORIES.map((category) => {
        const isActive = category.id === active;

        return (
          <button
            key={category.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(category.id)}
            className={`h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition ${
              isActive
                ? 'border-amber-500 bg-amber-500 text-gray-950'
                : 'border-white/10 bg-[#181B20] text-gray-300 hover:border-white/20 hover:text-white'
            }`}
          >
            {category.label}
          </button>
        );
      })}
    </nav>
  );
}
