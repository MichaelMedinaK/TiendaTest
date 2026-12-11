'use server';

import { randomUUID } from 'node:crypto';

import { DeliveryMethod, DeliveryStatus, OrderKind, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { executeAction } from '@/lib/action-runner';
import { ActionResult } from '@/lib/action-result';
import { MAX_BULK_DELETE } from '@/lib/constants';
import { validateDeliveryLocation, type DeliveryLocation } from '@/lib/delivery-location';
import { calculateShippingPrice, type ShippingRate } from '@/lib/shipping';
import { getShippingRate } from '@/lib/shipping-rate';
import { OrderNotFoundError, ValidationError } from '@/lib/errors';
import { findDisabledProductIds, resolveCatalogOwnerId, visibleInCatalog } from '@/lib/catalog-scope';
import { applyStockChange } from '@/lib/inventory-movements';
import { effectiveCostPrice, effectiveSalePrice } from '@/lib/inventory-prices';
import { assertCanModifyInventory, assertOwnsInventory, resolveActingOwnerId, resolveOwnerFilter } from '@/lib/inventory-scope';
import type { SessionPayload } from '@/lib/jwt';
import { assertCanHandleOrder, openDeliveriesFor, ordersVisibleTo, stockOwnerOf } from '@/lib/order-access';
import { ORDER_WITH_ITEMS } from '@/lib/order-include';
import { refreshPaymentStatus } from '@/lib/payments';
import { INVENTORY_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { requireRole, requireSession } from '@/lib/session';
import {
  optionalIsoDate,
  optionalNonNegativeNumber,
  optionalTime,
  requireEnumValue,
  requirePositiveInteger,
  requirePositiveNumber,
  requireText,
} from '@/lib/validation';

const SALES_ROUTE = '/admin/ventas';
// Editar una venta hace varias consultas secuenciales; con la latencia de Supabase el limite de 5 s no alcanza.
const ORDER_TRANSACTION_TIMEOUT_MS = 20_000;
const INVENTORY_ROUTE = '/admin/inventario';
const DASHBOARD_ROUTE = '/admin/dashboard';
const REPORT_ROUTE = '/admin/reporte';
const DELIVERIES_ROUTE = '/admin/entregas';

export interface OrderItemInput {
  productId: string;
  quantity: number;
  /** Precio unitario de esta venta. Si no se envia se usa el pactado (al editar) o el actual del producto. */
  unitPrice?: string | number;
}

interface ParsedOrderItem {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

export interface OrderInput {
  reference: string;
  /** Solo el administrador: vendedor cuyo inventario se usa; al editar puede reasignar la venta. */
  sellerId?: string;
  /** Un tendero: revendedor suyo que despacha la venta. Se descuenta su stock y el cobra el efectivo; vacio = el stock es del vendedor. */
  stockOwnerId?: string | null;
  /** Venta de productos (por defecto) o tramite de cobro: solo direccion y monto, siempre a domicilio y sin productos. */
  kind?: OrderKind;
  deliveryMethod: DeliveryMethod;
  address?: string;
  deliveryLocation?: DeliveryLocation | null;
  /** Fecha AAAA-MM-DD y horas HH:mm de la entrega o recogida. */
  scheduledDate?: string;
  scheduledFrom?: string;
  scheduledTo?: string;
  /** Solo aplica al envio a domicilio. El precio del envio se calcula: kilometros x tarifa por km. */
  distanceKm?: string | number;
  /** Monto a cobrar del tramite (obligatorio en un tramite; se ignora en una venta de productos). */
  extraAmount?: string | number;
  paymentMethod: PaymentMethod;
  /** Solo al registrar: si ya se cobro todo, se crea el cobro por el total con el metodo indicado. */
  isPaid?: boolean;
  deliveryStatus: DeliveryStatus;
  items: OrderItemInput[];
}

export type OrderWithItems = Prisma.OrderGetPayload<{ include: typeof ORDER_WITH_ITEMS }>;

type TransactionClient = Prisma.TransactionClient;
type StockMovement = { productId: string; quantity: number };

/**
 * Ventas visibles para el usuario: el administrador ve todas (o las de un vendedor si pasa su id); un tendero,
 * solo las suyas.
 */
export async function getOrders(seller?: string): Promise<ActionResult<OrderWithItems[]>> {
  return executeAction('orders.getOrders', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    const { ownerId } = resolveOwnerFilter(session, seller, true);

    const orders = await prisma.order.findMany({
      where: ownerId ? ordersVisibleTo(ownerId) : {},
      include: ORDER_WITH_ITEMS,
      orderBy: { createdAt: 'desc' },
    });

    trace.addStep(`ventas-listadas:${orders.length}`);
    return orders;
  });
}

/** Domicilios por atender (envio a domicilio sin entregar), ordenados por horario. Quien no es domiciliario solo ve los suyos. */
export async function getDeliveries(): Promise<ActionResult<OrderWithItems[]>> {
  return executeAction('orders.getDeliveries', async (trace) => {
    const session = await requireSession();

    const deliveries = await prisma.order.findMany({
      where: openDeliveriesFor(session),
      include: ORDER_WITH_ITEMS,
      orderBy: [
        { scheduledDate: { sort: 'asc', nulls: 'last' } },
        { scheduledFrom: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
      ],
    });

    trace.addStep(`domicilios-listados:${deliveries.length}`);
    return deliveries;
  });
}

/**
 * Registra la venta y descuenta el stock dentro de una unica transaccion. Se puede vender sin stock: el inventario
 * queda en negativo hasta que se registre la entrada de mercancia.
 * El precio unitario se toma del catalogo (nunca del cliente) para evitar manipulacion de totales.
 * Los productos deben estar en el inventario del vendedor.
 */
export async function createOrder(input: OrderInput): Promise<ActionResult<OrderWithItems>> {
  return executeAction('orders.createOrder', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    assertCanModifyInventory(session);

    const orderData = parseOrderInput(input, await getShippingRate());
    const sellerId = await resolveActingOwnerId(session, input.sellerId);
    const stockOwnerId = await resolveStockOwnerId(sellerId, input.stockOwnerId);
    const inventoryOwnerId = stockOwnerId ?? sellerId;
    const orderId = randomUUID();
    trace.addStep(`datos-validados:${orderData.items.length}-items`);

    const createdOrder = await prisma.$transaction(async (transaction) => {
      const { orderItems, total } = await buildOrderItems(transaction, orderData.items, inventoryOwnerId);
      trace.addStep('lineas-calculadas');

      await syncStock(transaction, {
        sellerId: inventoryOwnerId,
        userId: session.userId,
        orderId,
        previous: [],
        next: holdsStock(orderData.fields.deliveryStatus) ? orderItems : [],
        returnReason: 'Venta registrada',
        saleReason: 'Venta registrada',
      });
      trace.addStep('stock-descontado');

      const orderTotal = withCharges(total, orderData.fields);
      const isPaid = input.isPaid === true && holdsStock(orderData.fields.deliveryStatus);

      return transaction.order.create({
        data: {
          id: orderId,
          ...orderData.fields,
          deliveredAt: deliveryTimestamp(orderData.fields.deliveryStatus),
          sellerId,
          stockOwnerId,
          total: orderTotal,
          paymentStatus: isPaid ? PaymentStatus.PAID : PaymentStatus.PENDING,
          items: { create: orderItems },
          payments: isPaid
            ? {
                create: {
                  amount: orderTotal,
                  method: orderData.fields.paymentMethod,
                  receivedById: session.userId,
                  note: 'Pago completo al registrar la venta',
                },
              }
            : undefined,
        },
        include: ORDER_WITH_ITEMS,
      });
    });

    trace.setBusinessId(createdOrder.id);
    trace.addStep(`venta-registrada:total=${createdOrder.total}`);

    revalidateSalesViews();
    return createdOrder;
  });
}

/**
 * Edita la venta completa. El stock se ajusta solo por la diferencia entre lo que la venta tenia reservado y lo
 * que reserva ahora, de modo que el inventario siempre queda consistente y el historial sin ruido.
 */
export async function updateOrder(orderId: string, input: OrderInput): Promise<ActionResult<OrderWithItems>> {
  return executeAction('orders.updateOrder', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    assertCanModifyInventory(session);
    trace.setBusinessId(orderId);

    const orderData = parseOrderInput(input, await getShippingRate());
    // Se valida fuera de la transaccion: usa otra conexion y consumiria el tiempo de la transaccion abierta.
    const requestedSellerId = input.sellerId ? await resolveActingOwnerId(session, input.sellerId) : undefined;
    // Quien edita es el vendedor (el administrador no modifica): el revendedor elegido debe ser suyo.
    const requestedStockOwnerId =
      input.stockOwnerId === undefined ? undefined : await resolveStockOwnerId(requestedSellerId ?? session.userId, input.stockOwnerId);
    trace.addStep('datos-validados');

    const updatedOrder = await prisma.$transaction(async (transaction) => {
      const currentOrder = await transaction.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!currentOrder) {
        throw new OrderNotFoundError(orderId);
      }

      assertOwnsInventory(session, currentOrder.sellerId);
      const sellerId = requestedSellerId ?? currentOrder.sellerId;
      const stockOwnerId = requestedStockOwnerId === undefined ? currentOrder.stockOwnerId : requestedStockOwnerId;
      const currentInventoryOwnerId = stockOwnerOf(currentOrder);
      const inventoryOwnerId = stockOwnerId ?? sellerId;
      trace.addStep(`venta-cargada:${inventoryOwnerId === currentInventoryOwnerId ? 'mismo-inventario' : 'cambia-inventario'}`);

      const agreed = {
        prices: new Map(currentOrder.items.map((item) => [item.productId, item.unitPrice])),
        costs: new Map(currentOrder.items.map((item) => [item.productId, item.unitCost])),
      };
      const { orderItems, total } = await buildOrderItems(transaction, orderData.items, inventoryOwnerId, agreed);
      trace.addStep('lineas-calculadas');

      if (inventoryOwnerId === currentInventoryOwnerId) {
        await syncStock(transaction, {
          sellerId: inventoryOwnerId,
          userId: session.userId,
          orderId,
          previous: holdsStock(currentOrder.deliveryStatus) ? currentOrder.items : [],
          next: holdsStock(orderData.fields.deliveryStatus) ? orderItems : [],
          returnReason: 'Venta editada: se devuelve lo que ya no se vende',
          saleReason: 'Venta editada',
        });
      } else {
        await syncStock(transaction, {
          sellerId: currentInventoryOwnerId,
          userId: session.userId,
          orderId,
          previous: holdsStock(currentOrder.deliveryStatus) ? currentOrder.items : [],
          next: [],
          returnReason: 'Venta reasignada a otro inventario',
          saleReason: 'Venta reasignada a otro inventario',
        });
        await syncStock(transaction, {
          sellerId: inventoryOwnerId,
          userId: session.userId,
          orderId,
          previous: [],
          next: holdsStock(orderData.fields.deliveryStatus) ? orderItems : [],
          returnReason: 'Venta reasignada a otro inventario',
          saleReason: 'Venta recibida de otro inventario',
        });
      }
      trace.addStep('stock-ajustado');

      await transaction.order.update({
        where: { id: orderId },
        data: {
          ...orderData.fields,
          sellerId,
          stockOwnerId,
          deliveredAt: deliveryTimestamp(orderData.fields.deliveryStatus, currentOrder.deliveryStatus),
          total: withCharges(total, orderData.fields),
          items: { deleteMany: {}, create: orderItems },
        },
      });
      trace.addStep('venta-actualizada');
      // Si cambio el total, el estado de pago se recalcula con los cobros ya registrados.
      await refreshPaymentStatus(transaction, orderId);

      return transaction.order.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_WITH_ITEMS });
    }, { timeout: ORDER_TRANSACTION_TIMEOUT_MS });

    trace.addStep(`venta-editada:total=${updatedOrder.total}`);

    revalidateSalesViews();
    return updatedOrder;
  });
}

