# Manual de uso — Tienda Test

Guía para el administrador de una tienda de prueba: cómo entrar, crear usuarios, cambiar claves y operar ventas, entregas e inventario.

> ¿Buscas cómo instalar el proyecto? Está en el [README](../README.md).
> ¿Buscas la lista completa de variables de entorno? Está en [CONFIGURACION.md](./CONFIGURACION.md).

---

## 1. El primer acceso

La aplicación no tiene registro público: **el primer administrador se crea con el comando de seed**, y sus credenciales salen de variables de entorno.

En el archivo `.env`:

```env
SEED_ADMIN_EMAIL="admin@tiendatest.com"
SEED_ADMIN_PASSWORD="admin123"
SEED_ADMIN_NAME="Administrador Principal"
```

Luego se ejecuta una sola vez:

```bash
npm run db:seed
```

Eso crea el usuario administrador con la clave **encriptada** (nunca se guarda en texto plano).

Con la aplicación iniciada (`npm run dev`), entra a http://localhost:3000, escribe ese correo y esa clave, y pulsa **Ingresar**.

### Puntos importantes

- El seed es **idempotente**: si el correo ya existe, no lo vuelve a crear ni cambia su clave. Cambiar `SEED_ADMIN_PASSWORD` después del primer seed **no** modifica la clave del usuario que ya existe; para eso usa la pantalla **Mi cuenta** (sección 3).
- Si pones otro correo en `SEED_ADMIN_EMAIL` y vuelves a ejecutar el seed, se crea un **segundo** administrador; el anterior sigue existiendo.
- La sesión se guarda en una cookie `auth_token` (HTTP-Only, no accesible desde JavaScript) y dura lo que indique `AUTH_TOKEN_TTL_HOURS` (8 horas por defecto). Al vencer, vuelve a pedir el inicio de sesión.

---

## 2. Qué ve cada rol

| Sección         | ADMIN | TENDERO / REVENDEDOR | DOMICILIARIO |
| --------------- | :---: | :------------------: | :----------: |
| Dashboard       |  Sí   |          Sí          |      No      |
| Ventas          |  Sí   |          Sí          |      No      |
| Entregas        |  Sí   |          Sí          |      Sí      |
| Chat            |  Sí   |          Sí          |      Sí      |
| Cotizar envío   |  Sí   |          Sí          |      No      |
| Inventario      |  Sí   |          Sí          |      No      |
| Catálogo        |  Sí   |          No          |      No      |
| Reporte         |  Sí   |          Sí          |      No      |
| Usuarios        |  Sí   |          No          |      No      |
| Mi cuenta       |  Sí   |          Sí          |      Sí      |

- **Administrador:** administra la plataforma: usuarios, catálogo (productos y sus precios), parámetros y reportes. **No tiene stock propio ni vende**: puede *ver* todos los inventarios y todas las ventas, pero no modificarlos.
- **Tendero** y **Revendedor:** cada uno tiene su propio stock, precios, ventas y reporte. No ven lo de los demás.
- **Domiciliario:** ve **Entregas**, **Chat** y **Mi cuenta**. En Entregas cambia el **método de pago** y el **estado del pedido**, y registra los **cobros** de cualquier domicilio abierto.
- **Perfil de domiciliario adicional:** un tendero o revendedor puede ser también domiciliario (el admin lo marca al crear el usuario o con **Hacer domiciliario** en la tabla). Conserva su inventario y además atiende todos los domicilios en Entregas. Sin ese perfil, en Entregas solo ve los de sus propias ventas.

Un usuario **STAFF** no ve el enlace **Usuarios** y, si entra por URL directa, recibe el mensaje *"Solo un administrador puede gestionar usuarios"*. El permiso se valida en el servidor, no solo escondiendo el enlace.

En **Inicio**, elige una vista en **Fecha** y filtra por **Estado** con los desplegables. **Pendientes de hoy** usa la fecha programada de entrega o recogida, no la fecha de registro. Si eliges un estado concreto desde **Pendientes de hoy** o **Actuales**, la fecha pasa a **Todas** para incluir también pedidos cerrados. El encabezado muestra cuántas ventas coinciden y cada fecha aparece una sola vez, encima de sus tarjetas.

