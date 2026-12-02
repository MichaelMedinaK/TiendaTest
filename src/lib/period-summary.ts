import type { OrderWithItems } from '@/actions/orders';

import { getStoreDayKey, toStoreDay } from './format';
import { getPaidByMethod } from './payments-view';
import { summarizeDeliveries } from './report-closing';

/** Limites de "Todos": cualquier dia, incluidos los programados a futuro. */
export const ALL_TIME_FROM = '0001-01-01';
export const ALL_TIME_TO = '9999-12-31';

export const SUMMARY_PERIODS = {
  hoy: { label: 'Hoy', from: () => getStoreDayKey(0) },
  semana: { label: 'Semana', from: () => getStoreDayKey(-6) },
  mes: { label: 'Mes', from: () => `${getStoreDayKey(0).slice(0, 8)}01` },
  todos: { label: 'Todos', from: () => ALL_TIME_FROM },
} as const;

export type SummaryPeriod = keyof typeof SUMMARY_PERIODS;

export const DEFAULT_SUMMARY_PERIOD: SummaryPeriod = 'hoy';

/** Dias AAAA-MM-DD (hora de la tienda), inclusive. */
export interface DayRange {
  from: string;
  to: string;
}

export function getPeriodRange(period: SummaryPeriod): DayRange {
  return { from: SUMMARY_PERIODS[period].from(), to: period === 'todos' ? ALL_TIME_TO : getStoreDayKey() };
}

export interface PeriodSummaryData {
  range: DayRange;
  cashReceived: number;
  /** Deliverys entregados en el periodo: la misma cifra que la rendicion del reporte PDF. */
  shippingTotal: number;
  shippingCount: number;
  /** Entregados sin kilometros: no tienen precio de envio y no suman. */
  withoutKmCount: number;
  /** Domicilios del periodo que aun no se entregan: todavia no suman. */
  pendingCount: number;
  pendingTotal: number;
}

/** Efectivo recibido (por dia del cobro) y deliverys entregados (por dia de entrega) de las ventas dadas. */
export function buildPeriodSummary(orders: OrderWithItems[], range: DayRange): PeriodSummaryData {
  const isInPeriod = (day: string) => day >= range.from && day <= range.to;

  const cashPayments = orders
    .flatMap((order) => order.payments)
    .filter((payment) => isInPeriod(toStoreDay(new Date(payment.createdAt))));
  const cashReceived = getPaidByMethod(cashPayments).find(({ method }) => method === 'CASH')?.amount ?? 0;

  // Misma regla que la rendicion del reporte PDF: solo suman los domicilios entregados.
  const deliveries = summarizeDeliveries(orders, range);

  return {
    range,
    cashReceived,
    shippingTotal: deliveries.total,
    shippingCount: deliveries.count,
    withoutKmCount: deliveries.withoutKmCount,
    pendingCount: deliveries.pendingCount,
    pendingTotal: deliveries.pendingTotal,
  };
}
