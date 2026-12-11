'use server';

import { randomUUID } from 'node:crypto';

import { Prisma, Role } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { executeAction } from '@/lib/action-runner';
import { ActionResult } from '@/lib/action-result';
import { catalogOwnerIdOf, enabledForUser, visibleInCatalog } from '@/lib/catalog-scope';
import { ForbiddenError, InsufficientStockError, InventoryItemNotFoundError, UserNotFoundError, ValidationError } from '@/lib/errors';
import { formatUserLabel } from '@/lib/format';
import { applyStockChange } from '@/lib/inventory-movements';
import { assertCanModifyInventory } from '@/lib/inventory-scope';
import { INVENTORY_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/session';
import { optionalNonNegativeNumber, optionalText, requirePositiveInteger, requireText } from '@/lib/validation';

const TRANSFER_VIEWS = ['/admin/inventario', '/admin/ventas', '/admin/dashboard', '/admin/reporte'];

export interface TransferPartner {
  id: string;
  name: string | null;
  email: string;
  role: Role;
  /** RESELLER: es revendedor del usuario; SUPPLIER: es su abastecedor; USER: cualquier otro (solo el administrador). */
  relation: 'RESELLER' | 'SUPPLIER' | 'USER';
}

export interface TransferInput {
  toUserId: string;
  productId: string;
  quantity: number;
  /** Nota opcional que se suma al motivo del movimiento. */
  note?: string;
  /** Al transferir a un revendedor propio: el costo por unidad que paga desde ahora por este producto. */
  costPrice?: string | number | null;
}

export interface TransferResult {
  fromStock: number;
  toStock: number;
}

export interface TransferAllResult {
  products: number;
  units: number;
  /** Productos con stock que no se pasaron porque no estan en el catalogo del destinatario. */
  skipped: string[];
}

/**
 * Solo el administrador: pasa el stock que le quede (positivo) al inventario de un tendero o revendedor y lo deja en 0,
 * porque el administrador gestiona la plataforma y no tiene stock. Es todo o nada: una sola transaccion.
 */
export async function transferAllStock(input: { toUserId: string; note?: string }): Promise<ActionResult<TransferAllResult>> {
  return executeAction('transfers.transferAllStock', async (trace) => {
    const session = await requireRole(Role.ADMIN);

    const toUserId = requireText(input.toUserId, 'destinatario');
    const note = optionalText(input.note, 300);
    trace.setBusinessId(toUserId);

    if (toUserId === session.userId) {
      throw new ValidationError('Elige a otro usuario: no puedes transferirte stock a ti mismo');
    }

    const [sender, recipient] = await Promise.all([
      prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, name: true, email: true } }),
      prisma.user.findUnique({
        where: { id: toUserId },
        select: { id: true, name: true, email: true, role: true, isActive: true, supplierId: true },
      }),
    ]);

    if (!sender || !recipient) {
      throw new UserNotFoundError(!sender ? session.userId : toUserId);
    }

    if (!recipient.isActive || !INVENTORY_ROLES.includes(recipient.role) || recipient.role === Role.ADMIN) {
      throw new ValidationError('El destinatario no puede recibir stock');
    }

    // Por lotes: pocas consultas sin importar cuantos productos haya (una por producto era muy lento contra la base remota).
    const result = await prisma.$transaction(async (transaction) => {
      // Bloquea las filas del administrador para que nadie cambie su stock mientras se mueve.
      const locked = await transaction.$queryRaw<{ id: string; productId: string; stock: number }[]>(Prisma.sql`
        SELECT "id", "productId", "stock" FROM inventory_items
        WHERE "ownerId" = ${sender.id} AND "stock" > 0
        FOR UPDATE`);

      const [products, visibleProducts] = await Promise.all([
        transaction.product.findMany({ where: { id: { in: locked.map((item) => item.productId) } }, select: { id: true, name: true } }),
        transaction.product.findMany({
          where: { ...visibleInCatalog(catalogOwnerIdOf(recipient)), ...enabledForUser(recipient.id) },
          select: { id: true },
        }),
      ]);

      const names = new Map(products.map((product) => [product.id, product.name]));
      const visibleIds = new Set(visibleProducts.map((product) => product.id));
      const summary: TransferAllResult = { products: 0, units: 0, skipped: [] };
      const moving = [];

      for (const item of [...locked].sort((a, b) => (names.get(a.productId) ?? '').localeCompare(names.get(b.productId) ?? ''))) {
        if (visibleIds.has(item.productId)) {
          moving.push(item);
        } else {
          summary.skipped.push(names.get(item.productId) ?? item.productId);
        }
      }

      if (moving.length === 0) {
        return summary;
      }

      const transferId = randomUUID();
      const suffix = note ? `: ${note}` : '';
      const productIds = moving.map((item) => item.productId);

      await transaction.inventoryItem.createMany({
        data: productIds.map((productId) => ({ ownerId: recipient.id, productId })),
        skipDuplicates: true,
      });
      const recipientItems = await transaction.inventoryItem.findMany({
        where: { ownerId: recipient.id, productId: { in: productIds } },
        select: { id: true, productId: true },
      });
      const recipientItemByProduct = new Map(recipientItems.map((item) => [item.productId, item.id]));

      await transaction.inventoryItem.updateMany({ where: { id: { in: moving.map((item) => item.id) } }, data: { stock: 0 } });

      const quantities = moving.map((item) => item.stock);
      const recipientIds = productIds.map((productId) => recipientItemByProduct.get(productId) as string);
      const recipientStocks = await transaction.$queryRaw<{ id: string; stock: number }[]>(Prisma.sql`
        UPDATE inventory_items AS i SET "stock" = i."stock" + v."quantity"
        FROM (SELECT unnest(${recipientIds}::text[]) AS "id", unnest(${quantities}::int[]) AS "quantity") AS v
        WHERE i."id" = v."id"
        RETURNING i."id", i."stock"`);
      const recipientStockById = new Map(recipientStocks.map((row) => [row.id, row.stock]));

      await transaction.inventoryMovement.createMany({
        data: moving.flatMap((item, index) => [
          {
            inventoryItemId: item.id,
            type: 'TRANSFER_OUT' as const,
            quantity: -item.stock,
            stockAfter: 0,
            reason: `Transferencia a ${formatUserLabel(recipient)}${suffix}`,
            userId: session.userId,
            transferId,
          },
          {
            inventoryItemId: recipientIds[index],
            type: 'TRANSFER_IN' as const,
            quantity: item.stock,
            stockAfter: recipientStockById.get(recipientIds[index]) ?? item.stock,
            reason: `Transferencia de ${formatUserLabel(sender)}${suffix}`,
            userId: session.userId,
            transferId,
          },
        ]),
      });

      summary.products = moving.length;
      summary.units = quantities.reduce((total, quantity) => total + quantity, 0);

      return summary;
    }, { timeout: 30_000 });

    trace.addStep(`transferencia-total:${result.products}-productos`);
    for (const route of TRANSFER_VIEWS) {
      revalidatePath(route);
    }

    return result;
  });
}

