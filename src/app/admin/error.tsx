'use client';

import { useEffect } from 'react';

import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { PRIMARY_BUTTON_CLASS } from '@/components/ui/styles';

/** Falla al cargar una pagina del panel. `digest` es el codigo con el que Next registra el error en el log del servidor. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <section className="space-y-4">
      <FeedbackMessage
        tone="error"
        message={`No se pudo cargar esta pagina.${
          error.digest ? ` Si el problema continua, avisa a soporte con el codigo ${error.digest}` : ''
        }`}
      />
      <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={reset}>
        Reintentar
      </button>
    </section>
  );
}
