import { getCatalog, getCatalogSellers } from '@/actions/catalog';
import { getInventoryOwners } from '@/actions/products';
import { FeedbackMessage } from '@/components/ui/FeedbackMessage';

import { CatalogTable } from './CatalogTable';
import { NewCatalogProductForm } from './NewCatalogProductForm';

export const dynamic = 'force-dynamic';

export default async function CatalogPage() {
  const [result, ownersResult, sellersResult] = await Promise.all([getCatalog(), getInventoryOwners(), getCatalogSellers()]);

  // Un usuario que no es ADMIN recibe aqui el error de permisos de la Server Action.
  if (!result.success) {
    return <FeedbackMessage tone="error" message={result.error} />;
  }

  if (!ownersResult.success) {
    return <FeedbackMessage tone="error" message={ownersResult.error} />;
  }

  if (!sellersResult.success) {
    return <FeedbackMessage tone="error" message={sellersResult.error} />;
  }

  const shopkeepers = ownersResult.data.filter((owner) => owner.role === 'STAFF');

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Catalogo</h1>
        <p className="text-sm text-slate-500">
          Productos y precios: solo el administrador los define. Un producto general lo ven todos los vendedores; uno
          asignado a un tendero solo lo ven ese tendero y sus revendedores. Cada vendedor agrega a su inventario los
          que vende, con su propio stock. Desde Disponibilidad puedes desactivar un producto para un vendedor o
          revendedor concreto
        </p>
      </header>

      <NewCatalogProductForm shopkeepers={shopkeepers} />
      <CatalogTable products={result.data} shopkeepers={shopkeepers} sellers={sellersResult.data} />
    </section>
  );
}