---

## 3. Mi cuenta — cambiar tu propia clave

Disponible para cualquier rol, en **Mi cuenta**.

1. Escribe tu **clave actual**.
2. Escribe la **clave nueva** (mínimo 6 caracteres) y confírmala.
3. Pulsa **Actualizar clave**.

Cada campo de clave tiene un **ojito** a la derecha: púlsalo para ver lo que estás escribiendo y vuelve a pulsarlo para ocultarlo. Lo mismo ocurre al crear un usuario y al cambiar la clave de otro desde **Usuarios**.

Se exige la clave actual a propósito: si alguien se quedara con tu sesión abierta, no podría apropiarse de la cuenta.

Si la clave actual es incorrecta verás *"La contrasena actual no es correcta"*.

---

## 4. Usuarios (solo ADMIN)

### Crear un usuario

En **Usuarios**, pulsa **+ Nuevo usuario** para desplegar el formulario:

1. **Nombre** (opcional) y **Usuario para ingresar** (obligatorio y único; es lo que la persona escribe en el inicio de sesión).
2. **Contraseña** inicial, mínimo 6 caracteres.
3. **Rol**: `Administrador`, `Tendero`, `Revendedor` o `Domiciliario`. Para tenderos y revendedores puedes marcar **También es domiciliario**.
4. Pulsa **Crear usuario**.

La clave se encripta con bcrypt antes de guardarse. Entrégasela a la persona y pídele que la cambie desde **Mi cuenta**.

Si el correo ya está en uso verás *"El correo X ya esta registrado"*.

En la tabla, cada fila muestra el **nombre** y debajo **Usuario para ingresar: …**. Tu propia fila lleva la etiqueta **Tu**.

### Cambiar la clave de otro usuario

Útil cuando alguien olvidó su clave: no necesitas conocer la anterior.

1. En la tabla de usuarios, busca la fila de la persona.
2. En la columna **Clave**, pulsa **Cambiar clave**.
3. Escribe la clave nueva y pulsa **Guardar**.

### Activar o desactivar un usuario

En la columna **Acceso**, el botón **Desactivar** / **Activar** corta o restituye el acceso sin borrar el historial de la persona.

- El efecto es **inmediato**: un usuario desactivado que tenga la sesión abierta recibe *"El usuario esta desactivado. Contacta al administrador"* en su siguiente acción.
- No puedes desactivarte a ti mismo: así la tienda nunca se queda sin administrador.

---

## 5. Catálogo e inventario

Los productos se crean en el **Catálogo** con su nombre, SKU, **precio real** (costo) y **precio de venta**: pueden ser **generales** (los ven todos los vendedores) o de **un tendero** (solo lo ven él y sus revendedores). Solo el administrador crea productos y define y cambia esos precios. Cada vendedor **agrega a su propio inventario** los productos que maneja y que ve en su catálogo, eligiendo solo el producto y su stock: los precios de referencia son los del catálogo. El mismo producto puede tener cantidades distintas en cada inventario.

### Catálogo (solo ADMIN)

En **Catálogo**, **+ Nuevo producto** crea el producto con sus dos precios. El campo **Catálogo de** define quién lo ve: **Todos los vendedores (general)** o un tendero en particular. Un producto asignado a un tendero solo lo ven (y lo pueden vender) ese tendero, sus revendedores y el administrador; los demás tenderos no lo ven. Cada tendero nuevo parte sin productos propios, y solo ve los generales. En la tabla puedes filtrar por **Catálogo de**. Se puede editar nombre, SKU, precios y a quién pertenece; reasignar un producto a un tendero solo es posible si nadie más (fuera de ese tendero y sus revendedores) lo tiene en su inventario. Al cambiar el precio de venta, las ventas aún pendientes que tenían el precio anterior se recalculan; las ya cerradas no cambian, ni tampoco el precio real que ya quedó registrado en ventas anteriores. Solo se puede eliminar un producto si no está en ningún inventario ni en ventas. El SKU es único en toda la tienda: dos tenderos no pueden usar el mismo.

