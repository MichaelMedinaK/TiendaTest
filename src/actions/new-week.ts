'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { ActionResult } from '@/lib/action-result';
import { executeAction } from '@/lib/action-runner';
import { ForbiddenError, ValidationError } from '@/lib/errors';
import { resolveInventoryGroup } from '@/lib/load-sales-closing';
import { INVENTORY_ROLES } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/session';
import { requireNonNegativeInteger } from '@/lib/validation';

const NEW_WEEK_VIEWS = ['/admin/inventario', '/admin/ventas', '/admin/dashboard', '/admin/entregas', '/admin/reporte'];
const MAX_ENTRIES = 1000;

export interface NewWeekEntry {
  inventoryItemId: string;
  /** Stock con el que empieza la nueva semana. */
  stock: number;
}

export interface NewWeekResult {
  deletedOrders: number;
  deletedMovements: number;
  itemsWithStock: number;
}

/**
 * Inicia una semana nueva para un vendedor y sus revendedores: borra sus ventas (con productos y cobros) y el historial
 * de movimientos de sus inventarios, y deja el stock indicado como carga inicial. Lo que no se indica queda con el stock
 * actual (sin negativos). Lo puede hacer el propio usuario o el administrador; se pide haber descargado el reporte antes.
 * Opera por lotes: cada consulta a la base es una ida y vuelta de red.
 */
export async function startNewWeek(ownerId: string, entries: NewWeekEntry[]): Promise<ActionResult<NewWeekResult>> {
  return executeAction('inventory.startNewWeek', async (trace) => {
    const session = await requireRole(...INVENTORY_ROLES);
    trace.setBusinessId(ownerId);

    if (session.role !== 'ADMIN' && session.userId !== ownerId) {
      throw new ForbiddenError('Solo puedes iniciar la semana de tu propio inventario');
    }

    if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) {
      throw new ValidationError('Los productos indicados no son validos');
    }

    const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { isActive: true, role: true } });

    if (!owner || owner.role === 'COURIER') {
      throw new ValidationError('El usuario elegido no tiene inventario');
    }

    const group = await resolveInventoryGroup(ownerId);

    const result = await prisma.$transaction(
      async (transaction) => {
        const items = await transaction.$queryRaw<{ id: string; stock: number }[]>(Prisma.sql`
          SELECT "id", "stock" FROM inventory_items WHERE "ownerId" = ANY(${group}::text[]) FOR UPDATE`);
        const itemIds = new Set(items.map((item) => item.id));
        const requested = new Map<string, number>();

        for (const entry of entries) {
          if (!itemIds.has(entry.inventoryItemId)) {
            throw new ValidationError('Hay productos que no pertenecen a este inventario');
          }

          requested.set(entry.inventoryItemId, requireNonNegativeInteger(entry.stock, 'stock inicial'));
        }

        const targets = items.map((item) => ({ id: item.id, stock: requested.get(item.id) ?? Math.max(item.stock, 0) }));
        const deletedOrders = await transaction.order.deleteMany({
          where: { OR: [{ sellerId: { in: group } }, { stockOwnerId: { in: group } }] },
        });
        const deletedMovements = await transaction.inventoryMovement.deleteMany({ where: { inventoryItemId: { in: [...itemIds] } } });

        if (targets.length > 0) {
          await transaction.$executeRaw(Prisma.sql`
            UPDATE inventory_items AS i SET "stock" = v."stock"
            FROM (SELECT unnest(${targets.map((target) => target.id)}::text[]) AS "id",
                         unnest(${targets.map((target) => target.stock)}::int[]) AS "stock") AS v
            WHERE i."id" = v."id"`);
        }

        const withStock = targets.filter((target) => target.stock > 0);
        await transaction.inventoryMovement.createMany({
          data: withStock.map((target) => ({
            inventoryItemId: target.id,
            type: 'ENTRY' as const,
            quantity: target.stock,
            stockAfter: target.stock,
            reason: 'Inicio de nueva semana: stock con el que empieza',
            userId: session.userId,
          })),
        });

        return { deletedOrders: deletedOrders.count, deletedMovements: deletedMovements.count, itemsWithStock: withStock.length };
      },
      { timeout: 60_000 },
    );

    trace.addStep(`nueva-semana:${result.deletedOrders}-ventas:${result.itemsWithStock}-con-stock`);
    NEW_WEEK_VIEWS.forEach((path) => revalidatePath(path));

    return result;
  });
}
