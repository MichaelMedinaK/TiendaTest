import type { OptionGroup, Product } from './types';

export const DELIVERY_FEE = 4;

const SAUCE_GROUP: OptionGroup = {
  id: 'salsa',
  name: 'Salsa',
  required: true,
  maxSelect: 1,
  choices: [
    { id: 'guacamole', name: 'Guacamole', priceDelta: 0 },
    { id: 'ajiamarillo', name: 'Ají amarillo', priceDelta: 0 },
    { id: 'rocoto', name: 'Rocoto', priceDelta: 0 },
    { id: 'tartara', name: 'Tártara', priceDelta: 0 },
  ],
};

const EXTRAS_GROUP: OptionGroup = {
  id: 'extras',
  name: 'Extras',
  required: false,
  maxSelect: 3,
  choices: [
    { id: 'salsa-extra', name: 'Salsa extra', priceDelta: 1.5 },
    { id: 'papas', name: 'Porción de papas', priceDelta: 5 },
    { id: 'queso-fundido', name: 'Queso fundido', priceDelta: 3.5 },
  ],
};

const DRINK_GROUP: OptionGroup = {
  id: 'bebida',
  name: 'Bebida del combo',
  required: true,
  maxSelect: 1,
  choices: [
    { id: 'inca', name: 'Inca Kola 500 ml', priceDelta: 0 },
    { id: 'coca', name: 'Coca-Cola 500 ml', priceDelta: 0 },
    { id: 'chicha', name: 'Chicha morada 500 ml', priceDelta: 1 },
  ],
};

export const MOCK_PRODUCTS: Product[] = [
  {
    id: 'teq-jq-12',
    name: 'Tequeños de Jamón y Queso x12',
    description: 'Doce tequeños crocantes rellenos de jamón y queso. Incluye una salsa a elección.',
    price: 24,
    category: 'TEQUENOS',
    bestSeller: true,
    optionGroups: [SAUCE_GROUP, EXTRAS_GROUP],
  },
  {
    id: 'teq-jq-24',
    name: 'Tequeños de Jamón y Queso x24',
    description: 'Veinticuatro tequeños para compartir. Incluye dos salsas.',
    price: 44,
    category: 'TEQUENOS',
    optionGroups: [SAUCE_GROUP, EXTRAS_GROUP],
  },
  {
    id: 'teq-queso-12',
    name: 'Tequeños de Queso x12',
    description: 'Clásicos de queso, masa fina y dorada. Perfectos para picar.',
    price: 21,
    category: 'TEQUENOS',
    bestSeller: true,
    optionGroups: [SAUCE_GROUP],
  },
  {
    id: 'teq-pollo-12',
    name: 'Tequeños de Pollo y Queso x12',
    description: 'Relleno cremoso de pollo deshilachado con queso.',
    price: 26,
    category: 'TEQUENOS',
    soldOut: true,
    optionGroups: [SAUCE_GROUP],
  },
  {
    id: 'teq-mini-30',
    name: 'Mini tequeños x30',
    description: 'Bocados pequeños de queso, ideales para reuniones.',
    price: 32,
    category: 'TEQUENOS',
  },
  {
    id: 'combo-duo',
    name: 'Combo Dúo',
    description: '12 tequeños de jamón y queso + 2 bebidas de 500 ml + una salsa.',
    price: 42,
    category: 'COMBOS',
    bestSeller: true,
    optionGroups: [SAUCE_GROUP, DRINK_GROUP],
  },
  {
    id: 'combo-fiesta',
    name: 'Combo Fiesta',
    description: '36 tequeños surtidos + 4 bebidas + tres salsas. Rinde para 6 personas.',
    price: 98,
    category: 'COMBOS',
    optionGroups: [DRINK_GROUP],
  },
  {
    id: 'combo-solo',
    name: 'Combo Individual',
    description: '6 tequeños de queso + 1 bebida de 500 ml.',
    price: 19,
    category: 'COMBOS',
    optionGroups: [SAUCE_GROUP, DRINK_GROUP],
  },
  {
    id: 'beb-inca',
    name: 'Inca Kola 500 ml',
    description: 'Botella personal bien fría.',
    price: 4.5,
    category: 'BEBIDAS',
  },
  {
    id: 'beb-coca',
    name: 'Coca-Cola 500 ml',
    description: 'Botella personal bien fría.',
    price: 4.5,
    category: 'BEBIDAS',
  },
  {
    id: 'beb-chicha',
    name: 'Chicha morada 1 L',
    description: 'Hecha en casa con maíz morado, piña y canela.',
    price: 12,
    category: 'BEBIDAS',
    bestSeller: true,
  },
  {
    id: 'beb-agua',
    name: 'Agua sin gas 625 ml',
    description: 'Botella individual.',
    price: 3,
    category: 'BEBIDAS',
  },
  {
    id: 'dul-alfajor',
    name: 'Alfajores de manjar x6',
    description: 'Seis alfajores rellenos de manjar blanco y coco rallado.',
    price: 18,
    category: 'DULCES',
  },
  {
    id: 'dul-brownie',
    name: 'Brownie con helado',
    description: 'Brownie tibio de chocolate con una bola de helado de vainilla.',
    price: 15,
    category: 'DULCES',
    soldOut: true,
  },
];
