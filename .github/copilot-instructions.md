# Instrucciones para agentes de IA — TiendaTest

Punto de venta e inventario para una tienda pequeña. Next.js 15 (App Router) + React 19 + TypeScript + Tailwind + Prisma 5 sobre PostgreSQL (Supabase en producción).

## ⚠️ Regla crítica: la base de datos es PRODUCCIÓN

El `.env` local apunta **directamente a Supabase en producción**. No hay base de desarrollo separada: cualquier comando de base de datos tiene efecto real e inmediato sobre la tienda.

**Nunca ejecutes comandos contra la base de producción.** Esto incluye `prisma db push`, `db:seed`, `db:rls`, `db:copy-products`, consultas con `PrismaClient` y cualquier script que abra una conexión usando `DATABASE_URL`, `DIRECT_URL` o `TARGET_DATABASE_URL`.

En su lugar: entrega al usuario el bloque de comandos exacto, explica qué va a cambiar y deja que él los ejecute.

Sí puedes ejecutar libremente contra bases **locales o temporales** (por ejemplo, creando un esquema de prueba aparte y eliminándolo al terminar).

## Comandos

| Comando | Para qué | ¿Puede ejecutarlo el agente? |
| --- | --- | --- |
| `npm run typecheck` | Verificación de tipos — **la validación por defecto** | ✅ Sí |
| `npm run dev` / `npm run build` | Servidor de desarrollo / build | ✅ Sí |
| `npm run db:push` | Sincroniza `schema.prisma` con la base | ❌ No — la ejecuta el usuario |
| `npm run db:rls` | Activa RLS y blinda la base en Supabase | ❌ No — la ejecuta el usuario |
| `npm run db:inventory-model` | Prepara el catálogo general + inventario por usuario (copia el stock a `inventory_items`); va **antes** de `db:push --accept-data-loss` | ❌ No — la ejecuta el usuario |
| `npm run db:catalog-prices` | Pasa el precio real y el de venta de `inventory_items` a `products` (solo si el modelo por usuario ya estaba aplicado); va **antes** de `db:push --accept-data-loss` | ❌ No — la ejecuta el usuario |
| `npm run db:catalog-owners` | Crea `product_owners` y copia el tendero de `products.ownerId` (un producto puede tener varios tenderos); va **antes** de `db:push --accept-data-loss` | ❌ No — la ejecuta el usuario |
| `npm run db:post-push` | Registra el stock migrado como movimiento inicial y crea el cobro de las ventas ya pagadas; va **después** de `db:push` | ❌ No — la ejecuta el usuario |
| `npm run db:seed` | Crea el admin inicial desde las variables `SEED_ADMIN_*` | ❌ No — la ejecuta el usuario |
| `npm run db:copy-products` | Copia el catálogo entre dos bases | ❌ No — la ejecuta el usuario |

`npm run lint` queda esperando una configuración interactiva de ESLint (pendiente en el repo). **No lo uses para validar**: usa `npm run typecheck`.

## Commit y push

Al terminar cada tarea que cambie archivos y pase `npm run typecheck`, **pregunta al usuario** (con `ask_user`) si quiere hacer commit y push. Solo si responde que sí: `git add -A`, commit con mensaje en español que describa el cambio y `git push`. Nunca lo hagas sin confirmación y nunca incluyas `.env`.

## Base de datos

