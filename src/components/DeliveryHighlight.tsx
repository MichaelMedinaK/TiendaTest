import { CalendarClock } from 'lucide-react';

import type { OrderWithItems } from '@/actions/orders';
import { OPEN_DELIVERY_STATUSES } from '@/lib/constants';
import { formatExtraAmount, formatSchedule } from '@/lib/format';

import { DeliveryLabel } from './DeliveryLabel';

type HighlightOrder = Pick<OrderWithItems,
  'id' | 'address' | 'deliveryMethod' | 'deliveryStatus' | 'scheduledDate' | 'scheduledFrom' | 'scheduledTo' | 'extraAmount' | 'total'
>;

/** Direccion, horario y monto a cobrar de la entrega: es lo primero que se consulta al salir a entregar. Sin caja propia, para vivir dentro de la tarjeta. */
export function DeliveryHighlight({ order, showDate = true }: { order: HighlightOrder; showDate?: boolean }) {
  const { address } = order;
  const schedule = formatSchedule(order, showDate);
  const amount = formatExtraAmount(order);
  const canPrintLabel = order.deliveryMethod === 'DELIVERY' && OPEN_DELIVERY_STATUSES.includes(order.deliveryStatus);

  if (!address && !schedule && !amount && !canPrintLabel) {
    return null;
  }

  return (
    <div className="space-y-1.5 text-left">
      {address && <p className="break-words text-base font-semibold leading-snug text-zinc-900 dark:text-white">{address}</p>}
      {(schedule || canPrintLabel) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {schedule && (
            <p className="flex items-center gap-1.5 text-sm tabular-nums text-zinc-500 dark:text-zinc-400">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" />
              {schedule}
            </p>
          )}
          {canPrintLabel && <DeliveryLabel orderId={order.id} />}
        </div>
      )}
      {amount && <p className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{amount}</p>}
    </div>
  );
}
