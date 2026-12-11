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
import { CARD_CLASS, PRIMARY_BUTTON_CLASS } from '@/components/ui/styles';
import { NEW_SALE_ANCHOR } from '@/lib/constants';
import { formatCurrency, formatScheduleDay, formatShipping, formatUserLabel } from '@/lib/format';
import { DELIVERY_METHOD_LABELS, DELIVERY_STATUS_LABELS, ORDER_KIND_LABELS, toSelectOptions } from '@/lib/labels';
import { normalizeText } from '@/lib/search-text';
import type { ShippingRate } from '@/lib/shipping';

import { OrderForm } from '../ventas/OrderForm';

const DELIVERY_STATUS_OPTIONS = toSelectOptions(DELIVERY_STATUS_LABELS);
const NO_DATE_KEY = 'sin-fecha';
const COMPACT_SELECT_CLASS =
  'h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-xs text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-100';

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
              <article
                key={order.id}
                className={`space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-900/60 dark:shadow-none ${isErrand ? 'border-l-2 border-l-indigo-500' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    {showReference && (
                      <span className="break-words text-sm font-semibold text-zinc-900 dark:text-white">{order.reference}</span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${
                        isErrand
                          ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {isErrand ? ORDER_KIND_LABELS.ERRAND : DELIVERY_METHOD_LABELS[order.deliveryMethod]}
                    </span>
                  </div>
                  <div className="shrink-0 text-right text-xs text-zinc-500 dark:text-zinc-400">
                    {shipping && <p>{shipping.replace(' - ', ' · ')}</p>}
                    {!isErrand && (
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-900 dark:text-white">{formatCurrency(order.total)}</p>
                    )}
                  </div>
                </div>
                {showSeller && <p className="text-xs text-zinc-500 dark:text-zinc-400">Vendedor: {formatUserLabel(order.seller)}</p>}

                <DeliveryHighlight order={order} showDate={false} />

                {!isErrand && <OrderItemsList items={order.items} />}

                <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800/70">
                  <PaymentsControl
                    order={order}
                    actions={{
                      before: (
                        <StatusSelect<DeliveryStatus>
                          className="min-w-0 flex-1"
                          getSelectClassName={() => COMPACT_SELECT_CLASS}
                          ariaLabel={`Estado del envio de ${order.reference}`}
                          value={order.deliveryStatus}
                          options={DELIVERY_STATUS_OPTIONS}
                          onChangeAction={(nextStatus) => refreshAfter(updateDeliveryStatus(order.id, nextStatus))}
                        />
                      ),
                      after: !readOnly && (
                        <button
                          type="button"
                          title="Editar venta"
                          aria-label={`Editar ${order.reference}`}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
                          onClick={() => setEditingOrderId(order.id)}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      ),
                    }}
                  />
                </div>
              </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
