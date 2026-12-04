# MariaDB migration – phase 1

Branch is not production-ready. QA and PROD database connectivity and basic rollback probe were verified manually before this change. This commit adds an opt-in server-side catalog transport only; it deliberately does not switch the catalog publisher or administrative writes. No secrets are stored here.

Environment variables (Preview only initially):
- MERLY_STORAGE=mariadb
- MERLY_MARIA_CATALOG_URL=https://datos.merlyimport.com/api/merly_catalog_qa.php
- MERLY_MARIA_TOKEN (secret)

Next: verify response contract against deployed PHP; compare public product ranking and normalized snapshot; implement operation-specific transactional writes for products, drafts, audits, site content and leads; validate QA isolation of published snapshots; certify E2E and compare latency before switching production. Do not remove DATABASE_URL or cancel Neon yet.

## Evidencia de restauración en QA

El 4 de diciembre de 2026 se instaló el PHP del commit `d07b023`.
La ruta rechazó GET con HTTP 405 y POST sin token con HTTP 401.
La lectura autenticada devolvió HTTP 200 y 246 productos. El conteo
corresponde a productos de la API, no a todas las tablas migradas.
Una restauración autenticada de un producto sintético devolvió HTTP 200,
conservó sus dos escalas de precio y generó una entrada de auditoría.
Se retiraron los registros de prueba. Una consulta posterior confirmó cero
residuos del intento anterior de actualización en productos, precios y auditoría.
La restauración sobre un producto sintético existente reemplazó su escala anterior
por dos nuevas y conservó el antes y el después en auditoría. La limpieza pasó.
La prueba desde PHP CLI invocó la función desplegada en una transacción,
confirmó las escrituras y ejecutó rollback antes del commit. La API confirmó
que el producto y el precio original seguían intactos y que la entrada de
auditoría revertida no persistió. La limpieza pasó.

Dos solicitudes simultáneas a la ruta HTTPS de QA devolvieron HTTP 200.
La auditoría encadenó ambas operaciones y el producto final conservó el
nombre y los precios completos de la última restauración. La limpieza pasó.

Para probar el manejo de errores por HTTP se ejecutó una copia temporal del
PHP desplegado, accesible solo por loopback y con una excepción inyectada
antes del commit. Devolvió HTTP 503; la ruta HTTPS de QA confirmó que el
producto y los precios originales seguían intactos y que la entrada
revertida no persistió. Se retiró el producto sintético y el proceso y la
copia temporal se eliminaron al finalizar. La ruta pública no se modificó.

## Siguiente bloque: borradores de productos

La rama implementa lectura, guardado por lote, eliminación y publicación de
borradores con MariaDB. Una publicación guarda producto, escalas de precio y
auditoría, y elimina el borrador dentro de la misma transacción. El modo Neon
conserva su ruta anterior. La publicación del snapshot público continúa
pendiente de migrar y debe validarse por separado.

Verificación local: TypeScript, ESLint del módulo de borradores, análisis de
sintaxis PHP y cinco pruebas de administración y catálogo. Se actualizó el
doble de prueba del catálogo para representar el modo sin MariaDB.

El PHP de `cbeda92` pasó `php -l` en el hosting y quedó instalado en la ruta
HTTPS de QA. El contenido previo de `d07b023` se verificó por SHA-256 antes
del reemplazo y se respaldó fuera del directorio público.

El ciclo autenticado por HTTPS contra MariaDB QA pasó seis comprobaciones
con un producto sintético: crear y listar, editar, eliminar sin publicar,
publicar un producto nuevo, verificar datos y auditoría, y volver a publicar
sobre un producto existente. Se confirmó el reemplazo de sus precios, el
registro del antes y el después, y el retiro del borrador al publicar.
La limpieza de los datos sintéticos pasó.

La validación cubre la API PHP y MariaDB. Quedan pendientes la prueba desde
la interfaz de administración y el snapshot público antes del pase.

## Publicación y criterios de pase

El modo Preview puede publicar y leer `catalog/qa/published-v1.json` con
`MERLY_QA_SNAPSHOT=1`, `MERLY_STORAGE=mariadb` y la URL del catálogo QA.
Su etiqueta de caché también está separada. La publicación con MariaDB
en producción sigue bloqueada hasta completar estas verificaciones:

| Verificación | Estado |
| --- | --- |
| Restauración y borradores por HTTPS contra MariaDB QA | Verificado |
| Interfaz Preview, publicación QA, invalidación de caché y lectura del snapshot | Pendiente |
| Paridad de catálogo, SEO y latencia frente a la línea base | Pendiente |
| Banners, configuración, prospectos y protección de inicio de sesión | Pendiente |
| Inventario y conciliación de ventas históricas de /control y módulo financiero | Pendiente |
| Respaldo, conciliación de cambios y reversión del corte de producción | Pendiente |

Antes de cambiar el tráfico, comparar los registros por clave y los totales
por tabla, guardar el snapshot público vigente y registrar el despliegue y
la configuración de producción que servirán para revertir. Durante el corte,
conciliar el último delta de escrituras. Si hay que revertir después de
habilitar escrituras en MariaDB, registrar y reconciliar esas operaciones
antes de restablecer Neon como fuente de escritura.

La verificación local del candidato pasó TypeScript, ESLint, 35 pruebas
y el build. Durante el build, la consulta al snapshot remoto agotó su
tiempo de espera y se utilizó la copia incluida. El build exitoso no
certifica la disponibilidad ni la latencia del snapshot remoto.