export async function updatePaymentMethod(
  orderId: string,
  paymentMethod: PaymentMethod,
): Promise<ActionResult<OrderWithItems>> {
  return executeAction('orders.updatePaymentMethod', async (trace) => {
    const session = await requireSession();
    trace.setBusinessId(orderId);

    const newPaymentMethod = requireEnumValue(paymentMethod, PaymentMethod, 'metodo de pago');
    await ensureOrderAccess(session, orderId);

    const updatedOrder = await prisma.order.update({
      where: { id: orderId },
      data: { paymentMethod: newPaymentMethod },
      include: ORDER_WITH_ITEMS,
    });

    trace.addStep(`metodo-pago:${updatedOrder.paymentMethod}`);

    revalidateSalesViews();
    return updatedOrder;
  });
}

export async function updateDeliveryStatus(
  orderId: string,
  deliveryStatus: DeliveryStatus,
): Promise<ActionResult<OrderWithItems>> {
  return executeAction('orders.updateDeliveryStatus', async (trace) => {
    const session = await requireSession();
    trace.setBusinessId(orderId);

    const newDeliveryStatus = requireEnumValue(deliveryStatus, DeliveryStatus, 'estado de envio');

    // Cancelar devuelve el stock; reactivar un pedido cancelado lo vuelve a descontar.
    const updatedOrder = await prisma.$transaction(async (transaction) => {
      const currentOrder = await transaction.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!currentOrder) {
        throw new OrderNotFoundError(orderId);
      }

      assertCanHandleOrder(session, currentOrder.sellerId, currentOrder.stockOwnerId);

      await syncStock(transaction, {
        sellerId: stockOwnerOf(currentOrder),
        userId: session.userId,
        orderId,
        previous: holdsStock(currentOrder.deliveryStatus) ? currentOrder.items : [],
        next: holdsStock(newDeliveryStatus) ? currentOrder.items : [],
        returnReason: 'Pedido cancelado',
        saleReason: 'Pedido reactivado despues de cancelarlo',
      });

      return transaction.order.update({
        where: { id: orderId },
        data: {
          deliveryStatus: newDeliveryStatus,
          deliveredAt: deliveryTimestamp(newDeliveryStatus, currentOrder.deliveryStatus),
        },
        include: ORDER_WITH_ITEMS,
      });
    });

    trace.addStep(`estado-envio:${updatedOrder.deliveryStatus}`);

    revalidateSalesViews();
    return updatedOrder;
  });
}