/**
 * Usuarios a los que se puede transferir stock: un tendero, a sus revendedores; un revendedor, a su tendero (para
 * devolver). El administrador solo recibe la lista de tenderos y revendedores para vaciar el stock que le quede.
 */
export async function getTransferPartners(): Promise<ActionResult<TransferPartner[]>> {
  return executeAction('transfers.getTransferPartners', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    const select = { id: true, name: true, email: true, role: true } as const;

    if (session.role === Role.ADMIN) {
      const users = await prisma.user.findMany({
        where: { isActive: true, id: { not: session.userId }, role: { in: [Role.STAFF, Role.RESELLER] } },
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
        select,
      });

      return users.map((user): TransferPartner => ({ ...user, relation: 'USER' }));
    }

    const [resellers, me] = await Promise.all([
      prisma.user.findMany({
        where: { isActive: true, supplierId: session.userId },
        orderBy: { createdAt: 'asc' },
        select,
      }),
      prisma.user.findUnique({
        where: { id: session.userId },
        select: { supplier: { select: { ...select, isActive: true } } },
      }),
    ]);

    // El administrador no recibe stock (transferStock lo rechaza): no se ofrece como destino.
    const supplier = me?.supplier?.isActive && me.supplier.role !== Role.ADMIN ? me.supplier : null;
    trace.addStep(`destinos-transferencia:${resellers.length + (supplier ? 1 : 0)}`);

    return [
      ...resellers.map((user): TransferPartner => ({ ...user, relation: 'RESELLER' })),
      ...(supplier
        ? [{ id: supplier.id, name: supplier.name, email: supplier.email, role: supplier.role, relation: 'SUPPLIER' } as const]
        : []),
    ];
  });
}

