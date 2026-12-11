import 'server-only';

import { ValidationError } from './errors';
import { formatUserLabel, toStoreDay } from './format';
import { resolveReportOwnerFilter } from './inventory-scope';
import { ORDER_WITH_ITEMS } from './order-include';
import { ordersOfInventory } from './order-access';
import { INVENTORY_ROLES } from './permissions';
import { prisma } from './prisma';
import { buildSettlement, closingStock } from './report-closing';
import { buildReportSummary, filterOrdersByPeriod, type ReportPeriod } from './report-summary';
import type { SalesClosingInput } from './sales-closing-pdf';
import { requireRole } from './session';
import { optionalIsoDate, requireNonNegativeInteger } from './validation';

export interface ClosingCountEntry {
  inventoryItemId: string;
  counted: number;
}

/**
 * Datos del reporte de ventas por fechas: inventario del periodo, cobros y envios, productos que salieron y pedidos.
 * Un tendero solo recibe lo suyo; el administrador elige un vendedor o todos. Con `counts` (lo que conto el usuario de
 * un solo inventario) lo que falta contra el sistema se toma como lo que saco el vendedor, al precio real del catalogo.
 */
/**
 * Inventarios que cubre el reporte de un usuario: el propio y, si es tendero, el de sus revendedores activos (ella crea
 * las ventas y el revendedor las despacha desde su stock, asi que su cuenta se saca sobre ese inventario).
 */
export async function resolveInventoryGroup(ownerId: string): Promise<string[]> {
  const resellers = await prisma.user.findMany({
    where: { supplierId: ownerId, isActive: true, role: 'RESELLER' },
    select: { id: true },
  });

  return [ownerId, ...resellers.map((reseller) => reseller.id)];
}

export async function loadSalesClosing(
  owner: string | undefined,
  requested: ReportPeriod,
  counts: ClosingCountEntry[] = [],
): Promise<SalesClosingInput> {
  const session = await requireRole(...INVENTORY_ROLES);
  const period = {
    from: optionalIsoDate(requested.from, 'desde')?.toISOString().slice(0, 10),
    to: optionalIsoDate(requested.to, 'hasta')?.toISOString().slice(0, 10),
  };

  if (period.from && period.to && period.from > period.to) {
    throw new ValidationError('La fecha desde no puede ser posterior a la fecha hasta');
  }

  const { ownerId } = await resolveReportOwnerFilter(session, owner);

  if (counts.length > 0 && !ownerId) {
    throw new ValidationError('Para usar un conteo elige un solo vendedor');
  }

  const group = ownerId ? await resolveInventoryGroup(ownerId) : null;
  const ordersWhere = !ownerId
    ? {}
    : group && group.length > 1
      ? { OR: [{ sellerId: ownerId }, { stockOwnerId: { in: group } }] }
      : ordersOfInventory(ownerId);

  const [allOrders, selectedOwner, items] = await Promise.all([
    prisma.order.findMany({ where: ordersWhere, include: ORDER_WITH_ITEMS, orderBy: { createdAt: 'asc' } }),
    ownerId ? prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }) : null,
    prisma.inventoryItem.findMany({
      where: group ? { ownerId: { in: group } } : {},
      select: {
        id: true,
        stock: true,
        createdAt: true,
        owner: { select: { name: true, email: true } },
        product: { select: { name: true, sku: true, costPrice: true } },
        movements: {
          select: { type: true, quantity: true, createdAt: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ product: { name: 'asc' } }, { ownerId: 'asc' }],
    }),
  ]);

  if (ownerId && !selectedOwner) {
    throw new ValidationError('No se encontro el vendedor elegido');
  }

  const itemIds = new Set(items.map((item) => item.id));
  const countedById = new Map<string, number>();

  for (const entry of counts) {
    if (!itemIds.has(entry.inventoryItemId)) {
      throw new ValidationError('Hay productos que no pertenecen a este inventario');
    }

    countedById.set(entry.inventoryItemId, requireNonNegativeInteger(entry.counted, 'cantidad contada'));
  }

  // Solo productos con algo que mostrar: stock inicial, movimientos o ventas del periodo, stock al cierre o conteo.
  const stockRows = items
    .filter((item) => !period.to || toStoreDay(item.createdAt) <= period.to)
    .map((item) => ({
      name: item.product.name,
      sku: item.product.sku,
      owner: formatUserLabel(item.owner),
      counted: countedById.get(item.id) ?? null,
      catalogCost: item.product.costPrice,
      ...closingStock(item.stock, item.movements, period),
    }))
    .filter((row) => row.counted !== null || row.initial !== 0 || row.received !== 0 || row.taken !== 0 || row.sold !== 0 || row.stock !== 0);

  // Los cobros y envios cuentan por su propia fecha, asi que la rendicion usa todas las ventas del vendedor.
  const orders = filterOrdersByPeriod(allOrders, period);

  return {
    scopeLabel: selectedOwner ? formatUserLabel(selectedOwner) : 'Todos los vendedores',
    period,
    orders,
    summary: buildReportSummary(orders, []),
    settlement: buildSettlement(allOrders, period),
    stockRows,
    hasCount: countedById.size > 0,
    showSellers: !ownerId || (group?.length ?? 1) > 1,
  };
}
