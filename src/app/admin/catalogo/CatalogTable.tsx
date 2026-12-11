'use client';

import { Pencil, Power, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FormEvent, useState, useTransition } from 'react';

import {
  type CatalogProduct,
  type CatalogSeller,
  deleteCatalogProduct,
  setProductAvailability,
  updateCatalogProduct,
} from '@/actions/catalog';
import type { InventoryOwner } from '@/actions/products';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';
import { useFeedback } from '@/components/ui/FeedbackProvider';
import {
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
  STACKED_CELL_CLASS,
  STACKED_EDIT_CELL_CLASS,
  STACKED_EDIT_ROW_CLASS,
  STACKED_GROUP_ACTIVE_CLASS,
  STACKED_GROUP_CLASS,
  STACKED_HEAD_CLASS,
  STACKED_ROW_CLASS,
  STACKED_TABLE_CLASS,
  STACKED_TITLE_CELL_CLASS,
  STACKED_WRAPPER_CLASS,
  TABLE_HEAD_CELL_CLASS,
} from '@/components/ui/styles';
import { formatCurrency, formatProductLabel, formatUserLabel } from '@/lib/format';

import { OwnerCheckboxes } from './OwnerCheckboxes';

const COLUMN_COUNT = 6;
const ALL = 'ALL';
const GENERAL = 'GENERAL';

export function CatalogTable({
  products,
  shopkeepers,
  sellers,
}: {
  products: CatalogProduct[];
  shopkeepers: InventoryOwner[];
  sellers: CatalogSeller[];
}) {
  const [ownerFilter, setOwnerFilter] = useState(ALL);

  if (products.length === 0) {
    return <div className={`${CARD_CLASS} text-sm text-slate-500`}>Todavia no hay productos en el catalogo.</div>;
  }

  const visibleProducts = products.filter(
    (product) =>
      ownerFilter === ALL ||
      (ownerFilter === GENERAL ? product.ownerIds.length === 0 : product.ownerIds.includes(ownerFilter)),
  );

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm text-slate-600">
        Catalogo de
        <select className={`${INPUT_CLASS} max-w-xs`} value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)}>
          <option value={ALL}>Todos</option>
          <option value={GENERAL}>Generales</option>
          {shopkeepers.map((shopkeeper) => (
            <option key={shopkeeper.id} value={shopkeeper.id}>
              {formatUserLabel(shopkeeper)}
            </option>
          ))}
        </select>
        <span className="text-xs tabular-nums text-slate-500">
          {visibleProducts.length} de {products.length}
        </span>
      </label>

      <div className={STACKED_WRAPPER_CLASS}>
        <table className={STACKED_TABLE_CLASS}>
          <thead className={STACKED_HEAD_CLASS}>
            <tr>
              <th className={TABLE_HEAD_CELL_CLASS}>Producto - SKU</th>
              <th className={TABLE_HEAD_CELL_CLASS}>Catalogo de</th>
              <th className={TABLE_HEAD_CELL_CLASS}>Precio real</th>
              <th className={TABLE_HEAD_CELL_CLASS}>Precio de venta</th>
              <th className={TABLE_HEAD_CELL_CLASS}>Uso</th>
              <th className={TABLE_HEAD_CELL_CLASS}>Acciones</th>
            </tr>
          </thead>
          {visibleProducts.map((product) => (
            <CatalogRow key={product.id} product={product} shopkeepers={shopkeepers} sellers={sellers} />
          ))}
        </table>
      </div>
    </div>
  );
}

