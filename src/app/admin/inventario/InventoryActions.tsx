'use client';

import type { ReactNode } from 'react';

import type { ResellerOption } from '@/actions/pricing';
import type { CatalogOption, InventoryProduct, ManualMovementView } from '@/actions/products';
import type { TransferPartner } from '@/actions/transfers';
import { FormPanelButton, useFormPanel } from '@/components/FormPanel';
import { NEW_MOVEMENT_ANCHOR, NEW_PRODUCT_ANCHOR, NEW_TRANSFER_ANCHOR, RESELLER_PRICES_ANCHOR } from '@/lib/constants';

import { AddToInventoryForm } from './AddToInventoryForm';
import { ResellerPricesPanel } from './ResellerPricesPanel';
import { StockMovementsPanel } from './StockMovementsPanel';
import { TransferPanel } from './TransferPanel';

interface InventoryActionsProps {
  ownerId: string;
  /** Subtitulo bajo el titulo de la pagina. */
  description: string;
  /** Productos del catalogo que todavia no estan en este inventario. */
  catalog: CatalogOption[];
  products: InventoryProduct[];
  movements: ManualMovementView[];
  /** A quien puede transferir stock el usuario (vacio si mira el inventario de otro). */
  partners: TransferPartner[];
  /** Revendedores cuyos costos puede fijar (vacio si mira el inventario de otro). */
  resellers: ResellerOption[];
  /** Se muestra entre la cabecera y los formularios (p. ej. el selector de dueno). */
  children?: ReactNode;
  /** Un tendero que mira el inventario de un revendedor: sin botones para modificarlo. */
  readOnly?: boolean;
}

/** Cabecera del inventario con sus botones: agregar un producto, entradas y salidas, transferencias y costos de revendedores. */
export function InventoryActions({
  ownerId,
  description,
  catalog,
  products,
  movements,
  partners,
  resellers,
  children,
  readOnly = false,
}: InventoryActionsProps) {
  const addPanel = useFormPanel(NEW_PRODUCT_ANCHOR);
  const movementPanel = useFormPanel(NEW_MOVEMENT_ANCHOR);
  const transferPanel = useFormPanel(NEW_TRANSFER_ANCHOR);
  const pricesPanel = useFormPanel(RESELLER_PRICES_ANCHOR);

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">Inventario</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{description}</p>
        </div>
        {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <FormPanelButton
            isOpen={movementPanel.isOpen}
            label="Entrada / salida"
            openLabel="Cerrar entrada / salida"
            variant="secondary"
            onToggle={movementPanel.toggle}
          />
          {partners.length > 0 && (
            <FormPanelButton
              isOpen={transferPanel.isOpen}
              label="Transferir stock"
              openLabel="Cerrar transferencia"
              variant="secondary"
              onToggle={transferPanel.toggle}
            />
          )}
          {resellers.length > 0 && (
            <FormPanelButton
              isOpen={pricesPanel.isOpen}
              label="Costos de revendedores"
              openLabel="Cerrar costos"
              variant="secondary"
              onToggle={pricesPanel.toggle}
            />
          )}
          <FormPanelButton
            isOpen={addPanel.isOpen}
            label="Agregar al inventario"
            openLabel="Cerrar agregar"
            onToggle={addPanel.toggle}
          />
        </div>
        )}
      </header>

      {children}

      {!readOnly && (
      <div className="space-y-3">
        <div id={NEW_PRODUCT_ANCHOR} className="scroll-mt-36 md:scroll-mt-6">
          {addPanel.isOpen && <AddToInventoryForm ownerId={ownerId} catalog={catalog} onDone={addPanel.close} />}
        </div>

        <div id={NEW_MOVEMENT_ANCHOR} className="scroll-mt-36 md:scroll-mt-6">
          {movementPanel.isOpen && <StockMovementsPanel key={ownerId} products={products} movements={movements} />}
        </div>

        <div id={NEW_TRANSFER_ANCHOR} className="scroll-mt-36 md:scroll-mt-6">
          {transferPanel.isOpen && <TransferPanel products={products} partners={partners} />}
        </div>

        <div id={RESELLER_PRICES_ANCHOR} className="scroll-mt-36 md:scroll-mt-6">
          {pricesPanel.isOpen && <ResellerPricesPanel resellers={resellers} />}
        </div>
      </div>
      )}
    </>
  );
}

