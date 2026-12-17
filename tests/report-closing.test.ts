import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib';

import type { OrderWithItems } from '../src/actions/orders';
import { formatCurrency } from '../src/lib/format';
import { buildPeriodSummary, getPeriodRange } from '../src/lib/period-summary';
import { buildSettlement, closingStock, soldForOrders } from '../src/lib/report-closing';
import { buildReportPdf } from '../src/lib/report-pdf';
import { buildReportSummary, filterOrdersByPeriod } from '../src/lib/report-summary';
import { buildSalesClosingPdf, summarizeStockCount } from '../src/lib/sales-closing-pdf';
import { planPeriodClose, settlePeriod, validateClose } from '../src/lib/weekly-settlement';

test('liquidacion: efectivo - deliverys + faltante al costo, con sobrante, sin contar y monto negativo', () => {
  const rows = [
    { inventoryItemId: 'a', system: 4, counted: 2, costPrice: 25 },
    { inventoryItemId: 'b', system: 1, counted: 3, costPrice: 10 },
    { inventoryItemId: 'c', system: 5, counted: null, costPrice: 9 },
  ];

  assert.deepEqual(settlePeriod({ rows, cash: 100, deliveryFees: 30 }), {
    missingUnits: 2, missingCost: 50, surplusUnits: 2, surplusCount: 1, uncountedCount: 1, amount: 120, direction: 'DELIVER',
  });

  const negative = settlePeriod({ rows: [], cash: 20, deliveryFees: 50 });
  assert.equal(negative.amount, -30);
  assert.equal(negative.direction, 'OWED_TO_USER');
  assert.equal(settlePeriod({ rows: [], cash: 50, deliveryFees: 50 }).direction, 'EVEN');
});

test('el cierre deja el conteo como stock inicial del periodo nuevo y rechaza conteos invalidos', () => {
  const rows = [
    { inventoryItemId: 'a', system: 4, counted: 2, costPrice: 25 },
    { inventoryItemId: 'b', system: 7, counted: 7, costPrice: 10 },
    { inventoryItemId: 'c', system: 5, counted: null, costPrice: 9 },
  ];
  const plan = planPeriodClose({ rows, cash: 0, deliveryFees: 0 });

  assert.deepEqual(plan.adjustments, [{ inventoryItemId: 'a', from: 4, to: 2 }]);
  assert.deepEqual([...plan.openingStock], [['a', 2], ['b', 7], ['c', 5]]);
  assert.equal(validateClose(rows).length, 0);
  assert.equal(validateClose(rows, { requireFullCount: true }).length, 1);
  assert.equal(validateClose([{ inventoryItemId: 'x', system: 1, counted: -1, costPrice: 1 }]).length, 1);
});

test('con conteo, lo que falta se cobra al precio real y se suma al efectivo menos deliverys', async () => {
  const settlement = { cash: 500, transfers: 0, deliveryFees: 40, deliveriesCount: 4, withoutKmCount: 0, net: 460 };
  const base = { owner: 'Maria', initial: 0, other: 0, received: 0, taken: 0, sold: 0 };
  const rows = [
    { ...base, name: 'Arroz', sku: null, initial: 6, sold: 2, stock: 4, counted: 2, catalogCost: 25 },
    { ...base, name: 'Gaseosa', sku: null, initial: 14, stock: 14, counted: 8, catalogCost: 18 },
    { ...base, name: 'Sobra', sku: null, stock: 1, counted: 3, catalogCost: 10 },
    { ...base, name: 'Sin contar', sku: null, stock: 5, counted: null, catalogCost: 9 },
  ];

  assert.deepEqual(summarizeStockCount(rows, settlement), {
    takenUnits: 8,
    takenCost: 158,
    surplusCount: 1,
    uncountedCount: 1,
    remainingUnits: 18,
    toDeliver: 618,
  });

  const pdf = await buildSalesClosingPdf({
    scopeLabel: 'Maria',
    period: {},
    orders: [],
    summary: buildReportSummary([], []),
    settlement,
    stockRows: rows,
    hasCount: true,
    showSellers: false,
  });
  assert.ok((await PDFDocument.load(pdf)).getPageCount() >= 1);
});

const first = new Date('2026-06-01T15:00Z');
const second = new Date('2026-06-02T15:00Z');
const third = new Date('2026-06-03T15:00Z');
const period = { from: '2026-06-02', to: '2026-06-02' };