### Ver el inventario de otro usuario (ADMIN, solo lectura)

En **Inventario**, el selector **Inventario de** cambia entre tenderos y revendedores. El administrador solo consulta: ve stock, precio real, precio de venta e historial, pero no puede agregar productos, registrar entradas o salidas, transferir ni cambiar precios de un inventario (el precio de referencia se cambia en el **Catálogo**). Tampoco crea ni edita ventas: las ve en **Ventas** y en el **Inicio**. Si al administrador le quedara stock de antes, aparece el aviso **Pasar todo mi inventario a un tendero**, que lo mueve completo y lo deja en 0. Cada tendero o revendedor modifica únicamente su propio inventario.

### Agregar un producto al inventario

Pulsa **+ Agregar al inventario**, elige el producto del catálogo y escribe el stock inicial. Si pones stock inicial, la descripción es obligatoria (por defecto "Stock inicial") y queda como la primera entrada del historial. No se escriben precios: salen del catálogo.

### La lista

Cada producto se ve en una línea con su nombre y **precio de venta**. Toca la línea para desplegar el resto: precio real, margen, stock y las acciones **Entrada**, **Salida** e **Historial**.

### Modificar el stock: entradas y salidas

El stock **no se edita directamente**. Solo cambia con:
- **Entrada:** suma unidades (por ejemplo, mercancía recibida).
- **Salida:** resta unidades (por ejemplo, mercancía entregada a otra persona). No puede dejar el stock en negativo.
- **Ventas:** descuentan solas al registrarse y devuelven al cancelar o eliminar la venta. Una venta **puede registrarse aunque no haya stock**: el stock queda en negativo (marcado como *por reponer*) y se compensa con la siguiente entrada.

Cada entrada y salida exige una **descripción** y queda en el **Historial** con el usuario, la fecha y el stock resultante. Los inventarios de distintos vendedores no se sincronizan: si Juan entrega 5 a Pedro, Juan registra una salida y Pedro registra su propia entrada.

Los productos con 5 unidades o menos se marcan como **(bajo)**.

### Entrada / salida desde la parte alta

Junto a **+ Agregar al inventario** está el botón **+ Entrada / salida**. Despliega un formulario donde eliges el **producto**, el **movimiento** (Entrada o Salida), la **cantidad** y el **motivo** (obligatorio). Al registrar, el formulario queda abierto para cargar varios movimientos seguidos y debajo aparece una **tabla** con las últimas entradas y salidas: fecha, movimiento, producto, cantidad, motivo y quién lo registró.

La tabla muestra solo movimientos hechos a mano; las ventas (y sus devoluciones) no aparecen allí porque descuentan solas.

---

## 6. Ventas

### Registrar una venta

En **Ventas**, pulsa **+ Nueva venta** para desplegar el formulario:

1. **Descripción** (obligatoria), **Referencia** y **Dirección** (opcionales; solo la parte necesaria, por ejemplo el distrito; sin dirección la venta aparece como *Retiro en tienda*).
2. **Método de pago**: Efectivo o Transferencia (el método previsto; cada cobro registra el suyo).
3. **Pago recibido**: déjalo en *Pendiente de pago*, o márcalo como *Ya pagado* para registrar el cobro por el total.
4. Elige el **producto** con el buscador de cada línea: escribe parte del nombre o del **código (SKU)** y toca el resultado (con el teclado, ↑ ↓ y Enter). Luego indica la **cantidad**; el **precio unitario** se llena solo con el del catálogo (ver *Sobre los precios*). Con **Agregar producto** sumas más líneas a la misma venta. La lista de productos se vuelve a cargar al abrir el formulario y al agregar una línea, así que un producto creado o cambiado en el catálogo aparece sin salir de la venta; si no lo ves, pulsa **Actualizar productos** (no borra lo que ya escribiste).
5. Revisa el **Total estimado** y pulsa **Registrar venta**. El envío siempre parte como *Nuevo*.

Al guardarse, el stock de cada producto se descuenta automáticamente **del inventario del vendedor**.

