# Laboratorio 14: ejecución y capturas

Guía personal de preparación. El informe Word distingue las comprobaciones realizadas de las evidencias que requieren su teléfono y su cuenta de GitHub.

## Inicio

Abra esta carpeta en VS Code y ejecute `docker compose up --build -d`. Acceda a http://localhost:8080. El token de administrador local de ejemplo es `lab-admin-local`; el operador utiliza `lab-operator-local`. Son accesos de demostración, no credenciales de producción.

Para ejecutar sin Docker, abra dos terminales: en la primera use `npm.cmd ci` y `npm.cmd run api`; en la segunda, `npm.cmd start`. La dirección será http://localhost:4200.

## Capturas del informe

1. **Estructura y dependencias:** explorador de VS Code con `src`, `api`, `packages/shared`, `mobile`, Dockerfile y workflow. Terminal con `npm.cmd ls --depth=0`.
2. **Catálogo y alertas:** navegador con productos, stock, categorías, paginador y alertas críticas. Mantenga visible la dirección local.
3. **Búsqueda combinada:** busque `para`, seleccione Medicamentos y active Solo stock crítico. Muestre el resultado filtrado. El código del listado evidencia `combineLatest`, `debounceTime(350)`, `distinctUntilChanged` y `switchMap`.
4. **Nuevo producto:** pulse Nuevo Producto. Capture SKU editable y Guardar Producto. Utilice SKU `PRD-9001`, código `7759001000011`, nombre `Producto de laboratorio`, categoría `Insumos`, compra 4, venta 8 y mínimo 5.
5. **Errores de formulario:** nombre de tres caracteres, precio de venta igual al costo y mínimo 0. Active perecedero sin fecha. Capture los mensajes específicos; no presente una ventana nativa del navegador como prueba del formulario reactivo.
6. **SKU duplicado:** escriba `MED-4821`. Espere la comprobación asíncrona y capture el error. El SKU existente depende del catálogo semilla.
7. **Edición y cierre controlado:** abra Editar; capture el SKU bloqueado. Cambie el nombre e intente cerrar con Escape: capture la confirmación y conserve o descarte los cambios según su prueba.
8. **Kardex:** registre entrada y salida con motivo y lote. Compruebe que cambia el stock. Intente una salida superior al disponible: capture el rechazo y la conservación de existencias. La corrección se realiza mediante movimiento inverso, sin borrar el original.
9. **Proveedores y reporte:** registre un proveedor de prueba y consulte el resumen financiero. El valor de costo y venta corresponde al inventario actual, no a utilidad realizada por ventas.
10. **Pruebas y build:** ejecute los comandos del README. Capture la salida real de Jasmine, pruebas API/cola y compilación. No declare una ejecución satisfactoria si hubo errores.
11. **Docker:** capture `docker compose ps` y el navegador en el puerto 8080. Compruebe una ruta interna al recargar para demostrar el fallback SPA.
12. **Aplicación móvil real:** en `mobile`, ejecute `npm.cmd ci` y `npx.cmd expo start`. Use Expo Go compatible con SDK 58 o una compilación de desarrollo compatible. Introduzca la IP LAN de la API y el token de operador. Capture el teléfono, no una ventana web estrecha.
13. **Cola sin conexión:** sincronice el catálogo, desconecte la red y registre dos movimientos. Capture los pendientes en orden; reconecte y sincronice. Una salida rechazada debe conservar la cabecera e impedir adelantar la siguiente.
14. **Escaneo y conteo:** escanee dos veces el mismo código, cerrando y abriendo el lector entre unidades. Debe aparecer una sola fila con cantidad 2. Envíe el conteo para revisión; el stock no cambia automáticamente.
15. **Conflicto entre dispositivos:** prepare una unidad disponible, registre una salida móvil sin conexión y consuma esa unidad desde web. Sincronice el móvil y capture el rechazo. Revise el inventario físico antes de descartar el pendiente.
16. **Repositorio y Actions:** una vez creado y enviado el repositorio, capture los archivos y la ejecución de `Inventory CI`. Solo marque Actions aprobado cuando los tres trabajos finalicen en verde.

## Entrega

Revise la carátula, las conclusiones y la matriz de comprobación del informe. Complete únicamente las capturas pendientes con evidencia real. No incluya `node_modules`, datos locales de inventario, archivos `.env` ni credenciales. El ZIP de entrega contiene el proyecto y los documentos; subir a Classroom es una acción que realiza el estudiante.