/**
 * Pasa unidades del inventario del usuario al de su revendedor (o de vuelta a su tendero). La salida exige stock
 * suficiente y deja dos movimientos vinculados, uno en cada inventario, en una sola transaccion.
 */
export async function transferStock(input: TransferInput): Promise<ActionResult<TransferResult>> {
  return executeAction('transfers.transferStock', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    assertCanModifyInventory(session);

    const quantity = requirePositiveInteger(input.quantity, 'cantidad');
    const productId = requireText(input.productId, 'producto');
    const toUserId = requireText(input.toUserId, 'destinatario');
    const note = optionalText(input.note, 300);
    const costPrice = optionalNonNegativeNumber(input.costPrice, 'costo');
    trace.setBusinessId(productId);

    if (toUserId === session.userId) {
      throw new ValidationError('Elige a otro usuario: no puedes transferirte stock a ti mismo');
    }

    const [sender, recipient] = await Promise.all([
      prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, name: true, email: true, supplierId: true } }),
      prisma.user.findUnique({
        where: { id: toUserId },
        select: { id: true, name: true, email: true, role: true, isActive: true, supplierId: true },
      }),
    ]);

    if (!sender || !recipient) {
      throw new UserNotFoundError(!sender ? session.userId : toUserId);
    }

    if (!recipient.isActive || !INVENTORY_ROLES.includes(recipient.role) || recipient.role === Role.ADMIN) {
      throw new ValidationError('El destinatario no puede recibir stock');
    }

    const isOwnReseller = recipient.supplierId === sender.id;
    const isOwnSupplier = sender.supplierId === recipient.id;

    if (!isOwnReseller && !isOwnSupplier) {
      throw new ForbiddenError('Solo puedes transferir stock a tus revendedores o a tu tendero');
    }

    if (costPrice !== null && !(recipient.role === Role.RESELLER && isOwnReseller)) {
      throw new ForbiddenError('Solo puedes fijar el costo de tus propios revendedores');
    }

    const result = await prisma.$transaction(async (transaction) => {
      const catalogProduct = await transaction.product.findFirst({
        where: { id: productId, ...visibleInCatalog(catalogOwnerIdOf(recipient)), ...enabledForUser(recipient.id) },
        select: { id: true },
      });

      if (!catalogProduct) {
        throw new ValidationError('Ese producto no esta en el catalogo del destinatario');
      }
      const senderItem = await transaction.inventoryItem.findUnique({
        where: { ownerId_productId: { ownerId: sender.id, productId } },
        include: { product: { select: { name: true } } },
      });

      if (!senderItem) {
        throw new InventoryItemNotFoundError(productId);
      }

      const recipientItem = await transaction.inventoryItem.upsert({
        where: { ownerId_productId: { ownerId: recipient.id, productId } },
        update: costPrice === null ? {} : { costPrice },
        create: { ownerId: recipient.id, productId, costPrice },
      });

      const transferId = randomUUID();
      const suffix = note ? `: ${note}` : '';

      const fromStock = await applyStockChange(transaction, {
        inventoryItemId: senderItem.id,
        delta: -quantity,
        type: 'TRANSFER_OUT',
        reason: `Transferencia a ${formatUserLabel(recipient)}${suffix}`,
        userId: session.userId,
        transferId,
      });

      if (fromStock === null) {
        throw new InsufficientStockError(senderItem.product.name, senderItem.stock);
      }

      const toStock = await applyStockChange(transaction, {
        inventoryItemId: recipientItem.id,
        delta: quantity,
        type: 'TRANSFER_IN',
        reason: `Transferencia de ${formatUserLabel(sender)}${suffix}`,
        userId: session.userId,
        transferId,
      });

      return { fromStock, toStock: toStock ?? recipientItem.stock + quantity };
    });

    trace.addStep(`transferencia:${quantity}-unidades`);
    for (const route of TRANSFER_VIEWS) {
      revalidatePath(route);
    }

    return result;
  });
}
