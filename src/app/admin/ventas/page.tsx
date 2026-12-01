import { redirect } from 'next/navigation';

import { getOrders } from '@/actions/orders';
import { getInventoryOwners, getSellableProducts } from '@/actions/products';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { LOGIN_ROUTE } from '@/lib/constants';
import { getCurrentSession } from '@/lib/session';
import { getShippingRate } from '@/lib/shipping-rate';

import { NewSaleButton } from './NewSaleButton';
import { NewSalePanel } from './NewSalePanel';
import { OrdersTable } from './OrdersTable';

export const dynamic = 'force-dynamic';

export default async function SalesPage() {
  const session = await getCurrentSession();

  if (!session) {
    redirect(LOGIN_ROUTE);
  }

  // 'ALL': el administrador vende desde cualquier inventario; un tendero recibe solo el suyo.
  const [productsResult, ordersResult, ownersResult] = await Promise.all([
    getSellableProducts('ALL'),
    getOrders(),
    getInventoryOwners(),
  ]);

  if (!productsResult.success || !ordersResult.success || !ownersResult.success) {
    const failure = [productsResult, ordersResult, ownersResult].find((result) => !result.success);
    return <FeedbackMessage tone="error" message={(failure as { error: string }).error} />;
  }

  const shippingRate = await getShippingRate();

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">Ventas</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Registra, edita y elimina ventas del stock disponible</p>
        </div>
        <NewSaleButton />
      </header>

      <NewSalePanel
        products={productsResult.data}
        shippingRate={shippingRate}
        sellers={ownersResult.data}
        currentUserId={session.userId}
      />

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-white">Historial de ventas</h2>
        <OrdersTable
          orders={ordersResult.data}
          products={productsResult.data}
          sellers={ownersResult.data}
          shippingRate={shippingRate}
          showSeller={session.role === 'ADMIN'}
          canBulkDelete={session.role === 'ADMIN'}
        />
      </div>
    </section>
  );
}
