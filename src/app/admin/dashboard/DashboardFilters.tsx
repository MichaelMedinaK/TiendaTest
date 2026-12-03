'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { INPUT_CLASS, LABEL_CLASS } from '@/components/ui/styles';

interface Filter {
  label: string;
  options: { label: string; href: string; selected: boolean }[];
}

export function DashboardFilters({ filters }: { filters: Filter[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <fieldset disabled={pending} className="grid gap-3 sm:max-w-lg sm:grid-cols-2">
      <legend className="sr-only">Filtros de ventas</legend>
      {filters.map(({ label, options }) => (
        <label key={label} className="min-w-0">
          <span className={LABEL_CLASS}>{label}</span>
          <select
            className={INPUT_CLASS}
            value={options.find((option) => option.selected)?.href}
            onChange={(event) => {
              const href = event.currentTarget.value;
              startTransition(() => router.push(href, { scroll: false }));
            }}
          >
            {options.map((option) => <option key={option.href} value={option.href}>{option.label}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
}