- **No hay migraciones versionadas.** El flujo es `prisma db push`; no existe `prisma/migrations/` y no debe introducirse `prisma migrate dev` sin acordarlo: con el esquema creado por `db push`, Prisma detecta drift y ofrece **resetear la base**.
- **Después de cada `db push` que cree tablas, hay que ejecutar `npm run db:rls`.** [prisma/enable-rls.sql](../prisma/enable-rls.sql) activa RLS sin políticas y le quita permisos a los roles `anon` y `authenticated` de Supabase, de modo que la API pública no puede leer ni escribir nada. La aplicación no se ve afectada porque se conecta como `postgres`.
- En Supabase se usa el **pooler de sesión (puerto 5432)** para `db push`; el de transacciones (6543) no sirve para DDL.
- Modelos: `User`, `Product`, `ProductOwner`, `ProductExclusion`, `InventoryItem`, `InventoryMovement`, `Order`, `OrderItem`, `Payment`, `ChatMessage`, `Setting` (mapeados a `users`, `products`, `product_owners`, `product_exclusions`, `inventory_items`, `inventory_movements`, `orders`, `order_items`, `payments`, `chat_messages`, `settings`). Roles: `ADMIN`, `STAFF`, `RESELLER`, `COURIER`.
- **Parametros**: `Setting` guarda clave → valor de los parametros editables desde `/admin/parametros` (solo ADMIN; acciones en [src/actions/settings.ts](../src/actions/settings.ts)). [src/lib/settings.ts](../src/lib/settings.ts) define las claves y resuelve cada valor: panel > variable de entorno del mismo nombre > valor por defecto; si la tabla aun no existe, cae a la variable de entorno. La tarifa del delivery se lee con `getShippingRate()` de [src/lib/shipping-rate.ts](../src/lib/shipping-rate.ts).
- **Cobros**: una venta se cobra con uno o varios `Payment` (importe, método, quién lo recibió). `Order.paymentStatus` (Pendiente, Parcial, Pagado) se calcula con `refreshPaymentStatus` de [src/lib/payments.ts](../src/lib/payments.ts); nunca se edita a mano. Un cobro no se borra: se anula con motivo.
- **Catálogo + inventario por usuario**: `Product` es el catálogo: nombre, SKU, `costPrice` (precio real) y `price` (venta) de referencia; **solo el ADMIN los define**. `Product` sin filas en `ProductOwner` = producto general (lo ven todos); con filas, es del catálogo de esos tenderos (uno o varios) y solo lo ven ellos, sus revendedores y el ADMIN (resuelto en [src/lib/catalog-scope.ts](../src/lib/catalog-scope.ts): un revendedor usa el catálogo de su tendero; cambiar los tenderos de un producto exige que nadie fuera de ellos y sus revendedores lo tenga en su inventario; el ADMIN no cuenta, porque solo gestiona y su stock se transfiere a un tendero). Cada usuario tiene `InventoryItem` por producto con su `stock` y, opcionalmente, `salePrice` (a cuánto vende; lo fija el dueño; vacío = el del catálogo) y `costPrice` (solo revendedores: lo fija su tendero, `User.supplierId`; vacío = paga el `price` del catálogo, así no se le expone el costo real). Los precios efectivos se resuelven en [src/lib/inventory-prices.ts](../src/lib/inventory-prices.ts). Se puede vender sin stock: las ventas dejan el stock en negativo (`allowNegative`), solo las salidas manuales exigen que alcance. El stock solo cambia por `InventoryMovement` (entrada, salida, venta, devolución, transferencia enviada/recibida; estas dos comparten `transferId`) con motivo obligatorio, vía `applyStockChange` de [src/lib/inventory-movements.ts](../src/lib/inventory-movements.ts). Las transferencias (tendero ↔ sus revendedores) están en [src/actions/transfers.ts](../src/actions/transfers.ts) y los precios por usuario en [src/actions/pricing.ts](../src/actions/pricing.ts). Cada `Order` tiene un `sellerId` y `OrderItem.unitCost` guarda el costo al vender; un pedido cancelado devuelve su stock. El alcance por rol se resuelve en [src/lib/inventory-scope.ts](../src/lib/inventory-scope.ts): **el ADMIN no tiene stock ni vende, solo mira** (inventarios, ventas y movimientos de todos); `assertCanModifyInventory`/`assertOwnsInventory` rechazan cualquier escritura suya (movimientos, precios, transferencias, planilla, crear/editar/eliminar una venta; el borrado masivo por fecha de ventas sigue siendo del ADMIN), salvo `transferAllStock` para vaciar el stock que le quede. Un tendero puede **mirar** (solo lectura) el inventario de sus revendedores, pero no modificarlo. La planilla "Cambiar todo el inventario" (cada usuario sobre el suyo) guarda en bloque con `updateInventorySheet` de [src/actions/inventory-sheet.ts](../src/actions/inventory-sheet.ts): el stock cambia como entrada/salida con motivo y se rechaza si el stock real difiere del que vio quien edita.
- **Comparar inventario**: botón "Comparar" en `/admin/inventario` ([InventoryCompare.tsx](../src/app/admin/inventario/InventoryCompare.tsx)). El usuario escribe lo que cuenta de cada producto y se muestra faltante y sobrante por producto y en total; los productos sin cantidad no se comparan. **El dinero se valora siempre con el precio real del catálogo** (`Product.costPrice`, expuesto como `InventoryProduct.catalogCostPrice`), nunca con el precio de venta ni con el costo propio del inventario (`InventoryProduct.costPrice`, que en un revendedor sin costo fijado cae al precio de venta). "Aceptar y dejar este stock" aplica el conteo con `updateInventorySheet` como ajuste con motivo; solo lo ve el dueño del inventario (el ADMIN y quien mira el de un revendedor están en solo lectura). **Informe PDF para entregar** ("Descargar informe PDF" en el mismo panel, acción `generateInventoryCountPdf` de [src/actions/reports.ts](../src/actions/reports.ts), datos en [src/lib/load-inventory-count.ts](../src/lib/load-inventory-count.ts), documento en [src/lib/inventory-count-pdf.ts](../src/lib/inventory-count-pdf.ts)): lo que falta entre el sistema y lo contado es lo que el vendedor **sacó**, valorado al precio real del catálogo; **total a entregar = efectivo del rango − deliverys + lo que sacó al costo** (efectivo y deliverys salen de `buildSettlement`, el mismo de Ventas). Muestra todo el inventario y lo que queda; el stock lo lee el servidor de la base (no del cliente), los productos sin contar se toman con el stock del sistema y el sobrante solo se informa, no resta. Lo puede generar quien mira ese inventario (dueño, su tendero o el ADMIN), aunque no pueda modificarlo.
- **Pasar todo el inventario del ADMIN a un tendero** (`transferAllStock`): opera por lotes (`FOR UPDATE` + `createMany` + un `UPDATE ... unnest`), no producto por producto, porque cada consulta a Supabase es una ida y vuelta de red y por producto tardaba más que el timeout de la transacción. Mantén ese enfoque en cualquier operación masiva.: el ADMIN puede desactivar un producto para un tendero o revendedor concreto (`ProductExclusion` → `product_exclusions`; botón "Disponibilidad" en `/admin/catalogo`, acción `setProductAvailability` de [src/actions/catalog.ts](../src/actions/catalog.ts)). Desactivado, ese usuario no puede venderlo, agregarlo a su inventario ni recibirlo por transferencia (`enabledForUser`/`findDisabledProductIds` de [src/lib/catalog-scope.ts](../src/lib/catalog-scope.ts)); su stock y las ventas ya hechas no cambian. Requiere `db:push` y luego `db:rls`.
- **Tipo de venta**: `Order.kind` es `SALE` (productos) o `ERRAND` (trámite de cobro: siempre a domicilio, sin productos ni stock; `extraAmount` es el monto a cobrar y se suma al envío). Se puede cambiar editando la venta; `parseOrderInput` en [src/actions/orders.ts](../src/actions/orders.ts) fuerza las reglas de cada tipo (al pasar a trámite se devuelve el stock; al pasar a venta el monto se descarta).
- **Chat temporal**: `ChatMessage` es un mensaje 1 a 1 entre usuarios activos (acciones en [src/actions/chat.ts](../src/actions/chat.ts)). Dura `CHAT_MESSAGE_TTL_HOURS` ([src/lib/constants.ts](../src/lib/constants.ts)): las lecturas lo ocultan y los borra al consultar o enviar, sin tarea programada. El cliente consulta por polling (no Realtime de Supabase: RLS bloquea la API publica).
- Usa siempre la instancia compartida de [src/lib/prisma.ts](../src/lib/prisma.ts); no instancies `PrismaClient` en código de la aplicación.

