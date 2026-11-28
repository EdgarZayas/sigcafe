# SIGCafe · Diseño del dashboard operativo

Propuesta para el panel de Encargado y Administrador de SIGCafe. El panel abre en **Hoy** y debe responder en la primera pantalla cuánto se vendió, si la caja cuadró y qué urge reponer. La gráfica de ventas ocupa el mayor espacio. El corte y la reposición se leen a su lado incluso mientras se dibuja la gráfica.

## 1. Dirección visual

El dashboard comparte el menú verde, el isotipo y el fondo marfil de Caja, Tickets e Inventario. Las tarjetas y tablas son claras. La gráfica usa verde profundo y barras caramelo, con un reflejo que realza el intervalo seleccionado. El encabezado recibe una luz cálida tenue. En la columna lateral, el color señala estados que requieren lectura o acción.

| Referencia | Aplicación en SIGCafe |
| --- | --- |
| Capital Overview | Concentrar el peso en una gráfica, con filtros compactos y una columna lateral. Iluminar el intervalo seleccionado y mostrar sus cifras exactas junto a él. |
| Dashboard Compute Network | Dar profundidad al encabezado con luz localizada. Llevar su jerarquía de filas a los cortes y existencias, con separadores discretos y estados legibles. |
| Nexus Core | Concentrar la animación en un foco reconocible. En SIGCafe ese foco será la gráfica de ventas. Al abrir el panel, una luz cálida enciende las barras desde su base. |
| `dashboard-2-v1.zip` | Tomar las tarjetas modulares y el tratamiento de barras degradadas como referencias de composición. El ZIP trae datos de muestra y controles de demostración. |

Las capturas guían la luz, el contraste y la densidad. Los `.md` de Aura y el contenido del ZIP son referencias visuales. La operación se rige por [FUNCIONES.md](FUNCIONES.md) y por los contratos vigentes de SIGCafe.

## 2. Primera pantalla

```text
Navegación SIGCafe │ Resumen de operación          Caja · Origen · Actualización
                   │ [Hoy] [Últimos 7 días] [Desde … Hasta] [Turno ▾]
                   │
                   │ Ventas netas  │ Tickets vigentes │ Ticket promedio │ Cancelaciones
                   │
                   │ Ventas por hora / día                  │ Estado de caja
                   │                                        │ Esperado · Contado · Diferencia
                   │ Gráfica amplia con detalle puntual     ├───────────────────────────
                   │ y acceso a los folios del intervalo    │ Reposición prioritaria
                   │                                        │ Artículos y existencias
                   │
                   │ Formas de pago       Cortes de caja       Productos más vendidos
                   │ Mermas                Existencias por reponer
```

**Escritorio.** Conservar la navegación de la aplicación. La retícula es de 12 columnas con separación de 16 px. Los cuatro indicadores usan 3 columnas cada uno. La gráfica usa 8 y el lateral 4, con dos paneles apilados. En una ventana de 1366 × 768 deben verse los filtros, los indicadores y el estado de caja y reposición sin desplazarse. Los controles remotos muestran la caja seleccionada en la franja de contexto.

**Ventana estrecha y consulta móvil.** A 1024 px, los indicadores pasan a 2 × 2 y la navegación usa el mismo comportamiento que los demás módulos. Por debajo de 900 px, ordenar filtros, indicadores, caja, reposición y gráfica. Los filtros se ajustan a su contenido. Las tablas pueden desplazarse dentro de su propio contenedor y los importes completos siguen disponibles a 390 px.

### Sistema visual

| Token | Valor | Uso |
| --- | --- | --- |
| Fondo | `#F8F6F0` | Marfil compartido con los módulos operativos. |
| Superficie | `#FFFDF9` | Tarjetas, tablas y filtros. |
| Superficie elevada | `#EEE5D9` | Controles resaltados. |
| Borde de superficie | `#DED5C9` | Divisiones y contornos decorativos. |
| Borde de control | `#877664` | Límites de controles que necesitan distinguirse. |
| Texto principal | `#29211C` | Cifras, títulos y contenido. |
| Texto secundario | `#66594D` | Fechas, unidades y etiquetas. |
| Verde de marca | `#294D3C` | Menú y acciones principales. |
| Verde profundo | `#20382E` | Fondo de la gráfica, con texto marfil. |
| Caramelo | `#EFB885` | Acento de la gráfica y su acción principal. |
| Verde de estado | `#296047` | Corte cuadrado y sincronización confirmada. |
| Ámbar | `#7B4A10` | Reposición, datos pendientes y diferencias por revisar. |
| Rojo | `#9F332C` | Faltante de efectivo, error o acceso denegado. |