/** Elimina la venta y devuelve sus unidades al inventario. */
export async function deleteOrder(orderId: string): Promise<ActionResult<void>> {
  return executeAction('orders.deleteOrder', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    trace.setBusinessId(orderId);

    await prisma.$transaction(async (transaction) => {
      const currentOrder = await transaction.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      if (!currentOrder) {
        throw new OrderNotFoundError(orderId);
      }

      assertOwnsInventory(session, currentOrder.sellerId);

      await syncStock(transaction, {
        sellerId: stockOwnerOf(currentOrder),
        userId: session.userId,
        orderId,
        previous: holdsStock(currentOrder.deliveryStatus) ? currentOrder.items : [],
        next: [],
        returnReason: 'Venta eliminada',
        saleReason: 'Venta eliminada',
      });
      await transaction.order.delete({ where: { id: orderId } });
    });

    trace.addStep('venta-eliminada-stock-devuelto');

    revalidateSalesViews();
  });
}

/**
 * Elimina varias ventas a la vez (solo el administrador) y devuelve sus unidades al inventario. Es todo o nada: si una
 * falla, ninguna se elimina.
 */
export async function deleteOrders(orderIds: string[]): Promise<ActionResult<{ deletedCount: number }>> {
  return executeAction('orders.deleteOrders', async (trace) => {
    const session = await requireRole('ADMIN');

    const ids = [...new Set(Array.isArray(orderIds) ? orderIds.filter((id) => typeof id === 'string' && id) : [])];

    if (ids.length === 0) {
      throw new ValidationError('Selecciona al menos una venta');
    }

    if (ids.length > MAX_BULK_DELETE) {
      throw new ValidationError(`Se pueden eliminar hasta ${MAX_BULK_DELETE} ventas a la vez`);
    }

    await prisma.$transaction(
      async (transaction) => {
        const orders = await transaction.order.findMany({ where: { id: { in: ids } }, include: { items: true } });

        if (orders.length !== ids.length) {
          const found = new Set(orders.map((order) => order.id));
          throw new OrderNotFoundError(ids.find((id) => !found.has(id)) ?? '');
        }

        for (const order of orders) {
          await syncStock(transaction, {
            sellerId: stockOwnerOf(order),
            userId: session.userId,
            orderId: order.id,
            previous: holdsStock(order.deliveryStatus) ? order.items : [],
            next: [],
            returnReason: 'Venta eliminada',
            saleReason: 'Venta eliminada',
          });
        }

        await transaction.order.deleteMany({ where: { id: { in: ids } } });
      },
      { timeout: 30_000 },
    );

    trace.addStep(`ventas-eliminadas:${ids.length}`);

    revalidateSalesViews();
    return { deletedCount: ids.length };
  });
}

