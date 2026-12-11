-- Catalogo con varios tenderos por producto. Ejecutalo UNA vez ANTES de "npm run db:push -- --accept-data-loss".
--
-- Que hace:
--   Crea la tabla product_owners (producto + tendero) y copia en ella el tendero que hoy tiene cada producto en
--   products.ownerId. Los productos generales (sin ownerId) quedan sin filas, es decir, siguen siendo generales.
-- Despues, "db push --accept-data-loss" elimina products.ownerId; no se pierde nada porque ya quedo copiado.
-- Es idempotente: se puede ejecutar varias veces, y no hace nada si products.ownerId ya no existe.
--
-- Como ejecutarlo:  npm run db:catalog-owners   (o pegarlo en el SQL Editor de Supabase)
-- Despues del db push, ejecuta "npm run db:rls" para que la tabla nueva quede con RLS.

DO $$
BEGIN
  CREATE TABLE IF NOT EXISTS product_owners (
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "product_owners_pkey" PRIMARY KEY ("productId", "userId")
  );
  CREATE INDEX IF NOT EXISTS "product_owners_userId_idx" ON product_owners ("userId");

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_owners_productId_fkey') THEN
    ALTER TABLE product_owners ADD CONSTRAINT "product_owners_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES products ("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_owners_userId_fkey') THEN
    ALTER TABLE product_owners ADD CONSTRAINT "product_owners_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES users ("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'ownerId'
  ) THEN
    INSERT INTO product_owners ("productId", "userId")
    SELECT p."id", p."ownerId"
    FROM products p
    JOIN users u ON u."id" = p."ownerId" AND u."role" = 'STAFF'
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
