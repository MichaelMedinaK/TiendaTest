import { formatCurrency, formatScheduleDay, getStoreDayKey } from '@/lib/format';
import { type PeriodSummaryData, SUMMARY_PERIODS, type SummaryPeriod } from '@/lib/period-summary';

const formatDay = (day: string) => formatScheduleDay(new Date(`${day}T00:00:00Z`));

const DATE_INPUT_CLASS =
  'h-8 rounded-lg border border-zinc-300 bg-white px-2 text-xs text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

/** Efectivo recibido y deliverys realizados del periodo (o del rango de fechas elegido) de las ventas dadas. */
export function PeriodSummary({
  period,
  onPeriodChange,
  dateFrom,
  dateTo,
  onDateRangeChange,
  summary,
  isFiltered,
}: {
  /** null cuando se usa un rango de fechas propio. */
  period: SummaryPeriod | null;
  onPeriodChange: (period: SummaryPeriod) => void;
  /** Rango propio AAAA-MM-DD; ambos vacios si no hay rango. Filtra tambien la tabla y el Excel. */
  dateFrom: string;
  dateTo: string;
  onDateRangeChange: (from: string, to: string) => void;
  summary: PeriodSummaryData;
  /** La tabla tiene busqueda o filtros activos: el resumen solo suma esas ventas. */
  isFiltered: boolean;
}) {
  const {
    range,
    cashReceived,
    shippingTotal,
    shippingCount,
    withoutKmCount,
    pendingCount,
    pendingTotal,
    undatedCount,
    undatedTotal,
  } = summary;
  const hasDateRange = dateFrom !== '' && dateTo !== '';

  // Elegir una fecha sin la otra arma un rango de un solo dia; nunca queda "desde" despues de "hasta".
  const handleFromChange = (from: string) => onDateRangeChange(from, from ? (dateTo >= from ? dateTo : from) : '');
  const handleToChange = (to: string) => onDateRangeChange(to ? (dateFrom && dateFrom <= to ? dateFrom : to) : '', to);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {range.from === range.to
            ? `${range.to === getStoreDayKey() ? 'Hoy ' : ''}${formatDay(range.to)}`
            : `Del ${formatDay(range.from)} al ${formatDay(range.to)}`}
          {isFiltered && ' · solo las ventas filtradas'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <label className="flex items-center gap-1.5">
              Desde
              <input
                type="date"
                aria-label="Fecha desde"
                className={DATE_INPUT_CLASS}
                value={dateFrom}
                onChange={(event) => handleFromChange(event.target.value)}
              />
            </label>
            <label className="flex items-center gap-1.5">
              Hasta
              <input
                type="date"
                aria-label="Fecha hasta"
                className={DATE_INPUT_CLASS}
                value={dateTo}
                onChange={(event) => handleToChange(event.target.value)}
              />
            </label>
            {hasDateRange && (
              <button
                type="button"
                className="font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                onClick={() => onDateRangeChange('', '')}
              >
                Limpiar
              </button>
            )}
          </div>
          <div
            role="group"
            aria-label="Periodo del resumen"
            className="inline-flex rounded-lg border border-zinc-300 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            {(Object.keys(SUMMARY_PERIODS) as SummaryPeriod[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === period}
                onClick={() => onPeriodChange(key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  key === period
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {SUMMARY_PERIODS[key].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/40">
          <span className="text-sm font-medium text-emerald-800 dark:text-emerald-300">Efectivo recibido</span>
          <span className="text-2xl font-semibold tracking-tight tabular-nums text-emerald-900 dark:text-emerald-200">
            {formatCurrency(cashReceived)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 dark:border-sky-900 dark:bg-sky-950/40">
          <div>
            <p className="text-sm font-medium text-sky-800 dark:text-sky-300">Deliverys realizados</p>
            <p className="text-xs tabular-nums text-sky-700/80 dark:text-sky-400/80">
              {shippingCount} {shippingCount === 1 ? 'entregado' : 'entregados'}
              {withoutKmCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400"> · {withoutKmCount} sin km (no suman)</span>
              )}
              {pendingCount > 0 && (
                <span> · {pendingCount} por entregar ({formatCurrency(pendingTotal)}, aun no suman)</span>
              )}
              {undatedCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {' '}
                  · {undatedCount} antiguos sin fecha de entrega ({formatCurrency(undatedTotal)}, no suman)
                </span>
              )}
            </p>
          </div>
          <span className="text-2xl font-semibold tracking-tight tabular-nums text-sky-900 dark:text-sky-200">
            {formatCurrency(shippingTotal)}
          </span>
        </div>
      </div>
    </div>
  );
}
