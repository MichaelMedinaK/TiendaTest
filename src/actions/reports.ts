'use server';

import { executeAction } from '@/lib/action-runner';
import { formatDateTime, formatProductLabel, formatUserLabel, getStoreDayKey } from '@/lib/format';
import { buildInventoryCountPdf } from '@/lib/inventory-count-pdf';
import { buildStockWorkbook } from '@/lib/inventory-excel';
import { assertCanViewInventory } from '@/lib/inventory-scope';
import { type InventoryCountEntry, loadInventoryCount } from '@/lib/load-inventory-count';
import { type ClosingCountEntry, loadSalesClosing, resolveInventoryGroup } from '@/lib/load-sales-closing';
import { loadSalesReport } from '@/lib/load-sales-report';
import { INVENTORY_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { buildReportPdf } from '@/lib/report-pdf';
import type { ReportPeriod } from '@/lib/report-summary';
import { buildSalesClosingPdf } from '@/lib/sales-closing-pdf';
import { requireRole } from '@/lib/session';
import { ValidationError } from '@/lib/errors';

/** Productos a contar para el reporte de un usuario: su inventario y el de sus revendedores, con el stock actual. */
export async function getReportCountProducts(ownerId: string) {
  return executeAction('reports.getReportCountProducts', async () => {
    const session = await requireRole(...INVENTORY_ROLES);
    await assertCanViewInventory(session, ownerId);
    const group = await resolveInventoryGroup(ownerId);

    const items = await prisma.inventoryItem.findMany({
      where: { ownerId: { in: group } },
      select: {
        id: true,
        stock: true,
        owner: { select: { name: true, email: true } },
        product: { select: { name: true, sku: true } },
      },
      orderBy: [{ product: { name: 'asc' } }],
    });

    return items.map((item) => ({
      inventoryItemId: item.id,
      name: item.product.name,
      sku: item.product.sku,
      stock: item.stock,
      owner: formatUserLabel(item.owner),
    }));
  });
}

/** Excel con el stock actual de un inventario, valorado al precio real del catalogo. Lo descarga quien puede mirarlo. */
export async function exportInventoryExcel(ownerId: string) {
  return executeAction('reports.exportInventoryExcel', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    trace.setBusinessId(ownerId);
    await assertCanViewInventory(session, ownerId);

    const [owner, items] = await Promise.all([
      prisma.user.findUnique({ where: { id: ownerId }, select: { name: true, email: true } }),
      prisma.inventoryItem.findMany({
        where: { ownerId },
        select: { stock: true, product: { select: { name: true, sku: true, costPrice: true } } },
      }),
    ]);

    if (!owner) {
      throw new ValidationError('No se encontro el inventario');
    }

    const bytes = await buildStockWorkbook(
      formatUserLabel(owner),
      formatDateTime(new Date()),
      items.map((item) => ({ name: item.product.name, sku: item.product.sku, stock: item.stock, costPrice: item.product.costPrice })),
    );
    trace.addStep(`stock-excel:${items.length}-productos`);

    return { filename: `stock-${getStoreDayKey()}.xlsx`, bytes };
  });
}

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

/** PDF del reporte de ventas por fechas (inventario, efectivo, deliverys, total a entregar, productos y pedidos); con conteo opcional. */
export async function generateSalesClosingPdf(owner: string | undefined, period: ReportPeriod, counts?: ClosingCountEntry[]) {
  return executeAction('reports.generateSalesClosingPdf', async (trace) => {
    const report = await loadSalesClosing(owner, period, counts);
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
