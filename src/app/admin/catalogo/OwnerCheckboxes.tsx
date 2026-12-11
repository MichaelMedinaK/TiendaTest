import type { InventoryOwner } from '@/actions/products';
import { formatUserLabel } from '@/lib/format';

/** Casillas de tenderos para asignar un producto; sin ninguna marcada el producto es general. */
export function OwnerCheckboxes({
  shopkeepers,
  defaultIds = [],
}: {
  shopkeepers: InventoryOwner[];
  defaultIds?: string[];
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {shopkeepers.map((shopkeeper) => (
          <label key={shopkeeper.id} className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="ownerIds" value={shopkeeper.id} defaultChecked={defaultIds.includes(shopkeeper.id)} />
            {formatUserLabel(shopkeeper)}
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Sin ninguno marcado el producto es general (lo ven todos los vendedores). Si marcas tenderos, solo ellos y sus
        revendedores lo ven y lo pueden vender; el administrador solo lo gestiona.
      </p>
    </div>
  );
}