**Vendedor:** por defecto vendes desde tu propio inventario. Si eres ADMIN y hay más de un usuario con inventario, el campo **Vender desde el inventario de** te deja elegir de quién descontar; los productos disponibles cambian según el vendedor. Al editar una venta, ADMIN puede cambiar **Asignar venta a** para que el tendero elegido la vea; el stock se devuelve al inventario anterior y se descuenta del nuevo.

**Horario de entrega:** el campo **Hora** acepta cualquier hora del día (de 00:00 a 23:59). Al elegirla, la entrega queda en una ventana que empieza en esa hora y dura los minutos definidos en **Parámetros** (30 por defecto): con 19:00 se muestra de 19:00 a 19:30. Es opcional.

**Tipo de entrega:** una venta nueva parte como **Envío a domicilio** (cámbialo a recogida si el cliente retira en la tienda).

**Envío a domicilio:** escribe la dirección y pulsa **Calcular km desde la dirección** para llenar los kilómetros automáticamente (ver sección 7).

**Sobre los precios:** cada línea toma sola el **precio de venta** que el producto tiene en el catálogo, así que no hay que escribirlo. Si en esa venta quieres cobrar otro valor, pulsa **Cambiar precio** sobre la línea y escríbelo (**Usar el del catálogo** lo devuelve al automático). El precio cobrado queda congelado en la venta: cambiarlo después en el catálogo no altera las ventas ya registradas (salvo las pendientes que aún tenían el precio anterior, que se recalculan).

**Pedido sin productos:** quita todas las líneas de producto con el botón de la papelera y registra la venta. No toca el stock y se marca como *Pedido sin productos*. Con **Envío a domicilio** y los kilómetros calculados, cobra únicamente el envío.

**Si no hay stock suficiente** la venta se registra igual: el formulario te avisa que el stock quedará en negativo hasta que registres la entrada de mercancía.

### Editar una venta

En la fila de la venta pulsa **Editar**, cambia cualquier dato o los productos y pulsa **Guardar cambios**. El stock se ajusta solo por la diferencia (se devuelve lo que ya no se vende y se descuenta lo nuevo) y queda en el historial. Si falta stock, la edición se registra igual y el stock queda en negativo.

### Filtrar por fecha, estadísticas e informe

En **Historial de ventas**, los campos **Desde** y **Hasta** (junto a Hoy / Semana / Mes) filtran la tabla por el día en que se registró cada venta. Con un rango elegido:

- El resumen (**Efectivo recibido** y **Deliverys acumulados**) pasa a calcularse sobre ese rango: el efectivo según el día del cobro y los envíos según el día de entrega, aunque la venta se haya registrado antes.
- **Descargar Excel** baja solo las ventas del rango y el archivo se llama `ventas-AAAA-MM-DD_a_AAAA-MM-DD.xlsx`.

Si eliges una sola fecha, el rango es ese día. **Limpiar** o cualquiera de los botones Hoy / Semana / Mes / Todos quitan el rango. **Todos** muestra todas las ventas y calcula el resumen sobre todo el historial. La búsqueda y los filtros de Pago y Envío se combinan con las fechas.

### Reporte de ventas en PDF

En **Historial de ventas**, el botón **Reporte PDF** abre un panel para elegir **Desde** y **Hasta** (hay atajos: Hoy, Ayer, Últimos 7 días, Este mes; si ya filtraste por fechas, parte de ese rango). El administrador además puede elegir el **Vendedor** o dejar **Todos**; un tendero solo obtiene lo suyo. Al pulsar **Descargar PDF** se baja un archivo para entregar con:

1. **Efectivo recibido**, **deliverys realizados** (cantidad y total) y las transferencias recibidas, que no cuentan como efectivo.
2. **Total a entregar al tendero** = efectivo recibido − total de deliverys. Si los deliverys superan al efectivo, el reporte dice **Falta para cubrir deliverys**. Los cobros cuentan por el día en que se registraron y los envíos por el día en que se entregaron.
3. **Productos que salieron del stock**: cuántas unidades salieron de cada producto en el periodo (sin pedidos cancelados).
4. **Detalle de pedidos** del periodo, uno por uno: fecha, referencia, productos, entrega, cobros y saldo.

