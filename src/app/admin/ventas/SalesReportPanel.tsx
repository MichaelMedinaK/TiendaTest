'use client';

import { Download, X } from 'lucide-react';
import { type FormEvent, useState, useTransition } from 'react';

import { generateSalesClosingPdf } from '@/actions/reports';
import type { InventoryOwner } from '@/actions/products';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { CARD_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { formatUserLabel, getStoreDayKey } from '@/lib/format';

interface SalesReportPanelProps {
  /** Vendedores entre los que elegir; solo se muestra el selector si hay mas de uno (administrador). */
  sellers: InventoryOwner[];
  /** Rango ya elegido en el historial: es el punto de partida del reporte. */
  initialRange: { from: string; to: string } | null;
  onClose: () => void;
}

const day = (offset: number) => getStoreDayKey(offset);

const PRESETS = [
  { label: 'Hoy', from: () => day(0), to: () => day(0) },
  { label: 'Ayer', from: () => day(-1), to: () => day(-1) },
  { label: 'Ultimos 7 dias', from: () => day(-6), to: () => day(0) },
  { label: 'Este mes', from: () => `${day(0).slice(0, 8)}01`, to: () => day(0) },
  { label: 'Todo', from: () => '', to: () => '' },
];

const CHIP_CLASS = 'rounded-full border px-3 py-1 text-xs font-medium transition';

function downloadPdf(filename: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Se libera despues para no cortar la descarga en navegadores que la inician de forma asincrona.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reporte de ventas por fechas en PDF: efectivo, deliverys, total a entregar, productos que salieron y pedidos. */
export function SalesReportPanel({ sellers, initialRange, onClose }: SalesReportPanelProps) {
  const toast = useFeedback();
  const [from, setFrom] = useState(initialRange?.from ?? day(0));
  const [to, setTo] = useState(initialRange?.to ?? day(0));
  const [sellerId, setSellerId] = useState('');
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    startTransition(async () => {
      const result = await generateSalesClosingPdf(sellerId || undefined, { from, to });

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
            Efectivo recibido, deliverys hechos, total a entregar al tendero, productos que salieron del stock y el
            detalle de los pedidos del periodo.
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
              <select className={INPUT_CLASS} value={sellerId} onChange={(event) => setSellerId(event.target.value)}>
                <option value="">Todos</option>
                {sellers.map((seller) => (
                  <option key={seller.id} value={seller.id}>
                    {formatUserLabel(seller)}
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
      </fieldset>
    </form>
  );
}
