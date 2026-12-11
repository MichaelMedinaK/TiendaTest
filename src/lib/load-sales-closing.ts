import 'server-only';

import { ValidationError } from './errors';
import { formatUserLabel, toStoreDay } from './format';
import { resolveOwnerFilter } from './inventory-scope';
import { ORDER_WITH_ITEMS } from './order-include';
import { INVENTORY_ROLES } from './permissions';
import { prisma } from './prisma';
import { buildSettlement, closingStock } from './report-closing';
import { buildReportSummary, filterOrdersByPeriod, type ReportPeriod } from './report-summary';
import type { SalesClosingInput } from './sales-closing-pdf';
import { requireRole } from './session';
import { optionalIsoDate } from './validation';

/**
 * Datos del reporte de ventas por fechas: cobros y envios del periodo, productos que salieron y pedidos.
 * Un tendero solo recibe lo suyo; el administrador elige un vendedor o todos.
 */
export async function loadSalesClosing(owner: string | undefined, requested: ReportPeriod): Promise<SalesClosingInput> {
  const session = await requireRole(...INVENTORY_ROLES);
  const period = {
    from: optionalIsoDate(requested.from, 'desde')?.toISOString().slice(0, 10),
    to: optionalIsoDate(requested.to, 'hasta')?.toISOString().slice(0, 10),
  };

  if (period.from && period.to && period.from > period.to) {
    throw new ValidationError('La fecha desde no puede ser posterior a la fecha hasta');
  }

  const { ownerId } = resolveOwnerFilter(session, owner, true);
  const [allOrders, selectedOwner, items] = await Promise.all([
    prisma.order.findMany({ where: { sellerId: ownerId }, include: ORDER_WITH_ITEMS, orderBy: { createdAt: 'asc' } }),
    ownerId ? prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }) : null,
    prisma.inventoryItem.findMany({
      where: { ownerId },
      select: {
        stock: true,
        createdAt: true,
        owner: { select: { name: true, email: true } },
        product: { select: { name: true, sku: true } },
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

  // Solo productos con algo que mostrar: stock inicial, movimientos o ventas del periodo, o stock al cierre.
  const stockRows = items
    .filter((item) => !period.to || toStoreDay(item.createdAt) <= period.to)
    .map((item) => ({
      name: item.product.name,
      sku: item.product.sku,
      owner: formatUserLabel(item.owner),
      ...closingStock(item.stock, item.movements, period),
    }))
    .filter((row) => row.initial !== 0 || row.received !== 0 || row.taken !== 0 || row.sold !== 0 || row.stock !== 0);

  // Los cobros y envios cuentan por su propia fecha, asi que la rendicion usa todas las ventas del vendedor.
  const orders = filterOrdersByPeriod(allOrders, period);

  return {
    scopeLabel: selectedOwner ? formatUserLabel(selectedOwner) : 'Todos los vendedores',
    period,
    orders,
    summary: buildReportSummary(orders, []),
    settlement: buildSettlement(allOrders, period),
    stockRows,
    showSellers: !ownerId,
  };
}
