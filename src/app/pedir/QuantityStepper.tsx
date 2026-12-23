import { Minus, Plus } from 'lucide-react';

interface QuantityStepperProps {
  quantity: number;
  onChange: (quantity: number) => void;
  label: string;
  size?: 'md' | 'sm';
}

/** Selector `- [cantidad] +`; al bajar de 1 avisa con 0 para que quien lo usa decida quitar el item. */
export function QuantityStepper({ quantity, onChange, label, size = 'md' }: QuantityStepperProps) {
  const buttonSize = size === 'md' ? 'h-10 w-10' : 'h-8 w-8';

  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400"
    >
      <button
        type="button"
        aria-label="Quitar una unidad"
        className={`${buttonSize} inline-flex items-center justify-center rounded-l-xl transition hover:bg-amber-500/20 active:scale-95`}
        onClick={() => onChange(quantity - 1)}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-8 text-center text-sm font-semibold tabular-nums text-gray-100">{quantity}</span>
      <button
        type="button"
        aria-label="Agregar una unidad"
        className={`${buttonSize} inline-flex items-center justify-center rounded-r-xl transition hover:bg-amber-500/20 active:scale-95`}
        onClick={() => onChange(quantity + 1)}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
