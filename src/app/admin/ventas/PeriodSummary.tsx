import { Banknote, Truck } from 'lucide-react';

import { formatCurrency, formatScheduleDay, getStoreDayKey } from '@/lib/format';
import { ALL_TIME_FROM, type PeriodSummaryData, SUMMARY_PERIODS, type SummaryPeriod } from '@/lib/period-summary';

const formatDay = (day: string) => formatScheduleDay(new Date(`${day}T00:00:00Z`));

const DATE_INPUT_CLASS =
  'h-9 rounded-lg border border-zinc-300 bg-white px-2 text-xs tabular-nums text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100';

/** Botones rapidos de periodo (segmented control) y rango propio Desde / Hasta. */
export function PeriodControls({
  period,
  onPeriodChange,
  dateFrom,
  dateTo,
  onDateRangeChange,
}: {
  /** null cuando se usa un rango de fechas propio. */
  period: SummaryPeriod | null;
  onPeriodChange: (period: SummaryPeriod) => void;
  /** Rango propio AAAA-MM-DD; ambos vacios si no hay rango. Filtra tambien la tabla y el Excel. */
  dateFrom: string;
  dateTo: string;
  onDateRangeChange: (from: string, to: string) => void;
}) {
  const hasDateRange = dateFrom !== '' && dateTo !== '';

  // Elegir una fecha sin la otra arma un rango de un solo dia; nunca queda "desde" despues de "hasta".
  const handleFromChange = (from: string) => onDateRangeChange(from, from ? (dateTo >= from ? dateTo : from) : '');
  const handleToChange = (to: string) => onDateRangeChange(to ? (dateFrom && dateFrom <= to ? dateFrom : to) : '', to);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label="Periodo del resumen"
        className="inline-flex h-9 items-center rounded-lg border border-zinc-300 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
      >
        {(Object.keys(SUMMARY_PERIODS) as SummaryPeriod[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === period}
            onClick={() => onPeriodChange(key)}
            className={`h-full rounded-md px-3 text-xs font-medium transition ${
              key === period
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
            }`}
          >
            {SUMMARY_PERIODS[key].label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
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
    </div>
  );
}

const KPI_CARD_CLASS =
  'flex h-full flex-col gap-1 rounded-xl border border-l-2 border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60';

function KpiCard({
  label,
  value,
  detail,
  icon,
  accentClassName,
}: {
  label: string;
  value: string;
  detail: React.ReactNode;
  icon: React.ReactNode;
  accentClassName: string;
}) {
  return (
    <div className={`${KPI_CARD_CLASS} ${accentClassName}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
        {icon}
      </div>
      <p className="text-2xl font-semibold tabular-nums text-zinc-900 dark:text-white">{value}</p>
      <p className="mt-auto text-xs tabular-nums text-zinc-500">{detail}</p>
    </div>
  );
}

/** Efectivo recibido y deliverys realizados del periodo (o del rango de fechas elegido) de las ventas dadas. */
export function PeriodKpis({ summary, isFiltered }: { summary: PeriodSummaryData; isFiltered: boolean }) {
  const { range, cashReceived, shippingTotal, shippingCount, withoutKmCount, pendingCount, pendingTotal } = summary;

  // "Todos" ya queda marcado en el selector: no se repite "Todo el historial".
  const rangeLabel =
    range.from === ALL_TIME_FROM
      ? null
      : range.from === range.to
        ? `${range.to === getStoreDayKey() ? 'Hoy ' : ''}${formatDay(range.to)}`
        : `Del ${formatDay(range.from)} al ${formatDay(range.to)}`;
  const cashDetail = [rangeLabel, isFiltered ? 'solo las ventas filtradas' : null].filter(Boolean).join(' · ');

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <KpiCard
        label="Efectivo recibido"
        value={formatCurrency(cashReceived)}
        detail={cashDetail || 'Cobros en efectivo del periodo'}
        icon={<Banknote className="h-4 w-4 text-emerald-500" />}
        accentClassName="border-l-emerald-500"
      />
      <KpiCard
        label="Deliverys realizados"
        value={formatCurrency(shippingTotal)}
        icon={<Truck className="h-4 w-4 text-sky-500" />}
        accentClassName="border-l-sky-500"
        detail={
          <>
            {shippingCount} {shippingCount === 1 ? 'entregado' : 'entregados'}
            {withoutKmCount > 0 && (
              <span className="text-amber-600 dark:text-amber-400"> · {withoutKmCount} sin km (no suman)</span>
            )}
            {pendingCount > 0 && (
              <span> · {pendingCount} por entregar ({formatCurrency(pendingTotal)} aun no suman)</span>
            )}
          </>
        }
      />
    </div>
  );
}
