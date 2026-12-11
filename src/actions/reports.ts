'use server';

import { executeAction } from '@/lib/action-runner';
import { formatProductLabel, getStoreDayKey } from '@/lib/format';
import { buildInventoryCountPdf } from '@/lib/inventory-count-pdf';
import { type InventoryCountEntry, loadInventoryCount } from '@/lib/load-inventory-count';
import { loadSalesClosing } from '@/lib/load-sales-closing';
import { loadSalesReport } from '@/lib/load-sales-report';
import { buildReportPdf } from '@/lib/report-pdf';
import type { ReportPeriod } from '@/lib/report-summary';
import { buildSalesClosingPdf } from '@/lib/sales-closing-pdf';

/**
 * PDF del conteo de un inventario (desde Comparar): efectivo del rango, deliverys, lo que el vendedor saco al precio
 * real, total a entregar y el inventario que queda.
 */
export async function generateInventoryCountPdf(ownerId: string, counts: InventoryCountEntry[], period: ReportPeriod) {
  return executeAction('reports.generateInventoryCountPdf', async (trace) => {
    trace.setBusinessId(ownerId);
    const report = await loadInventoryCount(ownerId, counts, period);
    trace.addStep(`conteo-datos:${report.rows.length}-productos`);

    const range = [report.period.from, report.period.to].filter(Boolean).join('_a_') || getStoreDayKey();
    const pdf = await buildInventoryCountPdf(report);
    trace.addStep('conteo-pdf-generado');

    return { filename: `informe-inventario-${range}.pdf`, pdf };
  });
}

/** PDF del reporte de ventas por fechas (efectivo, deliverys, total a entregar, productos y pedidos) desde Ventas. */
export async function generateSalesClosingPdf(owner: string | undefined, period: ReportPeriod) {
  return executeAction('reports.generateSalesClosingPdf', async (trace) => {
    const report = await loadSalesClosing(owner, period);
    trace.addStep(`reporte-datos:${report.orders.length}-pedidos`);

    const range = [report.period.from, report.period.to].filter(Boolean).join('_a_') || getStoreDayKey();
    const pdf = await buildSalesClosingPdf(report);
    trace.addStep('reporte-pdf-generado');

    return { filename: `reporte-ventas-${range}.pdf`, pdf };
  });
}

export async function prepareSalesReport(owner: string | undefined, period: ReportPeriod) {
  return executeAction('reports.prepareSalesReport', async () => {
    const report = await loadSalesReport(owner, period);
    return {
      scope: report.scopeLabel,
      stock: report.stockRows.map((row) => ({
        label: formatProductLabel(row), owner: report.showSellers ? row.owner : null,
        initial: row.initial, sold: row.sold, other: row.other, stock: row.stock,
      })),
      settlement: report.settlement,
      filename: `reporte-ventas-${getStoreDayKey()}.pdf`,
      pdf: await buildReportPdf(report),
    };
  });
}
