# SIGCafe

Punto de venta de escritorio para Windows con caja, inventario por receta, cortes y consulta central. Las ventas se guardan en redb, incluso si la API está apagada. El backend Fastify recibe la cola de cada caja y mantiene en MongoDB el informe que consulta el encargado.

## Instalar y abrir la caja

En un equipo autorizado, instala el paquete de Windows o abre el ejecutable de producción con Microsoft Edge WebView2 Runtime instalado. Si la caja ya tiene usuarios en la nube, inicia sesión con una de esas cuentas; el escritorio verifica contraseña y rol en MongoDB y descarga los datos de esa caja antes de abrirla. Si la caja está vacía, el alta inicial se autoriza una sola vez con la credencial privada de caja. Descargar la app por sí sola no crea una cuenta ni concede acceso a MongoDB. Para recuperar una caja desde archivo, elige **Restaurar desde respaldo**.

1. En **Usuarios**, crea las cuentas de cajeros y encargados. Para actualizar el rol o restablecer la contraseña de una cuenta, usa el mismo nombre.
2. Revisa el catálogo inicial en **Productos y recetas**. Incluye agua y latte para las pruebas de aceptación. Cada presentación tiene su precio y composición. Las existencias comienzan en cero.
3. En **Ingredientes** configura las unidades, presentaciones de compra, equivalencias y mínimos. Registra el inventario físico inicial en **Inventario → Conteo**, o ingresa una compra por número de presentaciones.
4. Abre un turno en **Turnos y cortes**. Agrega productos, confirma el medio de pago y cobra. En tarjeta, confirma la aprobación en la terminal bancaria externa.
5. En **Tickets**, selecciona el folio para imprimir o solicitar cancelación. Configura la impresora térmica en Windows y selecciona su ancho de papel en el diálogo de impresión. El encargado autoriza la devolución con un turno abierto. Indica si las unidades de reventa regresan al inventario. Los preparados conservan su consumo histórico.
6. Registra el efectivo contado y confirma el corte. El dashboard permite revisar el período, los productos, las mermas y los artículos por reponer.

Cada instalación conserva la base en el directorio local de datos de la aplicación con el nombre `sigcafe.redb`. Para pruebas o cajas independientes, define `SIGCAFE_DATA_DIR` con una carpeta absoluta antes de abrir la aplicación.

## Desarrollar y compilar

Se requieren Node.js 22.12 o posterior, Rust estable con destino MSVC x64, Visual Studio Build Tools con C++ de escritorio, Windows SDK y WebView2. Desde la carpeta que contiene este README:

```powershell
npm ci
npm run tauri dev
```

Tauri arranca Vite. El acceso a datos y la sesión local se ejecutan en Rust dentro de la aplicación de escritorio. Para abrir la web local contra ClusterZ, inicia el backend en una terminal (`cd backend; npm run dev`) y Vite en otra (`npm run dev`); Vite reenvía `/api` al backend local.

```powershell
npm run build
npm run tauri build -- --bundles nsis
cd backend
npm ci
npm run build
npm start
```

El ejecutable queda en `src-tauri/target/release/sigcafe.exe` y el instalador en `src-tauri/target/release/bundle/nsis/`. La API escucha en `127.0.0.1:3000` por defecto. `HOST` y `PORT` controlan su dirección de escucha. La ruta `/health` indica si el proceso tiene almacenamiento central configurado.

## Configurar MongoDB y la sincronización

El backend carga el archivo `.env` de la raíz si existe. Las variables ya definidas en el proceso tienen prioridad. Para usar la base ClusterZ, guarda la URI en `MONGODB_URI` y agrega `MONGODB_DB=ClusterZ` en ese archivo. Verifica el arranque con `Invoke-RestMethod http://127.0.0.1:3000/health`. La respuesta debe indicar `storage` con valor `mongodb`.

Usa un despliegue MongoDB que admita transacciones (por ejemplo, Atlas o un conjunto de réplicas). Define las siguientes variables en el entorno de los procesos antes de iniciarlos. Guarda las credenciales fuera del repositorio.

| Proceso | Variable | Valor |
| --- | --- | --- |
| API | `MONGODB_URI` | URI de MongoDB. La cuenta necesita crear las colecciones e índices iniciales y leer y escribir en ellos. |
| API | `MONGODB_DB` | Nombre de la base. Por defecto, `sigcafe`. |
| API | `SIGCAFE_CREDENTIALS` | Arreglo JSON de credenciales. Cada entrada tiene `role` y `token`. Para el rol `Caja`, incluye además `box` con el identificador completo que muestra el panel de sincronización. Usa tokens aleatorios distintos, de al menos 32 caracteres. |
| Escritorio | `SIGCAFE_API` | Origen HTTPS del backend. Para pruebas en la misma computadora se admite HTTP en localhost o 127.0.0.1. |
| Escritorio | `SIGCAFE_BOX_TOKEN` | Token emitido para esa caja en el backend. |

`SIGCAFE_BOX_TOKEN` es una credencial privada: configúrala solo en equipos autorizados y nunca la incluyas en el instalador, el frontend, el repositorio ni un archivo distribuido junto con la app. La activación inicial usa ese token para crear una única cuenta administradora en la nube cuando esa caja aún no tiene usuarios. En equipos sin token, la app no permite crear cuentas ni sincronizar con la nube.

