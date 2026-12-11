import 'server-only';

import type { Prisma } from '@prisma/client';

import { OPEN_DELIVERY_STATUSES } from './constants';
import type { SessionPayload } from './jwt';
import { assertOwnsInventory } from './inventory-scope';
import { hasCourierProfile } from './permissions';

/** El administrador y quien tenga perfil de domiciliario atienden cualquier pedido; los demas, solo los suyos. */
export function canHandleAnyOrder(session: SessionPayload): boolean {
  return session.role === 'ADMIN' || hasCourierProfile(session);
}

export function openDeliveriesFor(session: SessionPayload): Prisma.OrderWhereInput {
  return {
    deliveryMethod: 'DELIVERY',
    deliveryStatus: { in: OPEN_DELIVERY_STATUSES },
    ...(canHandleAnyOrder(session) ? {} : ordersVisibleTo(session.userId)),
  };
}

/** Ventas que un usuario ve: las que creo como vendedor y las que despacha desde su inventario (revendedor). */
export function ordersVisibleTo(userId: string): Prisma.OrderWhereInput {
  return { OR: [{ sellerId: userId }, { stockOwnerId: userId }] };
}

/**
 * Ventas que mueven el inventario de un usuario (para sus reportes): las que despacha desde su stock y las propias
 * que no se despachan desde el de un revendedor.
 */
export function ordersOfInventory(ownerId: string): Prisma.OrderWhereInput {
  return { OR: [{ stockOwnerId: ownerId }, { sellerId: ownerId, stockOwnerId: null }] };
}

/** Inventario que respalda una venta: el del revendedor que la despacha o, si no hay, el del vendedor. */
export function stockOwnerOf(order: { sellerId: string; stockOwnerId: string | null }): string {
  return order.stockOwnerId ?? order.sellerId;
}

/** Atender una venta (estado de envio, cobros): el vendedor, el revendedor que la despacha, el admin o un domiciliario. */
export function assertCanHandleOrder(session: SessionPayload, sellerId: string, stockOwnerId?: string | null): void {
  if (canHandleAnyOrder(session) || (stockOwnerId && stockOwnerId === session.userId)) {
    return;
  }

  assertOwnsInventory(session, sellerId);
}
