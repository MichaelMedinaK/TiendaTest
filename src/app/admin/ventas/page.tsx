import { redirect } from 'next/navigation';

import { getOrders } from '@/actions/orders';
import { getInventoryOwners, getSellableProducts, getViewableInventoryOwners } from '@/actions/products';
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

  // 'ALL': el administrador ve cualquier inventario; un tendero recibe el suyo y el de sus revendedores.
  const [productsResult, ordersResult, ownersResult, viewableResult] = await Promise.all([
    getSellableProducts('ALL'),
    getOrders(),
    getInventoryOwners(),
    getViewableInventoryOwners(),
  ]);

  if (!productsResult.success || !ordersResult.success || !ownersResult.success || !viewableResult.success) {
    const failure = [productsResult, ordersResult, ownersResult, viewableResult].find((result) => !result.success);
    return <FeedbackMessage tone="error" message={(failure as { error: string }).error} />;
  }

  const shippingRate = await getShippingRate();
  // El administrador solo consulta las ventas: las crean y editan los tenderos y revendedores.
  const isReadOnly = session.role === 'ADMIN';
  // Un tendero puede despachar una venta desde el inventario de un revendedor y sacar su reporte.
  const resellers = session.role === 'STAFF' ? viewableResult.data.filter((owner) => owner.id !== session.userId) : [];

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">Ventas</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {isReadOnly ? 'Consulta las ventas de todos los tenderos' : 'Registra, edita y elimina ventas del stock disponible'}
          </p>
        </div>
        {!isReadOnly && <NewSaleButton />}
      </header>

      {!isReadOnly && (
        <NewSalePanel
          products={productsResult.data}
          shippingRate={shippingRate}
          sellers={ownersResult.data}
          resellers={resellers}
          currentUserId={session.userId}
        />
      )}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-white">Historial de ventas</h2>
        <OrdersTable
          orders={ordersResult.data}
          products={productsResult.data}
          sellers={ownersResult.data}
          reportSellers={viewableResult.data}
          reportIncludeAll={session.role === 'ADMIN'}
          resellers={resellers}
          currentUserId={session.userId}
          shippingRate={shippingRate}
          showSeller={session.role === 'ADMIN'}
          canBulkDelete={session.role === 'ADMIN'}
          readOnly={isReadOnly}
        />
      </div>
    </section>
  );
}