La web en `/` y el escritorio conectado autentican a cajeros, encargados y administradores contra los usuarios guardados en MongoDB; las contraseñas se verifican con su hash Argon2. El escritorio conserva la cuenta local para permitir el inicio offline si no responde el servidor; si MongoDB sí responde y rechaza las credenciales, no acepta una contraseña local anterior. El acceso a `/remote.html` está reservado a encargados y administradores. **Caja** usa un token de servicio para sincronizar únicamente su identificador. `SIGCAFE_CREDENTIALS` conserva credenciales de servicio del lado del servidor; no es la contraseña de usuario.

La caja compara la versión al iniciar sesión y al recuperar conexión; recibe avisos SSE de cambios y mantiene una consulta de respaldo cada 60 segundos. Solo descarga la copia completa cuando la versión cambió. En una caja que todavía no tiene copia central, envía la cola histórica completa para crear un punto inicial consistente, incluso si algunas operaciones figuraban como enviadas a otro destino. Después envía solo operaciones pendientes. Si la web avanzó mientras había operaciones offline, el servidor vuelve a aplicar esas operaciones sobre el estado central en orden y conserva sus identificadores. Si alguna ya no es válida con el estado actual (por ejemplo, por falta de existencias), rechaza el lote y mantiene la cola local para revisión; no reemplaza los datos centrales ni borra las operaciones pendientes. La web también recibe avisos SSE de cambios de versión, los agrupa y vuelve a leer el estado central con una consulta de respaldo cada cinco minutos. Al reconectarse ambos clientes solicitan la versión vigente; los avisos no sustituyen la persistencia ni el historial de operaciones. MongoDB confirma eventos, usuarios y estado en transacciones. La API acepta hasta 32 MiB por solicitud; mide ese volumen con el historial real antes de un despliegue prolongado.

Para operar desde otro equipo, sirve el frontend compilado y la API bajo el mismo origen HTTPS y abre `/`. Inicia sesión con una cuenta de esa caja. Un escritorio recién instalado verifica la cuenta contra la nube y solo después descarga el estado y las cuentas; si la caja está vacía, el primer administrador se provisiona una sola vez con el token privado de caja. `/remote.html` ofrece el dashboard de consulta. La operación web requiere conexión; la caja de escritorio conserva su funcionamiento offline. Los respaldos y restauraciones siguen disponibles solo desde el escritorio.

## Convertir una caja de pruebas existente

Cierra SIGCafe, abre PowerShell desde la raíz y ejecuta:

```powershell
python scripts/import_sqlite.py --replay
```

Abre la versión nueva de SIGCafe. Importará el catálogo, las cuentas, las existencias, los folios, el identificador de caja y la cola desde el archivo temporal `sigcafe-import.json`. Conserva el SQLite original como respaldo y retira el JSON temporal tras verificar la caja, ya que contiene los hashes de contraseña. Si necesitas convertir un respaldo antiguo, usa `--source` con la ruta de ese archivo y `--data-dir` con una carpeta nueva.

Usa `--replay` al cambiar a un MongoDB vacío. Conserva el identificador y la secuencia de los eventos, pero permite reenviar también los que ya tenían acuse en PostgreSQL. La consulta central se vuelve a construir desde la cola y el informe de cada caja tras sincronizar.

## Respaldar y restaurar

En **Sincronización**, el administrador indica una carpeta existente con ruta absoluta. Se crea una copia redb con nombre único, se verifica su integridad y se comparan datos antes de registrar el éxito. Se recuerda la última carpeta utilizada. Para conservar el respaldo fuera del equipo, usa un destino bajo el control de la cafetería y verifica la transferencia del archivo completo. Los respaldos contienen información operativa y los hashes de las cuentas.

Para reemplazar una caja, cierra la instalación anterior, transfiere el respaldo a la nueva computadora y restaura desde la pantalla inicial con una cuenta administradora del archivo. Se conservan el identificador de caja y las operaciones pendientes. Dos instalaciones activas con el mismo identificador generarían historiales incompatibles. Verifica folios, existencias y último corte antes de retomar ventas. La consulta remota es un informe; la recuperación completa requiere el archivo redb.

## Pruebas

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

La prueba usa bases temporales, crea tres roles, verifica rechazo de operaciones sin permiso, abre con $500, cobra $75 y revisa el consumo de agua, café, leche y vasos. También verifica la reversión de un cobro inválido, la merma, un corte con −$5, el reinicio, la recuperación de un respaldo y los efectos de cambiar una receta y cancelar una venta.

Para probar el envío real, prepara una **base MongoDB de pruebas dedicada** y define `SIGCAFE_TEST_MONGODB_URI` con la URI de un conjunto de réplicas de pruebas. La prueba crea y elimina su propia base temporal. Desde la raíz:

```powershell
npm --prefix backend run build
node backend/test/acceptance.mjs
```

El ensayo levanta la API de prueba en localhost (puerto 39187 por defecto), crea credenciales efímeras, reenvía la misma cola, verifica los permisos de lectura y escritura y contrasta el informe central. Las operaciones de prueba quedan identificadas con una caja aleatoria.

## Componentes

| Carpeta | Responsabilidad |
| --- | --- |
| `src/` | Interfaz React en español, caja, administración y dashboard local y remoto. |
| `src-tauri/src/` | Sesión y permisos, redb, transacciones, cola, respaldos y cliente de sincronización. |
| `backend/` | Recepción autenticada de eventos, idempotencia y consulta central en MongoDB. |
| `public/media/` | Fotografía editorial y recursos WebP de productos e ingredientes generados con Higgsfield y distribuidos con la aplicación. |

Los requisitos de negocio y el ejemplo de aceptación se encuentran en [FUNCIONES.md](FUNCIONES.md).
