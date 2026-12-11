import 'server-only';

import { ValidationError } from './errors';
import { formatUserLabel } from './format';
import type { InventoryCountInput } from './inventory-count-pdf';
import { assertCanViewInventory } from './inventory-scope';
import { ORDER_WITH_ITEMS } from './order-include';
import { ordersOfInventory } from './order-access';
import { INVENTORY_ROLES } from './permissions';
import { prisma } from './prisma';
import { buildSettlement } from './report-closing';
import type { ReportPeriod } from './report-summary';
import { requireRole } from './session';
import { optionalIsoDate, requireNonNegativeInteger } from './validation';

const MAX_COUNTS = 1000;

export interface InventoryCountEntry {
  inventoryItemId: string;
  counted: number;
}

/**
 * Datos del informe de conteo: el stock sale siempre de la base (no de lo que mande el cliente), lo contado viene
 * del usuario y el efectivo es el de las ventas del dueno del inventario en el rango. Quien puede mirar ese inventario
 * (el dueno, su tendero o el administrador) puede generar el informe.
 */
export async function loadInventoryCount(
  ownerId: string,
  counts: InventoryCountEntry[],
  requested: ReportPeriod,
): Promise<InventoryCountInput> {
  const session = await requireRole(...INVENTORY_ROLES);
  await assertCanViewInventory(session, ownerId);

  if (!Array.isArray(counts) || counts.length === 0) {
    throw new ValidationError('Escribe la cantidad de al menos un producto');
  }

  if (counts.length > MAX_COUNTS) {
    throw new ValidationError(`Se pueden comparar hasta ${MAX_COUNTS} productos a la vez`);
  }

  const period = {
    from: optionalIsoDate(requested.from, 'desde')?.toISOString().slice(0, 10),
    to: optionalIsoDate(requested.to, 'hasta')?.toISOString().slice(0, 10),
  };

  if (period.from && period.to && period.from > period.to) {
    throw new ValidationError('La fecha desde no puede ser posterior a la fecha hasta');
  }

  const [owner, items, orders] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }),
    prisma.inventoryItem.findMany({
      where: { ownerId },
      include: { product: { select: { name: true, sku: true, costPrice: true } } },
    }),
    prisma.order.findMany({ where: ordersOfInventory(ownerId), include: ORDER_WITH_ITEMS, orderBy: { createdAt: 'asc' } }),
  ]);

  if (!owner) {
    throw new ValidationError('No se encontro el dueno del inventario');
  }

  const itemIds = new Set(items.map((item) => item.id));
  const countedById = new Map<string, number>();

  for (const entry of counts) {
    if (!itemIds.has(entry.inventoryItemId)) {
      throw new ValidationError('Hay productos que no pertenecen a este inventario');
    }

    countedById.set(entry.inventoryItemId, requireNonNegativeInteger(entry.counted, 'cantidad contada'));
  }

  return {
    ownerLabel: formatUserLabel(owner),
    period,
    rows: items.map((item) => ({
      name: item.product.name,
      sku: item.product.sku,
      system: item.stock,
      counted: countedById.get(item.id) ?? null,
      costPrice: item.product.costPrice,
    })),
    settlement: buildSettlement(orders, period),
  };
}