Usar **Manrope Variable** en títulos y cifras, y **DM Sans Variable** en etiquetas, controles y tablas. Ambas ya se distribuyen con el proyecto. Título 28–32 px, cifra principal 32–36 px, demás cifras 24–28 px, texto operativo 14–16 px. Alinear importes a la derecha con números tabulares. Usar radios de 14 px en superficies y 8 px en controles, con 16–20 px de relleno por panel. En botones cobre, usar texto espresso.

El dashboard local y remoto comparten la paleta clara. El escritorio conserva el mismo menú, isotipo y posición que los demás módulos. El encabezado utiliza un degradado radial cálido sobre la superficie clara, y el verde profundo queda concentrado en la gráfica.

## 3. Animación e iluminación

| Momento | Secuencia y duración | Qué comunica |
| --- | --- | --- |
| Entrada al resumen | El reflejo dentro de la gráfica aparece en el borde superior izquierdo y se asienta en 480 ms. Las barras aparecen desde la línea base en 520 ms, con un desfase de 70 ms desde el encendido. Las cifras y los controles aparecen desde que sus datos están disponibles. | Sitúa el foco en ventas durante la primera lectura. En un período vacío se muestra el efecto de luz y el mensaje del gráfico. |
| Explorar la gráfica | Con puntero, foco de teclado o toque, el intervalo activo recibe un halo de 140 ms y muestra fecha u hora, ventas netas y tickets. Activarlo fija el detalle y ofrece **Ver tickets**. | Permite identificar el importe y llegar a sus folios. |
| Aplicar un filtro | El gráfico actualiza su serie en 180–240 ms con el mismo espacio reservado. Los KPI entran con sus valores definitivos. | Hace visible la actualización sin mover los controles ni quitar el foco. |
| Confirmar un cambio | Cuando un dato confirmado modifica un estado visible, por ejemplo al recibirse un nuevo corte, su borde se ilumina una vez durante 320 ms. | Distingue una actualización real de una consulta periódica. |

Mantener el reflejo estático en reposo. Los importes siempre muestran valores exactos y las consultas periódicas conservan el foco, la posición y el intervalo seleccionado si sigue disponible. Usar transiciones de opacidad y transformación en capas locales, con un degradado CSS y un gráfico ligero. La versión inicial funciona con recursos locales y un acabado estático cuando el equipo reduce el movimiento. Con `prefers-reduced-motion`, mostrar el gráfico completo de inmediato y mantener el detalle por foco o toque. [W3C — Animación de interacciones](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)

## 4. Interacción y significado de los datos

**Filtros.** «Hoy», «Últimos 7 días» y rango inclusivo. El rango inválido se indica junto al campo y se conserva el último aplicado. Abrir el intervalo de 7 días contando hoy. Mantener el rango al cambiar de caja y limpiar un turno que ya no corresponda. El escritorio identifica su propia caja como contexto fijo. La consulta central permite elegir una caja autorizada, con el nombre operativo si existe o su identificador como respaldo. El filtro de turno muestra responsable y fecha de apertura. Usar una zona horaria de operación declarada para el día, los cortes y las etiquetas de ambas vistas, con `America/Mexico_City` como valor propuesto a confirmar según la caja.

