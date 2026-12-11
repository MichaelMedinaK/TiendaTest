'use client';

import { Download } from 'lucide-react';
import { useTransition } from 'react';

import { downloadDeliveryLabel } from '@/actions/delivery-labels';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { downloadPdf } from '@/lib/download-pdf';

export function DeliveryLabel({ orderId }: { orderId: string }) {
  const [pending, startTransition] = useTransition();
  const toast = useFeedback();

  return (
    <button
      type="button"
      disabled={pending}
      className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
      onClick={() => startTransition(async () => {
        const result = await downloadDeliveryLabel(orderId);
        if (!result.success) return toast.error(result.error);
        downloadPdf(result.data.filename, result.data.pdf);
      })}
    >
      <Download className="h-3.5 w-3.5" />
      {pending ? 'Generando...' : 'Descargar etiqueta'}
    </button>
  );
}