async function ensureOrderAccess(session: SessionPayload, orderId: string): Promise<void> {
  const existingOrder = await prisma.order.findUnique({ where: { id: orderId }, select: { sellerId: true, stockOwnerId: true } });

  if (!existingOrder) {
    throw new OrderNotFoundError(orderId);
  }

  assertCanHandleOrder(session, existingOrder.sellerId, existingOrder.stockOwnerId);
}

/**
 * Revendedor que despacha la venta: solo un tendero puede indicar uno y debe ser un revendedor activo suyo. Vacio, o el
 * mismo vendedor, deja el stock en el inventario del vendedor.
 */
async function resolveStockOwnerId(sellerId: string, requested: string | null | undefined): Promise<string | null> {
  const stockOwnerId = typeof requested === 'string' ? requested.trim() : '';

  if (!stockOwnerId || stockOwnerId === sellerId) {
    return null;
  }

  const reseller = await prisma.user.findFirst({
    where: { id: stockOwnerId, supplierId: sellerId, isActive: true, role: 'RESELLER' },
    select: { id: true },
  });

  if (!reseller) {
    throw new ValidationError('Solo puedes asignar la venta a uno de tus revendedores activos');
  }

  return reseller.id;
}

function parseOrderInput(input: OrderInput, shippingRate: ShippingRate) {
  const kind = input.kind === undefined ? OrderKind.SALE : requireEnumValue(input.kind, OrderKind, 'tipo de venta');
  const isErrand = kind === OrderKind.ERRAND;
  // Un tramite siempre es a domicilio: alguien va a la direccion a cobrar.
  const deliveryMethod = isErrand ? DeliveryMethod.DELIVERY : requireEnumValue(input.deliveryMethod, DeliveryMethod, 'tipo de entrega');
  const isDelivery = deliveryMethod === DeliveryMethod.DELIVERY;
  const distanceKm = isDelivery ? optionalNonNegativeNumber(input.distanceKm, 'kilometros') : null;
  const location = validateDeliveryLocation(isDelivery ? input.deliveryLocation : null);

  const shippingPrice = calculateShippingPrice(distanceKm ?? 0, shippingRate);
  // Un tramite no lleva productos; una venta puede ir sin productos (por ejemplo, solo delivery).
  const items = isErrand ? [] : mergeDuplicatedItems(input.items);
  // El monto a cobrar es solo del tramite: al pasar a venta de productos se descarta.
  const extraAmount = isErrand ? roundToCents(requirePositiveNumber(input.extraAmount, 'monto a cobrar')) : 0;

  return {
    fields: {
      reference: requireText(input.reference, 'referencia', 200),
      kind,
      deliveryMethod,
      // La direccion solo aplica al envio; en recogida se descarta aunque llegue un valor.
      address: isDelivery ? requireText(input.address, 'direccion', 500) : null,
      deliveryPostalCode: location.postalCode,
      deliveryLocality: location.locality,
      deliveryNeighborhood: location.neighborhood,
      ...parseSchedule(input),
      distanceKm,
      // El precio lo calcula el servidor (nunca el cliente): kilometros x tarifa, redondeado hacia arriba.
      shippingPrice,
      extraAmount,
      paymentMethod: requireEnumValue(input.paymentMethod, PaymentMethod, 'metodo de pago'),
      deliveryStatus: requireEnumValue(input.deliveryStatus, DeliveryStatus, 'estado de envio'),
    },
    items,
  };
}