## Convenciones de código

- **Server Actions**: toda acción vive en `src/actions/` y se envuelve en `executeAction()` de [src/lib/action-runner.ts](../src/lib/action-runner.ts), que centraliza la traza y el mapeo de errores. Devuelven siempre `ActionResult<T>` (`{ success: true, data }` o `{ success: false, error }`), nunca lanzan hacia el cliente.
- **Errores de negocio**: lanza las subclases de `BusinessError` de [src/lib/errors.ts](../src/lib/errors.ts); su mensaje llega al usuario. Cualquier otra excepción se convierte en un mensaje técnico genérico.
- **Autorización**: el acceso por rol se decide en [src/lib/permissions.ts](../src/lib/permissions.ts) y lo aplica [src/middleware.ts](../src/middleware.ts) en el borde. Las Server Actions revalidan con `requireSession()` / `requireRole()` de [src/lib/session.ts](../src/lib/session.ts), porque el JWT puede estar desactualizado.
- **Sesión**: JWT propio firmado con `jose` (`AUTH_SECRET`) en cookie httpOnly; contraseñas con `bcryptjs`. No hay NextAuth.
- **Confirmaciones en el cliente**: `feedback.confirm()` (de `useFeedback`) se espera **antes** de `startTransition`, nunca dentro: dentro, React no llega a dibujar el cuadro y el botón queda para siempre en "Guardando..." / "Pasando...". Además `confirm` rotula el botón "Eliminar" por defecto: pasa `confirmLabel` cuando la acción no sea eliminar.
- **Idioma**: la interfaz, los mensajes y la documentación van en español. Los comentarios y literales del código se escriben **sin tildes ni eñes** (`demostracion`, `duenio`); la documentación en Markdown sí las usa.
- **Rutas**: en español bajo `/admin` (`ventas`, `inventario`, `entregas`, `chat`, `reporte`, `usuarios`, `parametros`, `cuenta`, `dashboard`).
- Comenta solo lo que necesita aclaración (el porqué, no el qué).

## Variables de entorno

Están documentadas en [docs/CONFIGURACION.md](../docs/CONFIGURACION.md); `.env.example` es la plantilla. `.env` nunca se versiona.

- La aplicación en ejecución usa `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_TOKEN_TTL_HOURS` y las `NEXT_PUBLIC_*`.
- `SEED_*` solo las lee `npm run db:seed`; `SOURCE_DATABASE_URL` / `TARGET_DATABASE_URL` solo `npm run db:copy-products`. Ninguna de esas se configura en el hosting.
- Nunca pongas secretos en variables `NEXT_PUBLIC_*`: llegan al navegador.
