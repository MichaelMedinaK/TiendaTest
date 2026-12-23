export type CategoryId = 'ALL' | 'BEST' | 'TEQUENOS' | 'COMBOS' | 'BEBIDAS' | 'DULCES';

export type ProductCategory = Exclude<CategoryId, 'ALL' | 'BEST'>;

export interface OptionChoice {
  id: string;
  name: string;
  /** Recargo (o 0) que suma al precio unitario. */
  priceDelta: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  required: boolean;
  /** Cantidad maxima de opciones elegibles (1 = seleccion unica). */
  maxSelect: number;
  choices: OptionChoice[];
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: ProductCategory;
  imageUrl?: string;
  bestSeller?: boolean;
  soldOut?: boolean;
  optionGroups?: OptionGroup[];
}

export interface SelectedOption {
  groupId: string;
  groupName: string;
  choiceId: string;
  name: string;
  priceDelta: number;
}

export interface CartLine {
  /** Producto + opciones + notas: dos configuraciones distintas del mismo producto son lineas aparte. */
  key: string;
  product: Product;
  quantity: number;
  options: SelectedOption[];
  notes: string;
  unitPrice: number;
}

export type Fulfillment = 'DELIVERY' | 'PICKUP';

export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CARD';

export interface CustomerForm {
  name: string;
  phone: string;
  street: string;
  number: string;
  floor: string;
  reference: string;
}
