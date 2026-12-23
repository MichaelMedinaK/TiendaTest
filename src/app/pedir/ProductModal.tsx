'use client';

import { Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatCurrency } from '@/lib/format';

import { type Selection, buildLine, getMissingGroups, getUnitPrice, toSelectedOptions } from './cart';
import { ProductImage } from './ProductImage';
import { QuantityStepper } from './QuantityStepper';
import type { CartLine, OptionGroup, Product } from './types';

const NOTES_MAX_LENGTH = 140;

interface ProductModalProps {
  product: Product;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}

/** Detalle del producto: bottom-sheet en celular y modal centrado en escritorio. Se monta con `key` para reiniciar sus campos. */
export function ProductModal({ product, onClose, onAdd }: ProductModalProps) {
  const groups = product.optionGroups ?? [];
  const [selection, setSelection] = useState<Selection>({});
  const [notes, setNotes] = useState('');
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const options = toSelectedOptions(groups, selection);
  const unitPrice = getUnitPrice(product, options);
  const missingGroups = getMissingGroups(groups, selection);
  const canAdd = !product.soldOut && missingGroups.length === 0;

  const toggleChoice = (group: OptionGroup, choiceId: string) =>
    setSelection((current) => {
      const chosen = current[group.id] ?? [];

      if (group.maxSelect === 1) {
        return { ...current, [group.id]: chosen[0] === choiceId && !group.required ? [] : [choiceId] };
      }

      if (chosen.includes(choiceId)) {
        return { ...current, [group.id]: chosen.filter((id) => id !== choiceId) };
      }

      return chosen.length >= group.maxSelect ? current : { ...current, [group.id]: [...chosen, choiceId] };
    });

  const handleAdd = () => {
    if (!canAdd) return;
    onAdd(buildLine(product, quantity, options, notes));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={product.name}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#181B20] shadow-2xl md:max-w-lg md:rounded-3xl"
      >
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-gray-950/70 text-gray-200 backdrop-blur transition hover:bg-gray-950"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex-1 overflow-y-auto">
          <ProductImage product={product} className="aspect-[4/3] w-full" />

          <div className="space-y-5 p-4 sm:p-5">
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-gray-100">{product.name}</h2>
              <p className="text-sm leading-relaxed text-gray-400">{product.description}</p>
              <p className="text-2xl font-bold tabular-nums text-amber-400">{formatCurrency(product.price)}</p>
            </div>

            {groups.map((group) => {
              const chosen = selection[group.id] ?? [];

              return (
                <fieldset key={group.id} className="space-y-2">
                  <legend className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-gray-100">
                      {group.name}
                      {group.maxSelect > 1 && (
                        <span className="ml-1.5 text-xs font-normal text-gray-500">(hasta {group.maxSelect})</span>
                      )}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        group.required ? 'bg-amber-500/15 text-amber-400' : 'bg-white/5 text-gray-400'
                      }`}
                    >
                      {group.required ? 'Obligatorio' : 'Opcional'}
                    </span>
                  </legend>

                  <div className="space-y-1.5">
                    {group.choices.map((choice) => {
                      const isChosen = chosen.includes(choice.id);
                      const isSingle = group.maxSelect === 1;

                      return (
                        <button
                          key={choice.id}
                          type="button"
                          role={isSingle ? 'radio' : 'checkbox'}
                          aria-checked={isChosen}
                          onClick={() => toggleChoice(group, choice.id)}
                          className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm transition ${
                            isChosen
                              ? 'border-amber-500/60 bg-amber-500/10 text-gray-100'
                              : 'border-white/10 bg-white/[0.02] text-gray-300 hover:border-white/20'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center border ${
                                isSingle ? 'rounded-full' : 'rounded-md'
                              } ${isChosen ? 'border-amber-500 bg-amber-500 text-gray-950' : 'border-white/20'}`}
                            >
                              {isChosen && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                            </span>
                            {choice.name}
                          </span>
                          {choice.priceDelta > 0 && (
                            <span className="text-xs tabular-nums text-gray-400">+ {formatCurrency(choice.priceDelta)}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}

            <label className="block space-y-2">
              <span className="flex items-center justify-between text-sm font-semibold text-gray-100">
                Notas para la cocina
                <span className="text-xs font-normal tabular-nums text-gray-500">
                  {notes.length}/{NOTES_MAX_LENGTH}
                </span>
              </span>
              <textarea
                rows={2}
                maxLength={NOTES_MAX_LENGTH}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ej.: sin salsa, bien dorados"
                className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm text-gray-100 outline-none placeholder:text-gray-500 focus:border-amber-500/60"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2 border-t border-white/10 bg-[#181B20] p-4">
          {missingGroups.length > 0 && (
            <p role="status" className="text-xs text-amber-400">
              Elige: {missingGroups.map((group) => group.name).join(', ')}
            </p>
          )}
          <div className="flex items-center gap-3">
            <QuantityStepper
              label="Cantidad"
              quantity={quantity}
              onChange={(next) => setQuantity(Math.max(1, next))}
            />
            <button
              type="button"
              disabled={!canAdd}
              onClick={handleAdd}
              className="h-12 flex-1 rounded-xl bg-amber-500 px-4 text-sm font-bold text-gray-950 transition hover:bg-amber-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-gray-500"
            >
              Agregar al pedido — <span className="tabular-nums">{formatCurrency(unitPrice * quantity)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
