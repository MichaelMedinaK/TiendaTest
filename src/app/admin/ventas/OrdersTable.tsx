'use client';

import { Clock, FileSpreadsheet, FileText, Pencil, Search, Trash2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import type { DeliveryStatus, PaymentStatus } from '@prisma/client';

import { type OrderWithItems, deleteOrder, deleteOrders, updateDeliveryStatus } from '@/actions/orders';
import type { InventoryOwner, InventoryProduct } from '@/actions/products';
import { PaidByMethod, PaymentsPanel } from '@/components/PaymentsControl';
import { StatusSelect } from '@/components/StatusSelect';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { CARD_CLASS } from '@/components/ui/styles';
import {
  formatCurrency,
  formatDateTime,
  formatExtraAmount,
  formatProductLabel,
  formatSchedule,
  formatUserLabel,
} from '@/lib/format';
import {
  DELIVERY_METHOD_LABELS,
  DELIVERY_STATUS_LABELS,
  ORDER_KIND_LABELS,
  toSelectOptions,
} from '@/lib/labels';
import { downloadOrdersExcel } from '@/lib/orders-export';
import { getBalance, getPaidAmount } from '@/lib/payments-view';
import { normalizeText } from '@/lib/search-text';
import { DEFAULT_SUMMARY_PERIOD, type DayRange, type SummaryPeriod, buildPeriodSummary, getPeriodRange } from '@/lib/period-summary';
import { inReportPeriod } from '@/lib/report-closing';
import type { ShippingRate } from '@/lib/shipping';

import { DeleteSalesByDateDialog } from './DeleteSalesByDateDialog';
import { OrderForm } from './OrderForm';
import { PeriodControls, PeriodKpis } from './PeriodSummary';
import { SalesReportPanel } from './SalesReportPanel';

const DELIVERY_STATUS_OPTIONS = toSelectOptions(DELIVERY_STATUS_LABELS);
const COLUMN_COUNT = 7;
const CHECKBOX_CLASS = 'h-4 w-4 cursor-pointer rounded border-zinc-300 accent-indigo-600 disabled:cursor-not-allowed';
const ALL = 'ALL';

type PaymentFilter = typeof ALL | PaymentStatus;
type DeliveryFilter = typeof ALL | DeliveryStatus;

const PAYMENT_FILTER_OPTIONS: { value: PaymentFilter; label: string }[] = [
  { value: ALL, label: 'Todos' },
  { value: 'PAID', label: 'Pagado' },
  { value: 'PENDING', label: 'Pendiente' },
  { value: 'PARTIAL', label: 'Parcial' },
];

const DELIVERY_FILTER_OPTIONS: { value: DeliveryFilter; label: string }[] = [
  { value: ALL, label: 'Todos' },
  ...DELIVERY_STATUS_OPTIONS,
];

const PAYMENT_BADGES: Record<PaymentStatus, { label: string; className: string }> = {
  PENDING: {
    label: 'Pendiente',
    className: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  },
  PARTIAL: {
    label: 'Parcial',
    className: 'border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-400',
  },
  PAID: {
    label: 'Pagado',
    className: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
};

const DELIVERY_SELECT_TONES: Record<DeliveryStatus, string> = {
  PENDING: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
  PACKED: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  IN_TRANSIT: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  DELIVERED: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  CANCELLED: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
};

const MUTED_TEXT = 'text-zinc-500 dark:text-zinc-400';
const STRONG_TEXT = 'text-zinc-900 dark:text-white';
// Planilla: bordes horizontales sutiles y divisiones verticales suaves entre columnas.
const SHEET_ROW_DIVIDERS = 'divide-x divide-zinc-200/70 dark:divide-zinc-800/50';
const SHEET_ROW_BORDER = 'border-zinc-200 dark:border-zinc-800/80';
const HEAD_CELL_CLASS =
  'px-2.5 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400';
const CELL_CLASS = 'px-2.5 py-2.5 align-top text-xs';
const FILTER_CONTROL_CLASS =
  'h-9 rounded-lg border border-zinc-300 bg-white px-3 text-xs text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100';
const TOOLBAR_BUTTON_CLASS =
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';
const ICON_BUTTON_CLASS =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-400';

const getDeliverySelectClassName = (status: DeliveryStatus) =>
  `h-7 w-full min-w-[6.5rem] rounded-md border px-2 text-xs font-medium outline-none transition focus:ring-2 focus:ring-indigo-500/30 disabled:opacity-60 ${DELIVERY_SELECT_TONES[status]}`;

interface MetaPart {
  key: string;
  text: string;
  className?: string;
}

/** Segunda linea de la venta: tipo de entrega, km, envio, monto a cobrar y vendedor, separados por "·". */
function buildMetaParts(order: OrderWithItems, showSeller: boolean): MetaPart[] {
  const extraAmount = formatExtraAmount(order);
  const parts: (MetaPart | null)[] = [
    {
      key: 'kind',
      text: order.kind === 'ERRAND' ? ORDER_KIND_LABELS.ERRAND : DELIVERY_METHOD_LABELS[order.deliveryMethod],
    },
    order.distanceKm !== null ? { key: 'km', text: `${order.distanceKm} km` } : null,
    order.shippingPrice > 0 ? { key: 'shipping', text: `Envio ${formatCurrency(order.shippingPrice)}` } : null,
    extraAmount ? { key: 'extra', text: extraAmount, className: 'font-medium text-indigo-600 dark:text-indigo-400' } : null,
    showSeller ? { key: 'seller', text: formatUserLabel(order.seller), className: 'text-zinc-600 dark:text-zinc-300' } : null,
  ];

  return parts.filter((part): part is MetaPart => part !== null);
}

function buildSearchText(order: OrderWithItems): string {
  return normalizeText(
    [
      order.reference,
      order.address ?? '',
      formatUserLabel(order.seller),
      ...order.items.map((item) => formatProductLabel(item.product)),
    ].join(' '),
  );
}

export function OrdersTable({
  orders,
  products,
  sellers = [],
  reportSellers,
  reportIncludeAll = true,
  resellers = [],
  currentUserId,
  shippingRate,
  showSeller = false,
  canBulkDelete = false,
  readOnly = false,
  heading,
  headerAction,
  afterHeading,
}: {
  orders: OrderWithItems[];
  products: InventoryProduct[];
  sellers?: InventoryOwner[];
  /** Inventarios entre los que elegir en el reporte PDF (por defecto, los mismos vendedores). */
  reportSellers?: InventoryOwner[];
  /** Ofrece "Todos los vendedores" en el reporte (solo el administrador). */
  reportIncludeAll?: boolean;
  /** Revendedores del tendero: una venta puede despacharse desde su inventario. */
  resellers?: InventoryOwner[];
  /** Usuario en sesion: solo edita o elimina las ventas que el creo (un revendedor que despacha no las edita). */
  currentUserId?: string;
  shippingRate: ShippingRate;
  /** Muestra de que inventario salio cada venta (util para el administrador). */
  showSeller?: boolean;
  /** Permite seleccionar varias ventas y eliminarlas juntas (solo el administrador). */
  canBulkDelete?: boolean;
  /** Solo consultar: sin editar ni eliminar ventas una por una (el administrador). */
  readOnly?: boolean;
  /** Titulo de la vista: queda a la izquierda, en la misma fila que el selector de periodo. */
  heading?: React.ReactNode;
  /** Accion principal de la cabecera (p. ej. "Nueva venta"), junto al selector de periodo. */
  headerAction?: React.ReactNode;
  /** Contenido bajo la cabecera (p. ej. el formulario de nueva venta). */
  afterHeading?: React.ReactNode;
}) {
  const router = useRouter();
  const feedback = useFeedback();
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [paymentsOrderId, setPaymentsOrderId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>(ALL);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>(ALL);
  const [summaryPeriod, setSummaryPeriod] = useState<SummaryPeriod>(DEFAULT_SUMMARY_PERIOD);
  // Rango propio AAAA-MM-DD (ambos vacios si no hay): filtra la tabla y el Excel por dia de la venta, y fija el periodo del resumen.
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDeleting, startDeleting] = useTransition();
  const columnCount = (canBulkDelete ? COLUMN_COUNT + 1 : COLUMN_COUNT) - (readOnly ? 1 : 0);

  // Tras persistir un cambio se refresca el server component para recalcular stock y metricas.
  const refreshAfter = async <TResult,>(action: Promise<TResult>): Promise<TResult> => {
    const result = await action;
    router.refresh();
    return result;
  };

  if (orders.length === 0) {
    return (
      <div className="space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">{heading}</div>
          {headerAction}
        </header>
        {afterHeading}
        <div className={`${CARD_CLASS} text-sm ${MUTED_TEXT}`}>Aun no se han registrado ventas.</div>
      </div>
    );
  }

  const normalizedSearch = normalizeText(searchText.trim());
  // El resumen no recorta por la fecha de la venta: cuenta cobros y envios del rango aunque la venta sea anterior.
  const summaryOrders = orders.filter(
    (order) =>
      (paymentFilter === ALL || order.paymentStatus === paymentFilter) &&
      (deliveryFilter === ALL || order.deliveryStatus === deliveryFilter) &&
      (normalizedSearch === '' || buildSearchText(order).includes(normalizedSearch)),
  );
  const dateRange = dateFrom !== '' && dateTo !== '' ? { from: dateFrom, to: dateTo } : null;
  const visibleOrders = dateRange
    ? summaryOrders.filter((order) => inReportPeriod(order.createdAt, dateRange))
    : summaryOrders;
  const isFiltered = paymentFilter !== ALL || deliveryFilter !== ALL || normalizedSearch !== '';

  const handleDateRangeChange = (from: string, to: string) => {
    setDateFrom(from);
    setDateTo(to);
  };

  const handlePeriodChange = (period: SummaryPeriod) => {
    setSummaryPeriod(period);
    handleDateRangeChange('', '');
  };
  // Solo cuentan las seleccionadas que siguen a la vista: lo que un filtro oculta nunca se elimina sin querer.
  const selectedOrders = visibleOrders.filter((order) => selectedIds.has(order.id));
  const areAllVisibleSelected = visibleOrders.length > 0 && selectedOrders.length === visibleOrders.length;

  const toggleSelected = (orderId: string) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(orderId)) next.add(orderId);
      return next;
    });

  const toggleAllVisible = () =>
    setSelectedIds((current) => {
      const next = new Set(current);
      visibleOrders.forEach((order) => (areAllVisibleSelected ? next.delete(order.id) : next.add(order.id)));
      return next;
    });

  const handleBulkDelete = async (ids: string[], range?: DayRange) => {
    const count = ids.length;
    const period = !range ? '' : range.from === range.to ? ` del ${range.from}` : ` del ${range.from} al ${range.to}`;
    const confirmed = await feedback.confirm({
      title: `Eliminar ${count} ${count === 1 ? 'venta' : 'ventas'}`,
      message: `Se borraran las ventas seleccionadas${period} y sus cobros. Las unidades descontadas volveran al inventario. Esta accion no se puede deshacer.`,
      confirmLabel: `Eliminar ${count}`,
    });

    if (!confirmed) {
      return;
    }

    startDeleting(async () => {
      const result = await deleteOrders(ids);

      if (!result.success) {
        feedback.error(result.error);
        return;
      }

      setSelectedIds(new Set());
      feedback.success(`${result.data.deletedCount} ${result.data.deletedCount === 1 ? 'venta eliminada' : 'ventas eliminadas'}`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">{heading}</div>
        <div className="flex flex-wrap items-center gap-3">
          <PeriodControls
            period={dateRange ? null : summaryPeriod}
            onPeriodChange={handlePeriodChange}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateRangeChange={handleDateRangeChange}
          />
          {headerAction}
        </div>
      </header>

      {afterHeading}

      <PeriodKpis
        summary={buildPeriodSummary(summaryOrders, dateRange ?? getPeriodRange(summaryPeriod))}
        isFiltered={isFiltered}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-[34rem] flex-wrap items-center gap-2 sm:flex-nowrap">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              aria-label="Buscar ventas"
              placeholder="Buscar dirección, cliente o producto..."
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className={`${FILTER_CONTROL_CLASS} w-full pl-9 placeholder:text-zinc-400 dark:placeholder:text-zinc-500`}
            />
          </div>

          <label className={`flex items-center gap-1.5 text-xs ${MUTED_TEXT}`}>
            Pago
            <select
              className={FILTER_CONTROL_CLASS}
              value={paymentFilter}
              onChange={(event) => setPaymentFilter(event.target.value as PaymentFilter)}
            >
              {PAYMENT_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className={`flex items-center gap-1.5 text-xs ${MUTED_TEXT}`}>
            Envio
            <select
              className={FILTER_CONTROL_CLASS}
              value={deliveryFilter}
              onChange={(event) => setDeliveryFilter(event.target.value as DeliveryFilter)}
            >
              {DELIVERY_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <p className={`whitespace-nowrap text-xs tabular-nums ${MUTED_TEXT}`}>
            {visibleOrders.length} de {orders.length}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportOrdersButton orders={visibleOrders} includeSeller={showSeller} range={dateRange} />
          <button
            type="button"
            aria-expanded={isReportOpen}
            title="Reporte en PDF por fechas: efectivo, deliverys, total a entregar, productos y pedidos"
            className={TOOLBAR_BUTTON_CLASS}
            onClick={() => setIsReportOpen((open) => !open)}
          >
            <FileText className="h-3.5 w-3.5" />
            PDF
          </button>
          {canBulkDelete && (
            <button type="button" aria-haspopup="dialog" disabled={isDeleting} onClick={() => setIsDeleteDialogOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-500/30 px-3 text-xs font-medium text-red-600 transition hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400">
              <Trash2 className="h-3.5 w-3.5" /> Borrar por fecha
            </button>
          )}
        </div>
      </div>

      {isReportOpen && (
        <SalesReportPanel
          sellers={reportSellers ?? sellers}
          includeAll={reportIncludeAll}
          initialRange={dateRange}
          onClose={() => setIsReportOpen(false)}
        />
      )}
      {canBulkDelete && isDeleteDialogOpen && (
        <DeleteSalesByDateDialog
          orders={summaryOrders}
          initialRange={dateRange}
          onCancel={() => setIsDeleteDialogOpen(false)}
          onReview={(ids, range) => { setIsDeleteDialogOpen(false); void handleBulkDelete(ids, range); }}
        />
      )}

      {canBulkDelete && selectedOrders.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-2">
          <p className="text-sm tabular-nums text-zinc-700 dark:text-zinc-200">
            <span className="font-semibold">{selectedOrders.length}</span>{' '}
            {selectedOrders.length === 1 ? 'venta seleccionada' : 'ventas seleccionadas'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              disabled={isDeleting}
              onClick={() => setSelectedIds(new Set())}
            >
              Quitar seleccion
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isDeleting}
              onClick={() => handleBulkDelete(selectedOrders.map((order) => order.id))}
            >
              <Trash2 className="h-4 w-4" />
              {isDeleting ? 'Eliminando...' : `Eliminar ${selectedOrders.length}`}
            </button>
          </div>
        </div>
      )}

      <div className={`overflow-x-auto rounded-xl border bg-white dark:bg-zinc-900/40 ${SHEET_ROW_BORDER}`}>
        <table className="w-full min-w-[54rem] border-collapse text-xs">
          <thead className={`border-b bg-zinc-50 dark:bg-zinc-900/80 ${SHEET_ROW_BORDER}`}>
            <tr className={SHEET_ROW_DIVIDERS}>
              {canBulkDelete && (
                <th className={`${HEAD_CELL_CLASS} w-10 text-center`}>
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todas las ventas visibles"
                    className={CHECKBOX_CLASS}
                    checked={areAllVisibleSelected}
                    disabled={visibleOrders.length === 0 || isDeleting}
                    onChange={toggleAllVisible}
                  />
                </th>
              )}
              <th className={HEAD_CELL_CLASS}>Venta / Destino</th>
              <th className={HEAD_CELL_CLASS}>Fecha</th>
              <th className={HEAD_CELL_CLASS}>Productos</th>
              <th className={HEAD_CELL_CLASS}>Pago</th>
              <th className={`${HEAD_CELL_CLASS} text-right`}>Total</th>
              <th className={HEAD_CELL_CLASS}>Envio</th>
              {!readOnly && <th className={HEAD_CELL_CLASS}>Acciones</th>}
            </tr>
          </thead>

          {visibleOrders.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={columnCount} className={`px-4 py-8 text-center text-sm ${MUTED_TEXT}`}>
                  Ninguna venta coincide con los filtros.
                </td>
              </tr>
            </tbody>
          )}

          {visibleOrders.map((order) => {
            const schedule = formatSchedule(order);
            const metaParts = buildMetaParts(order, showSeller);
            const [createdDay, createdTime] = formatDateTime(order.createdAt).split(' ');
            const paymentBadge = PAYMENT_BADGES[order.paymentStatus];
            const paidAmount = getPaidAmount(order.payments);
            const canCollect = getBalance(order.total, order.payments) > 0 && order.deliveryStatus !== 'CANCELLED';
            const isPaymentsOpen = paymentsOrderId === order.id;

            return (
              <tbody
                key={order.id}
                className={`border-b last:border-b-0 ${SHEET_ROW_BORDER} ${
                  editingOrderId === order.id ? 'bg-indigo-500/5' : ''
                }`}
              >
                <tr
                  className={`transition hover:bg-zinc-50 dark:hover:bg-zinc-800/30 ${SHEET_ROW_DIVIDERS} ${
                    selectedIds.has(order.id) ? 'bg-red-500/5' : ''
                  }`}
                >
                  {canBulkDelete && (
                    <td className={`${CELL_CLASS} w-10 text-center`}>
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar ${order.reference}`}
                        className={CHECKBOX_CLASS}
                        checked={selectedIds.has(order.id)}
                        disabled={isDeleting}
                        onChange={() => toggleSelected(order.id)}
                      />
                    </td>
                  )}
                  <td className={`${CELL_CLASS} min-w-[13rem] max-w-[18rem]`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span
                        className={`text-xs tabular-nums ${order.address ? `font-medium ${MUTED_TEXT}` : `font-medium ${STRONG_TEXT}`}`}
                      >
                        {order.reference}
                      </span>
                      {order.address && (
                        <span className={`text-xs font-medium ${STRONG_TEXT}`}>{order.address}</span>
                      )}
                      {schedule && (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-zinc-200 bg-zinc-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-zinc-700 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-200">
                          <Clock className="h-3 w-3" />
                          {schedule}
                        </span>
                      )}
                    </div>
                    <p className={`mt-1 text-xs tabular-nums ${MUTED_TEXT}`}>
                      {metaParts.map((part, index) => (
                        <span key={part.key}>
                          {index > 0 && <span className="px-1 text-zinc-400 dark:text-zinc-600">·</span>}
                          <span className={part.className}>{part.text}</span>
                        </span>
                      ))}
                    </p>
                  </td>

                  <td className={`${CELL_CLASS} whitespace-nowrap tabular-nums`}>
                    <p className={`text-xs font-medium ${STRONG_TEXT}`}>{createdDay}</p>
                    <p className={`text-xs ${MUTED_TEXT}`}>{createdTime}</p>
                  </td>

                  <td className={`${CELL_CLASS} min-w-[11rem]`}>
                    {order.items.length === 0 ? (
                      <p className="text-xs text-zinc-500">— Sin productos</p>
                    ) : (
                      <ul className="space-y-0.5">
                        {order.items.map((item) => (
                          <li key={item.id} className="text-xs leading-5 text-zinc-700 dark:text-zinc-200">
                            <span className={`font-semibold tabular-nums ${STRONG_TEXT}`}>{item.quantity}x</span>{' '}
                            {formatProductLabel(item.product)}
                            <span className={`ml-1.5 text-xs tabular-nums ${MUTED_TEXT}`}>
                              {formatCurrency(item.unitPrice)} c/u
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>

                  <td className={CELL_CLASS}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-px text-[11px] font-medium ${paymentBadge.className}`}
                      >
                        {paymentBadge.label}
                      </span>
                      <button
                        type="button"
                        aria-expanded={isPaymentsOpen}
                        className="text-xs font-medium text-indigo-600 transition hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
                        onClick={() => setPaymentsOrderId(isPaymentsOpen ? null : order.id)}
                      >
                        {canCollect ? '+ Cobrar' : 'Cobros'}
                      </button>
                    </div>
                    <PaidByMethod order={order} className={`mt-1 text-xs tabular-nums ${MUTED_TEXT}`} />
                    {order.paymentStatus === 'PARTIAL' && (
                      <p className={`text-xs tabular-nums ${MUTED_TEXT}`}>
                        Cobrado {formatCurrency(paidAmount)} de {formatCurrency(order.total)}
                      </p>
                    )}
                  </td>

                  <td className={`${CELL_CLASS} whitespace-nowrap text-right`}>
                    <span className={`text-sm font-semibold tabular-nums ${STRONG_TEXT}`}>
                      {formatCurrency(order.total)}
                    </span>
                  </td>

                  <td className={CELL_CLASS}>
                    <StatusSelect<DeliveryStatus>
                      ariaLabel={`Estado del envio de ${order.reference}`}
                      value={order.deliveryStatus}
                      options={DELIVERY_STATUS_OPTIONS}
                      getSelectClassName={getDeliverySelectClassName}
                      onChangeAction={(nextStatus) => refreshAfter(updateDeliveryStatus(order.id, nextStatus))}
                    />
                  </td>

                  {!readOnly && (
                    <td className={CELL_CLASS}>
                      {(!currentUserId || order.sellerId === currentUserId) && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          title="Editar venta"
                          aria-label={`Editar ${order.reference}`}
                          aria-expanded={editingOrderId === order.id}
                          className={`${ICON_BUTTON_CLASS} hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white`}
                          onClick={() => setEditingOrderId(editingOrderId === order.id ? null : order.id)}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <DeleteOrderButton orderId={order.id} reference={order.reference} />
                      </div>
                      )}
                    </td>
                  )}
                </tr>

                {isPaymentsOpen && (
                  <tr className={`border-t bg-zinc-50 dark:bg-zinc-900/60 ${SHEET_ROW_BORDER}`}>
                    <td colSpan={columnCount} className="p-4">
                      <PaymentsPanel order={order} />
                    </td>
                  </tr>
                )}

                {editingOrderId === order.id && (
                  <tr className={`border-t bg-zinc-50 dark:bg-zinc-900/60 ${SHEET_ROW_BORDER}`}>
                    <td colSpan={columnCount} className="p-4">
                      <OrderForm
                        products={products}
                        shippingRate={shippingRate}
                        order={order}
                        sellers={sellers}
                        resellers={resellers}
                        onFinished={() => setEditingOrderId(null)}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
    </div>
  );
}

function ExportOrdersButton({
  orders,
  includeSeller,
  range,
}: {
  orders: OrderWithItems[];
  includeSeller: boolean;
  range: { from: string; to: string } | null;
}) {
  const feedback = useFeedback();
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    setIsExporting(true);

    try {
      await downloadOrdersExcel(orders, { includeSeller, range });
    } catch (error) {
      console.error('No se pudo generar el Excel de ventas', error);
      feedback.error('No se pudo generar el Excel. Intenta de nuevo.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <button
      type="button"
      title="Descarga las ventas filtradas en un archivo de Excel"
      className={TOOLBAR_BUTTON_CLASS}
      disabled={isExporting || orders.length === 0}
      onClick={handleExport}
    >
      <FileSpreadsheet className="h-3.5 w-3.5" />
      {isExporting ? 'Generando...' : 'Excel'}
    </button>
  );
}

function DeleteOrderButton({ orderId, reference }: { orderId: string; reference: string }) {
  const router = useRouter();
  const feedback = useFeedback();
  const [isPending, startTransition] = useTransition();

  const handleDelete = async () => {
    const confirmed = await feedback.confirm({
      title: 'Eliminar venta',
      message: `Se eliminara la venta "${reference}" y su stock volvera al inventario.`,
    });

    if (!confirmed) {
      return;
    }

    startTransition(async () => {
      const result = await deleteOrder(orderId);

      if (!result.success) {
        feedback.error(result.error);
        return;
      }

      feedback.success(`Venta "${reference}" eliminada`);
      router.refresh();
    });
  };

  return (
    <button
      type="button"
      title={isPending ? 'Eliminando...' : 'Eliminar venta'}
      aria-label={`Eliminar ${reference}`}
      className={`${ICON_BUTTON_CLASS} hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400`}
      disabled={isPending}
      onClick={handleDelete}
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}