| Elemento | Regla de datos | Acción |
| --- | --- | --- |
| Ventas netas, tickets y promedio | Sumar ventas vigentes por fecha de venta y turno. Contar folios vigentes. Dividir el total en centavos entre los tickets y redondear el promedio al centavo al presentarlo en MXN con formato `es-MX`. Sin tickets, el promedio muestra «Sin ventas». Una solicitud de cancelación conserva vigente la venta hasta que se autorice. | **Ver ventas** abre el detalle del período y turno. |
| Cancelaciones | Contar ventas ya canceladas cuya venta original pertenece al filtro. Una cancelación posterior puede actualizar las ventas netas de un día anterior. El movimiento de devolución se concilia con su propia fecha y turno. | **Ver cancelaciones** muestra folio, motivo y autorizador según los datos disponibles y el permiso. |
| Gráfica de ventas | Hora local para un día y día local para un rango. Una barra por intervalo con su total en MXN, y eje desde cero. Reservar el cero para intervalos cubiertos por los datos. Las horas futuras aparecen vacías y el gráfico remoto muestra la hora de su última versión para indicar cuándo pueden faltar ventas. | **Ver tickets** conserva rango, caja, turno y el intervalo. Dar una vista tabular equivalente del gráfico. |
| Estado de caja y cortes | En el lateral, mostrar un turno abierto dentro del filtro o el cierre más reciente del alcance. En la tabla, mostrar turnos que coinciden con el rango, incluido uno abierto antes de medianoche. Cada corte representa el turno completo y muestra responsable, apertura o cierre, esperado, contado y diferencia. Para un turno abierto, mostrar el esperado al momento y «Pendiente de conteo». | **Ver corte** abre el detalle del turno con fondo, efectivo, devoluciones, retiros y tarjeta por separado. |
| Formas de pago | Efectivo y tarjeta con columnas **Cobrado** y **Devuelto**. Agrupar los cobros por fecha y turno de venta, y las devoluciones por fecha y turno de devolución. | Consultar sus folios. La tarjeta corresponde a cobros registrados en SIGCafe después de confirmarlos en la terminal externa. |
| Productos más vendidos | Sumar unidades e importe de partidas de ventas vigentes, usando su precio histórico y la identidad y presentación del producto. Distinguir presentaciones con el mismo nombre. | **Ver detalle** abre las partidas o los folios del producto en el filtro activo. |
| Reposición | Mostrar artículos con existencia igual o inferior a su mínimo. Priorizar agotados y después artículos bajo el mínimo o en él. Mostrar existencia y mínimo en g, ml o piezas, con hora de lectura local o recepción remota del informe. Rango y turno afectan el histórico de ventas, cortes y mermas, y la reposición sigue mostrando la última existencia conocida de la caja seleccionada. | **Ver existencias** abre el detalle. En escritorio puede continuar a Inventario con el artículo seleccionado. |
| Mermas | Agrupar los movimientos de merma por artículo, motivo y unidad base. El filtro de turno usa el horario del turno porque el movimiento actual carece de un identificador de turno. Etiquetarlo «Durante el horario del turno». | **Ver movimientos** abre el historial de esa merma. El consumo conservado tras cancelar un preparado queda asociado al folio original. |

Para un turno cerrado, usar los importes de cierre guardados. La diferencia es **contado − esperado**. Mostrar «Cuadrado» con cero, «Faltante» con importe negativo y «Sobrante» con importe positivo. En un turno abierto, el esperado es **fondo inicial + cobros en efectivo − devoluciones en efectivo − retiros**. El pago con tarjeta se conserva fuera del cálculo de efectivo.

