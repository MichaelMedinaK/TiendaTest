'use client';

import { Plus, RefreshCw, Route, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';

import type { DeliveryMethod, DeliveryStatus, OrderKind, PaymentMethod } from '@prisma/client';

import { quoteDelivery } from '@/actions/delivery-quote';
import { type OrderWithItems, createOrder, updateOrder } from '@/actions/orders';
import { type InventoryOwner, type InventoryProduct, getSellableProducts } from '@/actions/products';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import {
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/components/ui/styles';
import { calculateShippingPrice, type ShippingRate } from '@/lib/shipping';
import type { DeliveryLocation } from '@/lib/delivery-location';
import { formatCurrency, formatProductLabel, formatUserLabel, getStoreDayKey } from '@/lib/format';
import {
  DELIVERY_METHOD_LABELS,
  DELIVERY_STATUS_LABELS,
  ORDER_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  toSelectOptions,
} from '@/lib/labels';

import { ProductPicker } from './ProductPicker';

interface OrderLine {
  productId: string;
  quantity: number;
  /** Precio por unidad que se cobra en esta venta; como texto para poder escribirlo con comodidad. */
  unitPrice: string;
  /** El precio se cambio a mano: solo entonces se envia; si no, manda el del catalogo. */
  hasCustomPrice: boolean;
}

interface OrderFormProps {
  /** Productos de todos los inventarios a los que tiene acceso el usuario; se filtran por vendedor. */
  products: InventoryProduct[];
  /** Tarifa del delivery configurada en el servidor, para mostrar el mismo total mientras se escribe. */
  shippingRate: ShippingRate;
  /** Si se recibe, el formulario edita esa venta; si no, registra una nueva. */
  order?: OrderWithItems;
  /** Usuarios a los que el administrador puede asignar la venta (el selector aparece si hay mas de uno). */
  sellers?: InventoryOwner[];
  /** Al registrar: vendedor inicial (el usuario en sesion). */
  currentUserId?: string;
  /** Revendedores del tendero: la venta puede despacharse desde el inventario de uno de ellos. */
  resellers?: InventoryOwner[];
  onFinished?: () => void;
}

const DELIVERY_METHOD_OPTIONS = toSelectOptions(DELIVERY_METHOD_LABELS);
const DEFAULT_DELIVERY_METHOD: DeliveryMethod = 'DELIVERY';
const PAYMENT_METHOD_OPTIONS = toSelectOptions(PAYMENT_METHOD_LABELS);
const DELIVERY_STATUS_OPTIONS = toSelectOptions(DELIVERY_STATUS_LABELS);

const QUICK_DATES = [
  { label: 'Ayer', offset: -1 },
  { label: 'Hoy', offset: 0 },
  { label: 'Manana', offset: 1 },
];

const LAST_MINUTE_OF_DAY = 23 * 60 + 59;
/** Minimo entre recargas automaticas de la lista de productos (la recarga manual no tiene limite). */
const PRODUCTS_REFRESH_INTERVAL_MS = 5000;

/** Suma minutos a una hora "HH:MM" sin pasar de medianoche (el rango horario es de un mismo dia). */
function addMinutesToTime(time: string, minutes: number): string | null {
  const match = /^(\d{2}):(\d{2})/.exec(time);

  if (!match) {
    return null;
  }

  const total = Math.min(Number(match[1]) * 60 + Number(match[2]) + minutes, LAST_MINUTE_OF_DAY);

  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Linea nueva sin producto: se elige buscando por nombre o codigo. */
const createEmptyLine = (): OrderLine => ({
  productId: '',
  quantity: 1,
  unitPrice: '',
  hasCustomPrice: false,
});

/** Al editar, una linea solo queda como precio manual si no coincide con el precio actual del catalogo. */
const createLinesFromOrder = (order: OrderWithItems, products: InventoryProduct[]): OrderLine[] => {
  const inventoryPrices = new Map(
    products.filter((product) => product.ownerId === (order.stockOwnerId ?? order.sellerId)).map((product) => [product.id, product.price]),
  );

  return order.items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    unitPrice: String(item.unitPrice),
    hasCustomPrice: inventoryPrices.get(item.productId) !== item.unitPrice,
  }));
};

