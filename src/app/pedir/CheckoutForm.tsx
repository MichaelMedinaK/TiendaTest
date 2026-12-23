'use client';

import { Banknote, Bike, CreditCard, Landmark, Store } from 'lucide-react';

import { formatCurrency } from '@/lib/format';

import type { CustomerForm, Fulfillment, PaymentMethod } from './types';

type FieldErrors = Partial<Record<keyof CustomerForm, string>>;

const FULFILLMENT_OPTIONS: { value: Fulfillment; label: string; hint: string; icon: typeof Bike }[] = [
  { value: 'DELIVERY', label: 'Delivery', hint: 'Lo llevamos a tu casa', icon: Bike },
  { value: 'PICKUP', label: 'Retiro en local', hint: 'Sin costo de envío', icon: Store },
];

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string; icon: typeof Banknote }[] = [
  { value: 'CASH', label: 'Efectivo', icon: Banknote },
  { value: 'TRANSFER', label: 'Transferencia', icon: Landmark },
  { value: 'CARD', label: 'Tarjeta', icon: CreditCard },
];

export function validateCustomer(customer: CustomerForm, fulfillment: Fulfillment): FieldErrors {
  const errors: FieldErrors = {};

  if (customer.name.trim().length < 2) errors.name = 'Escribe tu nombre';
  if (customer.phone.replace(/\D/g, '').length < 7) errors.phone = 'Escribe un teléfono válido';

  if (fulfillment === 'DELIVERY') {
    if (customer.street.trim() === '') errors.street = 'Escribe la calle';
    if (customer.number.trim() === '') errors.number = 'Escribe la altura';
  }

  return errors;
}

const INPUT_CLASS =
  'h-11 w-full rounded-xl border bg-white/[0.03] px-3 text-base text-gray-100 outline-none transition placeholder:text-gray-500 focus:border-amber-500/60 sm:text-sm';

function Field({
  label,
  error,
  optional = false,
  className = '',
  children,
}: {
  label: string;
  error?: string;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-xs font-medium text-gray-400">
        {label}
        {optional && <span className="ml-1 text-gray-600">(opcional)</span>}
      </span>
      {children}
      {error && (
        <span role="alert" className="block text-xs text-red-400">
          {error}
        </span>
      )}
    </label>
  );
}

interface CheckoutFormProps {
  fulfillment: Fulfillment;
  onFulfillmentChange: (value: Fulfillment) => void;
  payment: PaymentMethod;
  onPaymentChange: (value: PaymentMethod) => void;
  customer: CustomerForm;
  onCustomerChange: (field: keyof CustomerForm, value: string) => void;
  errors: FieldErrors;
  subtotal: number;
  shipping: number;
  total: number;
  onConfirm: () => void;
}

export function CheckoutForm({
  fulfillment,
  onFulfillmentChange,
  payment,
  onPaymentChange,
  customer,
  onCustomerChange,
  errors,
  subtotal,
  shipping,
  total,
  onConfirm,
}: CheckoutFormProps) {
  const inputClass = (field: keyof CustomerForm) =>
    `${INPUT_CLASS} ${errors[field] ? 'border-red-500/60' : 'border-white/10'}`;

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm();
      }}
    >
      <div role="radiogroup" aria-label="Tipo de entrega" className="grid grid-cols-2 gap-2">
        {FULFILLMENT_OPTIONS.map(({ value, label, hint, icon: Icon }) => {
          const isActive = fulfillment === value;

          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => onFulfillmentChange(value)}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                isActive
                  ? 'border-amber-500/60 bg-amber-500/10'
                  : 'border-white/10 bg-white/[0.02] hover:border-white/20'
              }`}
            >
              <Icon className={`h-5 w-5 ${isActive ? 'text-amber-400' : 'text-gray-400'}`} />
              <span className="text-sm font-semibold text-gray-100">{label}</span>
              <span className="text-[11px] leading-tight text-gray-400">{hint}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre" error={errors.name} className="col-span-2">
          <input
            className={inputClass('name')}
            autoComplete="name"
            value={customer.name}
            onChange={(event) => onCustomerChange('name', event.target.value)}
          />
        </Field>
        <Field label="Teléfono" error={errors.phone} className="col-span-2">
          <input
            className={inputClass('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={customer.phone}
            onChange={(event) => onCustomerChange('phone', event.target.value)}
          />
        </Field>

        {fulfillment === 'DELIVERY' && (
          <>
            <Field label="Calle" error={errors.street} className="col-span-2 sm:col-span-1">
              <input
                className={inputClass('street')}
                autoComplete="address-line1"
                value={customer.street}
                onChange={(event) => onCustomerChange('street', event.target.value)}
              />
            </Field>
            <Field label="Altura" error={errors.number}>
              <input
                className={inputClass('number')}
                inputMode="numeric"
                value={customer.number}
                onChange={(event) => onCustomerChange('number', event.target.value)}
              />
            </Field>
            <Field label="Piso / Depto" optional>
              <input
                className={inputClass('floor')}
                autoComplete="address-line2"
                value={customer.floor}
                onChange={(event) => onCustomerChange('floor', event.target.value)}
              />
            </Field>
            <Field label="Referencia" optional className="col-span-2">
              <input
                className={inputClass('reference')}
                placeholder="Ej.: portón negro, frente a la farmacia"
                value={customer.reference}
                onChange={(event) => onCustomerChange('reference', event.target.value)}
              />
            </Field>
          </>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold text-gray-100">Método de pago</p>
        <div role="radiogroup" aria-label="Método de pago" className="grid grid-cols-3 gap-2">
          {PAYMENT_OPTIONS.map(({ value, label, icon: Icon }) => {
            const isActive = payment === value;

            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => onPaymentChange(value)}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-xs font-medium transition ${
                  isActive
                    ? 'border-amber-500/60 bg-amber-500/10 text-gray-100'
                    : 'border-white/10 bg-white/[0.02] text-gray-300 hover:border-white/20'
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? 'text-amber-400' : 'text-gray-400'}`} />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <dl className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-sm">
        <div className="flex justify-between text-gray-400">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{formatCurrency(subtotal)}</dd>
        </div>
        <div className="flex justify-between text-gray-400">
          <dt>Envío</dt>
          <dd className="tabular-nums">{fulfillment === 'DELIVERY' ? formatCurrency(shipping) : 'Sin costo'}</dd>
        </div>
        <div className="flex items-baseline justify-between border-t border-white/10 pt-2">
          <dt className="font-semibold text-gray-100">Total a pagar</dt>
          <dd className="text-xl font-bold tabular-nums text-amber-400">{formatCurrency(total)}</dd>
        </div>
      </dl>

      <button
        type="submit"
        className="h-14 w-full rounded-xl bg-amber-500 text-base font-bold text-gray-950 transition hover:bg-amber-400 active:scale-[0.98]"
      >
        Confirmar pedido
      </button>
    </form>
  );
}
