import type { CartLine, OptionGroup, Product, SelectedOption } from './types';

/** Opciones elegidas por grupo: id del grupo -> ids de las opciones. */
export type Selection = Record<string, string[]>;

export const hasOptions = (product: Product) => (product.optionGroups?.length ?? 0) > 0;

export function buildLineKey(productId: string, options: SelectedOption[], notes: string): string {
  const optionIds = options.map((option) => `${option.groupId}:${option.choiceId}`).sort();
  return [productId, optionIds.join(','), notes.trim().toLowerCase()].join('|');
}

export function toSelectedOptions(groups: OptionGroup[], selection: Selection): SelectedOption[] {
  return groups.flatMap((group) =>
    group.choices
      .filter((choice) => selection[group.id]?.includes(choice.id))
      .map((choice) => ({
        groupId: group.id,
        groupName: group.name,
        choiceId: choice.id,
        name: choice.name,
        priceDelta: choice.priceDelta,
      })),
  );
}

export const getUnitPrice = (product: Product, options: SelectedOption[]) =>
  product.price + options.reduce((sum, option) => sum + option.priceDelta, 0);

export const getLineTotal = (line: CartLine) => line.unitPrice * line.quantity;

export const getSubtotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + getLineTotal(line), 0);

export const getItemCount = (lines: CartLine[]) => lines.reduce((sum, line) => sum + line.quantity, 0);

/** Grupos obligatorios que todavia no tienen una opcion elegida. */
export const getMissingGroups = (groups: OptionGroup[], selection: Selection) =>
  groups.filter((group) => group.required && (selection[group.id]?.length ?? 0) === 0);

export function buildLine(
  product: Product,
  quantity: number,
  options: SelectedOption[] = [],
  notes = '',
): CartLine {
  const cleanNotes = notes.trim();

  return {
    key: buildLineKey(product.id, options, cleanNotes),
    product,
    quantity,
    options,
    notes: cleanNotes,
    unitPrice: getUnitPrice(product, options),
  };
}
