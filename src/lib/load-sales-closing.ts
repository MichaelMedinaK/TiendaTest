import 'server-only';

import { ValidationError } from './errors';
import { formatUserLabel, toStoreDay } from './format';
import { resolveReportOwnerFilter } from './inventory-scope';
import { ORDER_WITH_ITEMS } from './order-include';
import { ordersOfInventory } from './order-access';
import { INVENTORY_ROLES } from './permissions';
import { prisma } from './prisma';
import { buildSettlement, closingStock, soldForOrders } from './report-closing';
import { buildReportSummary, filterOrdersByPeriod, type ReportPeriod } from './report-summary';
import type { SalesClosingInput } from './sales-closing-pdf';
import { requireRole } from './session';
import { optionalIsoDate, requireNonNegativeInteger } from './validation';

export interface ClosingCountEntry {
  inventoryItemId: string;
  counted: number;
}

/**
 * Inventarios sobre los que un usuario puede sacar el reporte: el propio y, si es tendero, el de sus revendedores activos
 * (ella crea las ventas y el revendedor las despacha desde su stock, asi que su cuenta se saca sobre ese inventario).
 */
export async function resolveInventoryGroup(ownerId: string): Promise<string[]> {
  const resellers = await prisma.user.findMany({
    where: { supplierId: ownerId, isActive: true, role: 'RESELLER' },
    select: { id: true },
  });

  return [ownerId, ...resellers.map((reseller) => reseller.id)];
}

/**
 * Datos del reporte de ventas por fechas: inventario del periodo, cobros y envios, productos que salieron y pedidos.
 * Un tendero solo recibe lo suyo; el administrador elige un vendedor o todos. Con `inventoryOwnerId` el reporte es solo
 * sobre ese inventario (el del vendedor o el de uno de sus revendedores). Con `counts` (lo que conto el usuario de ese
 * inventario) lo que falta contra el sistema se toma como lo que saco el vendedor, al precio real del catalogo.
 */
export async function loadSalesClosing(
  owner: string | undefined,
  requested: ReportPeriod,
  counts: ClosingCountEntry[] = [],
  inventoryOwnerId?: string,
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

  if ((counts.length > 0 || inventoryOwnerId) && !ownerId) {
    throw new ValidationError('Elige un solo vendedor para usar un inventario o un conteo');
  }

  const group = ownerId ? await resolveInventoryGroup(ownerId) : null;

  if (inventoryOwnerId && !group?.includes(inventoryOwnerId)) {
    throw new ValidationError('Ese inventario no es del vendedor elegido ni de sus revendedores');
  }

  const ordersWhere = inventoryOwnerId
    ? ordersOfInventory(inventoryOwnerId)
    : !ownerId
      ? {}
      : group && group.length > 1
        ? { OR: [{ sellerId: ownerId }, { stockOwnerId: { in: group } }] }
        : ordersOfInventory(ownerId);
  const inventoryFilter = inventoryOwnerId ? { ownerId: inventoryOwnerId } : group ? { ownerId: { in: group } } : {};

  const [allOrders, selectedOwner, inventoryOwner, items] = await Promise.all([
    prisma.order.findMany({ where: ordersWhere, include: ORDER_WITH_ITEMS, orderBy: { createdAt: 'asc' } }),
    ownerId ? prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }) : null,
    inventoryOwnerId && inventoryOwnerId !== ownerId
      ? prisma.user.findUnique({ where: { id: inventoryOwnerId }, select: { name: true, email: true } })
      : null,
    prisma.inventoryItem.findMany({
      where: inventoryFilter,
      select: {
        id: true,
        stock: true,
        createdAt: true,
        owner: { select: { name: true, email: true } },
        product: { select: { name: true, sku: true, costPrice: true } },
        movements: {
          select: { type: true, quantity: true, createdAt: true, orderId: true },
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

  // Con un vendedor elegido, lo vendido se separa: pedidos del vendedor (alistados del stock del delivery) y lo que el
  // dueño del inventario vendio por su cuenta.
  const sellerOrderIds = new Set(ownerId ? allOrders.filter((order) => order.sellerId === ownerId).map((order) => order.id) : []);

  // Solo productos con algo que mostrar: stock inicial, movimientos o ventas del periodo, stock al cierre o conteo.
  const stockRows = items
    .filter((item) => !period.to || toStoreDay(item.createdAt) <= period.to)
    .map((item) => ({
      name: item.product.name,
      sku: item.product.sku,
      owner: formatUserLabel(item.owner),
      counted: countedById.get(item.id) ?? null,
      catalogCost: item.product.costPrice,
      soldForSeller: ownerId ? soldForOrders(item.movements, period, sellerOrderIds) : null,
      ...closingStock(item.stock, item.movements, period),
    }))
    .filter((row) => row.counted !== null || row.initial !== 0 || row.received !== 0 || row.taken !== 0 || row.sold !== 0 || row.stock !== 0);

  // Los cobros y envios cuentan por su propia fecha, asi que la rendicion usa todas las ventas del vendedor.
  const orders = filterOrdersByPeriod(allOrders, period);

  return {
    scopeLabel: selectedOwner
      ? `${formatUserLabel(selectedOwner)}${inventoryOwner ? ` - Inventario: ${formatUserLabel(inventoryOwner)}` : ''}`
      : 'Todos los vendedores',
    period,
    orders,
    summary: buildReportSummary(orders, []),
    settlement: buildSettlement(allOrders, period),
    stockRows,
    hasCount: countedById.size > 0,
    showSellers: !ownerId || (!inventoryOwnerId && (group?.length ?? 1) > 1),
  };
}