/** La fecha es obligatoria; el rango horario es opcional, pero si se informa debe ser coherente. */
function parseSchedule(input: OrderInput) {
  const scheduledDate = optionalIsoDate(input.scheduledDate, 'fecha de entrega');
  const scheduledFrom = optionalTime(input.scheduledFrom, 'hora desde');
  const scheduledTo = optionalTime(input.scheduledTo, 'hora hasta');

  if (!scheduledDate) {
    throw new ValidationError('Indica la fecha de entrega para registrar la venta');
  }

  if (Boolean(scheduledFrom) !== Boolean(scheduledTo)) {
    throw new ValidationError('Indica la hora desde y la hora hasta del horario');
  }

  if (scheduledFrom && scheduledTo && scheduledTo <= scheduledFrom) {
    throw new ValidationError('La hora hasta debe ser posterior a la hora desde');
  }

  return { scheduledDate, scheduledFrom, scheduledTo };
}

/** Una venta cancelada no mantiene stock reservado: sus unidades vuelven al inventario. */
function holdsStock(status: DeliveryStatus): boolean {
  return status !== DeliveryStatus.CANCELLED;
}

function deliveryTimestamp(next: DeliveryStatus, previous?: DeliveryStatus): Date | null | undefined {
  if (next !== DeliveryStatus.DELIVERED) return null;
  // Una edicion que no cambia el estado conserva la fecha, incluso si es una entrega antigua sin fecha.
  return previous === next ? undefined : new Date();
}

