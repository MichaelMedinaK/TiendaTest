import { PDFDocument, StandardFonts } from 'pdf-lib';

import type { OrderWithItems } from '@/actions/orders';

import { formatCurrency, formatDateTime, formatProductLabel } from './format';
import type { ReportStockRow, Settlement } from './report-closing';
import {
  buildOrderTableRows,
  describePeriod,
  ORDER_TABLE_COLUMNS,
  PdfWriter,
} from './report-pdf';
import type { ReportPeriod, ReportSummary } from './report-summary';
import { settlePeriod } from './weekly-settlement';

export interface ClosingStockRow extends Omit<ReportStockRow, 'price' | 'costPrice'> {
  /** Lo que conto el usuario; null si no conto ese producto. */
  counted: number | null;
  /** Precio real del catalogo (Product.costPrice): con el se valora lo que saco el vendedor. */
  catalogCost: number;
}

export interface SalesClosingInput {
  /** Vendedor del reporte ("Todos los vendedores" o su nombre). */
  scopeLabel: string;
  period: ReportPeriod;
  /** Pedidos creados en el periodo, del mas antiguo al mas reciente. */
  orders: OrderWithItems[];
  summary: ReportSummary;
  settlement: Settlement;
  /** Stock de cada producto en el periodo: inicial, otros movimientos, vendido y lo que queda segun el sistema. */
  stockRows: ClosingStockRow[];
  /** Hay un conteo del usuario: lo que falta contra el sistema es lo que saco el vendedor. */
  hasCount: boolean;
  showSellers: boolean;
}

/** Lo que falta (sistema - contado) es lo que saco el vendedor, al precio real del catalogo. El sobrante solo se informa. */
export function summarizeStockCount(rows: ClosingStockRow[], settlement: Settlement) {
  const result = settlePeriod({
    rows: rows.map((row) => ({ inventoryItemId: row.name, system: row.stock, counted: row.counted, costPrice: row.catalogCost })),
    cash: settlement.cash,
    deliveryFees: settlement.deliveryFees,
  });
  const remainingUnits = rows.reduce((total, row) => total + (row.counted ?? row.stock), 0);

  return {
    takenUnits: result.missingUnits,
    takenCost: result.missingCost,
    surplusCount: result.surplusCount,
    uncountedCount: result.uncountedCount,
    remainingUnits,
    toDeliver: result.amount,
  };
}

const signed = (value: number) => (value > 0 ? `+${value}` : value < 0 ? String(value) : '-');

