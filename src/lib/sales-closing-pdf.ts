import { PDFDocument, StandardFonts } from 'pdf-lib';

import type { OrderWithItems } from '@/actions/orders';

import { formatCurrency, formatDateTime, formatProductLabel } from './format';
import type { Settlement } from './report-closing';
import {
  buildOrderTableRows,
  describePeriod,
  ORDER_TABLE_COLUMNS,
  PdfWriter,
} from './report-pdf';
import type { ReportPeriod, ReportSummary } from './report-summary';

export interface SalesClosingInput {
  /** Vendedor del reporte ("Todos los vendedores" o su nombre). */
  scopeLabel: string;
  period: ReportPeriod;
  /** Pedidos creados en el periodo, del mas antiguo al mas reciente. */
  orders: OrderWithItems[];
  summary: ReportSummary;
  settlement: Settlement;
  showSellers: boolean;
}

/** PDF para entregar: efectivo y deliverys del periodo, total a entregar, productos que salieron y detalle de pedidos. */
export async function buildSalesClosingPdf(input: SalesClosingInput): Promise<Uint8Array> {
  const { summary, settlement } = input;
  const doc = await PDFDocument.create();
  doc.setTitle('Reporte de ventas por fechas');
  const writer = new PdfWriter(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  writer.title('Reporte de ventas', [
    `Vendedor: ${input.scopeLabel}`,
    describePeriod(input.period),
    `Generado el ${formatDateTime(new Date())}`,
  ]);

  writer.heading('Efectivo y deliverys');
  writer.list([
    ['Efectivo recibido', formatCurrency(settlement.cash)],
    [`Deliverys realizados (${settlement.deliveriesCount})`, `- ${formatCurrency(settlement.deliveryFees)}`],
  ]);
  writer.highlight(
    settlement.net < 0 ? 'Falta para cubrir deliverys' : 'Total a entregar al tendero',
    formatCurrency(Math.abs(settlement.net)),
  );
  writer.list([['Transferencias recibidas (no son efectivo)', formatCurrency(settlement.transfers)]]);
  writer.note('Total a entregar = efectivo recibido - total de deliverys. Cuenta los cobros por su fecha y los envios por su fecha de entrega.');

  if (settlement.withoutKmCount > 0) {
    writer.note(`${settlement.withoutKmCount} delivery(s) sin kilometros: no tienen precio de envio y no suman.`);
  }

  if (settlement.undatedFees > 0) {
    writer.note(`Rendicion parcial: no se descontaron ${formatCurrency(settlement.undatedFees)} de envios antiguos sin fecha de entrega.`);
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