/**
 * Fija precios y costos de cada linea. El precio es, en orden: el indicado en la venta, el ya pactado (al editar,
 * para que cambiar el catalogo no altere ventas existentes) o el actual del inventario del vendedor (su precio propio
 * o, si no tiene, el del catalogo). El costo sigue la misma regla con el costo del vendedor.
 * Si el producto del catalogo aun no esta en el inventario del vendedor, se agrega con stock 0.
 */
async function buildOrderItems(
  transaction: TransactionClient,
  requestedItems: ParsedOrderItem[],
  sellerId: string,
  agreed: { prices: Map<string, number>; costs: Map<string, number> } = { prices: new Map(), costs: new Map() },
) {
  // Se puede vender un producto del catalogo que aun no esta en el inventario: se crea con stock 0.
  const requestedIds = [...new Set(requestedItems.map((item) => item.productId))];
  const catalogOwnerId = await resolveCatalogOwnerId(transaction, sellerId);
  // Lo desactivado por el administrador no se vende, salvo lo que la venta ya tenia al editarla.
  const disabledIds = await findDisabledProductIds(
    transaction,
    sellerId,
    requestedIds.filter((productId) => !agreed.prices.has(productId)),
  );

  if (disabledIds.size > 0) {
    const disabledProducts = await transaction.product.findMany({ where: { id: { in: [...disabledIds] } }, select: { name: true } });
    throw new ValidationError(
      `Estos productos estan desactivados para este vendedor: ${disabledProducts.map((product) => product.name).join(', ')}`,
    );
  }

  const activeProducts = await transaction.product.findMany({
    where: { id: { in: requestedIds }, isActive: true, ...visibleInCatalog(catalogOwnerId) },
    select: { id: true },
  });
  await transaction.inventoryItem.createMany({
    data: activeProducts.map((product) => ({ ownerId: sellerId, productId: product.id })),
    skipDuplicates: true,
  });

  const inventoryItems = await transaction.inventoryItem.findMany({
    where: { ownerId: sellerId, productId: { in: requestedIds } },
    include: { product: { select: { price: true, costPrice: true } }, owner: { select: { role: true } } },
  });
  const itemsByProduct = new Map(inventoryItems.map((item) => [item.productId, item]));

  const orderItems = requestedItems.map((item) => {
    const inventoryItem = itemsByProduct.get(item.productId);

    if (!inventoryItem) {
      throw new ValidationError('Uno de los productos seleccionados no esta en el inventario de este vendedor');
    }

    return {
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice ?? agreed.prices.get(item.productId) ?? effectiveSalePrice(inventoryItem, inventoryItem.product),
      unitCost:
        agreed.costs.get(item.productId) ??
        effectiveCostPrice(inventoryItem, inventoryItem.product, inventoryItem.owner.role),
    };
  });

  const total = orderItems.reduce((accumulated, item) => accumulated + item.unitPrice * item.quantity, 0);
  return { orderItems, total: roundToCents(total) };
}

