'use server';

import { DeliveryStatus, PaymentStatus, Prisma, Role } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { executeAction } from '@/lib/action-runner';
import { ActionResult } from '@/lib/action-result';
import { catalogOwnerIdOf } from '@/lib/catalog-scope';
import { OPEN_DELIVERY_STATUSES } from '@/lib/constants';
import {
  ProductInInventoryError,
  ProductInUseError,
  ProductNotFoundError,
  SkuAlreadyRegisteredError,
  ValidationError,
} from '@/lib/errors';
import { formatUserLabel } from '@/lib/format';
import { refreshPaymentStatus } from '@/lib/payments';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/session';
import { optionalNonNegativeNumber, optionalText, requirePositiveNumber, requireText } from '@/lib/validation';

const CATALOG_ROUTE = '/admin/catalogo';
const CATALOG_VIEWS = [CATALOG_ROUTE, '/admin/inventario', '/admin/ventas', '/admin/dashboard', '/admin/entregas', '/admin/reporte'];

export interface CatalogProduct {
  id: string;
  name: string;
  sku: string | null;
  /** Precio real (lo que cuesta el producto). */
  costPrice: number;
  /** Precio de venta. */
  price: number;
  inventoriesCount: number;
  salesCount: number;
  /** Tenderos a los que se asigno el producto; vacio si es general (lo ven todos los vendedores). */
  ownerIds: string[];
  ownerLabels: string[];
  /** Vendedores y revendedores para los que el administrador desactivo el producto. */
  disabledUserIds: string[];
  /** Solo al editar: ventas pendientes que se recalcularon por el cambio del precio de venta. */
  updatedOrdersCount?: number;
}

export interface CatalogProductInput {
  name: string;
  sku?: string;
  costPrice: number;
  price: number;
  /** Tenderos a los que se asigna el producto; vacio lo deja general. */
  ownerIds?: string[] | null;
}

const CATALOG_SELECT = {
  id: true,
  name: true,
  sku: true,
  costPrice: true,
  price: true,
  owners: { select: { user: { select: { id: true, name: true, email: true } } } },
  disabledFor: { select: { userId: true } },
  _count: { select: { inventoryItems: true, orderItems: true } },
} satisfies Prisma.ProductSelect;

function toCatalogProduct(product: Prisma.ProductGetPayload<{ select: typeof CATALOG_SELECT }>): CatalogProduct {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    costPrice: product.costPrice,
    price: product.price,
    inventoriesCount: product._count.inventoryItems,
    salesCount: product._count.orderItems,
    ownerIds: product.owners.map((owner) => owner.user.id),
    ownerLabels: product.owners.map((owner) => formatUserLabel(owner.user)),
    disabledUserIds: product.disabledFor.map((exclusion) => exclusion.userId),
  };
}

/** Tenderos del producto: vacio es general; si no, todos deben ser tenderos activos (sus revendedores usan su catalogo). */
async function resolveProductOwnerIds(ownerIds: string[] | null | undefined): Promise<string[]> {
  const requestedIds = [...new Set((ownerIds ?? []).map((id) => optionalText(id, 100)).filter((id): id is string => !!id))];

  if (requestedIds.length === 0) {
    return [];
  }

  const owners = await prisma.user.findMany({
    where: { id: { in: requestedIds }, isActive: true, role: Role.STAFF },
    select: { id: true },
  });

  if (owners.length !== requestedIds.length) {
    throw new ValidationError('El catalogo solo se puede asignar a tenderos activos');
  }

  return requestedIds;
}

/**
 * Al cambiar los tenderos de un producto, nadie fuera de ellos y de sus revendedores puede tenerlo en su inventario.
 * El administrador no cuenta: no tiene catalogo propio, solo gestiona, y su stock se transfiere a un tendero.
 */
async function assertCanAssignTo(transaction: Prisma.TransactionClient, productId: string, productName: string, ownerIds: string[]) {
  const holders = await transaction.inventoryItem.findMany({
    where: {
      productId,
      ownerId: { notIn: ownerIds },
      owner: {
        role: { not: Role.ADMIN },
        OR: [{ supplierId: null }, { supplierId: { notIn: ownerIds } }],
      },
    },
    select: { owner: { select: { name: true, email: true } } },
  });

  if (holders.length > 0) {
    const names = holders.map((holder) => formatUserLabel(holder.owner)).join(', ');
    throw new ValidationError(`No se puede asignar "${productName}" a esos tenderos porque otros lo tienen en su inventario: ${names}`);
  }
}

