'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FormEvent, useState, useTransition } from 'react';

import { type CatalogProduct, deleteCatalogProduct, updateCatalogProduct } from '@/actions/catalog';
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

const COLUMN_COUNT = 6;
const ALL = 'ALL';
const GENERAL = 'GENERAL';

export function CatalogTable({ products, shopkeepers }: { products: CatalogProduct[]; shopkeepers: InventoryOwner[] }) {
  const [ownerFilter, setOwnerFilter] = useState(ALL);

  if (products.length === 0) {
    return <div className={`${CARD_CLASS} text-sm text-slate-500`}>Todavia no hay productos en el catalogo.</div>;
  }

  const visibleProducts = products.filter(
    (product) =>
      ownerFilter === ALL || (ownerFilter === GENERAL ? product.ownerId === null : product.ownerId === ownerFilter),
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
            <CatalogRow key={product.id} product={product} shopkeepers={shopkeepers} />
          ))}
        </table>
      </div>
    </div>
  );
}

function CatalogRow({ product, shopkeepers }: { product: CatalogProduct; shopkeepers: InventoryOwner[] }) {
  const router = useRouter();
  const feedback = useFeedback();
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, startTransition] = useTransition();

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
        <td data-label="Catalogo de" className={STACKED_CELL_CLASS}>{product.ownerLabel ?? 'General'}</td>
        <td data-label="Precio real" className={STACKED_CELL_CLASS}>{formatCurrency(product.costPrice)}</td>
        <td data-label="Precio de venta" className={STACKED_CELL_CLASS}>{formatCurrency(product.price)}</td>
        <td data-label="Uso" className={STACKED_CELL_CLASS}>
          {product.inventoriesCount} inventario(s) - {product.salesCount} venta(s)
        </td>
        <td data-label="Acciones" className={STACKED_CELL_CLASS}>
          <div className="flex gap-2">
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
        ownerId: String(formData.get('ownerId') ?? ''),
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
          <label className={LABEL_CLASS} htmlFor={`owner-${product.id}`}>
            Catalogo de
          </label>
          <select
            id={`owner-${product.id}`}
            name="ownerId"
            className={INPUT_CLASS}
            defaultValue={product.ownerId ?? ''}
          >
            <option value="">Todos los vendedores (general)</option>
            {shopkeepers.map((shopkeeper) => (
              <option key={shopkeeper.id} value={shopkeeper.id}>
                {formatUserLabel(shopkeeper)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Solo se puede asignar a un tendero si nadie mas (fuera de sus revendedores) lo tiene en su inventario.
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
