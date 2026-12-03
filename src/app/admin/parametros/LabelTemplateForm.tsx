'use client';

import { useTransition } from 'react';

import { installDeliveryLabelTemplate } from '@/actions/delivery-labels';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import { CARD_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS } from '@/components/ui/styles';

export function LabelTemplateForm() {
  const toast = useFeedback();
  const [pending, startTransition] = useTransition();

  return (
    <form className={`${CARD_CLASS} max-w-2xl space-y-3`} onSubmit={(event) => {
      event.preventDefault();
      const file = new FormData(event.currentTarget).get('source');
      startTransition(async () => {
        if (!(file instanceof File) || file.size > 5_000_000) return toast.error('Selecciona el PDF original etiquetas_20-Nov.pdf');
        if (!crypto.subtle) return toast.error('Abre la tienda por HTTPS o localhost para verificar la plantilla');
        const form = new FormData();
        try {
          const source = await file.arrayBuffer();
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', source));
          const hash = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('');
          if (hash !== '318aa887f8767ea6f8b8e9c8c4132c8a641b553f131d52d6876d520fde7fad30') {
            return toast.error('Selecciona el PDF original etiquetas_20-Nov.pdf');
          }
          const { prepareDeliveryLabelTemplate } = await import('@/lib/delivery-label-template');
          const template = await prepareDeliveryLabelTemplate(source);
          form.set('template', new Blob([new Uint8Array(template)], { type: 'application/pdf' }), 'plantilla.pdf');
        } catch {
          return toast.error('No se pudo preparar la etiqueta. Vuelve a seleccionar el PDF original');
        }
        const result = await installDeliveryLabelTemplate(form);
        if (!result.success) return toast.error(result.error);
        toast.success('Plantilla lista para descargar etiquetas desde Entregas');
      });
    }}>
      <h2 className="text-lg font-semibold">Etiqueta de envio</h2>
      <p className="text-sm text-slate-500">Carga el ejemplo una sola vez para toda la tienda. Solo se guarda la primera pagina, sin la direccion original.</p>
      <label className={LABEL_CLASS}>
        PDF original (etiquetas_20-Nov.pdf)
        <input type="file" name="source" accept="application/pdf,.pdf" required disabled={pending} className={INPUT_CLASS} />
      </label>
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON_CLASS}>{pending ? 'Preparando...' : 'Guardar plantilla'}</button>
    </form>
  );
}
