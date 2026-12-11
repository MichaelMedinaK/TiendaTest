'use client';

import { Scale, TableProperties } from 'lucide-react';
import { useState } from 'react';

import type { InventoryProduct } from '@/actions/products';
import { SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';

import { InventoryCompare } from './InventoryCompare';
import { InventorySheet } from './InventorySheet';
import { InventoryTable } from './InventoryTable';

/** Lista del inventario; el administrador puede pasarla a modo planilla para editar todas las celdas. */
export function InventoryView({
  ownerId,
  products,
  canEditAll,
  isResellerInventory,
  readOnly = false,
}: {
  ownerId: string;
  products: InventoryProduct[];
  /** Quien puede editar este inventario en bloque (su dueno o el administrador). */
  canEditAll: boolean;
  isResellerInventory: boolean;
  /** Solo mirar: sin formularios de precio ni de movimientos. */
  readOnly?: boolean;
}) {
  const [isEditingAll, setIsEditingAll] = useState(false);
  const [isComparing, setIsComparing] = useState(false);

  if (isComparing) {
    return (
      <InventoryCompare
        key={ownerId}
        ownerId={ownerId}
        products={products}
        canApply={!readOnly}
        onClose={() => setIsComparing(false)}
      />
    );
  }

  if (isEditingAll) {
    return (
      <InventorySheet
        // Al cambiar de inventario la planilla se reinicia con los datos del nuevo.
        key={ownerId}
        ownerId={ownerId}
        products={products}
        canEditCost={isResellerInventory}
        onClose={() => setIsEditingAll(false)}
      />
    );
  }

  const toolbarActions = (
    <>
      <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => setIsComparing(true)}>
        <Scale className="h-4 w-4" />
        Comparar
      </button>
      {canEditAll && (
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => setIsEditingAll(true)}>
          <TableProperties className="h-4 w-4" />
          Cambiar todo el inventario
        </button>
      )}
    </>
  );

  return (
    <InventoryTable
      products={products}
      readOnly={readOnly}
      toolbarActions={products.length > 0 ? toolbarActions : null}
    />
  );
}
