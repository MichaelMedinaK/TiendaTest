'use client';

import { ArrowLeft, CheckCircle2, Search, ShoppingBag, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { formatCurrency } from '@/lib/format';
import { matchesSearch } from '@/lib/search-text';

import { buildLine, buildLineKey } from './cart';
import { CartSummary } from './CartSummary';
import { CategoryTabs } from './CategoryTabs';
import { CheckoutForm, validateCustomer } from './CheckoutForm';
import { DELIVERY_FEE, MOCK_PRODUCTS } from './mock-data';
import { ProductCard } from './ProductCard';
import { ProductModal } from './ProductModal';
import type { CategoryId, CustomerForm, Fulfillment, PaymentMethod, Product } from './types';
import { useCart } from './useCart';

type Step = 'cart' | 'checkout' | 'done';

const EMPTY_CUSTOMER: CustomerForm = { name: '', phone: '', street: '', number: '', floor: '', reference: '' };

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: 'efectivo',
  TRANSFER: 'transferencia',
  CARD: 'tarjeta',
};

/** Catalogo + carrito + checkout. Con datos de prueba: confirmar el pedido todavia no lo envia a ningun servidor. */
export function OrderCatalog() {
  const cart = useCart();
  const [category, setCategory] = useState<CategoryId>('ALL');
  const [search, setSearch] = useState('');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [step, setStep] = useState<Step>('cart');
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [fulfillment, setFulfillment] = useState<Fulfillment>('DELIVERY');
  const [payment, setPayment] = useState<PaymentMethod>('CASH');
  const [customer, setCustomer] = useState<CustomerForm>(EMPTY_CUSTOMER);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmedTotal, setConfirmedTotal] = useState(0);
  const panelBodyRef = useRef<HTMLDivElement>(null);

  const products = useMemo(
    () =>
      MOCK_PRODUCTS.filter(
        (product) =>
          (category === 'ALL' || (category === 'BEST' ? product.bestSeller : product.category === category)) &&
          (search.trim() === '' || matchesSearch(search, product.name, product.description)),
      ),
    [category, search],
  );

  const quantityByKey = useMemo(() => new Map(cart.lines.map((line) => [line.key, line.quantity])), [cart.lines]);
  const totalByProduct = useMemo(() => {
    const totals = new Map<string, number>();
    cart.lines.forEach((line) => totals.set(line.product.id, (totals.get(line.product.id) ?? 0) + line.quantity));
    return totals;
  }, [cart.lines]);

  const shipping = fulfillment === 'DELIVERY' ? DELIVERY_FEE : 0;
  const total = cart.subtotal + shipping;
  const errors = showErrors ? validateCustomer(customer, fulfillment) : {};
  const panelTitle = step === 'checkout' ? 'Confirmar pedido' : step === 'done' ? 'Pedido enviado' : 'Mi pedido';

  // Tocar el catalogo despues de confirmar arranca un pedido nuevo.
  const startNewOrderIfDone = () => step === 'done' && setStep('cart');

  const handleQuickAdd = (product: Product) => {
    startNewOrderIfDone();
    cart.addLine(buildLine(product, 1));
  };

  const handleQuantityChange = (product: Product, quantity: number) =>
    cart.setQuantity(buildLineKey(product.id, [], ''), quantity);

  const handleConfirm = () => {
    const found = validateCustomer(customer, fulfillment);
    setShowErrors(true);

    if (Object.keys(found).length > 0) {
      requestAnimationFrame(() =>
        panelBodyRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
      return;
    }

    setConfirmedTotal(total);
    cart.clear();
    setShowErrors(false);
    setStep('done');
  };

  const handleNewOrder = () => {
    setStep('cart');
    setIsPanelOpen(false);
  };

  const isFloatingBarVisible = cart.itemCount > 0 && !isPanelOpen && activeProduct === null;

  return (
    <div className="min-h-screen bg-[#0F1115] text-gray-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0F1115]/95 backdrop-blur">
        <div className="mx-auto max-w-7xl space-y-3 px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-xl font-extrabold tracking-tight text-gray-100">
              Ondulados<span className="text-amber-400">.</span>
            </h1>
            <div className="relative w-full sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
              <input
                type="search"
                aria-label="Buscar productos"
                placeholder="Buscar tequeños, combos, bebidas..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-11 w-full rounded-xl border border-white/10 bg-[#181B20] pl-9 pr-3 text-base text-gray-100 outline-none placeholder:text-gray-500 focus:border-amber-500/60 sm:text-sm"
              />
            </div>
          </div>
          <CategoryTabs active={category} onChange={setCategory} />
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-5 pb-28 lg:grid-cols-[minmax(0,1fr)_24rem] lg:pb-8">
        <main>
          {products.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#181B20] px-4 py-16 text-center">
              <Search className="h-8 w-8 text-gray-600" strokeWidth={1.5} />
              <p className="text-sm text-gray-400">No encontramos productos con ese filtro.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategory('ALL');
                }}
                className="h-10 rounded-xl border border-white/10 px-4 text-sm font-medium text-gray-200 transition hover:bg-white/5"
              >
                Ver todo el catálogo
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  quantity={quantityByKey.get(buildLineKey(product.id, [], '')) ?? 0}
                  totalInCart={totalByProduct.get(product.id) ?? 0}
                  onOpen={setActiveProduct}
                  onQuickAdd={handleQuickAdd}
                  onQuantityChange={handleQuantityChange}
                />
              ))}
            </div>
          )}
        </main>

        {isPanelOpen && (
          <div className="fixed inset-0 z-40 bg-black/70 lg:hidden" onClick={() => setIsPanelOpen(false)} aria-hidden="true" />
        )}

        <aside
          aria-label="Resumen del pedido"
          className={`fixed inset-x-0 bottom-0 z-40 max-h-[90dvh] flex-col rounded-t-3xl border border-white/10 bg-[#181B20] shadow-2xl lg:sticky lg:top-32 lg:z-auto lg:max-h-[calc(100dvh-9rem)] lg:self-start lg:rounded-2xl lg:shadow-none ${
            isPanelOpen ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
            {step === 'checkout' && (
              <button
                type="button"
                aria-label="Volver al carrito"
                onClick={() => setStep('cart')}
                className="-ml-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-300 transition hover:bg-white/5"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <h2 className="flex-1 text-base font-bold text-gray-100">
              {panelTitle}
              {step === 'cart' && cart.itemCount > 0 && (
                <span className="ml-2 text-sm font-normal tabular-nums text-gray-400">({cart.itemCount})</span>
              )}
            </h2>
            <button
              type="button"
              aria-label="Cerrar pedido"
              onClick={() => setIsPanelOpen(false)}
              className="-mr-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-300 transition hover:bg-white/5 lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={panelBodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {step === 'cart' && (
              <CartSummary lines={cart.lines} onQuantityChange={cart.setQuantity} onRemove={cart.removeLine} />
            )}

            {step === 'checkout' && (
              <CheckoutForm
                fulfillment={fulfillment}
                onFulfillmentChange={setFulfillment}
                payment={payment}
                onPaymentChange={setPayment}
                customer={customer}
                onCustomerChange={(field, value) => setCustomer((current) => ({ ...current, [field]: value }))}
                errors={errors}
                subtotal={cart.subtotal}
                shipping={shipping}
                total={total}
                onConfirm={handleConfirm}
              />
            )}

            {step === 'done' && (
              <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
                <CheckCircle2 className="h-12 w-12 text-amber-400" strokeWidth={1.5} />
                <p className="text-lg font-bold text-gray-100">¡Gracias, {customer.name.trim().split(' ')[0]}!</p>
                <p className="text-sm text-gray-400">
                  Recibimos tu pedido por{' '}
                  <span className="font-semibold tabular-nums text-amber-400">{formatCurrency(confirmedTotal)}</span>.{' '}
                  {fulfillment === 'DELIVERY'
                    ? 'Te lo llevamos a la dirección indicada'
                    : 'Pasa a retirarlo por el local'}{' '}
                  y pagas con {PAYMENT_LABELS[payment]}.
                </p>
                <button
                  type="button"
                  onClick={handleNewOrder}
                  className="mt-2 h-11 rounded-xl border border-white/10 px-5 text-sm font-medium text-gray-200 transition hover:bg-white/5"
                >
                  Hacer otro pedido
                </button>
              </div>
            )}
          </div>

          {step === 'cart' && cart.lines.length > 0 && (
            <div className="space-y-3 border-t border-white/10 p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-gray-400">Subtotal</span>
                <span className="text-xl font-bold tabular-nums text-amber-400">{formatCurrency(cart.subtotal)}</span>
              </div>
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="h-12 w-full rounded-xl bg-amber-500 text-sm font-bold text-gray-950 transition hover:bg-amber-400 active:scale-[0.98]"
              >
                Continuar con el pedido
              </button>
            </div>
          )}
        </aside>
      </div>

      {isFloatingBarVisible && (
        <button
          type="button"
          onClick={() => {
            startNewOrderIfDone();
            setIsPanelOpen(true);
          }}
          className="fixed inset-x-4 bottom-4 z-30 mx-auto flex h-14 max-w-md items-center justify-between rounded-2xl bg-amber-500 px-5 text-gray-950 shadow-xl shadow-black/40 transition active:scale-[0.98] lg:hidden"
        >
          <span className="flex items-center gap-2 text-sm font-bold">
            <ShoppingBag className="h-5 w-5" />
            <span className="tabular-nums">{cart.itemCount}</span> Ver mi pedido
          </span>
          <span className="text-base font-extrabold tabular-nums">{formatCurrency(cart.subtotal)}</span>
        </button>
      )}

      {activeProduct && (
        <ProductModal
          key={activeProduct.id}
          product={activeProduct}
          onClose={() => setActiveProduct(null)}
          onAdd={(line) => {
            startNewOrderIfDone();
            cart.addLine(line);
          }}
        />
      )}
    </div>
  );
}
