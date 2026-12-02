import 'server-only';

import { ValidationError } from './errors';
import { formatUserLabel } from './format';
import { resolveOwnerFilter } from './inventory-scope';
import { ORDER_WITH_ITEMS } from './order-include';
import { INVENTORY_ROLES } from './permissions';
import { prisma } from './prisma';
import { buildSettlement } from './report-closing';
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
  const [allOrders, selectedOwner] = await Promise.all([
    prisma.order.findMany({ where: { sellerId: ownerId }, include: ORDER_WITH_ITEMS, orderBy: { createdAt: 'asc' } }),
    ownerId ? prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }) : null,
  ]);

  if (ownerId && !selectedOwner) {
    throw new ValidationError('No se encontro el vendedor elegido');
  }

  // Los cobros y envios cuentan por su propia fecha, asi que la rendicion usa todas las ventas del vendedor.
  const orders = filterOrdersByPeriod(allOrders, period);

  return {
    scopeLabel: selectedOwner ? formatUserLabel(selectedOwner) : 'Todos los vendedores',
    period,
    orders,
    summary: buildReportSummary(orders, []),
    settlement: buildSettlement(allOrders, period),
    showSellers: !ownerId,
  };
}