/** El SKU es unico: un duplicado se informa con un mensaje claro en lugar de un error tecnico. */
function rethrowDuplicatedSku(error: unknown, sku: string | null): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && sku) {
    throw new SkuAlreadyRegisteredError(sku);
  }

  throw error;
}

function revalidateCatalogViews(): void {
  for (const route of CATALOG_VIEWS) {
    revalidatePath(route);
  }
}

/** Catalogo de productos con sus precios (solo ADMIN): general o asignado a un tendero. Cada vendedor agrega a su inventario los que vende. */
export async function getCatalog(): Promise<ActionResult<CatalogProduct[]>> {
  return executeAction('catalog.getCatalog', async (trace) => {
    await requireRole('ADMIN');

    const products = await prisma.product.findMany({ orderBy: { name: 'asc' }, select: CATALOG_SELECT });
    trace.addStep(`catalogo-listado:${products.length}`);

    return products.map(toCatalogProduct);
  });
}

/** Vendedor o revendedor al que se le puede activar o desactivar productos; `catalogOwnerId` es el tendero cuyo catalogo usa. */
export interface CatalogSeller {
  id: string;
  label: string;
  role: Role;
  catalogOwnerId: string;
}

/** Tenderos y revendedores activos (solo ADMIN), para elegir a quien se le activa o desactiva cada producto. */
export async function getCatalogSellers(): Promise<ActionResult<CatalogSeller[]>> {
  return executeAction('catalog.getSellers', async () => {
    await requireRole('ADMIN');

    const users = await prisma.user.findMany({
      where: { isActive: true, role: { in: [Role.STAFF, Role.RESELLER] } },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, email: true, role: true, supplierId: true },
    });

    return users.map((user) => ({
      id: user.id,
      label: formatUserLabel(user),
      role: user.role,
      catalogOwnerId: catalogOwnerIdOf(user),
    }));
  });
}

/**
 * Activa o desactiva un producto para un vendedor o revendedor (solo ADMIN). Desactivado, no lo puede vender, agregar
 * ni recibir por transferencia; su stock y las ventas ya hechas no cambian.
 */
