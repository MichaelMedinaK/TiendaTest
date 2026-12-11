import { roundToCents } from './payments-view';

/** Una fila de inventario al cierre: lo que dice el sistema, lo que conto el usuario y el precio real (costPrice). */
export interface CloseRow {
  inventoryItemId: string;
  /** Stock esperado: inicial + agregado - alistado por el usuario. */
  system: number;
  /** Conteo fisico; null si no se conto (se toma el stock del sistema). */
  counted: number | null;
  /** Product.costPrice: con el se valora lo faltante, nunca el precio de venta. */
  costPrice: number;
}

export interface SettlementInput {
  rows: CloseRow[];
  /** Efectivo cobrado en el periodo (la transferencia va directo a la tendera y no entra). */
  cash: number;
  /** Total de deliverys hechos en el periodo: lo que el usuario se queda. */
  deliveryFees: number;
}

export type SettlementDirection = 'DELIVER' | 'OWED_TO_USER' | 'EVEN';

export interface SettlementResult {
  /** Unidades faltantes (sistema - contado), solo las positivas: lo que el usuario saco. */
  missingUnits: number;
  /** Valor de lo faltante a precio real. */
  missingCost: number;
  /** Productos con mas unidades contadas que el sistema: se informan, no restan. */
  surplusUnits: number;
  surplusCount: number;
  uncountedCount: number;
  /** efectivo - deliverys + faltante al costo. Negativo = los deliverys superan lo que el usuario debe entregar. */
  amount: number;
  direction: SettlementDirection;
}

/**
 * Liquidacion del periodo: montoAEntregar = efectivo + valor del descuadre a precio real - deliverys.
 * - Faltante (sistema > contado): se cobra al precio real.
 * - Sobrante (contado > sistema): no resta ni suma; se informa para corregir el stock.
 * - Producto sin contar: se toma el stock del sistema, no genera faltante.
 * - Monto negativo: la tendera le debe al usuario (direction OWED_TO_USER); nunca se redondea a cero.
 */
export function settlePeriod({ rows, cash, deliveryFees }: SettlementInput): SettlementResult {
  let missingUnits = 0;
  let missingCost = 0;
  let surplusUnits = 0;
  let surplusCount = 0;
  let uncountedCount = 0;

  for (const row of rows) {
    if (row.counted === null) {
      uncountedCount += 1;
      continue;
    }

    const gap = row.system - row.counted;

    if (gap > 0) {
      missingUnits += gap;
      missingCost += gap * row.costPrice;
    } else if (gap < 0) {
      surplusUnits += -gap;
      surplusCount += 1;
    }
  }

  missingCost = roundToCents(missingCost);
  const amount = roundToCents(cash - deliveryFees + missingCost);

  return {
    missingUnits,
    missingCost,
    surplusUnits,
    surplusCount,
    uncountedCount,
    amount,
    direction: amount > 0 ? 'DELIVER' : amount < 0 ? 'OWED_TO_USER' : 'EVEN',
  };
}

export interface StockAdjustment {
  inventoryItemId: string;
  from: number;
  to: number;
}

export interface PeriodClosePlan {
  result: SettlementResult;
  /** Ajustes que dejan el stock del sistema igual al conteo (cada uno se registra como movimiento con motivo). */
  adjustments: StockAdjustment[];
  /** Stock con el que arranca el periodo siguiente: lo contado o, si no se conto, el del sistema. */
  openingStock: Map<string, number>;
}

/** Errores que impiden cerrar; lista vacia = se puede cerrar. */
export function validateClose(rows: CloseRow[], { requireFullCount = false } = {}): string[] {
  const errors: string[] = [];

  for (const row of rows) {
    if (row.counted !== null && (!Number.isInteger(row.counted) || row.counted < 0)) {
      errors.push(`El conteo de ${row.inventoryItemId} debe ser un entero de 0 o mas`);
    }

    if (requireFullCount && row.counted === null) {
      errors.push(`Falta contar ${row.inventoryItemId}`);
    }
  }

  return errors;
}

/**
 * Prepara el cierre: liquidacion, ajustes de stock y stock inicial del periodo nuevo. Es pura (no toca la base):
 * quien la llama guarda el snapshot, aplica los ajustes y abre el periodo en una sola transaccion.
 */
export function planPeriodClose(input: SettlementInput): PeriodClosePlan {
  const adjustments: StockAdjustment[] = [];
  const openingStock = new Map<string, number>();

  for (const row of input.rows) {
    const next = row.counted ?? row.system;
    openingStock.set(row.inventoryItemId, next);

    if (row.counted !== null && row.counted !== row.system) {
      adjustments.push({ inventoryItemId: row.inventoryItemId, from: row.system, to: row.counted });
    }
  }

  return { result: settlePeriod(input), adjustments, openingStock };
}