test('el cierre historico reconstruye el stock sin descontar dos veces la venta ni perder devoluciones', () => {
  const movements: Parameters<typeof closingStock>[1] = [
    { type: 'ENTRY', quantity: 12, createdAt: first },
    { type: 'SALE', quantity: -4, createdAt: first },
    { type: 'TRANSFER_IN', quantity: 3, createdAt: second },
    { type: 'SALE', quantity: -15, createdAt: second },
    { type: 'SALE_RETURN', quantity: 2, createdAt: second },
    { type: 'ENTRY', quantity: 9, createdAt: third },
  ];
  assert.deepEqual(closingStock(7, movements, period), { initial: 8, other: 3, received: 3, taken: 0, sold: 13, stock: -2 });
  assert.deepEqual(closingStock(7, movements, {}), { initial: 12, other: 12, received: 12, taken: 0, sold: 17, stock: 7 });
});

test('el cierre separa lo que entro de lo que se saco por salida o transferencia', () => {
  const movements: Parameters<typeof closingStock>[1] = [
    { type: 'ENTRY', quantity: 10, createdAt: first },
    { type: 'EXIT', quantity: -3, createdAt: second },
    { type: 'TRANSFER_OUT', quantity: -2, createdAt: second },
    { type: 'SALE', quantity: -1, createdAt: second },
  ];
  assert.deepEqual(closingStock(4, movements, period), { initial: 10, other: -5, received: 0, taken: 5, sold: 1, stock: 4 });
});

test('lo vendido se separa entre pedidos del vendedor y ventas propias del delivery', () => {
  const movements: Parameters<typeof soldForOrders>[0] = [
    { type: 'SALE', quantity: -4, createdAt: second, orderId: 'del-vendedor' },
    { type: 'SALE', quantity: -3, createdAt: second, orderId: 'propia' },
    { type: 'SALE_RETURN', quantity: 1, createdAt: second, orderId: 'del-vendedor' },
    { type: 'SALE', quantity: -9, createdAt: third, orderId: 'del-vendedor' },
  ];
  assert.equal(soldForOrders(movements, period, new Set(['del-vendedor'])), 3);
});

const seller = { id: 'v', name: 'Vendedora', email: 'v@example.invalid' };
const sale: OrderWithItems = {
  id: 'a', sellerId: 'v', stockOwnerId: null, seller, reference: 'Pedido A', kind: 'SALE', deliveryMethod: 'DELIVERY',
  deliveryStatus: 'DELIVERED', deliveredAt: second, address: 'Calle 1', scheduledDate: null, scheduledFrom: null,
  deliveryPostalCode: null, deliveryLocality: null, deliveryNeighborhood: null,
  scheduledTo: null, distanceKm: 1, shippingPrice: 5, extraAmount: 0, paymentMethod: 'TRANSFER', paymentStatus: 'PAID',
  total: 100, createdAt: first, items: [], payments: [],
};

function payment(amount: number, method: 'CASH' | 'TRANSFER', createdAt: Date, voidedAt: Date | null = null): OrderWithItems['payments'][number] {
  return { id: 'p', orderId: 'a', amount, method, createdAt, voidedAt, receivedById: seller.id, receivedBy: seller,
    voidReason: null, voidedById: null, note: null };
}

test('100 en efectivo de una venta anterior menos dos envios de 5, incluso uno pagado por transferencia', () => {
  const orders: OrderWithItems[] = [
    { ...sale, payments: [payment(100, 'CASH', second), payment(20, 'CASH', second, third)] },
    { ...sale, id: 'b', createdAt: second, payments: [payment(35, 'TRANSFER', second), payment(1, 'CASH', third)] },
    { ...sale, deliveredAt: third, payments: [payment(20, 'CASH', first)] },
    { ...sale, deliveryMethod: 'PICKUP' }, { ...sale, deliveryStatus: 'IN_TRANSIT' }, { ...sale, deliveryStatus: 'CANCELLED' },
  ];
  assert.deepEqual(filterOrdersByPeriod(orders, period).map((order) => order.id), ['b']);
  assert.deepEqual(buildSettlement(orders, period), {
    cash: 100, transfers: 35, deliveryFees: 10, deliveriesCount: 2, withoutKmCount: 0, net: 90,
  });
});

test('un envio entregado antes de guardarse la fecha de entrega se ubica por su fecha de venta o programada', () => {
  const legacy = { ...sale, deliveredAt: null, createdAt: second };
  const scheduled = { ...sale, deliveredAt: null, createdAt: first, scheduledDate: second };
  const outside = { ...sale, deliveredAt: null, createdAt: first };
  const orders = [legacy, scheduled, outside];

  // Dos caen en el dia del periodo; el tercero es de otro dia y no se mezcla.
  assert.deepEqual(buildSettlement(orders, period), {
    cash: 0, transfers: 0, deliveryFees: 10, deliveriesCount: 2, withoutKmCount: 0, net: -10,
  });
  assert.deepEqual(buildSettlement(orders, {}), {
    cash: 0, transfers: 0, deliveryFees: 15, deliveriesCount: 3, withoutKmCount: 0, net: -15,
  });
});

