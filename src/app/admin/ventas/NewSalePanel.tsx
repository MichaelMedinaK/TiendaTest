'use client';

import type { InventoryOwner, InventoryProduct } from '@/actions/products';
import { FormPanel } from '@/components/FormPanel';
import { NEW_SALE_ANCHOR } from '@/lib/constants';
import type { ShippingRate } from '@/lib/shipping';

import { OrderForm } from './OrderForm';

interface NewSalePanelProps {
  products: InventoryProduct[];
  shippingRate: ShippingRate;
  sellers: InventoryOwner[];
  resellers: InventoryOwner[];
  currentUserId: string;
}

/** Formulario de nueva venta oculto hasta pulsar "Nueva venta". */
export function NewSalePanel({ products, shippingRate, sellers, resellers, currentUserId }: NewSalePanelProps) {
  return (
    <FormPanel anchorId={NEW_SALE_ANCHOR} label="Nueva venta" showButton={false}>
      {(close) => (
        <OrderForm
          products={products}
          shippingRate={shippingRate}
          sellers={sellers}
          resellers={resellers}
          currentUserId={currentUserId}
          onFinished={close}
        />
      )}
    </FormPanel>
  );
}
