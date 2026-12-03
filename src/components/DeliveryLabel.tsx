'use client';

import { useState, useTransition } from 'react';

import { downloadDeliveryLabel } from '@/actions/delivery-labels';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '@/components/ui/styles';
import { downloadPdf } from '@/lib/download-pdf';

export function DeliveryLabel({ orderId, address }: { orderId: string; address: string | null }) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const toast = useFeedback();

  if (!editing) {
    return <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => setEditing(true)}>Descargar etiqueta</button>;
  }

  return (
    <form className="space-y-2 text-sm font-normal" onSubmit={(event) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get('address');
      if (typeof value !== 'string') return toast.error('Falta la direccion de la etiqueta');
      startTransition(async () => {
        const result = await downloadDeliveryLabel(orderId, value);
        if (!result.success) return toast.error(result.error);
        downloadPdf(result.data.filename, result.data.pdf);
        setEditing(false);
      });
    }}>
      <label className={LABEL_CLASS}>
        Direccion en la etiqueta
        <textarea name="address" defaultValue={address ?? ''} required maxLength={500} disabled={pending} className={INPUT_CLASS} />
      </label>
      <p className="text-xs text-slate-500">Solo cambia la direccion impresa. El pedido no se modifica y el QR sigue siendo el del ejemplo.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON_CLASS}>{pending ? 'Generando...' : 'Descargar PDF'}</button>
        <button type="button" disabled={pending} className={SECONDARY_BUTTON_CLASS} onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    </form>
  );
}