test('la pagina de ventas y la rendicion del PDF muestran los mismos deliverys y el mismo efectivo', () => {
  const orders: OrderWithItems[] = [
    { ...sale, id: 'entregado', payments: [payment(50, 'CASH', second)] },
    { ...sale, id: 'sin-km', shippingPrice: 0, distanceKm: null },
    { ...sale, id: 'antiguo', deliveredAt: null, createdAt: second },
    { ...sale, id: 'antiguo-otro-dia', deliveredAt: null, createdAt: first },
    { ...sale, id: 'en-camino', deliveryStatus: 'IN_TRANSIT', deliveredAt: null, scheduledDate: second, shippingPrice: 7 },
    { ...sale, id: 'cancelado', deliveryStatus: 'CANCELLED' },
    { ...sale, id: 'recogida', deliveryMethod: 'PICKUP' },
  ];
  const settlement = buildSettlement(orders, period);
  const summary = buildPeriodSummary(orders, { from: period.from, to: period.to });

  assert.equal(summary.shippingTotal, settlement.deliveryFees);
  assert.equal(summary.shippingCount, settlement.deliveriesCount);
  assert.equal(summary.cashReceived, settlement.cash);
  assert.deepEqual(
    { total: summary.shippingTotal, count: summary.shippingCount, withoutKm: summary.withoutKmCount },
    { total: 10, count: 3, withoutKm: 1 },
  );
  // Lo pendiente se informa aparte, sin sumar.
  assert.deepEqual({ pending: summary.pendingCount, pendingTotal: summary.pendingTotal }, { pending: 1, pendingTotal: 7 });
});

test('el periodo Todos suma efectivo y deliverys de cualquier fecha', () => {
  const orders: OrderWithItems[] = [
    { ...sale, id: 'viejo', createdAt: first, deliveredAt: first, payments: [payment(30, 'CASH', first)] },
    { ...sale, id: 'reciente', payments: [payment(50, 'CASH', third)] },
  ];
  const summary = buildPeriodSummary(orders, getPeriodRange('todos'));

  assert.deepEqual(
    { cash: summary.cashReceived, total: summary.shippingTotal, count: summary.shippingCount },
    { cash: 80, total: 10, count: 2 },
  );
});

test('el PDF conserva la direccion y todos los productos incluso si una venta ocupa varias paginas', async () => {
  const items = Array.from({ length: 90 }, (_, i) => ({
    id: `${i}`, orderId: 'a', productId: `${i}`, quantity: 1, unitPrice: 1, unitCost: 0,
    product: { id: `${i}`, name: `Producto ${i + 1}`, sku: null },
  }));
  const order = { ...sale, items, total: 95, address: `${'Sector norte '.repeat(35)}CASA-FINAL`,
    payments: [payment(95, 'CASH', second)] };
  const stock = [{ name: 'Producto 1', sku: null, owner: 'Vendedora', price: 1, costPrice: 0,
    initial: 8, other: 0, received: 0, taken: 0, sold: 1, stock: 7 }];
  const pdf = await PDFDocument.load(await buildReportPdf({
    period: {}, orders: [order], stockRows: stock, scopeLabel: 'Vendedora', showSellers: false,
    summary: buildReportSummary([order], stock), settlement: buildSettlement([order], {}),
  }));
  const lines: string[] = [];
  for (const page of pdf.getPages()) {
    const streams = page.node.Contents();
    assert.ok(streams instanceof PDFArray);
    for (const ref of streams.asArray()) {
      const stream = pdf.context.lookup(ref);
      assert.ok(stream instanceof PDFRawStream);
      const content = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const match of content.matchAll(/<([\da-f]+)> Tj/gi)) lines.push(Buffer.from(match[1], 'hex').toString('latin1'));
      for (const pos of content.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)) {
        assert.ok(Number(pos[1]) >= 20 && Number(pos[1]) <= page.getHeight(), 'texto fuera de la pagina');
      }
    }
  }
  const text = lines.join('\n');
  assert.match(text, /Stock inicial y stock esperado al cierre/);
  assert.match(text, /2026-06-01\nPedido A/);
  assert.match(text, /CASA-FINAL/);
  assert.match(text, /1 x Producto 90 a /);
  assert.ok(text.includes(`Efectivo a entregar\n${formatCurrency(90)}`));
});
