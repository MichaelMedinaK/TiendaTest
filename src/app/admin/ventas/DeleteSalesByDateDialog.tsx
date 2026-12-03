'use client';

import { useEffect, useRef, useState } from 'react';

import type { OrderWithItems } from '@/actions/orders';
import { INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { MAX_BULK_DELETE } from '@/lib/constants';
import { formatCurrency, formatDateTime, formatUserLabel, getStoreDayKey } from '@/lib/format';
import type { DayRange } from '@/lib/period-summary';
import { inReportPeriod } from '@/lib/report-closing';

interface Props {
  orders: OrderWithItems[];
  initialRange: DayRange | null;
  onCancel: () => void;
  onReview: (ids: string[], range: DayRange) => void;
}

export function DeleteSalesByDateDialog({ orders, initialRange, onCancel, onReview }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [from, setFrom] = useState(() => initialRange?.from ?? getStoreDayKey());
  const [to, setTo] = useState(initialRange && initialRange.from !== initialRange.to ? initialRange.to : '');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const end = to || from;
  const validRange = from !== '' && end >= from;
  const matches = validRange ? orders.filter((order) => inReportPeriod(order.createdAt, { from, to: end })) : [];
  const ids = matches.filter((order) => selected.has(order.id)).map((order) => order.id);
  const allSelected = matches.length > 0 && ids.length === matches.length;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-sales-title"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-white p-5 text-zinc-900 shadow-xl backdrop:bg-black/60 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <h2 id="delete-sales-title" className="text-lg font-semibold">Borrar ventas por fecha</h2>
      <p className="mt-1 text-sm text-slate-600">Elige la fecha de registro. Para un solo dia, deja Hasta vacio. Se mantienen la busqueda y los filtros de pago y envio.</p>
      <div className="my-4 grid gap-2 sm:grid-cols-2">
        <label><span className={LABEL_CLASS}>Desde</span>
          <input type="date" className={INPUT_CLASS} value={from} required onChange={(event) => { setFrom(event.target.value); setSelected(new Set()); }} />
        </label>
        <label><span className={LABEL_CLASS}>Hasta (opcional)</span>
          <input type="date" className={INPUT_CLASS} value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setSelected(new Set()); }} />
        </label>
      </div>
      {!validRange ? (
        <p role="status" className="text-sm text-rose-700">{from ? 'Hasta no puede ser anterior a Desde.' : 'Elige una fecha de inicio.'}</p>
      ) : matches.length === 0 ? (
        <p role="status" className="text-sm text-slate-500">No hay ventas para esas fechas y filtros.</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={allSelected} disabled={matches.length > MAX_BULK_DELETE}
              onChange={() => setSelected(new Set(allSelected ? [] : matches.map((order) => order.id)))} />
            Seleccionar todas ({matches.length})
          </label>
          {matches.length > MAX_BULK_DELETE && <p className="text-xs text-slate-500">Selecciona hasta {MAX_BULK_DELETE} ventas o reduce el rango.</p>}
          <ul className="my-2 max-h-[36dvh] overflow-y-auto divide-y divide-zinc-200 rounded-lg border px-3 dark:divide-zinc-700 dark:border-zinc-700">
            {matches.map((order) => (
              <li key={order.id}>
                <label className="flex cursor-pointer items-start gap-2 py-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={selected.has(order.id)}
                    disabled={!selected.has(order.id) && ids.length >= MAX_BULK_DELETE} onChange={() => toggle(order.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{order.reference}{order.address && ` - ${order.address}`}</span>
                    <span className="text-xs text-slate-500">{formatDateTime(order.createdAt)} · {formatUserLabel(order.seller)}</span>
                  </span>
                  <span className="shrink-0">{formatCurrency(order.total)}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onCancel}>Cancelar</button>
        <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={ids.length === 0} onClick={() => onReview(ids, { from, to: end })}>
          Continuar ({ids.length})
        </button>
      </div>
    </dialog>
  );
}