function CatalogRow({
  product,
  shopkeepers,
  sellers,
}: {
  product: CatalogProduct;
  shopkeepers: InventoryOwner[];
  sellers: CatalogSeller[];
}) {
  const router = useRouter();
  const feedback = useFeedback();
  const [isEditing, setIsEditing] = useState(false);
  const [isManagingAvailability, setIsManagingAvailability] = useState(false);
  const [disabledUserIds, setDisabledUserIds] = useState(product.disabledUserIds);
  const [isPending, startTransition] = useTransition();

  // Solo cuentan los vendedores que ven el producto: los generales o los de su tendero.
  const audience = sellers.filter(
    (seller) => product.ownerIds.length === 0 || product.ownerIds.includes(seller.catalogOwnerId),
  );

  const handleToggleAvailability = (seller: CatalogSeller, enabled: boolean) => {
    startTransition(async () => {
      const result = await setProductAvailability(product.id, seller.id, enabled);

      if (!result.success) {
        feedback.error(result.error);
        return;
      }

      setDisabledUserIds(result.data.disabledUserIds);
      feedback.success(`"${product.name}" ${enabled ? 'activado' : 'desactivado'} para ${seller.label}`);
      router.refresh();
    });
  };

  const handleDelete = async () => {
    const confirmed = await feedback.confirm({
      title: 'Eliminar producto',
      message: `Se eliminara "${product.name}" del catalogo. Esta accion no se puede deshacer.`,
    });

    if (!confirmed) {
      return;
    }

    startTransition(async () => {
      const result = await deleteCatalogProduct(product.id);

      if (!result.success) {
        feedback.error(result.error);
        return;
      }

      feedback.success(`Producto "${product.name}" eliminado`);
      router.refresh();
    });
  };

  return (
    <tbody className={`${STACKED_GROUP_CLASS} ${isEditing ? STACKED_GROUP_ACTIVE_CLASS : ''}`}>
      <tr className={STACKED_ROW_CLASS}>
        <td data-label="Producto" className={STACKED_TITLE_CELL_CLASS}>{formatProductLabel(product)}</td>
        <td data-label="Catalogo de" className={STACKED_CELL_CLASS}>        {product.ownerLabels.length > 0 ? product.ownerLabels.join(', ') : 'General'}</td>
        <td data-label="Precio real" className={STACKED_CELL_CLASS}>{formatCurrency(product.costPrice)}</td>
        <td data-label="Precio de venta" className={STACKED_CELL_CLASS}>{formatCurrency(product.price)}</td>
        <td data-label="Uso" className={STACKED_CELL_CLASS}>
          {product.inventoriesCount} inventario(s) - {product.salesCount} venta(s)
          {disabledUserIds.length > 0 && (
            <span className="mt-1 block text-xs text-amber-700">Desactivado para {disabledUserIds.length} usuario(s)</span>
          )}
        </td>
        <td data-label="Acciones" className={STACKED_CELL_CLASS}>
          <div className="flex gap-2">
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              aria-label={`Disponibilidad de ${product.name}`}
              onClick={() => setIsManagingAvailability((managing) => !managing)}
            >
              <Power className="h-4 w-4" />
              Disponibilidad
            </button>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              aria-label={`Editar ${product.name}`}
              onClick={() => setIsEditing((editing) => !editing)}
            >
              <Pencil className="h-4 w-4" />
              Editar
            </button>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              aria-label={`Eliminar ${product.name}`}
              disabled={isPending}
              onClick={handleDelete}
            >
              <Trash2 className="h-4 w-4 text-rose-600" />
              Eliminar
            </button>
          </div>
        </td>
      </tr>

      {isManagingAvailability && (
        <tr className={STACKED_EDIT_ROW_CLASS}>
          <td colSpan={COLUMN_COUNT} className={STACKED_EDIT_CELL_CLASS}>
            <p className="mb-2 text-xs text-slate-500">
              Marcado = el vendedor puede vender el producto. Al desmarcarlo deja de poder venderlo, agregarlo a su
              inventario o recibirlo por transferencia (su stock y sus ventas no cambian).
            </p>
            {audience.length === 0 ? (
              <p className="text-sm text-slate-500">Ningun tendero o revendedor ve este producto.</p>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {audience.map((seller) => (
                  <label key={seller.id} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={!disabledUserIds.includes(seller.id)}
                      disabled={isPending}
                      onChange={(event) => handleToggleAvailability(seller, event.target.checked)}
                    />
                    {seller.label} ({seller.role === 'RESELLER' ? 'revendedor' : 'tendero'})
                  </label>
                ))}
              </div>
            )}
          </td>
        </tr>
      )}

      {isEditing && (
        <tr className={STACKED_EDIT_ROW_CLASS}>
          <td colSpan={COLUMN_COUNT} className={STACKED_EDIT_CELL_CLASS}>
            <EditCatalogForm product={product} shopkeepers={shopkeepers} onFinished={() => setIsEditing(false)} />
          </td>
        </tr>
      )}
    </tbody>
  );
}

function EditCatalogForm({
  product,
  shopkeepers,
  onFinished,
}: {
  product: CatalogProduct;
  shopkeepers: InventoryOwner[];
  onFinished: () => void;
}) {
  const router = useRouter();
  const feedback = useFeedback();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setErrorMessage(null);

    startTransition(async () => {
      const result = await updateCatalogProduct(product.id, {
        name: String(formData.get('name') ?? ''),
        sku: String(formData.get('sku') ?? ''),
        costPrice: Number(formData.get('costPrice')),
        price: Number(formData.get('price')),
        ownerIds: formData.getAll('ownerIds').map(String),
      });

      if (!result.success) {
        setErrorMessage(result.error);
        return;
      }

      const { updatedOrdersCount = 0 } = result.data;
      const label = formatProductLabel(result.data);

      feedback.success(
        updatedOrdersCount > 0
          ? `Producto "${label}" actualizado. Se recalcularon ${updatedOrdersCount} venta(s) pendiente(s) con el nuevo precio`
          : `Producto "${label}" actualizado`,
      );
      router.refresh();
      onFinished();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className={LABEL_CLASS} htmlFor={`name-${product.id}`}>
            Nombre
          </label>
          <input
            id={`name-${product.id}`}
            name="name"
            required
            maxLength={255}
            defaultValue={product.name}
            className={INPUT_CLASS}
          />
        </div>
        <div className="sm:col-span-3">
          <label className={LABEL_CLASS}>Catalogo de</label>
          <OwnerCheckboxes shopkeepers={shopkeepers} defaultIds={product.ownerIds} />
          <p className="mt-1 text-xs text-slate-500">
            Al quitar un tendero, nadie fuera de los tenderos marcados y sus revendedores puede tener el producto en su
            inventario (el administrador no cuenta: transfiere su stock a un tendero).
          </p>
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor={`sku-${product.id}`}>
            SKU
          </label>
          <input
            id={`sku-${product.id}`}
            name="sku"
            maxLength={50}
            defaultValue={product.sku ?? ''}
            className={INPUT_CLASS}
            placeholder="Opcional"
          />
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor={`cost-${product.id}`}>
            Precio real (costo)
          </label>
          <input
            id={`cost-${product.id}`}
            name="costPrice"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            required
            defaultValue={product.costPrice}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor={`price-${product.id}`}>
            Precio de venta
          </label>
          <input
            id={`price-${product.id}`}
            name="price"
            type="number"
            inputMode="decimal"
            min={0.01}
            step="any"
            required
            defaultValue={product.price}
            className={INPUT_CLASS}
          />
        </div>
      </div>

      {errorMessage && <FeedbackMessage tone="error" message={errorMessage} />}

      <div className="flex gap-2">
        <button type="submit" className={PRIMARY_BUTTON_CLASS} disabled={isPending}>
          {isPending ? 'Guardando...' : 'Guardar cambios'}
        </button>
        <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={onFinished} disabled={isPending}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
