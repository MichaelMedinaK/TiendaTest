import 'server-only';

import type { SessionPayload } from './jwt';
import { ForbiddenError, ValidationError } from './errors';
import { prisma } from './prisma';

/** Valor de filtro que significa "los inventarios de todos los usuarios" (solo lo respeta el administrador). */
export const ALL_OWNERS = 'ALL';

/**
 * Filtro por dueno del inventario. Solo el administrador puede mirar inventarios ajenos; los demas roles
 * quedan siempre limitados al propio, sin importar lo que pidan. Sin pedido, `defaultToAll` decide si el
 * administrador ve todo o solo lo suyo.
 */
export function resolveOwnerFilter(
  session: SessionPayload,
  requested: string | undefined,
  defaultToAll: boolean,
): { ownerId?: string } {
  if (session.role !== 'ADMIN') {
    return { ownerId: session.userId };
  }

  if (requested === ALL_OWNERS || (!requested && defaultToAll)) {
    return {};
  }

  return { ownerId: requested || session.userId };
}

/**
 * Filtro para solo mirar un inventario: como `resolveOwnerFilter`, pero un tendero tambien puede mirar el de sus
 * revendedores. Cualquier otro pedido ajeno se ignora y queda el inventario propio.
 */
export async function resolveViewOwnerFilter(session: SessionPayload, requested: string | undefined): Promise<{ ownerId?: string }> {
  if (session.role === 'ADMIN' || !requested || requested === session.userId) {
    return resolveOwnerFilter(session, requested, false);
  }

  const reseller = await prisma.user.findFirst({
    where: { id: requested, supplierId: session.userId, isActive: true },
    select: { id: true },
  });

  return { ownerId: reseller ? reseller.id : session.userId };
}

/** Inventarios de los que un usuario puede ofrecer productos para vender: el propio y, si es tendero, el de sus revendedores. */
export async function resolveSellableOwnerIds(session: SessionPayload): Promise<string[]> {
  if (session.role !== 'STAFF') {
    return [session.userId];
  }

  const resellers = await prisma.user.findMany({
    where: { supplierId: session.userId, isActive: true, role: 'RESELLER' },
    select: { id: true },
  });

  return [session.userId, ...resellers.map((reseller) => reseller.id)];
}

/**
 * Filtro de inventario para los reportes: el administrador elige uno o todos; un tendero, el propio o el de uno de sus
 * revendedores; los demas, el propio.
 */
export async function resolveReportOwnerFilter(session: SessionPayload, requested: string | undefined): Promise<{ ownerId?: string }> {
  return session.role === 'ADMIN' ? resolveOwnerFilter(session, requested, true) : resolveViewOwnerFilter(session, requested);
}

/** Dueno con el que se consulta un inventario: el administrador puede elegir a otro usuario activo (solo lectura). */
export async function resolveActingOwnerId(session: SessionPayload, requestedOwnerId?: string): Promise<string> {
  if (session.role !== 'ADMIN' || !requestedOwnerId || requestedOwnerId === session.userId) {
    return session.userId;
  }

  const owner = await prisma.user.findUnique({
    where: { id: requestedOwnerId },
    select: { isActive: true, role: true },
  });

  if (!owner || !owner.isActive || owner.role === 'COURIER') {
    throw new ValidationError('El usuario elegido no puede tener inventario');
  }

  return requestedOwnerId;
}

/** El administrador gestiona la plataforma: mira inventarios y ventas, pero no tiene stock ni lo modifica. */
export function assertCanModifyInventory(session: SessionPayload): void {
  if (session.role === 'ADMIN') {
    throw new ForbiddenError('El administrador solo puede consultar el inventario y las ventas, no modificarlos');
  }
}

/** Para modificar: solo el dueno del inventario (el administrador nunca). */
export function assertOwnsInventory(session: SessionPayload, ownerId: string): void {
  assertCanModifyInventory(session);

  if (session.userId !== ownerId) {
    throw new ForbiddenError('No tienes acceso al inventario de otro usuario');
  }
}

/** Para solo mirar: ademas del propio, un tendero puede ver el inventario de sus revendedores. */
export async function assertCanViewInventory(session: SessionPayload, ownerId: string): Promise<void> {
  if (session.role === 'ADMIN' || session.userId === ownerId) {
    return;
  }

  const reseller = await prisma.user.findFirst({ where: { id: ownerId, supplierId: session.userId }, select: { id: true } });

  if (!reseller) {
    throw new ForbiddenError('No tienes acceso al inventario de otro usuario');
  }
}
