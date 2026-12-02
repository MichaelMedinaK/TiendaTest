import type { MovementType } from '@prisma/client';

import type { OrderWithItems } from '@/actions/orders';
import { toStoreDay } from './format';
import { roundToCents } from './payments-view';
import type { ReportPeriod } from './report-summary';

export function inReportPeriod(date: Date, { from, to }: ReportPeriod): boolean {
  if (!from && !to) return true;
  const day = toStoreDay(date);
  return (!from || day >= from) && (!to || day <= to);
}

interface StockMovement {
  type: MovementType;
  quantity: number;
  createdAt: Date;
}

/** Los movimientos vienen en orden cronologico. Se revierte desde el saldo real, sin truncar negativos. */
export function closingStock(current: number, movements: StockMovement[], { from, to }: ReportPeriod) {
  let stock = current;
  let other = 0;
  let sold = 0;
  for (const [index, movement] of movements.entries()) {
    const day = toStoreDay(movement.createdAt);
    if (to && day > to) {
      stock -= movement.quantity;
    } else if (!from || day >= from) {
      if (movement.type === 'SALE' || movement.type === 'SALE_RETURN') {
        sold -= movement.quantity;
      } else if (!(index === 0 && (movement.type === 'ENTRY' || movement.type === 'TRANSFER_IN'))) {
        // La primera carga del inventario se presenta como stock inicial, no tambien como reposicion.
        other += movement.quantity;
      }
    }
  }
  return { initial: stock - other + sold, other, sold, stock };
}

export interface ReportStockRow extends ReturnType<typeof closingStock> {
  name: string;
  sku: string | null;
  owner: string;
  price: number;
  costPrice: number;
}

type DeliveryOrder = Pick<
  OrderWithItems,
  'createdAt' | 'deliveryMethod' | 'deliveryStatus' | 'deliveredAt' | 'scheduledDate' | 'shippingPrice'
>;

export interface DeliverySummary {
  /** Domicilios entregados dentro del periodo (por su fecha de entrega) y lo que suman sus envios. */
  count: number;
  total: number;
  /** Entregados sin kilometros: no tienen precio de envio y no suman. */
  withoutKmCount: number;
  /** Entregados antes de que se guardara la fecha de entrega: no se les inventa una; solo entran sin filtro de fechas. */
  undatedCount: number;
  undatedTotal: number;
  /** Domicilios del periodo que aun no se entregan (ni se cancelan): todavia no suman. */
  pendingCount: number;
  pendingTotal: number;
}

/**
 * Unica fuente de los deliverys del periodo: la usan la rendicion del PDF y el resumen de la pagina de ventas, para
 * que ambos muestren la misma cifra. Solo suman los entregados; los pendientes y los cancelados no.
 */
export function summarizeDeliveries(orders: DeliveryOrder[], period: ReportPeriod): DeliverySummary {
  const hasPeriod = Boolean(period.from || period.to);
  const summary: DeliverySummary = {
    count: 0, total: 0, withoutKmCount: 0, undatedCount: 0, undatedTotal: 0, pendingCount: 0, pendingTotal: 0,
  };

  for (const order of orders) {
    if (order.deliveryMethod !== 'DELIVERY' || order.deliveryStatus === 'CANCELLED') continue;

    if (order.deliveryStatus !== 'DELIVERED') {
      const scheduledDay = order.scheduledDate ? new Date(order.scheduledDate).toISOString().slice(0, 10) : null;
      const day = scheduledDay ?? toStoreDay(new Date(order.createdAt));

      if (isDayInPeriod(day, period)) {
        summary.pendingCount += 1;
        summary.pendingTotal += order.shippingPrice;
      }
    } else if (!hasPeriod || (order.deliveredAt && inReportPeriod(new Date(order.deliveredAt), period))) {
      summary.count += 1;
      summary.total += order.shippingPrice;
      if (!(order.shippingPrice > 0)) summary.withoutKmCount += 1;
    } else if (!order.deliveredAt && (!period.to || toStoreDay(new Date(order.createdAt)) <= period.to)) {
      summary.undatedCount += 1;
      summary.undatedTotal += order.shippingPrice;
    }
  }

  return {
    ...summary,
    total: roundToCents(summary.total),
    undatedTotal: roundToCents(summary.undatedTotal),
    pendingTotal: roundToCents(summary.pendingTotal),
  };
}

function isDayInPeriod(day: string, { from, to }: ReportPeriod): boolean {
  return (!from || day >= from) && (!to || day <= to);
}

type SettlementOrder = DeliveryOrder & Pick<OrderWithItems, 'payments'>;

export function buildSettlement(orders: SettlementOrder[], period: ReportPeriod) {
  let cash = 0;
  let transfers = 0;
  for (const order of orders) {
    for (const payment of order.payments) {
      if (payment.voidedAt || !inReportPeriod(payment.createdAt, period)) continue;
      if (payment.method === 'CASH') cash += payment.amount;
      else transfers += payment.amount;
    }
  }
  const deliveries = summarizeDeliveries(orders, period);
  return {
    cash: roundToCents(cash), transfers: roundToCents(transfers), deliveryFees: deliveries.total,
    deliveriesCount: deliveries.count, withoutKmCount: deliveries.withoutKmCount,
    net: roundToCents(cash - deliveries.total), undatedFees: deliveries.undatedTotal,
  };
}

export type Settlement = ReturnType<typeof buildSettlement>;
