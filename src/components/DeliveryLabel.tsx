'use client';

import { Download } from 'lucide-react';
import { useTransition } from 'react';

import { downloadDeliveryLabel } from '@/actions/delivery-labels';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { downloadPdf } from '@/lib/download-pdf';

export function DeliveryLabel({ orderId }: { orderId: string }) {
  const [pending, startTransition] = useTransition();
  const toast = useFeedback();

  return (
    <button
      type="button"
      disabled={pending}
      className={SECONDARY_BUTTON_CLASS}
      onClick={() => startTransition(async () => {
        const result = await downloadDeliveryLabel(orderId);
        if (!result.success) return toast.error(result.error);
        downloadPdf(result.data.filename, result.data.pdf);
      })}
    >
      <Download className="h-4 w-4" />
      {pending ? 'Generando...' : 'Descargar etiqueta'}
    </button>
  );
}
