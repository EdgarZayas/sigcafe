# SIGCafe · Especificación funcional

SIGCafe permitirá cobrar en una cafetería, cerrar turnos y explicar cómo cambia el inventario con cada venta, compra o merma. La aplicación de escritorio deberá funcionar sin internet. La web ofrecerá los mismos módulos y permisos mientras esté conectada a MongoDB; al recuperar conexión, el escritorio descargará los cambios centrales sin descartar su cola offline.

**Estado del proyecto.** La web y el escritorio comparten operaciones centrales cuando hay conexión. La caja de escritorio conserva el trabajo offline y la API intenta reejecutar las operaciones pendientes sobre el último estado central; si una operación ya no es válida, se conserva la cola y se informa el conflicto. La web recibe avisos de versión y agrupa las actualizaciones; el escritorio compara versiones periódicamente y descarga datos solo cuando cambian. Falta validar el flujo completo con cortes de conexión y cargas concurrentes.

La app descargada no crea cuentas ni contiene credenciales de nube. La primera cuenta administradora se provisiona una sola vez en MongoDB mediante una credencial privada de caja configurada fuera del instalador. En equipos con cuentas existentes, el escritorio verifica usuario y contraseña en MongoDB antes de abrir la caja y descarga la copia central después de la autenticación. Si el servidor no está disponible, usa la cuenta local ya guardada para permitir trabajo offline; si el servidor rechaza la contraseña, no acepta una contraseña local anterior.

## 1. Cobros, tickets y cortes de caja

| Momento | Qué podrá hacer el usuario | Qué conservará SIGCafe |
| --- | --- | --- |
| Apertura | Abrir un turno en una caja y capturar el fondo inicial. | Caja, responsable, fecha, hora y fondo. Solo podrá existir un turno abierto por caja. |
| Venta | Agregar productos y cantidades, revisar el total y registrar efectivo o tarjeta. Para efectivo, calcular el cambio. | Folio único, turno, cajero, partidas con su precio al cobrar y forma de pago. En la primera versión, el cajero confirmará en la terminal bancaria que la tarjeta fue aprobada. |
| Ticket | Imprimir después de guardar la venta o buscarla por folio y reimprimirla. | El mismo folio, importe y detalle en cada reimpresión. Un fallo de impresión permitirá recuperar la venta. |
| Retiro | Registrar efectivo retirado durante el turno. | Importe, motivo, responsable y hora para el corte. |
| Cancelación | Solicitar la cancelación de una venta y registrar la autorización del encargado. | Venta original, motivo, autorizador, devolución de dinero y destino de la mercancía. Los productos recuperables regresarán a existencias. Una bebida ya preparada conservará su consumo de ingredientes. |
| Cierre | Capturar el efectivo contado y comparar con el esperado. | Fondo inicial + ventas en efectivo − devoluciones en efectivo − retiros. La diferencia será el efectivo contado menos el esperado. Los pagos con tarjeta se mostrarán por separado. |

## 2. Productos, ingredientes y recetas

**Producto** es lo que el cajero puede vender. Tendrá nombre, categoría, presentación, precio y estado activo. Un artículo podrá darse de baja para ventas futuras y seguir apareciendo en tickets anteriores.

| Ejemplo ilustrativo | Tipo | Efecto de vender una unidad |
| --- | --- | --- |
| Agua embotellada de 600 ml | Producto de reventa | Descuenta una botella del inventario de agua. |
| Latte mediano | Producto preparado al momento | Descuenta los componentes de su receta. |
| Leche entera | Ingrediente | Se controla en mililitros. Una compra de dos envases de un litro suma 2 000 ml. |
| Vaso mediano | Insumo de empaque | Se controla por pieza y puede formar parte de una receta. |

Cada ingrediente o insumo tendrá una unidad base de inventario (g, ml o pieza), una presentación de compra con su equivalencia y un mínimo de reposición. Cada presentación vendible de un producto preparado tendrá su propia receta.

**Ejemplo de receta.** Un latte mediano utiliza 18 g de café, 200 ml de leche y 1 vaso. Vender dos descuenta 36 g, 400 ml y 2 vasos. El descuento ocurre al confirmar la venta. Modificar la receta después afectará las ventas futuras y conservará las cantidades consumidas en ventas anteriores.

## 3. Inventario

- **Entradas por compra.** Registrar artículo, presentación, cantidad recibida, fecha y responsable. Convertir lo recibido a su unidad base.
- **Salidas por venta.** Guardar la venta y sus movimientos de inventario en una misma transacción local. Cada partida aplicará el descuento de reventa o el consumo de receta que le corresponda.
- **Mermas.** Registrar cantidad y motivo, por ejemplo leche caducada. Si una cancelación ya conservó el consumo de una bebida desechada, evitar un segundo descuento.
- **Conteo físico.** Comparar existencia registrada y contada. Un ajuste autorizado registrará la diferencia y su motivo.
- **Consulta de movimientos.** Mostrar entradas, salidas y saldo por artículo, fecha y origen. Desde un consumo por venta se podrá consultar su folio.