Las acciones de detalle preservan el contexto y devuelven el foco al origen al cerrar. Los nombres de las acciones corresponden a destinos funcionales. La vista de escritorio enlaza con los módulos operativos existentes y la remota abre detalles de consulta con sus datos autorizados. Usar texto e icono además del color en alertas y estados, foco visible, objetivos táctiles de 44 px en móvil y acceso por teclado a filtros, gráfica y tablas. Objetivo de contraste de 4.5:1 para texto normal y 3:1 para límites, foco y gráficos necesarios. [W3C — Contraste de texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [W3C — Contraste de controles y gráficos](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## 5. Datos locales, remotos y estados de pantalla

| Situación | Respuesta del panel |
| --- | --- |
| Caja local | Mostrar «Datos guardados en esta caja», con estado de conexión, movimientos pendientes y última sincronización confirmada. Las ventas guardadas siguen consultables durante una desconexión y después de reiniciar. |
| Informe remoto vigente | Mostrar «Datos recibidos» con la hora de la última versión aceptada y «Último contacto» con su propia hora. Un contacto puede confirmar disponibilidad sin cambiar los importes ni renovar la hora de recepción de datos. |
| Caja remota sin contacto reciente | Mantener el último informe con «Actualización pendiente», caja y horas visibles. La consulta central muestra sus datos disponibles y desconoce los movimientos aún guardados solo en caja. |
| Error temporal de consulta central | Con una sesión autorizada, mantener la última lectura disponible durante la sesión, mostrar su hora real y ofrecer **Reintentar**. En una denegación de acceso o al salir, retirar los datos de la vista. |
| Carga inicial y ausencia de datos | Mantener el tamaño de los paneles con marcadores estáticos. «Sin ventas», «Sin cortes», «Sin mermas» y «Sin cajas sincronizadas» son estados distintos. Mostrar «Existencias al día» cuando hay datos de inventario y ningún artículo requiere reposición. Reservar «Sin datos de inventario» para la ausencia de datos. |

Encargado y Administrador acceden al resumen. Cajero opera sus flujos autorizados de caja, turnos y tickets. Aplicar el alcance también en los comandos de Tauri y en la API. En remoto, las acciones son de lectura. Comprar, registrar una merma, autorizar una devolución o cerrar un turno se hace desde el módulo de escritorio correspondiente y con sus permisos.

## 6. Alcance de implementación

El repositorio actual usa React y Vite, Tauri con redb local y Fastify con MongoDB para sincronización. La propuesta conserva esa base y extiende el panel que ya comparten la aplicación de escritorio y la consulta central.

| Área | Existe en el código revisado | Agregar o ajustar |
| --- | --- | --- |
| Resumen compartido | [Dashboard.tsx](src/Dashboard.tsx) tiene fechas, turno, cuatro KPI, barras horarias, pagos, ranking, cortes, reposición y mermas. | Jerarquía visual y animación, accesos a detalle, serie por día cuando corresponda, estados de carga y vacío, ranking por presentación y zona horaria coherente. |
| Cortes e inventario | [Operations.tsx](src/Operations.tsx) ya muestra esperado y contado en cortes. [store.rs](src-tauri/src/store.rs) suministra los importes y movimientos del informe. | Reusar los datos del corte y los módulos de destino. Mostrar los importes en el dashboard, revisar el filtro para turnos nocturnos y hacer visible la vigencia del inventario. |
| Contexto local | [App.tsx](src/App.tsx) conoce rol, caja, turno, conexión y cola. | Pasar ese contexto al encabezado del resumen y conservar los accesos autorizados. |
| Contexto remoto | [Remote.tsx](src/Remote.tsx) selecciona una caja y consulta `/api/reports` cada 30 s. El [`updated` de MongoDB](backend/src/storage.ts) también se renueva mediante contactos sin datos nuevos. | Separar hora de contacto de hora de recepción de una nueva versión del informe. Para informes anteriores que no traigan esa distinción, usar «Hora de recepción no disponible». Conservar filtros al cambiar de caja y durante actualizaciones periódicas. |

**Orden de entrega.** Primero, alinear filtros, estados y cálculos con datos persistidos y cerrar la navegación a detalles. Después, aplicar la composición, la luz y el movimiento al resumen local. Por último, extender el mismo tratamiento al reporte remoto con sus dos horas de vigencia y verificarlo contra el servidor configurado. La lámina de diseño puede evaluarse con un conjunto de prueba identificado. En el producto, cada cifra y cada estado provienen de la operación o del último informe recibido.

## 7. Pruebas de aceptación del rediseño

| Escenario | Resultado verificable |
| --- | --- |
| Abrir con $500, cobrar en efectivo $75 por un agua y dos lattes, registrar merma de 100 ml y cerrar con $570 | KPI de $75, un ticket y promedio de $75. El intervalo de la gráfica enlaza al mismo folio. El corte muestra $575 esperado, $570 contado y «Faltante −$5». Mermas muestra 100 ml de leche. El historial de inventario muestra 500 ml de salida total de leche, incluidos los 400 ml de la venta. |
| Cancelar en otro turno o después de medianoche | La venta sale de los netos de su período original y la devolución se ve en el período y turno que la registró. Un corte nocturno aparece cuando su turno coincide con el filtro e indica que cubre el turno completo. |
| Cobrar sin internet, reiniciar y reenviar | El panel local conserva la venta. El informe central la muestra una sola vez tras recibirla. Un contacto posterior sin movimientos cambia solo «Último contacto». |
| Rango vacío, turno abierto, inventario al mínimo y API caída | Cada caso presenta su estado propio. Un turno sin conteo carece de diferencia registrada y un artículo justo en su mínimo entra en reposición. La consulta remota indica si está mostrando la última lectura disponible durante la sesión. |
| Teclado, toque y movimiento reducido | Los mismos datos y acciones están disponibles. El detalle se puede abrir y cerrar con teclado, el foco se conserva y se usa la versión estática cuando se pide reducir movimiento. |
| Calidad visual en Windows y en consulta remota | Revisar Tauri/WebView2 a 1366 × 768 y 1024 × 768, incluida escala de Windows al 125 %, y la vista remota a 390 px. Verificar legibilidad del panel, importes completos, controles interactivos desde la primera lectura, cero desplazamiento horizontal de página y ausencia de saltos al filtrar. |

## Referencias visuales

- [Aura — Capital Overview Dashboard](https://www.aura.build/design-systems/capital-overview-dashboard-1) y `capital-overview-dashboard-1-DESIGN.md`.
- [Aura — Dashboard Compute Network](https://www.aura.build/design-systems/dashboard-compute-network) y `dashboard-compute-network-DESIGN.md`.
- [Aura — Nexus Core Dashboard](https://www.aura.build/design-systems/nexus-core-dashboard) y `nexus-core-dashboard-DESIGN.md`.
- Tres capturas adjuntas y `dashboard-2-v1.zip`, referencia de composición con el bloque Efferd `dashboard-2`.
