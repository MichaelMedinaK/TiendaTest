import 'server-only';

import type { Prisma, PrismaClient, Role } from '@prisma/client';

import { UserNotFoundError } from './errors';

type DbClient = PrismaClient | Prisma.TransactionClient;

/** Catalogo que usa un usuario: el de su tendero si es revendedor; el propio en cualquier otro caso. */
export function catalogOwnerIdOf(user: { id: string; role: Role; supplierId: string | null }): string {
  return user.role === 'RESELLER' && user.supplierId ? user.supplierId : user.id;
}

/** Productos que ve un catalogo: los generales (sin tenderos asignados) y los asignados a ese tendero. */
export function visibleInCatalog(catalogOwnerId: string): Prisma.ProductWhereInput {
  return { OR: [{ owners: { none: {} } }, { owners: { some: { userId: catalogOwnerId } } }] };
}

/** Version en memoria de `visibleInCatalog` para un producto ya cargado con sus tenderos. */
export function isVisibleInCatalog(product: { owners: { userId: string }[] }, catalogOwnerId: string): boolean {
  return product.owners.length === 0 || product.owners.some((owner) => owner.userId === catalogOwnerId);
}

export async function resolveCatalogOwnerId(client: DbClient, userId: string): Promise<string> {
  const user = await client.user.findUnique({ where: { id: userId }, select: { id: true, role: true, supplierId: true } });

  if (!user) {
    throw new UserNotFoundError(userId);
  }

  return catalogOwnerIdOf(user);
}
