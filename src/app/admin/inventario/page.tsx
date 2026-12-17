import { redirect } from 'next/navigation';

import { getMyResellers } from '@/actions/pricing';
import { getAvailableCatalog, getManualMovements, getProducts, getViewableInventoryOwners } from '@/actions/products';
import { getTransferPartners } from '@/actions/transfers';
import { OwnerSelect } from '@/components/OwnerSelect';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { LOGIN_ROUTE } from '@/lib/constants';
import { formatUserLabel } from '@/lib/format';
import { getCurrentSession } from '@/lib/session';

import { InventoryActions } from './InventoryActions';
import { InventoryView } from './InventoryView';
import { TransferAllCard } from './TransferPanel';

export const dynamic = 'force-dynamic';

export default async function InventoryPage({ searchParams }: { searchParams?: Promise<{ duenio?: string }> }) {
  const { duenio } = (await searchParams) ?? {};
  const session = await getCurrentSession();

  if (!session) {
    redirect(LOGIN_ROUTE);
  }

  // Un tendero ve su inventario y el de sus revendedores (solo lectura); el administrador, el de tenderos y
  // revendedores: solo lectura salvo la planilla "Cambiar todo el inventario", que si puede usar.
  const isAdmin = session.role === 'ADMIN';
  const ownersResult = await getViewableInventoryOwners();

  if (!ownersResult.success) {
    return <FeedbackMessage tone="error" message={ownersResult.error} />;
  }

  const defaultOwner = isAdmin ? (ownersResult.data[0]?.id ?? session.userId) : session.userId;
  const requestedOwner = duenio && duenio !== 'ALL' ? duenio : defaultOwner;
  const ownerId = ownersResult.data.some((candidate) => candidate.id === requestedOwner) ? requestedOwner : defaultOwner;
  const isOwnInventory = ownerId === session.userId;
  const isReadOnly = isAdmin || !isOwnInventory;

  const [productsResult, catalogResult, movementsResult, partnersResult, resellersResult] = await Promise.all([
    getProducts(ownerId),
    getAvailableCatalog(ownerId),
    getManualMovements(ownerId),
    getTransferPartners(),
    getMyResellers(),
  ]);

  if (!productsResult.success) {
    return <FeedbackMessage tone="error" message={productsResult.error} />;
  }

  if (!catalogResult.success) {
    return <FeedbackMessage tone="error" message={catalogResult.error} />;
  }

  if (!movementsResult.success) {
    return <FeedbackMessage tone="error" message={movementsResult.error} />;
  }

  // Transferir y fijar costos se hace desde el inventario propio, no al mirar el de otro usuario.
  const partners = isOwnInventory && partnersResult.success ? partnersResult.data : [];
  const resellers = isOwnInventory && resellersResult.success ? resellersResult.data : [];

  const owner = ownersResult.data.find((candidate) => candidate.id === ownerId);

  return (
    <section className="space-y-6">
      <InventoryActions
        ownerId={ownerId}
        description={`Stock, precio real y precio de venta${owner ? ` de ${formatUserLabel(owner)}` : ''}${isReadOnly ? ' (solo lectura)' : ''}`}
        catalog={catalogResult.data}
        products={productsResult.data}
        movements={movementsResult.data}
        partners={partners}
        resellers={resellers}
        readOnly={isReadOnly}
      >
        {ownersResult.data.length > 1 && <OwnerSelect owners={ownersResult.data} value={ownerId} />}
      </InventoryActions>
      {isAdmin && isOwnInventory && partnersResult.success && productsResult.data.some((product) => product.stock > 0) && (
        <TransferAllCard partners={partnersResult.data} />
      )}
      <InventoryView
        ownerId={ownerId}
        products={productsResult.data}
        canEditAll={!isReadOnly || isAdmin}
        // El costo de un revendedor lo fija su tendero (o el admin), nunca el propio revendedor.
        isResellerInventory={isAdmin && owner?.role === 'RESELLER'}
        readOnly={isReadOnly}
      />
    </section>
  );
}
