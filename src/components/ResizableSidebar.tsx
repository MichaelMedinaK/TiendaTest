'use client';

import { useEffect, useRef, useState } from 'react';

const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 200;
const MAX_WIDTH = 420;
const KEYBOARD_STEP = 16;
const STORAGE_KEY = 'tienda:sidebar-width';

const clampWidth = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));

/** Menu lateral (solo escritorio) cuyo ancho se cambia arrastrando el borde derecho; el ancho se recuerda en el navegador. */
export function ResizableSidebar({ children }: { children: React.ReactNode }) {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [isDragging, setIsDragging] = useState(false);
  const widthRef = useRef(DEFAULT_WIDTH);

  const applyWidth = (next: number) => {
    const clamped = clampWidth(next);
    widthRef.current = clamped;
    setWidth(clamped);
  };

  const persistWidth = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(widthRef.current));
    } catch {
      // Sin almacenamiento disponible: el ancho solo dura la visita.
    }
  };

  // El ancho guardado se lee tras montar para no desajustar el HTML que genera el servidor.
  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(STORAGE_KEY));
      if (Number.isFinite(stored) && stored > 0) applyWidth(stored);
    } catch {
      // Ignorado: se usa el ancho por defecto.
    }
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const left = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    applyWidth(event.clientX - left);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setIsDragging(false);
    persistWidth();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    applyWidth(widthRef.current + (event.key === 'ArrowRight' ? KEYBOARD_STEP : -KEYBOARD_STEP));
    persistWidth();
  };

  const handleReset = () => {
    applyWidth(DEFAULT_WIDTH);
    persistWidth();
  };

  return (
    <aside
      style={{ width }}
      className="relative hidden shrink-0 flex-col justify-between border-r border-zinc-200 bg-white p-4 md:flex dark:border-zinc-800 dark:bg-zinc-900/50 print:hidden"
    >
      {children}

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Cambiar el ancho del menu"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        title="Arrastra para cambiar el ancho (doble clic: restablecer)"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        onDoubleClick={handleReset}
        className={`absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none transition-colors hover:bg-indigo-500/40 focus-visible:bg-indigo-500/60 ${
          isDragging ? 'bg-indigo-500/60' : ''
        }`}
      />
    </aside>
  );
}