export function OrderForm({ products, shippingRate, order, sellers = [], currentUserId, resellers = [], onFinished }: OrderFormProps) {
  const router = useRouter();
  const toast = useFeedback();
  const isEditing = Boolean(order);
  // La venta usa solo el inventario del vendedor asignado o, si la despacha un revendedor, el de ese revendedor.
  const [sellerId, setSellerId] = useState(order?.sellerId ?? currentUserId ?? '');
  // Una venta nueva de un tendero con delivery sale por defecto de su inventario (el primero si tiene varios).
  const [stockOwnerId, setStockOwnerId] = useState(order ? (order.stockOwnerId ?? '') : (resellers[0]?.id ?? ''));
  const inventoryOwnerId = stockOwnerId || sellerId;
  // Lista de productos propia del formulario: se recarga desde el servidor sin tocar lo que ya se escribio en la venta.
  const [catalogProducts, setCatalogProducts] = useState(products);
  const [isRefreshingProducts, setIsRefreshingProducts] = useState(false);
  const lastRefreshAt = useRef(0);
  const sellerProducts = useMemo(
    () => (inventoryOwnerId ? catalogProducts.filter((product) => product.ownerId === inventoryOwnerId) : catalogProducts),
    [catalogProducts, inventoryOwnerId],
  );
  const [lines, setLines] = useState<OrderLine[]>(
    order ? createLinesFromOrder(order, products) : [createEmptyLine()],
  );
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>(order?.deliveryMethod ?? DEFAULT_DELIVERY_METHOD);
  const [distanceKm, setDistanceKm] = useState<string>(order?.distanceKm != null ? String(order.distanceKm) : '');
  const [scheduledDate, setScheduledDate] = useState(order?.scheduledDate?.toISOString().slice(0, 10) ?? '');
  const [scheduledFrom, setScheduledFrom] = useState(order?.scheduledFrom ?? '');
  const [scheduledTo, setScheduledTo] = useState(order?.scheduledTo ?? '');
  const [kind, setKind] = useState<OrderKind>(order?.kind ?? 'SALE');
  const [extraAmount, setExtraAmount] = useState<string>(order?.extraAmount ? String(order.extraAmount) : '');
  const [isPaid, setIsPaid] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isQuoting, startQuoting] = useTransition();
  const addressRef = useRef<HTMLInputElement>(null);
  const [quotedLocation, setQuotedLocation] = useState<{ address: string; location: DeliveryLocation } | null>(
    order?.address && (order.deliveryPostalCode || order.deliveryLocality || order.deliveryNeighborhood)
      ? {
          address: order.address.trim(),
          location: {
            postalCode: order.deliveryPostalCode,
            locality: order.deliveryLocality,
            neighborhood: order.deliveryNeighborhood,
          },
        }
      : null,
  );
  // Un tramite siempre es a domicilio y no lleva productos: solo direccion y monto a cobrar.
  const isErrand = kind === 'ERRAND';
  const isDelivery = isErrand || deliveryMethod === 'DELIVERY';

  const productsById = useMemo(() => new Map(sellerProducts.map((product) => [product.id, product])), [sellerProducts]);

  // Devuelve el error si no se pudo recargar. El aviso automatico se omite si hubo una recarga reciente.
  const refreshProducts = useCallback(async (force: boolean): Promise<string | null> => {
    if (!force && Date.now() - lastRefreshAt.current < PRODUCTS_REFRESH_INTERVAL_MS) {
      return null;
    }

    lastRefreshAt.current = Date.now();
    setIsRefreshingProducts(true);
    const result = await getSellableProducts('ALL');
    setIsRefreshingProducts(false);

    if (!result.success) {
      return result.error;
    }

    setCatalogProducts(result.data);
    return null;
  }, []);

  useEffect(() => {
    setCatalogProducts(products);
  }, [products]);

  // Al abrir el formulario se cargan los productos vigentes: el catalogo pudo cambiar desde que se abrio la pagina.
  useEffect(() => {
    void refreshProducts(true);
  }, [refreshProducts]);

  const handleManualRefresh = async () => {
    const error = await refreshProducts(true);

    if (error) {
      toast.error(error);
    } else {
      toast.success('Productos actualizados');
    }
  };

  // Al editar, las unidades que la venta ya tiene reservadas vuelven a estar disponibles para ella (una cancelada no reserva).
  const reservedByProduct = useMemo(
    () =>
      new Map(
        order && inventoryOwnerId === (order.stockOwnerId ?? order.sellerId) && order.deliveryStatus !== 'CANCELLED'
          ? order.items.map((item) => [item.productId, item.quantity])
          : [],
      ),
    [order, inventoryOwnerId],
  );

  // Al editar, un producto que la venta ya tenia conserva el precio con el que se vendio (hasta que se cambie a mano).
  const agreedPriceByProduct = useMemo(
    () => new Map(order?.items.map((item) => [item.productId, item.unitPrice]) ?? []),
    [order],
  );
  const defaultPriceOf = (product: InventoryProduct) => agreedPriceByProduct.get(product.id) ?? product.price;

  const itemsTotal = lines.reduce((accumulated, line) => accumulated + (Number(line.unitPrice) || 0) * line.quantity, 0);
  // Mismo calculo que el servidor (km x tarifa); el servidor es quien fija el valor definitivo.
  const shippingAmount = isDelivery ? calculateShippingPrice(Number(distanceKm) || 0, shippingRate) : 0;
  const estimatedTotal = (isErrand ? Number(extraAmount) || 0 : itemsTotal) + shippingAmount;

  const updateLine = (index: number, changes: Partial<OrderLine>) => {
    setLines((currentLines) =>
      currentLines.map((line, lineIndex) => (lineIndex === index ? { ...line, ...changes } : line)),
    );
  };

  const removeLine = (index: number) => {
    setLines((currentLines) => currentLines.filter((_, lineIndex) => lineIndex !== index));
  };

  // Al elegir la hora (cualquiera del dia), la ventana de entrega dura lo que indique el parametro; sin hora, se limpia el rango.
  const handleScheduledFromChange = (nextFrom: string) => {
    setScheduledFrom(nextFrom);
    setScheduledTo(addMinutesToTime(nextFrom, shippingRate.slotMinutes) ?? '');
  };

  const handleQuoteDistance = () => {
    startQuoting(async () => {
      const address = (addressRef.current?.value ?? '').trim();
      const result = await quoteDelivery(address);

      if (!result.success) {
        toast.error(result.error);
        return;
      }

      if ((addressRef.current?.value ?? '').trim() !== address) {
        toast.error('La direccion cambio durante el calculo. Vuelve a calcular los kilometros');
        return;
      }

      setDistanceKm(String(result.data.distanceKm));
      setQuotedLocation({ address, location: result.data.location });
      toast.success(`${result.data.distanceKm} km hasta ${result.data.destination}`);
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setFeedback(null);

    const emptyLineIndex = isErrand ? -1 : lines.findIndex((line) => !line.productId);

    if (emptyLineIndex !== -1) {
      setFeedback({
        tone: 'error',
        message: `Elige el producto de la linea ${emptyLineIndex + 1} o quitala antes de registrar`,
      });
      return;
    }

    const address = String(formData.get('address') ?? '');
    const input = {
      reference: String(formData.get('reference') ?? ''),
      sellerId,
      stockOwnerId: stockOwnerId || null,
      kind,
      deliveryMethod: isErrand ? ('DELIVERY' as const) : deliveryMethod,
      address,
      deliveryLocation: isDelivery && quotedLocation?.address === address.trim() ? quotedLocation.location : null,
      scheduledDate: String(formData.get('scheduledDate') ?? ''),
      scheduledFrom: String(formData.get('scheduledFrom') ?? ''),
      scheduledTo,
      distanceKm,
      extraAmount: isErrand ? extraAmount : '',
      paymentMethod: formData.get('paymentMethod') as PaymentMethod,
      // Al crear solo se indica si ya se cobro todo (se registra el cobro por el total); los cobros parciales se
      // registran despues desde Cobros. El envio siempre parte como nuevo.
      isPaid: isEditing ? undefined : isPaid,
      deliveryStatus: isEditing ? (formData.get('deliveryStatus') as DeliveryStatus) : 'PENDING',
      items: isErrand
        ? []
        : lines
            .filter((line) => line.productId)
            // Sin precio manual no se envia ninguno: el servidor cobra el del catalogo.
            .map(({ productId, quantity, unitPrice, hasCustomPrice }) => ({
              productId,
              quantity,
              unitPrice: hasCustomPrice ? unitPrice : undefined,
            })),
    };

    startTransition(async () => {
      const result = order ? await updateOrder(order.id, input) : await createOrder(input);

      if (!result.success) {
        setFeedback({ tone: 'error', message: result.error });
        return;
      }

      if (!order) {
        form.reset();
        setKind('SALE');
        setDeliveryMethod(DEFAULT_DELIVERY_METHOD);
        setDistanceKm('');
        setQuotedLocation(null);
        setExtraAmount('');
        setScheduledDate('');
        setScheduledFrom('');
        setScheduledTo('');
        setIsPaid(false);
        setLines([createEmptyLine()]);
        toast.success(`${isErrand ? 'Tramite' : 'Venta'} registrado por ${formatCurrency(result.data.total)}`);
      } else {
        toast.success(`${isErrand ? 'Tramite' : 'Venta'} actualizado`);
      }

      router.refresh();
      onFinished?.();
    });
  };

  return (
    <form onSubmit={handleSubmit} className={`${CARD_CLASS} space-y-4`}>
      <h2 className="text-lg font-semibold text-slate-900">
        {isEditing ? 'Editar' : 'Registrar nuevo'} {isErrand ? 'tramite' : 'venta'}
      </h2>

      <div role="group" aria-label="Tipo de venta" className="inline-flex rounded-lg border border-slate-200 p-0.5">
        {(['SALE', 'ERRAND'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            onClick={() => setKind(option)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
              kind === option ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {ORDER_KIND_LABELS[option]}
          </button>
        ))}
      </div>
      {isErrand && (
        <p className="text-xs text-slate-500">
          Tramite: alguien va a la direccion a cobrar un monto. No lleva productos ni mueve stock.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {sellers.length > 1 && (
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} htmlFor="sellerId">
              {isEditing ? 'Asignar venta a' : 'Vender desde el inventario de'}
            </label>
            <select
              id="sellerId"
              className={INPUT_CLASS}
              value={sellerId}
              onChange={(event) => {
                setSellerId(event.target.value);
                setLines([createEmptyLine()]);
              }}
            >
              {sellers.map((seller) => (
                <option key={seller.id} value={seller.id}>
                  {formatUserLabel(seller)}
                </option>
              ))}
            </select>
          </div>
        )}

        {resellers.length > 0 && (
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} htmlFor="stockOwnerId">
              Despacha desde el inventario de
            </label>
            <select
              id="stockOwnerId"
              className={INPUT_CLASS}
              value={stockOwnerId}
              onChange={(event) => {
                setStockOwnerId(event.target.value);
                setLines([createEmptyLine()]);
              }}
            >
              <option value="">Mi inventario</option>
              {resellers.map((reseller) => (
                <option key={reseller.id} value={reseller.id}>
                  {formatUserLabel(reseller)} (revendedor)
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              Con un revendedor, la venta queda a tu nombre pero se descuenta su stock y el cobra el efectivo.
            </p>
          </div>
        )}

        <div className="sm:col-span-2">
          <label className={LABEL_CLASS} htmlFor="reference">
            Referencia
          </label>
          <input
            id="reference"
            name="reference"
            required
            maxLength={200}
            defaultValue={order?.reference}
            className={INPUT_CLASS}
            placeholder="Ej. Pedido de Maria - codigo de operacion o nota"
          />
        </div>

        <div className={isErrand ? 'hidden' : ''}>
          <label className={LABEL_CLASS} htmlFor="deliveryMethod">
            Tipo de entrega
          </label>
          <select
            id="deliveryMethod"
            name="deliveryMethod"
            className={INPUT_CLASS}
            value={deliveryMethod}
            onChange={(event) => setDeliveryMethod(event.target.value as DeliveryMethod)}
          >
            {DELIVERY_METHOD_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {/* Oculto (no desmontado) para conservar lo escrito si se vuelve a elegir envio. */}
        <div className={isDelivery ? '' : 'hidden'}>
          <label className={LABEL_CLASS} htmlFor="address">
            Direccion
          </label>
          <input
            id="address"
            name="address"
            ref={addressRef}
            required={isDelivery}
            disabled={!isDelivery}
            maxLength={500}
            defaultValue={order?.address ?? ''}
            onChange={() => setQuotedLocation(null)}
            className={INPUT_CLASS}
            placeholder="Direccion o zona de entrega"
          />
        </div>

        <div className={isDelivery ? '' : 'hidden'}>
          <label className={LABEL_CLASS} htmlFor="distanceKm">
            Kilometros
          </label>
          <input
            id="distanceKm"
            name="distanceKm"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            disabled={!isDelivery}
            value={distanceKm}
            onChange={(event) => setDistanceKm(event.target.value)}
            className={INPUT_CLASS}
            placeholder="Ej. 12.5"
          />
          <button
            type="button"
            className={`${SECONDARY_BUTTON_CLASS} mt-2`}
            disabled={isQuoting}
            onClick={handleQuoteDistance}
          >
            <Route className="h-4 w-4" />
            {isQuoting ? 'Calculando...' : 'Calcular km desde la direccion'}
          </button>
          <p className="mt-1 text-xs text-slate-500">
            {quotedLocation
              ? `Para la etiqueta: CP ${quotedLocation.location.postalCode ?? 'no disponible'}; localidad ${quotedLocation.location.locality ?? 'no disponible'}; barrio ${quotedLocation.location.neighborhood ?? 'no disponible'}.`
              : 'Calcula la direccion para guardar el codigo postal, la localidad y el barrio disponibles para la etiqueta.'}
          </p>
        </div>

        <div className={isDelivery ? '' : 'hidden'}>
          <label className={LABEL_CLASS} htmlFor="shippingPrice">
            Precio de envio (automatico)
          </label>
          <input
            id="shippingPrice"
            type="text"
            readOnly
            disabled={!isDelivery}
            value={formatCurrency(shippingAmount)}
            className={INPUT_CLASS}
          />
          <p className="mt-1 text-xs text-slate-500">
            {distanceKm || 0} km x {formatCurrency(shippingRate.ratePerKm)} por km, redondeado hacia arriba (minimo{' '}
            {formatCurrency(shippingRate.minPrice)})
          </p>
        </div>

        {isErrand && (
        <div>
          <label className={LABEL_CLASS} htmlFor="extraAmount">
            Monto a cobrar
          </label>
          <input
            id="extraAmount"
            type="number"
            inputMode="decimal"
            min={0.01}
            step="any"
            required
            value={extraAmount}
            onChange={(event) => setExtraAmount(event.target.value)}
            className={INPUT_CLASS}
            placeholder="Ej. 150"
          />
          <p className="mt-1 text-xs text-slate-500">Se suma al envio para el total que se cobra.</p>
        </div>
        )}

        <div>
          <label className={LABEL_CLASS} htmlFor="scheduledDate">
            {isDelivery ? 'Fecha de entrega' : 'Fecha de recogida'}
          </label>
          <input
            id="scheduledDate"
            name="scheduledDate"
            type="date"
            required
            value={scheduledDate}
            onChange={(event) => setScheduledDate(event.target.value)}
            className={INPUT_CLASS}
          />
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Fechas rapidas">
            {QUICK_DATES.map(({ label, offset }) => {
              const value = getStoreDayKey(offset);

              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={scheduledDate === value}
                  onClick={() => setScheduledDate(value)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    scheduledDate === value
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300'
                      : 'border-zinc-300 bg-white text-slate-700 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="scheduledFrom">
            Hora
          </label>
          <input
            id="scheduledFrom"
            name="scheduledFrom"
            type="time"
            value={scheduledFrom}
            onChange={(event) => handleScheduledFromChange(event.target.value)}
            className={INPUT_CLASS}
          />
          <p className="mt-1 text-xs text-slate-500">
            {scheduledTo
              ? `Ventana de ${scheduledFrom} a ${scheduledTo}`
              : `Opcional. Si eliges una hora, la entrega queda en una ventana de ${shippingRate.slotMinutes} min`}
          </p>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="paymentMethod">
            Metodo de pago
          </label>
          <select
            id="paymentMethod"
            name="paymentMethod"
            className={INPUT_CLASS}
            defaultValue={order?.paymentMethod ?? 'CASH'}
          >
            {PAYMENT_METHOD_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {isEditing ? (
          <div>
            <label className={LABEL_CLASS} htmlFor="deliveryStatus">
              Estado del envio
            </label>
            <select
              id="deliveryStatus"
              name="deliveryStatus"
              className={INPUT_CLASS}
              defaultValue={order?.deliveryStatus ?? 'PENDING'}
            >
              {DELIVERY_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">Los cobros se registran desde el boton Cobros de la venta.</p>
          </div>
        ) : (
          <div>
            <p className={LABEL_CLASS}>Pago recibido</p>
            <button
              type="button"
              role="switch"
              aria-checked={isPaid}
              aria-label="Ya pagado"
              onClick={() => setIsPaid((paid) => !paid)}
              className={`${INPUT_CLASS} flex items-center justify-between text-left`}
            >
              <span>{isPaid ? 'Ya pagado' : 'Pendiente de pago'}</span>
              <span
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${isPaid ? 'bg-emerald-500' : 'bg-slate-300'}`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-neutral-50 shadow transition-all ${
                    isPaid ? 'left-[22px]' : 'left-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        )}
      </div>

      {!isErrand && (
      <div className="space-y-3">
        <p className={LABEL_CLASS}>Productos del stock</p>

        {sellerProducts.length === 0 && (
          <FeedbackMessage tone="error" message="Este vendedor no tiene productos en su inventario" />
        )}

        {lines.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-500">
            Pedido sin productos: se registra igual y no mueve stock.
            {isDelivery && ' Indica los kilometros para cobrar el delivery.'} Para cobrar solo un monto, elige Tramite.
          </p>
        )}

        {lines.map((line, index) => {
          const selectedProduct = productsById.get(line.productId);
          const availableStock = selectedProduct
            ? selectedProduct.stock + (reservedByProduct.get(selectedProduct.id) ?? 0)
            : undefined;
          const differsFromCatalog = selectedProduct !== undefined && Number(line.unitPrice) !== selectedProduct.price;

          return (
            <div key={index} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <ProductPicker
                id={`product-${index}`}
                ariaLabel={`Producto ${index + 1}`}
                products={sellerProducts}
                value={line.productId}
                stockOf={(product) => product.stock + (reservedByProduct.get(product.id) ?? 0)}
                onOpen={() => void refreshProducts(false)}
                onChange={(productId) => {
                  const nextProduct = productsById.get(productId);
                  updateLine(index, {
                    productId,
                    unitPrice: nextProduct ? String(defaultPriceOf(nextProduct)) : '',
                    hasCustomPrice: false,
                  });
                }}
              />

              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[8rem] flex-1">
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
                    <label className="block text-xs font-medium text-slate-500" htmlFor={`unit-price-${index}`}>
                      Precio unitario
                    </label>
                    <button
                      type="button"
                      className="text-xs font-semibold text-brand-600 underline"
                      onClick={() =>
                        updateLine(index, {
                          hasCustomPrice: !line.hasCustomPrice,
                          unitPrice:
                            line.hasCustomPrice && selectedProduct
                              ? String(defaultPriceOf(selectedProduct))
                              : line.unitPrice,
                        })
                      }
                    >
                      {line.hasCustomPrice ? 'Usar el del catalogo' : 'Cambiar precio'}
                    </button>
                  </div>
                  <input
                    id={`unit-price-${index}`}
                    aria-label={`Precio ${index + 1}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    required={line.hasCustomPrice}
                    readOnly={!line.hasCustomPrice}
                    className={`${INPUT_CLASS} ${line.hasCustomPrice ? '' : 'bg-slate-100'}`}
                    value={line.unitPrice}
                    onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                  />
                </div>

                <div className="w-24">
                  <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor={`quantity-${index}`}>
                    Cantidad
                  </label>
                  <input
                    id={`quantity-${index}`}
                    aria-label={`Cantidad ${index + 1}`}
                    type="number"
                    min={1}
                    className={INPUT_CLASS}
                    value={line.quantity}
                    onChange={(event) => updateLine(index, { quantity: Number(event.target.value) })}
                  />
                </div>

                <button
                  type="button"
                  aria-label={`Quitar producto ${index + 1}`}
                  className={SECONDARY_BUTTON_CLASS}
                  onClick={() => removeLine(index)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-slate-500">
                Subtotal ({line.quantity} x {formatCurrency(Number(line.unitPrice) || 0)}):{' '}
                <strong className="font-semibold text-slate-900">
                  {formatCurrency((Number(line.unitPrice) || 0) * line.quantity)}
                </strong>
              </p>

              {availableStock !== undefined && line.quantity > availableStock && (
                <p className="text-xs font-medium text-amber-600">
                  Hay {Math.max(availableStock, 0)} en stock: la venta se registra igual y el stock quedara en{' '}
                  {availableStock - line.quantity} hasta que repongas mercancia.
                </p>
              )}

              {differsFromCatalog && selectedProduct && (
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  Precio actual del producto: {formatCurrency(selectedProduct.price)}
                </p>
              )}
            </div>
          );
        })}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            onClick={() => {
              setLines((currentLines) => [...currentLines, createEmptyLine()]);
              void refreshProducts(false);
            }}
          >
            <Plus className="h-4 w-4" />
            Agregar producto
          </button>
          <button
            type="button"
            className={SECONDARY_BUTTON_CLASS}
            disabled={isRefreshingProducts}
            title="Vuelve a cargar los productos del catalogo sin perder lo que escribiste en la venta"
            onClick={handleManualRefresh}
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshingProducts ? 'animate-spin' : ''}`} />
            {isRefreshingProducts ? 'Actualizando...' : 'Actualizar productos'}
          </button>
        </div>
      </div>
      )}

      {feedback && <FeedbackMessage tone={feedback.tone} message={feedback.message} />}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
        <p className="text-sm text-slate-600">
          Total estimado: <span className="font-bold text-slate-900">{formatCurrency(estimatedTotal)}</span>
        </p>
        <div className="flex gap-2">
          {isEditing && (
            <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onFinished} disabled={isPending}>
              Cancelar
            </button>
          )}
          <button type="submit" className={PRIMARY_BUTTON_CLASS} disabled={isPending || isQuoting}>
            {isPending ? 'Guardando...' : isEditing ? 'Guardar cambios' : isErrand ? 'Registrar tramite' : 'Registrar venta'}
          </button>
        </div>
      </div>
    </form>
  );
}
