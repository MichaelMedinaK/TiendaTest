import type { Metadata } from 'next';

import { OrderCatalog } from './OrderCatalog';

export const metadata: Metadata = {
  title: 'Ondulados | Haz tu pedido',
  description: 'Tequeños, combos, bebidas y dulces. Pide con delivery o retira en el local.',
};

export default function OrderPage() {
  return <OrderCatalog />;
}