Los pedidos listados son los registrados dentro del rango; el efectivo y los deliverys se calculan por la fecha de cada cobro y de cada entrega. Las tarjetas **Efectivo recibido** y **Deliverys realizados** de la pantalla usan exactamente la misma regla que el PDF, así que muestran los mismos montos para el mismo periodo y los mismos vendedores (si usas búsqueda o filtros de Pago/Envío, la pantalla solo suma lo filtrado). Un delivery solo suma cuando está **Entregado**, por su fecha de entrega; los pedidos entregados antes de que el sistema guardara esa fecha se ubican por su fecha programada o de venta, así que también suman dentro de su periodo. Los **por entregar** se muestran aparte y no suman. El reporte no modifica stock ni ventas.

### Eliminar una venta

En la fila de la venta pulsa **Eliminar** y confirma. La venta se borra y sus unidades vuelven al inventario.

**Para borrar varias por fecha (solo ADMIN):** en **Ventas → Historial de ventas**, pulsa **Borrar ventas por fecha**. En la ventana, elige **Desde** y deja **Hasta** vacío para ver un solo día, o indica el último día del rango. Se usa la fecha de registro en la zona horaria de la tienda y se mantienen la búsqueda y los filtros de pago y envío.

Marca las ventas que quieras borrar (hasta 200), pulsa **Continuar** y revisa la cantidad antes de confirmar **Eliminar**. Cambiar las fechas limpia la selección. Cancelar no borra nada. La eliminación definitiva también borra los cobros asociados y devuelve al inventario las unidades que seguían descontadas.

### Cobros (pago total o parcial)

El estado del pago **no se edita a mano**: se calcula con los cobros registrados. Pulsa **Cobros** en una venta (en Ventas, Inicio o Entregas) para ver el detalle:

- Cada cobro guarda el **importe**, el **método** (efectivo o transferencia), **quién lo recibió** y la fecha. Una venta puede cobrarse en varios cobros, por ejemplo una parte en efectivo y otra por transferencia.
- El estado pasa solo a **Pago parcial** cuando se cobró menos del total y a **Pagado** cuando se completa. No se puede cobrar más que el saldo, ni en un pedido cancelado.
- Un cobro registrado por error se **anula** con un motivo obligatorio: queda en el historial tachado y deja de contar. Pueden registrar y anular cobros el vendedor de la venta, el administrador y los domiciliarios.
- Si editas una venta y cambia el total, el estado se recalcula con lo ya cobrado.

El reporte muestra **Cobrado** (suma de cobros) y **Por cobrar** (saldo de las ventas no canceladas).

### Cambiar el estado del envío

La columna **Envío** tiene un desplegable que guarda al instante:

| Estado      | Significado                       |
| ----------- | --------------------------------- |
| Nuevo       | Aún no despachado                 |
| Empacado    | Listo para salir                  |
| En camino   | En camino                         |
| Entregado   | Recibido por el cliente           |
| Cancelado   | El pedido se canceló              |

Al pasar un pedido a **Cancelado**, sus unidades **vuelven al stock** del vendedor (queda en el historial). Si lo reactivas, se vuelven a descontar (aunque no haya stock: queda en negativo).

Si un cambio falla, el desplegable vuelve solo a su valor anterior y muestra el motivo: lo que ves siempre refleja lo que está guardado.

### Descargar una etiqueta de envío

**Una sola vez, como administrador:** en **Parámetros → Etiqueta de envío**, selecciona el PDF original `etiquetas_20-Nov.pdf` y pulsa **Guardar plantilla**. Solo se sube la primera página con los campos que cambian o se eliminan ya borrados. Si la tienda ya tiene la plantilla anterior, no es necesario volver a subirla.

En **Inicio** o **Entregas**, pulsa **Descargar etiqueta** dentro del cuadro de la dirección de un domicilio **Nuevo**, **Empacado** o **En camino**. También está disponible para los trámites. El PDF se descarga directamente con la dirección ya guardada en el pedido; no hace falta volver a escribirla. Si la dirección es incorrecta, edítala en la venta antes de descargar. Imprime la única página a **tamaño real (100 %)**.

