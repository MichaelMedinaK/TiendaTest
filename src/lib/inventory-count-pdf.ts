import { PDFDocument, StandardFonts } from 'pdf-lib';

import { formatCurrency, formatDateTime, formatProductLabel } from './format';
import { roundToCents } from './payments-view';
import type { Settlement } from './report-closing';
import { describePeriod, PdfWriter } from './report-pdf';
import type { ReportPeriod } from './report-summary';

export interface InventoryCountRow {
  name: string;
  sku: string | null;
  /** Stock que tiene el sistema. */
  system: number;
  /** Lo que conto el usuario; null si no conto ese producto. */
  counted: number | null;
  /** Precio real del catalogo (Product.costPrice). */
  costPrice: number;
}

export interface InventoryCountInput {
  ownerLabel: string;
  period: ReportPeriod;
  rows: InventoryCountRow[];
  settlement: Settlement;
}

/** Resumen del conteo: lo que falta se toma como lo que el vendedor saco, valorado al precio real del catalogo. */
export function summarizeInventoryCount(rows: InventoryCountRow[], settlement: Settlement) {
  let missingUnits = 0;
  let missingCost = 0;
  let surplusCount = 0;
  let remainingUnits = 0;
  let remainingCost = 0;
  let uncountedCount = 0;

  for (const row of rows) {
    const remaining = row.counted ?? row.system;
    const gap = row.counted === null ? 0 : row.system - row.counted;

    if (row.counted === null) uncountedCount += 1;
    if (gap > 0) {
      missingUnits += gap;
      missingCost += gap * row.costPrice;
    } else if (gap < 0) {
      surplusCount += 1;
    }

    remainingUnits += remaining;
    remainingCost += remaining * row.costPrice;
  }

  missingCost = roundToCents(missingCost);

  return {
    missingUnits,
    missingCost,
    surplusCount,
    uncountedCount,
    remainingUnits,
    remainingCost: roundToCents(remainingCost),
    toDeliver: roundToCents(settlement.net + missingCost),
  };
}

/** PDF para entregar: efectivo, deliverys, lo que saco al costo, total a entregar y el inventario que queda. */
export async function buildInventoryCountPdf(input: InventoryCountInput): Promise<Uint8Array> {
  const { settlement } = input;
  const summary = summarizeInventoryCount(input.rows, settlement);
  const doc = await PDFDocument.create();
  doc.setTitle('Informe de inventario y entrega');
  const writer = new PdfWriter(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  writer.title('Informe de inventario y entrega', [
    `Inventario de: ${input.ownerLabel}`,
    describePeriod(input.period),
    `Generado el ${formatDateTime(new Date())}`,
  ]);

  writer.heading('Dinero a entregar');
  writer.list([
    ['Efectivo recibido', formatCurrency(settlement.cash)],
    [`Deliverys realizados (${settlement.deliveriesCount})`, `- ${formatCurrency(settlement.deliveryFees)}`],
    [`Producto que saco, al precio real (${summary.missingUnits} u.)`, `+ ${formatCurrency(summary.missingCost)}`],
  ]);
  writer.highlight(
    summary.toDeliver < 0 ? 'Falta para cubrir deliverys' : 'Total a entregar',
    formatCurrency(Math.abs(summary.toDeliver)),
  );
  writer.list([['Transferencias recibidas (no son efectivo)', formatCurrency(settlement.transfers)]]);
  writer.note(
    'Total a entregar = efectivo recibido - deliverys + producto que saco al precio real. El producto que saco es lo que falta entre el sistema y lo contado.',
  );

  writer.heading('Inventario que queda');
  const rows = [...input.rows].sort((a, b) => a.name.localeCompare(b.name));
  writer.table(
    [
      { header: 'Producto', width: 215 },
      { header: 'Sistema', width: 55, align: 'right' },
      { header: 'Queda', width: 55, align: 'right' },
      { header: 'Saco', width: 55, align: 'right' },
      { header: 'P. real', width: 60, align: 'right' },
      { header: 'Saco al costo', width: 75, align: 'right' },
    ],
    rows.map((row) => {
      const gap = row.counted === null ? 0 : row.system - row.counted;
      const taken = Math.max(gap, 0);

      return {
        cells: [
          formatProductLabel(row),
          String(row.system),
          row.counted === null ? `${row.system} *` : String(row.counted),
          taken > 0 ? String(taken) : '-',
          formatCurrency(row.costPrice),
          taken > 0 ? formatCurrency(taken * row.costPrice) : '-',
        ],
      };
    }),
    'No hay productos en este inventario.',
  );

  if (summary.uncountedCount > 0) {
    writer.note(`* Sin contar (${summary.uncountedCount}): se toma el stock del sistema como lo que queda.`);
  }

  if (summary.surplusCount > 0) {
    writer.note(`${summary.surplusCount} producto(s) con mas unidades contadas que el sistema: no restan del total a entregar.`);
  }

  writer.figures([
    ['Unidades que quedan', String(summary.remainingUnits)],
    ['Valor que queda (precio real)', formatCurrency(summary.remainingCost)],
    ['Unidades que saco', String(summary.missingUnits)],
    ['Valor que saco (precio real)', formatCurrency(summary.missingCost)],
  ]);

  writer.addPageNumbers();

  return doc.save();
}