/** PDF para entregar: inventario (inicial, vendido, lo que falta), dinero a entregar, productos vendidos y pedidos. */
export async function buildSalesClosingPdf(input: SalesClosingInput): Promise<Uint8Array> {
  const { summary, settlement, hasCount } = input;
  const count = summarizeStockCount(input.stockRows, settlement);
  const doc = await PDFDocument.create();
  doc.setTitle('Reporte de ventas por fechas');
  const writer = new PdfWriter(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  writer.title('Reporte de ventas', [
    `Vendedor: ${input.scopeLabel}`,
    describePeriod(input.period),
    `Generado el ${formatDateTime(new Date())}`,
  ]);

  writer.heading('1. Inventario: con lo que empezo, lo vendido y lo que falta');
  writer.table(
    hasCount
      ? [
          { header: 'Producto', width: 135 },
          { header: 'Inicial', width: 42, align: 'right' },
          { header: 'Otros', width: 40, align: 'right' },
          { header: 'Vendido', width: 48, align: 'right' },
          { header: 'Sistema', width: 48, align: 'right' },
          { header: 'Tengo', width: 42, align: 'right' },
          { header: 'Saco', width: 38, align: 'right' },
          { header: 'Saco al costo', width: 122, align: 'right' },
        ]
      : [
          { header: 'Producto', width: 215 },
          { header: 'Inicial', width: 60, align: 'right' },
          { header: 'Otros mov.', width: 80, align: 'right' },
          { header: 'Vendido', width: 70, align: 'right' },
          { header: 'Queda', width: 90, align: 'right' },
        ],
    input.stockRows.map((row) => {
      const gap = row.counted === null ? 0 : Math.max(row.stock - row.counted, 0);
      const base = [formatProductLabel(row), String(row.initial), signed(row.other), signed(-row.sold), String(row.stock)];

      return {
        cells: hasCount
          ? [
              ...base,
              row.counted === null ? `${row.stock} *` : String(row.counted),
              gap > 0 ? String(gap) : '-',
              gap > 0 ? `${gap} x ${formatCurrency(row.catalogCost)} = ${formatCurrency(gap * row.catalogCost)}` : '-',
            ]
          : base,
        details: input.showSellers ? [`Inventario: ${row.owner}`] : [],
      };
    }),
    'No hay inventario en este periodo.',
  );
  const notes = hasCount
    ? [
        'Sistema = inicial + otros movimientos - vendido (ventas netas). Tengo es lo que se conto.',
        'Saco = Sistema - Tengo: lo que debio sacar el vendedor, al precio real del catalogo (no al de venta).',
        'Tengo es el stock con el que empieza el siguiente periodo.',
      ]
    : [
        'Queda = inicial + otros movimientos - vendido (ventas netas).',
        'Es el stock con el que empieza el siguiente periodo; un negativo son unidades por reponer.',
      ];
  notes.forEach((note) => writer.note(note));
  if (hasCount && count.uncountedCount > 0) {
    writer.note(`* Sin contar (${count.uncountedCount}): se toma el stock del sistema y no cuentan como que saco.`);
  }
  if (hasCount && count.surplusCount > 0) {
    writer.note(`${count.surplusCount} producto(s) con mas unidades contadas que el sistema: no restan del total a entregar.`);
  }
  writer.figures([
    ['Unidades vendidas', String(input.stockRows.reduce((total, row) => total + row.sold, 0))],
    [hasCount ? 'Unidades que saco' : 'Unidades que quedan', String(hasCount ? count.takenUnits : input.stockRows.reduce((total, row) => total + row.stock, 0))],
  ]);

  writer.heading('2. Dinero a entregar');
  writer.list([
    ['Efectivo recibido', formatCurrency(settlement.cash)],
    [`Deliverys realizados (${settlement.deliveriesCount})`, `- ${formatCurrency(settlement.deliveryFees)}`],
    ...(hasCount ? ([[`Producto que saco, al precio real (${count.takenUnits} u.)`, `+ ${formatCurrency(count.takenCost)}`]] as [string, string][]) : []),
  ]);
  const total = hasCount ? count.toDeliver : settlement.net;
  writer.highlight(total < 0 ? 'Falta para cubrir deliverys' : 'Total a entregar al tendero', formatCurrency(Math.abs(total)));
  writer.list([['Transferencias recibidas (no son efectivo)', formatCurrency(settlement.transfers)]]);
  writer.note(
    hasCount
      ? 'Total a entregar = efectivo recibido - deliverys + producto que saco al precio real. Cuenta los cobros por su fecha y los envios por su fecha de entrega.'
      : 'Total a entregar = efectivo recibido - total de deliverys. Cuenta los cobros por su fecha y los envios por su fecha de entrega.',
  );

  if (settlement.withoutKmCount > 0) {
    writer.note(`${settlement.withoutKmCount} delivery(s) sin kilometros: no tienen precio de envio y no suman.`);
  }

  const units = [...summary.soldProducts].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));

  writer.heading('Productos que salieron del stock');
  writer.table(
    [
      { header: 'Producto', width: 365 },
      { header: 'Salieron', width: 150, align: 'right' },
    ],
    units.map((product) => ({ cells: [formatProductLabel(product), `${product.units} u.`] })),
    'No salieron productos en este periodo.',
  );
  writer.note(`Total: ${summary.unitsSold} unidades en ${summary.ordersCount} pedido(s), sin contar los cancelados.`);

  writer.heading('Detalle de pedidos');
  writer.table(
    ORDER_TABLE_COLUMNS,
    buildOrderTableRows(input.orders, input.showSellers),
    'No hay pedidos en este periodo.',
  );
  writer.note('* Total cobrado de cada pedido a la fecha del reporte.');
  writer.figures([
    ['Total vendido (sin cancelados)', formatCurrency(summary.totalSold)],
    ['Pedidos cancelados', String(summary.cancelledCount)],
  ]);

  writer.addPageNumbers();

  return doc.save();
}