La calle de la cabecera y el campo **Dirección** muestran la misma dirección del pedido. Al calcular los kilómetros en la venta se guardan el código postal, la localidad y el barrio que encuentre el mapa, y se imprimen en la etiqueta. Revisa la dirección que muestra el cálculo: el mapa puede equivocarse o no proporcionar todos los datos. Los datos no disponibles quedan vacíos. Si cambias la dirección debes volver a calcular; para una venta anterior, edítala, pulsa **Calcular km desde la dirección** y guarda los cambios.

La fecha es la de la descarga (hora de Buenos Aires). Se imprime un número de venta aleatorio de ocho dígitos, generado en cada descarga; no identifica la venta en la tienda. No se imprimen el número de envío ni el destinatario. La referencia y el **QR siguen siendo los del ejemplo**: no es una nueva guía de la transportadora. Si la dirección o la ubicación no caben, se pide revisar la dirección del pedido en lugar de imprimirla cortada.

---

## 7. Cotizar envío

En **Cotizar envío** escribes una dirección y la app calcula los **kilómetros por carretera** desde el punto fijo de la tienda y el **precio del delivery** (km × tarifa por km, redondeado hacia arriba a la unidad: 4.7 km × 1.7 = 7.99 → 8). Si el resultado queda por debajo del **mínimo configurado**, se cobra ese mínimo. Incluye el distrito o la ciudad para que ubique bien la dirección; abajo se muestra la dirección encontrada para confirmar que es la correcta.

El mismo cálculo está disponible dentro del formulario de venta (botón **Calcular km desde la dirección**).

