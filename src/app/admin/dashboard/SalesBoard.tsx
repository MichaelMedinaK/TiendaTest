'use client';

import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { DeliveryStatus } from '@prisma/client';

import { type OrderWithItems, updateDeliveryStatus } from '@/actions/orders';
import type { InventoryProduct } from '@/actions/products';
import { DeliveryHighlight } from '@/components/DeliveryHighlight';
import { OrderItemsList } from '@/components/OrderItemsList';
import { PaymentsControl } from '@/components/PaymentsControl';
import { StatusSelect } from '@/components/StatusSelect';
import { BADGE_CLASS, CARD_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { NEW_SALE_ANCHOR } from '@/lib/constants';
import { formatCurrency, formatScheduleDay, formatShipping, formatUserLabel } from '@/lib/format';
import { DELIVERY_METHOD_LABELS, DELIVERY_STATUS_LABELS, ORDER_KIND_LABELS, toSelectOptions } from '@/lib/labels';
import { normalizeText } from '@/lib/search-text';
import type { ShippingRate } from '@/lib/shipping';

import { OrderForm } from '../ventas/OrderForm';

const DELIVERY_STATUS_OPTIONS = toSelectOptions(DELIVERY_STATUS_LABELS);
const NO_DATE_KEY = 'sin-fecha';

interface OrderGroup {
  key: string;
  title: string;
  orders: OrderWithItems[];
}

/** Agrupa por fecha programada conservando el orden recibido (la fecha ya viene ordenada). */
function groupByScheduledDay(orders: OrderWithItems[]): OrderGroup[] {
  const groups = new Map<string, OrderGroup>();

  for (const order of orders) {
    const key = order.scheduledDate ? order.scheduledDate.toISOString().slice(0, 10) : NO_DATE_KEY;
    const title = order.scheduledDate ? formatScheduleDay(order.scheduledDate) : 'Sin fecha programada';

    if (!groups.has(key)) {
      groups.set(key, { key, title, orders: [] });
    }

    groups.get(key)?.orders.push(order);
  }

  return [...groups.values()];
}

/** Lista de ventas con sus estados, ordenadas por fecha programada, con edicion en el mismo lugar. */
export function SalesBoard({
  orders,
  products,
  shippingRate,
  showSeller = false,
  readOnly = false,
}: {
  orders: OrderWithItems[];
  products: InventoryProduct[];
  shippingRate: ShippingRate;
  showSeller?: boolean;
  /** Solo consultar: sin editar ventas ni registrar nuevas (el administrador). */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);

  if (orders.length === 0) {
    return (
      <div className={`${CARD_CLASS} flex flex-wrap items-center justify-between gap-3`}>
        <p className="text-sm text-slate-500">No hay ventas para mostrar.</p>
        {!readOnly && (
          <Link href={`/admin/ventas#${NEW_SALE_ANCHOR}`} className={PRIMARY_BUTTON_CLASS}>
            Registrar venta
          </Link>
        )}
      </div>
    );
  }

  // Tras persistir un cambio se refresca el server component: al cerrarse la venta sale de la lista.
  const refreshAfter = async <TResult,>(action: Promise<TResult>): Promise<TResult> => {
    const result = await action;
    router.refresh();
    return result;
  };

  return (
    <div className="space-y-6">
      {groupByScheduledDay(orders).map((group) => (
        <section key={group.key} className="space-y-3">
          <h2 className="border-l-4 border-indigo-500 pl-2 text-base font-semibold uppercase tracking-wide text-slate-700">
            {group.title}
          </h2>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {group.orders.map((order) => {
              if (editingOrderId === order.id) return (
                <div key={order.id} className="md:col-span-2 xl:col-span-3">
                  <OrderForm
                    products={products}
                    shippingRate={shippingRate}
                    order={order}
                    onFinished={() => setEditingOrderId(null)}
                  />
                </div>
              );

              const isErrand = order.kind === 'ERRAND';
              const reference = normalizeText(order.reference.trim());
              const showReference = reference !== 'venta' && !(isErrand && reference === 'tramite');
              const shipping = formatShipping(order);
              return (
              <article key={order.id} className={`${CARD_CLASS} space-y-3`}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className={`${BADGE_CLASS} bg-indigo-100 uppercase tracking-wide text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300`}>
                    {isErrand ? ORDER_KIND_LABELS.ERRAND : DELIVERY_METHOD_LABELS[order.deliveryMethod]}
                  </span>
                  {showReference && (
                    <span className="break-words font-medium text-slate-900">{order.reference}</span>
                  )}
                  {!isErrand && <strong className="ml-auto text-brand-800">{formatCurrency(order.total)}</strong>}
                </div>
                <div className="flex flex-wrap gap-x-3 text-xs text-slate-500 empty:hidden">
                  {showSeller && <span>Vendedor: {formatUserLabel(order.seller)}</span>}
                  {shipping && <span>{shipping}</span>}
                </div>

                <DeliveryHighlight order={order} showDate={false} />

                {!isErrand && <OrderItemsList items={order.items} />}

                <div className="space-y-3 border-t border-brand-100 pt-3">
                  <PaymentsControl order={order} />
                  <div>
                    <p className="mb-1 text-xs font-medium text-slate-500">Envio</p>
                    <StatusSelect<DeliveryStatus>
                      ariaLabel={`Estado del envio de ${order.reference}`}
                      value={order.deliveryStatus}
                      options={DELIVERY_STATUS_OPTIONS}
                      onChangeAction={(nextStatus) => refreshAfter(updateDeliveryStatus(order.id, nextStatus))}
                    />
                  </div>
                </div>

                {!readOnly && (
                  <button type="button" aria-label={`Editar ${order.reference}`} className={`${SECONDARY_BUTTON_CLASS} w-full`} onClick={() => setEditingOrderId(order.id)}>
                    <Pencil className="h-4 w-4" />
                    Editar
                  </button>
                )}
              </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
