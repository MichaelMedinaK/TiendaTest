'use client';

import { ChevronsUpDown } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import type { InventoryProduct } from '@/actions/products';
import { INPUT_CLASS } from '@/components/ui/styles';
import { formatCurrency, formatProductLabel } from '@/lib/format';
import { matchesSearch } from '@/lib/search-text';

interface ProductPickerProps {
  id: string;
  ariaLabel: string;
  products: InventoryProduct[];
  /** Id del producto elegido; vacio si aun no se eligio. */
  value: string;
  /** Stock a mostrar de cada producto (al editar suma lo que la venta ya tiene reservado). */
  stockOf: (product: InventoryProduct) => number;
  onChange: (productId: string) => void;
  /** Se llama al abrir la lista: permite recargar los productos antes de buscar. */
  onOpen?: () => void;
}

/** Selector de producto con buscador: filtra por nombre o codigo (SKU) mientras se escribe. */
export function ProductPicker({ id, ariaLabel, products, value, stockOf, onChange, onOpen }: ProductPickerProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = `${id}-listbox`;
  const selected = products.find((product) => product.id === value);

  const matches = useMemo(
    () => products.filter((product) => matchesSearch(query, product.name, product.sku)),
    [products, query],
  );

  const close = () => {
    setIsOpen(false);
    setQuery('');
  };

  const open = () => {
    if (!isOpen) {
      setIsOpen(true);
      setActiveIndex(0);
      onOpen?.();
    }
  };

  const choose = (product: InventoryProduct) => {
    onChange(product.id);
    close();
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.getElementById(`${id}-option-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, id, isOpen]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => Math.min(Math.max(index + step, 0), Math.max(matches.length - 1, 0)));
    } else if (event.key === 'Enter') {
      // Enter elige el producto resaltado; nunca envia la venta desde el buscador.
      event.preventDefault();
      const product = matches[activeIndex];

      if (isOpen && product) {
        choose(product);
      }
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      close();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={isOpen && matches[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
        autoComplete="off"
        className={`${INPUT_CLASS} pr-9`}
        placeholder={selected ? formatProductLabel(selected) : 'Buscar por nombre o codigo...'}
        value={isOpen ? query : selected ? formatProductLabel(selected) : ''}
        onFocus={open}
        onClick={open}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          if (!isOpen) {
            setIsOpen(true);
            onOpen?.();
          }
        }}
        onKeyDown={handleKeyDown}
      />
      <ChevronsUpDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />

      {isOpen && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-zinc-300 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {matches.length === 0 && (
            <li className="px-3 py-2 text-sm text-zinc-500 dark:text-zinc-400">Ningun producto coincide con la busqueda</li>
          )}
          {matches.map((product, index) => {
            const stock = stockOf(product);

            return (
              <li
                key={product.id}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={product.id === value}
                // mousedown evita que el input pierda el foco antes de registrar la eleccion.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(product);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm ${
                  index === activeIndex ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''
                } ${product.id === value ? 'font-semibold' : ''}`}
              >
                <span className="min-w-0 truncate text-zinc-900 dark:text-zinc-100">{formatProductLabel(product)}</span>
                <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatCurrency(product.price)} ·{' '}
                  <span className={stock <= 0 ? 'font-medium text-amber-600 dark:text-amber-400' : ''}>stock {stock}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
