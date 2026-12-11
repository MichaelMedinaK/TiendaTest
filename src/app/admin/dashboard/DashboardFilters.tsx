'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { LABEL_CLASS } from '@/components/ui/styles';

interface Filter {
  label: string;
  options: { label: string; href: string; selected: boolean }[];
}

const FILTER_SELECT_CLASS =
  'h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-xs text-zinc-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-100';

export function DashboardFilters({ filters }: { filters: Filter[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <fieldset disabled={pending} className="grid grid-cols-2 gap-2.5 sm:max-w-lg">
      <legend className="sr-only">Filtros de ventas</legend>
      {filters.map(({ label, options }) => (
        <label key={label} className="min-w-0">
          <span className={`${LABEL_CLASS} !mb-1 !text-xs`}>{label}</span>
          <select
            className={FILTER_SELECT_CLASS}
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
