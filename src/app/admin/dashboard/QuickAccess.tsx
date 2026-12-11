'use client';

import { MapPin, Menu, Package, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import type { Role } from '@prisma/client';

import { SidebarNavigation } from '@/components/SidebarNavigation';
import { CARD_CLASS } from '@/components/ui/styles';
import { canAccessRoute } from '@/lib/permissions';

const QUICK_LINKS = [
  { href: '/admin/cotizar-envio', label: 'Cotizar envio', icon: MapPin, isPrimary: true },
  { href: '/admin/inventario', label: 'Stock', icon: Package, isPrimary: false },
];

const QUICK_BUTTON_CLASS =
  'inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-xs font-medium transition md:px-4';
const QUICK_NEUTRAL_CLASS =
  'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-200 dark:hover:bg-zinc-800';
const QUICK_ACCENT_CLASS =
  'border-indigo-500/30 bg-indigo-600/15 text-indigo-700 hover:bg-indigo-600/25 dark:text-indigo-300';

/** Accesos rapidos del inicio (cotizar envio y stock) y un desplegable con todas las opciones del menu. */
export function QuickAccess({ role }: { role: Role }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  return (
    <div className="space-y-3 print:hidden">
      <div className="grid grid-cols-3 gap-2 md:flex">
        {QUICK_LINKS.filter(({ href }) => canAccessRoute(role, href)).map(({ href, label, icon: Icon, isPrimary }) => (
          <Link key={href} href={href} className={`${QUICK_BUTTON_CLASS} ${isPrimary ? QUICK_ACCENT_CLASS : QUICK_NEUTRAL_CLASS}`}>
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </Link>
        ))}

        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          className={`${QUICK_BUTTON_CLASS} ${QUICK_NEUTRAL_CLASS} md:hidden`}
        >
          {isOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          Menu
        </button>
      </div>

      {isOpen && (
        <div className={`${CARD_CLASS} p-2 md:hidden`}>
          <SidebarNavigation role={role} onNavigate={() => setIsOpen(false)} />
        </div>
      )}
    </div>
  );
}
