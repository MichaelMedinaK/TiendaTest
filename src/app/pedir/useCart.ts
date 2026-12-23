'use client';

import { useCallback, useMemo, useState } from 'react';

import { getItemCount, getSubtotal } from './cart';
import type { CartLine } from './types';

export function useCart() {
  const [lines, setLines] = useState<CartLine[]>([]);

  // Si la linea ya existe (mismo producto, opciones y notas) solo suma unidades.
  const addLine = useCallback((line: CartLine) => {
    setLines((current) => {
      const existing = current.find((item) => item.key === line.key);

      return existing
        ? current.map((item) => (item.key === line.key ? { ...item, quantity: item.quantity + line.quantity } : item))
        : [...current, line];
    });
  }, []);

  const setQuantity = useCallback((key: string, quantity: number) => {
    setLines((current) =>
      quantity <= 0
        ? current.filter((item) => item.key !== key)
        : current.map((item) => (item.key === key ? { ...item, quantity } : item)),
    );
  }, []);

  const removeLine = useCallback((key: string) => setLines((current) => current.filter((item) => item.key !== key)), []);

  const clear = useCallback(() => setLines([]), []);

  const subtotal = useMemo(() => getSubtotal(lines), [lines]);
  const itemCount = useMemo(() => getItemCount(lines), [lines]);

  return { lines, subtotal, itemCount, addLine, setQuantity, removeLine, clear };
}
