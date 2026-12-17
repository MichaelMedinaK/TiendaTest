'use client';

import { Download, X } from 'lucide-react';
import { type FormEvent, useEffect, useState, useTransition } from 'react';

import { type InventoryOwner } from '@/actions/products';
import { generateSalesClosingPdf, getReportCountProducts, getReportInventories } from '@/actions/reports';
import { type NewWeekEntry, startNewWeek } from '@/actions/new-week';
import { type ClosingCountEntry } from '@/lib/load-sales-closing';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { CARD_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { downloadPdf } from '@/lib/download-pdf';
import { formatProductLabel, formatUserLabel, getStoreDayKey } from '@/lib/format';

interface SalesReportPanelProps {
  /** Vendedores entre los que elegir; solo se muestra el selector si hay mas de uno. */
  sellers: InventoryOwner[];
  /** Ofrece "Todos" (solo el administrador); si no, se elige siempre un inventario concreto. */
  includeAll?: boolean;
  /** Rango ya elegido en el historial: es el punto de partida del reporte. */
  initialRange: { from: string; to: string } | null;
  onClose: () => void;
}

const day = (offset: number) => getStoreDayKey(offset);

interface ReportInventory {
  id: string;
  label: string;
  isReseller: boolean;
}

interface CountProduct {
  inventoryItemId: string;
  name: string;
  sku: string | null;
  stock: number;
  owner: string;
}

const PRESETS = [
  { label: 'Hoy', from: () => day(0), to: () => day(0) },
  { label: 'Ayer', from: () => day(-1), to: () => day(-1) },
  { label: 'Ultimos 7 dias', from: () => day(-6), to: () => day(0) },
  { label: 'Este mes', from: () => `${day(0).slice(0, 8)}01`, to: () => day(0) },
  { label: 'Todo', from: () => '', to: () => '' },
];

const CHIP_CLASS = 'rounded-full border px-3 py-1 text-xs font-medium transition';

/** Reporte de ventas por fechas en PDF: efectivo, deliverys, total a entregar, productos que salieron y pedidos. */
export function SalesReportPanel({ sellers, includeAll = true, initialRange, onClose }: SalesReportPanelProps) {
  const toast = useFeedback();
  const [from, setFrom] = useState(initialRange?.from ?? day(0));
  const [to, setTo] = useState(initialRange?.to ?? day(0));
  const [sellerId, setSellerId] = useState(includeAll ? '' : (sellers[0]?.id ?? ''));
  const [isPending, startTransition] = useTransition();
  const [isLoadingProducts, startLoadingProducts] = useTransition();
  const [countProducts, setCountProducts] = useState<CountProduct[] | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [inventories, setInventories] = useState<ReportInventory[]>([]);
  const [inventoryId, setInventoryId] = useState('');
  const [isLoadingWeek, startLoadingWeek] = useTransition();
  const [weekProducts, setWeekProducts] = useState<CountProduct[] | null>(null);
  const [weekValues, setWeekValues] = useState<Record<string, string>>({});

  // Con un solo vendedor posible (un tendero) o uno elegido el reporte es de un inventario; con "Todos" no.
  const reportSellerId = sellerId || (sellers.length === 1 ? sellers[0].id : '');
  // Inventario sobre el que se saca la cuenta: el del vendedor o el de uno de sus revendedores.
  const countOwnerId = inventoryId || reportSellerId;

  const resetCount = () => {
    setCountProducts(null);
    setCounts({});
  };

  useEffect(() => {
    let isCurrent = true;
    setInventories([]);
    setInventoryId('');

    if (reportSellerId) {
      getReportInventories(reportSellerId).then((result) => {
        if (!isCurrent || !result.success) {
          return;
        }

        setInventories(result.data);
        // Si tiene revendedores, la cuenta se saca sobre el primero (el suyo propio queda como otra opcion).
        setInventoryId((result.data.find((inventory) => inventory.isReseller) ?? result.data[0])?.id ?? '');
      });
    }

    return () => {
      isCurrent = false;
    };
  }, [reportSellerId]);

  const handleLoadProducts = () => {
    startLoadingProducts(async () => {
      const result = await getReportCountProducts(countOwnerId);

      if (!result.success) {
        toast.error(result.error);
        return;
      }

      setCountProducts(result.data);
      setCounts({});
    });
  };

  const handleLoadWeek = () => {
    startLoadingWeek(async () => {
      const results = await Promise.all(inventories.map((inventory) => getReportCountProducts(inventory.id)));
      const failed = results.find((result) => !result.success);

      if (failed && !failed.success) {
        toast.error(failed.error);
        return;
      }

      const products = results.flatMap((result) => (result.success ? result.data : []));
      setWeekProducts(products);
      // Se precarga lo que quedo: lo contado en el reporte o, si no se conto, el stock del sistema.
      setWeekValues(
        Object.fromEntries(
          products.map((product) => [
            product.inventoryItemId,
            (counts[product.inventoryItemId] ?? '').trim() || String(Math.max(product.stock, 0)),
          ]),
        ),
      );
    });
  };

  const handleStartWeek = async () => {
    const entries: NewWeekEntry[] = [];

    for (const product of weekProducts ?? []) {
      const stock = Number((weekValues[product.inventoryItemId] ?? '').trim());

      if (!Number.isInteger(stock) || stock < 0) {
        toast.error(`El stock de "${product.name}" debe ser un entero de 0 o mas`);
        return;
      }

      entries.push({ inventoryItemId: product.inventoryItemId, stock });
    }

    const confirmed = await toast.confirm({
      title: 'Iniciar nueva semana',
      message:
        'Se eliminan TODAS las ventas (con sus cobros) y el historial de movimientos de este vendedor y sus revendedores, y el stock de arriba queda como stock inicial. No se puede deshacer. Descarga el reporte antes.',
      confirmLabel: 'Iniciar nueva semana',
    });

    if (!confirmed) {
      return;
    }

    startTransition(async () => {
      const result = await startNewWeek(reportSellerId, entries);

      if (!result.success) {
        toast.error(result.error);
        return;
      }

      setWeekProducts(null);
      setWeekValues({});
      resetCount();
      toast.success(`Nueva semana iniciada: ${result.data.deletedOrders} ventas eliminadas`);
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const entries: ClosingCountEntry[] = [];

    for (const product of countProducts ?? []) {
      const raw = (counts[product.inventoryItemId] ?? '').trim();

      if (raw === '') {
        continue;
      }

      const counted = Number(raw);

      if (!Number.isInteger(counted) || counted < 0) {
        toast.error(`La cantidad de "${product.name}" debe ser un entero de 0 o mas`);
        return;
      }

      entries.push({ inventoryItemId: product.inventoryItemId, counted });
    }

    startTransition(async () => {
      const result = await generateSalesClosingPdf(
        sellerId || undefined,
        { from, to },
        entries,
        // Solo se manda el inventario cuando el vendedor tiene mas de uno que elegir.
        inventories.length > 1 ? inventoryId : undefined,
      );

      if (!result.success) {
        toast.error(result.error);
        return;
      }

      downloadPdf(result.data.filename, result.data.pdf);
      toast.success('Reporte generado');
    });
  };

  return (
    <form onSubmit={handleSubmit} className={`${CARD_CLASS} space-y-3`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900">Reporte de ventas en PDF</h3>
          <p className="text-sm text-slate-600">
            Efectivo recibido, deliverys hechos, total a entregar al tendero, inventario del periodo (stock inicial, lo
            que se saco, lo vendido y lo que queda), productos que salieron del stock y el detalle de los pedidos.
          </p>
        </div>
        <button type="button" aria-label="Cerrar" className={SECONDARY_BUTTON_CLASS} onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <fieldset disabled={isPending} className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Periodos rapidos">
          {PRESETS.map((preset) => {
            const isActive = preset.from() === from && preset.to() === to;

            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setFrom(preset.from());
                  setTo(preset.to());
                }}
                className={`${CHIP_CLASS} ${
                  isActive
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300'
                    : 'border-zinc-300 bg-white text-slate-700 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label>
            <span className={LABEL_CLASS}>Desde</span>
            <input
              type="date"
              value={from}
              max={to || undefined}
              className={INPUT_CLASS}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            <span className={LABEL_CLASS}>Hasta</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              className={INPUT_CLASS}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          {sellers.length > 1 && (
            <label>
              <span className={LABEL_CLASS}>Vendedor</span>
              <select
                className={INPUT_CLASS}
                value={sellerId}
                onChange={(event) => {
                  setSellerId(event.target.value);
                  resetCount();
                }}
              >
                {includeAll && <option value="">Todos</option>}
                {sellers.map((seller) => (
                  <option key={seller.id} value={seller.id}>
                    {formatUserLabel(seller)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {inventories.length > 1 && (
            <label>
              <span className={LABEL_CLASS}>Inventario</span>
              <select
                className={INPUT_CLASS}
                value={inventoryId}
                onChange={(event) => {
                  setInventoryId(event.target.value);
                  resetCount();
                }}
              >
                {inventories.map((inventory) => (
                  <option key={inventory.id} value={inventory.id}>
                    {inventory.label}
                    {inventory.isReseller ? ' (revendedor)' : ' (propio)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" className={PRIMARY_BUTTON_CLASS}>
            <Download className="h-4 w-4" />
            {isPending ? 'Generando...' : 'Descargar PDF'}
          </button>
        </div>

        <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-sm font-semibold text-slate-900">Conteo del inventario (opcional)</p>
          <p className="text-xs text-slate-600">
            Escribe lo que tienes ahora de cada producto. El informe resta lo vendido al stock inicial, y lo que falta
            contra tu conteo es lo que saco el vendedor: se cobra al precio real del catalogo y se suma al total a
            entregar. El conteo se toma como el de la fecha &quot;Hasta&quot;. Los vacios no se cuentan.
          </p>
          {!countOwnerId ? (
            <p className="text-xs text-slate-500">Elige un vendedor para poder contar su inventario.</p>
          ) : !countProducts ? (
            <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={isLoadingProducts} onClick={handleLoadProducts}>
              {isLoadingProducts ? 'Cargando...' : 'Contar inventario'}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full table-fixed border-collapse text-sm">
                  <thead className="sticky top-0 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-zinc-900">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Producto</th>
                      <th className="w-16 px-2 py-1.5 text-right font-medium">Sistema</th>
                      <th className="w-20 px-2 py-1.5 text-right font-medium">Tengo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {countProducts.map((product) => (
                      <tr key={product.inventoryItemId} className="border-t border-zinc-200 dark:border-zinc-800">
                        <td className="break-words px-2 py-1.5 text-slate-900">
                          {formatProductLabel(product)}
                          <span className="block text-[11px] text-slate-500">{product.owner}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-slate-600">{product.stock}</td>
                        <td className="px-2 py-1">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label={`Cantidad que tengo de ${product.name}`}
                            value={counts[product.inventoryItemId] ?? ''}
                            onChange={(event) => setCounts((current) => ({ ...current, [product.inventoryItemId]: event.target.value }))}
                            className={`${INPUT_CLASS} text-right tabular-nums`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={resetCount}>
                Quitar conteo
              </button>
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-sm font-semibold text-slate-900">Iniciar nueva semana</p>
          <p className="text-xs text-slate-600">
            Cuando ya tengas el reporte, empieza de cero: aparece el stock que quedo (lo que contaste arriba o, si no
            contaste, el del sistema). Corrige lo que haga falta y confirma: se borran las ventas y los movimientos
            anteriores y ese stock pasa a ser el stock inicial de la nueva semana.
          </p>
          {!reportSellerId ? (
            <p className="text-xs text-slate-500">Elige un vendedor para iniciar su nueva semana.</p>
          ) : !weekProducts ? (
            <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={isLoadingWeek} onClick={handleLoadWeek}>
              {isLoadingWeek ? 'Cargando...' : 'Iniciar nueva semana'}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full table-fixed border-collapse text-sm">
                  <thead className="sticky top-0 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-zinc-900">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Producto</th>
                      <th className="w-16 px-2 py-1.5 text-right font-medium">Sistema</th>
                      <th className="w-24 px-2 py-1.5 text-right font-medium">Empieza con</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weekProducts.map((product) => (
                      <tr key={product.inventoryItemId} className="border-t border-zinc-200 dark:border-zinc-800">
                        <td className="break-words px-2 py-1.5 text-slate-900">
                          {formatProductLabel(product)}
                          <span className="block text-[11px] text-slate-500">{product.owner}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-slate-600">{product.stock}</td>
                        <td className="px-2 py-1">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            aria-label={`Stock inicial de ${product.name}`}
                            value={weekValues[product.inventoryItemId] ?? ''}
                            onChange={(event) => setWeekValues((current) => ({ ...current, [product.inventoryItemId]: event.target.value }))}
                            className={`${INPUT_CLASS} text-right tabular-nums`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={handleStartWeek}>
                  {isPending ? 'Guardando...' : 'Confirmar y empezar nueva semana'}
                </button>
                <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => setWeekProducts(null)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </fieldset>
    </form>
  );
}