Requiere configurar el punto de salida y la tarifa: ver [CONFIGURACION.md](./CONFIGURACION.md#cotización-del-delivery).

---

## 8. Reporte en PDF

En **Reporte** se resume el estado de la tienda: ventas registradas, total vendido, cobrado y por cobrar, **costo de lo vendido y ganancia**, stock a precio real y a precio de venta, estado de pagos y envíos, stock actual (con los productos de stock bajo) y el listado de pedidos con la ganancia de cada uno.

- La **ganancia** es venta de productos − costo registrado al vender; no incluye el envío ni las ventas canceladas.
- El **ADMIN** puede filtrar por inventario con el selector **Reporte de** (por defecto, todos) y ve un **resumen por vendedor**. Un STAFF solo ve su propio reporte.

1. Deja **Todo** para incluir el historial completo o elige fechas. El administrador ve todos los vendedores por defecto; los demás solo ven su propio inventario.
2. Pulsa **Revisar cierre**. Por producto verás **inicial + otros movimientos − ventas netas = stock esperado**. La primera carga se incluye en el inicial; las reposiciones, salidas y transferencias posteriores van en otros movimientos. Las devoluciones reducen las ventas netas. Por ejemplo: empezaste con 12, recibiste 3 más y vendiste 8; deberías tener **7**. Las ventas registradas descuentan stock aunque aún estén por entregar. Un negativo indica unidades por reponer.
3. Verifica las unidades físicamente y pulsa **Descargar PDF**. No tienes que escribir el conteo. El PDF corresponde a la vista que revisaste: no ajusta stock ni elimina historial. Si corriges una venta, pulsa **Actualizar cierre** para preparar otra copia.

El PDF muestra el stock inicial y esperado, y después cada venta: fecha (sin hora), referencia, dirección o recogida, productos, importe sin envío, envío, total y cobros vigentes desglosados por método. También conserva los resúmenes de ventas, ganancia y stock bajo.

**Rendición a la tendera = efectivo recibido − envíos a domicilio realizados.** Los cobros cuentan por la fecha en que se recibieron, incluso si la venta es anterior. No cuentan las transferencias ni los cobros anulados como efectivo. Se descuenta cada envío marcado como entregado según su fecha real de entrega, aunque el cliente haya pagado por transferencia o aún deba. Por ejemplo, con 100 en efectivo y dos envíos de 5, entregas **90**. Si falta dinero para cubrir los envíos, se indica el faltante.

Los envíos entregados antes de que la aplicación empezara a guardar la fecha real de entrega se incluyen en **Todo**. Si filtras por fechas, el informe advierte cuánto queda sin fecha y que la rendición es parcial; no inventa un día de entrega.

También puedes usar **Imprimir / Guardar PDF** para imprimir la pantalla del reporte desde el navegador.

---

## 9. Dashboard

| Métrica           | Qué cuenta                                                        |
| ----------------- | ----------------------------------------------------------------- |
| Ventas totales    | Suma de los totales de todas las ventas                           |
| Pagos pendientes  | Ventas con el pago en estado Pendiente                            |
| Envíos pendientes | Ventas con envío Pendiente o En tránsito                          |
| Stock bajo        | Productos activos con 5 unidades o menos                          |

Se recalculan en cada visita a la página.

---

## 10. Chat

Conversaciones **temporales** entre usuarios (por ejemplo, administrador y vendedor, o entre domiciliarios). Está disponible para todos los roles en **Chat**.

1. Elige a la persona en la lista de la izquierda (en celular, la lista ocupa la pantalla y al elegir se abre la conversación).
2. Escribe el mensaje y pulsa **Enviar**.

- Cada conversación es privada: solo la ven las dos personas.
- Los mensajes **se borran solos a las 24 horas**.
- La conversación se actualiza sola cada pocos segundos. Los mensajes sin leer aparecen con un contador en la lista y junto a **Chat** en el menú.
- Solo se puede escribir a usuarios activos.

---

## 11. Cerrar sesión

El botón **Cerrar sesión**, abajo en el menú lateral, borra la cookie y te devuelve al inicio de sesión. Recomendado en equipos compartidos.

---

## 12. Problemas frecuentes

| Situación | Causa y solución |
| --------- | ---------------- |
| *"Correo o contrasena incorrectos"* | Credenciales mal escritas, o el correo no existe. Si olvidaste la clave, pide a otro admin que te la cambie (sección 4). |
| *"El usuario esta desactivado"* | Un admin desactivó la cuenta. Pide que la reactiven. |
| La app te devuelve al login sola | La sesión venció (`AUTH_TOKEN_TTL_HOURS`). Vuelve a entrar. |
| *"Solo un administrador puede gestionar usuarios"* | Tu rol es STAFF; pide a un admin que haga el cambio o que te suba de rol. |
| *"Stock insuficiente para X"* | Solo ocurre al registrar una **salida** manual con más unidades de las disponibles. Las ventas sí se registran sin stock. Ajusta la cantidad o registra una entrada antes. |
| No puedes desactivarte a ti mismo | Es intencional, para no dejar la tienda sin administrador. Usa otra cuenta admin. |
| *"Falta configurar el punto de salida de la tienda"* | Define `STORE_ORIGIN_LAT` y `STORE_ORIGIN_LNG` en `.env` (ver [CONFIGURACION.md](./CONFIGURACION.md#cotización-del-delivery)). |
| *"No se encontro la direccion"* | Agrega barrio, ciudad o un punto de referencia a la dirección. |
| *"El producto X no pertenece al inventario de este vendedor"* | La venta mezcla productos de inventarios distintos; elige el vendedor correcto y sus productos. |
| Nadie puede entrar y no hay admin disponible | Ejecuta `npm run db:seed` con un `SEED_ADMIN_EMAIL` nuevo en `.env`: crea otro administrador sin tocar los datos existentes. |

---

## 13. Recomendaciones de seguridad

- Cambia `SEED_ADMIN_PASSWORD` **antes** del primer seed, y vuelve a cambiar la clave desde **Mi cuenta** tras el primer acceso.
- `AUTH_SECRET` debe ser una cadena larga y aleatoria (mínimo 32 caracteres). Si se filtra, cualquiera podría falsificar sesiones.
- El archivo `.env` **no** se versiona (está en `.gitignore`). Comparte únicamente `.env.example`.
- Da rol **Staff** por defecto; reserva **Administrador** para quien realmente gestione usuarios.
- Desactiva las cuentas que dejen de usarse en lugar de compartir credenciales.