interface StockSync {
  sellerId: string;
  userId: string;
  orderId: string;
  /** Unidades que la venta tenia reservadas antes del cambio. */
  previous: StockMovement[];
  /** Unidades que debe tener reservadas despues del cambio. */
  next: StockMovement[];
  returnReason: string;
  saleReason: string;
}

/**
 * Ajusta el stock solo por la diferencia entre lo reservado antes y despues, por producto: si baja se devuelve
 * al inventario y si sube se descuenta (aunque no alcance: el stock puede quedar en negativo). Cada cambio deja
 * su movimiento con motivo.
 */
async function syncStock(transaction: TransactionClient, sync: StockSync): Promise<void> {
  const deltas = new Map<string, number>();

  for (const item of sync.previous) {
    deltas.set(item.productId, (deltas.get(item.productId) ?? 0) + item.quantity);
  }

  for (const item of sync.next) {
    deltas.set(item.productId, (deltas.get(item.productId) ?? 0) - item.quantity);
  }

  const changes = [...deltas].filter(([, delta]) => delta !== 0);

  if (changes.length === 0) {
    return;
  }

  const inventoryItems = await transaction.inventoryItem.findMany({
    where: { ownerId: sync.sellerId, productId: { in: changes.map(([productId]) => productId) } },
  });
  const itemsByProduct = new Map(inventoryItems.map((item) => [item.productId, item]));

  for (const [productId, delta] of changes) {
    const inventoryItem = itemsByProduct.get(productId);

    if (!inventoryItem) {
      throw new ValidationError('Uno de los productos de la venta ya no esta en el inventario del vendedor');
    }

    await applyStockChange(transaction, {
      inventoryItemId: inventoryItem.id,
      delta,
      type: delta > 0 ? 'SALE_RETURN' : 'SALE',
      reason: delta > 0 ? sync.returnReason : sync.saleReason,
      userId: sync.userId,
      orderId: sync.orderId,
      allowNegative: true,
    });
  }
}

function mergeDuplicatedItems(items: OrderItemInput[]): ParsedOrderItem[] {
  if (!Array.isArray(items)) {
    throw new ValidationError('Los productos de la venta no son validos');
  }

  // Un mismo producto con precios distintos se mantiene como lineas separadas.
  const mergedItems = new Map<string, ParsedOrderItem>();

  for (const item of items) {
    const productId = requireText(item?.productId, 'producto');
    const quantity = requirePositiveInteger(item?.quantity, 'cantidad');
    const unitPrice = optionalNonNegativeNumber(item?.unitPrice, 'precio') ?? undefined;
    const key = `${productId}|${unitPrice ?? ''}`;
    const existingItem = mergedItems.get(key);

    if (existingItem) {
      existingItem.quantity += quantity;
    } else {
      mergedItems.set(key, { productId, quantity, unitPrice });
    }
  }

  return [...mergedItems.values()];
}

function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** El total de la venta suma productos, precio de envio y el monto a cobrar aparte. */
function withCharges(itemsTotal: number, { shippingPrice, extraAmount }: { shippingPrice: number; extraAmount: number }): number {
  return roundToCents(itemsTotal + shippingPrice + extraAmount);
}

function revalidateSalesViews(): void {
  revalidatePath(SALES_ROUTE);
  revalidatePath(INVENTORY_ROUTE);
  revalidatePath(DASHBOARD_ROUTE);
  revalidatePath(REPORT_ROUTE);
  revalidatePath(DELIVERIES_ROUTE);
}