export async function setProductAvailability(
  productId: string,
  userId: string,
  enabled: boolean,
): Promise<ActionResult<{ disabledUserIds: string[] }>> {
  return executeAction('catalog.setProductAvailability', async (trace) => {
    await requireRole('ADMIN');
    trace.setBusinessId(productId);

    const [product, user] = await Promise.all([
      prisma.product.findUnique({ where: { id: productId }, select: { id: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    ]);

    if (!product) {
      throw new ProductNotFoundError(productId);
    }

    if (!user || (user.role !== Role.STAFF && user.role !== Role.RESELLER)) {
      throw new ValidationError('Solo se puede activar o desactivar productos para tenderos y revendedores');
    }

    if (enabled) {
      await prisma.productExclusion.deleteMany({ where: { productId, userId } });
    } else {
      await prisma.productExclusion.createMany({ data: [{ productId, userId }], skipDuplicates: true });
    }
    trace.addStep(`disponibilidad:${enabled ? 'activado' : 'desactivado'}`);

    const exclusions = await prisma.productExclusion.findMany({ where: { productId }, select: { userId: true } });

    revalidateCatalogViews();
    return { disabledUserIds: exclusions.map((exclusion) => exclusion.userId) };
  });
}

export async function createCatalogProduct(input: CatalogProductInput): Promise<ActionResult<CatalogProduct>> {
  return executeAction('catalog.createProduct', async (trace) => {
    await requireRole('ADMIN');

    const name = requireText(input.name, 'nombre');
    const sku = optionalText(input.sku, 50);
    const price = requirePositiveNumber(input.price, 'precio de venta');
    const costPrice = optionalNonNegativeNumber(input.costPrice, 'precio real') ?? 0;
    const ownerIds = await resolveProductOwnerIds(input.ownerIds);

    const product = await prisma.product
      .create({
        data: { name, sku, price, costPrice, owners: { create: ownerIds.map((userId) => ({ userId })) } },
        select: CATALOG_SELECT,
      })
      .catch((error) => rethrowDuplicatedSku(error, sku));
    trace.setBusinessId(product.id);

    revalidateCatalogViews();
    return toCatalogProduct(product);
  });
}

/** Ventas "actuales": falta enviarlas o cobrarlas. Las ya cerradas (entregadas y pagadas, o devueltas) no se tocan. */
const OPEN_ORDER_FILTER = {
  OR: [
    { deliveryStatus: { in: OPEN_DELIVERY_STATUSES } },
    { deliveryStatus: DeliveryStatus.DELIVERED, paymentStatus: { not: PaymentStatus.PAID } },
  ],
} satisfies Prisma.OrderWhereInput;

/**
 * Edita el nombre, el SKU y los precios. Si cambia el precio de venta, las ventas pendientes que incluyan el
 * producto con el precio anterior pasan al nuevo y se recalcula su total. Las ventas cerradas, los costos ya
 * registrados y los precios puestos a mano en una venta no se modifican.
 */
export async function updateCatalogProduct(
  productId: string,
  input: CatalogProductInput,
): Promise<ActionResult<CatalogProduct>> {
  return executeAction('catalog.updateProduct', async (trace) => {
    await requireRole('ADMIN');
    trace.setBusinessId(productId);

    const name = requireText(input.name, 'nombre');
    const sku = optionalText(input.sku, 50);
    const price = requirePositiveNumber(input.price, 'precio de venta');
    const costPrice = optionalNonNegativeNumber(input.costPrice, 'precio real') ?? 0;
    const ownerIds = await resolveProductOwnerIds(input.ownerIds);

    const result = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.product.findUnique({
        where: { id: productId },
        select: { price: true, owners: { select: { userId: true } } },
      });

      if (!existing) {
        throw new ProductNotFoundError(productId);
      }

      const previousOwnerIds = new Set(existing.owners.map((owner) => owner.userId));
      const ownersChanged = ownerIds.length !== previousOwnerIds.size || ownerIds.some((id) => !previousOwnerIds.has(id));

      if (ownersChanged && ownerIds.length > 0) {
        await assertCanAssignTo(transaction, productId, name, ownerIds);
      }

      const product = await transaction.product
        .update({
          where: { id: productId },
          data: {
            name,
            sku,
            price,
            costPrice,
            ...(ownersChanged ? { owners: { deleteMany: {}, create: ownerIds.map((userId) => ({ userId })) } } : {}),
          },
          select: CATALOG_SELECT,
        })
        .catch((error) => rethrowDuplicatedSku(error, sku));
      const updatedOrdersCount =
        existing.price === price ? 0 : await repriceOpenOrders(transaction, productId, existing.price, price);

      return { ...toCatalogProduct(product), updatedOrdersCount };
    });

    trace.addStep(`producto-actualizado:ventas-recalculadas=${result.updatedOrdersCount}`);
    revalidateCatalogViews();
    return result;
  });
}

async function repriceOpenOrders(
  transaction: Prisma.TransactionClient,
  productId: string,
  previousPrice: number,
  newPrice: number,
): Promise<number> {
  // Quien fijo su propio precio de venta no cambia con el catalogo.
  const itemsToReprice = {
    productId,
    unitPrice: previousPrice,
    order: {
      AND: [OPEN_ORDER_FILTER, { seller: { inventoryItems: { some: { productId, salePrice: null } } } }],
    },
  } satisfies Prisma.OrderItemWhereInput;

  const affectedItems = await transaction.orderItem.findMany({ where: itemsToReprice, select: { orderId: true } });
  const orderIds = [...new Set(affectedItems.map((item) => item.orderId))];

  if (orderIds.length === 0) {
    return 0;
  }

  await transaction.orderItem.updateMany({ where: itemsToReprice, data: { unitPrice: newPrice } });

  for (const orderId of orderIds) {
    const [items, order] = await Promise.all([
      transaction.orderItem.findMany({ where: { orderId }, select: { quantity: true, unitPrice: true } }),
      transaction.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { shippingPrice: true, extraAmount: true },
      }),
    ]);
    const itemsTotal = items.reduce((accumulated, item) => accumulated + item.unitPrice * item.quantity, 0);

    await transaction.order.update({
      where: { id: orderId },
      data: { total: Math.round((itemsTotal + order.shippingPrice + order.extraAmount) * 100) / 100 },
    });
    await refreshPaymentStatus(transaction, orderId);
  }

  return orderIds.length;
}

/** Elimina un producto que no esta en ningun inventario ni en ventas, para no romper el historial. */
export async function deleteCatalogProduct(productId: string): Promise<ActionResult<void>> {
  return executeAction('catalog.deleteProduct', async (trace) => {
    await requireRole('ADMIN');
    trace.setBusinessId(productId);

    const product = await prisma.product.findUnique({ where: { id: productId }, select: CATALOG_SELECT });

    if (!product) {
      throw new ProductNotFoundError(productId);
    }

    if (product._count.orderItems > 0) {
      throw new ProductInUseError(product.name, product._count.orderItems);
    }

    if (product._count.inventoryItems > 0) {
      throw new ProductInInventoryError(product.name, product._count.inventoryItems);
    }

    await prisma.product.delete({ where: { id: productId } });
    trace.addStep('producto-eliminado');

    revalidateCatalogViews();
  });
}