## 4. Usuarios y permisos

| Rol propuesto | Acciones |
| --- | --- |
| Cajero | Abrir y cerrar su turno, cobrar, reimprimir tickets y solicitar cancelaciones. |
| Encargado | Revisar cortes, autorizar cancelaciones y retiros, registrar compras y mermas, aprobar ajustes y consultar el dashboard. |
| Administrador | Gestionar usuarios y permisos, catálogo, precios, recetas, mínimos de inventario y configuración de respaldos. |

La caja deberá validar los permisos también cuando opere sin conexión. La web y la API verificarán los mismos permisos con cuentas almacenadas en la nube. Cada operación sensible conservará quién la realizó y, cuando corresponda, quién la autorizó.

## 5. Dashboard del encargado

La vista inicial responderá cuánto se vendió, si la caja cuadró y qué hace falta reponer. Abrirá con el día actual y permitirá filtrar por fecha, caja y turno. El inventario mostrará la existencia al último dato disponible, con su hora de actualización.

| Indicador o vista | Cómo se obtiene | Para qué sirve |
| --- | --- | --- |
| Ventas netas y tickets | Suma de ventas vigentes y conteo de sus folios en el período. Las cancelaciones se mostrarán por separado. | Conocer ingreso por ventas y volumen de operaciones. |
| Ticket promedio | Ventas netas divididas entre tickets vigentes. Sin tickets se mostrará «Sin ventas». | Distinguir un cambio en el número de clientes atendidos de uno en el importe por operación. |
| Cobros por forma de pago | Totales de efectivo y tarjeta con sus devoluciones identificadas. | Conciliar caja y terminal. |
| Cortes por turno | Estado abierto o cerrado, responsable, efectivo esperado, contado y diferencia. | Identificar diferencias que requieren revisión. |
| Productos más vendidos | Unidades vendidas e importe por producto, excluyendo ventas canceladas. | Planificar compras y preparación. |
| Existencias y mermas | Artículos en su mínimo o por debajo y cantidades desperdiciadas por artículo y motivo, en su unidad base. | Priorizar reposiciones e investigar pérdidas. |

La vista remota indicará hasta qué hora recibió movimientos de cada caja. Una caja desconectada figurará como pendiente de actualización. En la caja local se podrá consultar el turno actual aun sin conexión.

## 6. Nube y recuperación

1. La caja guardará en una sola transacción local de redb la venta, el consumo de inventario y la operación pendiente antes de emitir el ticket. La web guardará cada operación central con sus permisos y efectos en una transacción MongoDB.
2. Al recuperar conexión, el escritorio enviará sus movimientos y descargará la copia central si no tiene operaciones locales pendientes. Si la versión central no cambió, una consulta ligera evitará descargar el informe completo. Cada operación conservará su identificador en los reintentos para que MongoDB la registre una sola vez.
3. Si la web avanzó mientras había operaciones offline, la API las reejecutará en orden sobre el estado central, conservando los identificadores para evitar duplicados. Si una operación ya no es válida, se rechaza el lote y el escritorio conserva su cola para revisión; nunca reemplaza datos centrales con una copia local antigua.
4. Los respaldos permitirán recuperar catálogo, recetas, ventas, inventario y cortes desde el escritorio. Se mostrará la fecha del último respaldo correcto. La recuperación deberá probarse comparando folios, existencias y el último corte restaurado.
5. La web y la aplicación de escritorio recibirán avisos SSE de cambios confirmados en su caja y agruparán avisos cercanos antes de consultar el estado. Al reconectar solicitarán la versión vigente; los avisos aceleran la actualización, pero no sustituyen el historial ni la consulta periódica de recuperación.

## 7. Orden de desarrollo y prueba de aceptación

**Primera entrega local.** Usuarios y roles, catálogo de reventa y preparados, recetas, inventario, cobro, ticket, corte y dashboard local. **Segunda entrega.** Sincronización, consulta remota del dashboard y restauración desde un respaldo.

| Prueba con datos de ejemplo | Resultado esperado |
| --- | --- |
| Abrir con $500. Vender en efectivo un agua de $15 y dos lattes de $30 cada uno. | Venta de $75, un ticket y efectivo esperado de $575. Salen una botella, 36 g de café, 400 ml de leche y dos vasos. |
| Registrar una merma de 100 ml de leche. Reimprimir el ticket y cerrar con $570 contados. | La leche registra 500 ml de salida total. La reimpresión conserva el folio. El corte muestra una diferencia de −$5. |
| Realizar el cobro sin internet, reiniciar la aplicación, recuperar la conexión y repetir el envío. | La venta sobrevive al reinicio. El dashboard remoto muestra una sola venta de $75 y el mismo corte que la caja. |
