"""Build the Spanish laboratory report from the retained DOCX reference."""
import argparse
import hashlib
import json
from copy import deepcopy
from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

parser = argparse.ArgumentParser()
parser.add_argument('--reference', required=True)
parser.add_argument('--output', required=True)
parser.add_argument('--evidence', required=True)
args = parser.parse_args()
reference = Path(args.reference)
output = Path(args.output)
evidence = json.loads(Path(args.evidence).read_text(encoding='utf-8-sig'))
doc = Document(reference)
source_paragraphs = list(doc.paragraphs)
patterns = {
    'body': deepcopy(source_paragraphs[14]._p),
    'h1': deepcopy(source_paragraphs[13]._p),
    'h2': deepcopy(source_paragraphs[17]._p),
    'code': deepcopy(source_paragraphs[41]._p),
    'figure': deepcopy(source_paragraphs[43]._p),
    'caption': deepcopy(source_paragraphs[44]._p)
}
source_table_style = doc.tables[0].style
source_table_properties = deepcopy(doc.tables[0]._tbl.tblPr)
section = doc.sections[0]
contract = [
    '# Laboratory 14 template contract',
    f'Reference: {reference}',
    f'SHA256: {hashlib.sha256(reference.read_bytes()).hexdigest()}',
    'Rendered reference: tmp/reference/reference.pdf, 24 pages. One portrait section.',
    f'Page: {section.page_width.inches} × {section.page_height.inches} inches.',
    f'Margins: {section.top_margin.inches}, {section.right_margin.inches}, {section.bottom_margin.inches}, {section.left_margin.inches} inches.',
    'Retain cover paragraphs 0–12; replace laboratory number and project title only.',
    'Replace report body after the cover with Laboratory 14 content using cloned source paragraph roles.',
    'Body prototype: word/document.xml / body / p[15], Times New Roman 12, justified, 1.5 line spacing, 6 pt after.',
    'Heading prototypes: source paragraphs 13 and 17; bold 12 pt, 12 pt before/6 pt after.',
    'Code prototype: source paragraph 41; preserve its shading and monospace properties.',
    'Figure prototypes: source paragraphs 43–44, bold figure number and italic caption.',
    'Tables reuse source table properties; new headers repeat, rows may grow.',
    'Preserve styles, numbering, header/footer/page fields and section geometry. Add image relationships and content types only as required.',
    'Editable parts: document.xml, document relationships, image parts/content types, settings field-refresh flag. Other package parts are preserve-only.',
    'No source images, comments or content controls. Captures inserted only from actual local browser execution.',
    'Template page patterns inspected: cover, flowing prose, shaded code, figures, tables and references.',
    'Final gate: Word PDF export, every page visually inspected, source hash unchanged.'
]
contract_path = Path('tmp/artifact.md')
contract_path.parent.mkdir(parents=True, exist_ok=True)
contract_path.write_text('\n'.join(contract), encoding='utf-8')

def replace_text(paragraph, text):
    # Keep the paragraph and first run formatting from the retained pattern.
    rpr = deepcopy(paragraph.runs[0]._r.rPr) if paragraph.runs and paragraph.runs[0]._r.rPr is not None else None
    for child in list(paragraph._p):
        if child.tag != qn('w:pPr'):
            paragraph._p.remove(child)
    run = paragraph.add_run(text)
    if rpr is not None:
        run._r.insert(0, rpr)

replace_text(source_paragraphs[3], 'Laboratorio 14')
replace_text(source_paragraphs[4], 'Examen final: sistema de inventario FarmaStock')
body = doc._element.body
keep = {id(p._p) for p in source_paragraphs[:13]}
for child in list(body):
    if child.tag != qn('w:sectPr') and id(child) not in keep:
        body.remove(child)

def paragraph(text, role='body'):
    from docx.text.paragraph import Paragraph
    element = deepcopy(patterns[role])
    body.insert(len(body) - 1, element)
    p = Paragraph(element, doc._body)
    replace_text(p, text)
    if role in ('h1', 'h2', 'figure', 'caption'):
        p.paragraph_format.keep_with_next = True
    return p

def table(headers, rows):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = source_table_style
    t._tbl.remove(t._tbl.tblPr)
    t._tbl.insert(0, deepcopy(source_table_properties))
    for cell, value in zip(t.rows[0].cells, headers):
        cell.text = str(value)
        for run in cell.paragraphs[0].runs:
            run.bold = True
    repeat = OxmlElement('w:tblHeader')
    t.rows[0]._tr.get_or_add_trPr().append(repeat)
    for row in rows:
        for cell, value in zip(t.add_row().cells, row):
            cell.text = str(value)
    for row in t.rows:
        for cell in row.cells:
            for p in cell.paragraphs:
                p.paragraph_format.line_spacing = 1.0
                p.paragraph_format.space_after = Pt(4)
                for run in p.runs:
                    run.font.name = 'Times New Roman'
                    run.font.size = Pt(10)
    paragraph('')

figure_number = 0
def figure(filename, caption, note):
    global figure_number
    image = Path('output/evidencias') / filename
    if not image.exists():
        return
    figure_number += 1
    paragraph(f'Figura {figure_number}', 'figure')
    paragraph(caption, 'caption')
    p = doc.add_paragraph()
    p.paragraph_format.keep_with_next = True
    from PIL import Image
    with Image.open(image) as source_image:
        image_width, image_height = source_image.size
    width = min(6.3, 6.1 * image_width / image_height)
    p.add_run().add_picture(str(image), width=Inches(width))
    paragraph(f'Nota. {note}')

paragraph('1. Introducción', 'h1')
paragraph('El Laboratorio 14 desarrolla FarmaStock, un sistema de inventario farmacéutico con un panel Angular, una API REST local y una aplicación móvil para el operador de almacén. El objetivo es integrar búsqueda reactiva, formularios validados, control de existencias, pruebas HTTP y empaquetado con Docker. La solución corresponde al caso práctico y al checklist de la guía de examen final de IS-882 (Meneses Yaranga, 2026, pp. 1–5).')
paragraph('La implementación conserva una sola fuente de existencias: el historial de movimientos confirmados. El formulario de producto administra identificación, precios y mínimo de reposición; una entrada o salida modifica el stock. La interfaz móvil comparte reglas de validación y almacena una cola persistente para diferir el envío cuando no dispone de conexión.')
paragraph('1.1 Objetivo general', 'h2')
paragraph('Desarrollar y verificar una aplicación de inventario que consuma una API REST, reutilice reglas del dominio y permita preparar una entrega reproducible con código, pruebas, contenedores e informe.')
paragraph('1.2 Objetivos específicos', 'h2')
for text in [
    'Construir un catálogo paginado con filtros combinados y cancelación de consultas anteriores mediante RxJS.',
    'Implementar un modal reutilizable de creación y edición con validación síncrona, asíncrona, cruzada y condicional.',
    'Evitar stock negativo y preservar la auditoría mediante movimientos inmutables e idempotentes.',
    'Preparar la operación móvil con escaneo, conteos y sincronización FIFO persistente.',
    'Comprobar el servicio HTTP con Jasmine y preparar Docker y GitHub Actions sin confundir configuración con ejecución real.'
]: paragraph(text)

paragraph('2. Fundamentos y decisiones técnicas', 'h1')
paragraph('2.1 Separación de responsabilidades', 'h2')
paragraph('La carpeta src contiene el panel Angular y sus servicios HTTP; api implementa el servidor REST; packages/shared conserva validaciones y tipos del dominio; mobile contiene la aplicación React Native. La API valida nuevamente los datos recibidos, porque una interfaz válida no impide que otro cliente envíe una petición incorrecta. El catálogo semilla permite iniciar la práctica sin depender de una API pública de terceros.')
paragraph('Se eligió un servidor local con persistencia JSON para cubrir las reglas de auditoría, permisos y conflictos que una API fake de CRUD no garantiza por sí sola. El servidor serializa la comprobación y la escritura dentro de un proceso; escribe un archivo temporal y lo sustituye antes de confirmar el nuevo estado. Este alcance es adecuado para la práctica local. Varios procesos o servidores requieren una base de datos con transacciones y bloqueo.')
paragraph('2.2 RxJS y formularios reactivos', 'h2')
paragraph('La búsqueda usa debounceTime(350), distinctUntilChanged y switchMap. El primer operador agrupa cambios próximos del texto; el segundo evita repetir el mismo término; el tercero sustituye la suscripción HTTP anterior. combineLatest reúne término, categoría y estado crítico para consultar la API con un solo conjunto de filtros. El diálogo usa FormGroup y controles reactivos para presentar los errores junto al campo correspondiente.')
paragraph('La guía contiene una regla inicial que permite precios cero y otra específica del formulario que exige valores positivos y venta superior al costo. Se aplicó la regla específica de la página 3: costo y venta mayores que cero y precio de venta estrictamente mayor al costo. El stock mínimo debe ser entero positivo. El vencimiento se requiere solo cuando el producto es perecedero (Meneses Yaranga, 2026, pp. 1 y 3).')
paragraph('2.3 Auditoría, roles y alcance de seguridad', 'h2')
paragraph('El administrador puede modificar el catálogo, gestionar proveedores, consultar el valor del inventario y registrar ajustes inversos. El operador puede consultar productos y registrar movimientos o conteos, pero la API rechaza sus intentos de cambiar precios o desactivar productos. Los tokens configurables son controles de acceso de demostración local; no constituyen un sistema de identidad de usuarios. El despliegue público requiere autenticación de producción, HTTPS y almacenamiento transaccional.')
paragraph('2.4 Sincronización móvil', 'h2')
paragraph('La aplicación guarda el catálogo consultado y una cola FIFO en AsyncStorage. Cada operación conserva su identificador durante todos los reintentos; si la respuesta se pierde después de guardar en el servidor, repetir el mismo identificador recupera el resultado sin descontar dos veces. Una operación rechazada conserva la cabecera y bloquea las siguientes hasta que el operador revise el conflicto. La sincronización se reintenta en primer plano y al volver a la aplicación; no se afirma ejecución en segundo plano con la aplicación cerrada.')

paragraph('3. Desarrollo y evidencias', 'h1')
paragraph('3.1 Estructura e inicio del entorno', 'h2')
paragraph('El proyecto se instala desde la raíz mediante npm ci. El servidor local escucha en el puerto 3000 y Angular utiliza el puerto 4200 con proxy para /api. Docker Compose sirve la web en localhost:8080 y mantiene la información en un volumen. Los archivos de bloqueo registran las versiones que se utilizaron en las comprobaciones.')
paragraph('npm.cmd ci\nnpm.cmd run api\n# Segunda terminal\nnpm.cmd start\n# Alternativa con contenedores\ndocker compose up --build -d', 'code')
paragraph('3.2 Catálogo y búsqueda dinámica', 'h2')
paragraph('La tabla muestra nombre, SKU, código de barras, categoría, precio, existencias y estado de reposición. Un producto es crítico cuando su stock es menor o igual al mínimo. La búsqueda se resuelve en el servidor y la tabla incorpora paginación. La barra de progreso indica una consulta pendiente; los errores muestran una acción de reintento.')
figure('catalogo.png', 'Catálogo de productos con indicadores y alertas de reposición', 'Captura real de la aplicación local durante la verificación. Los datos iniciales proceden del catálogo semilla de la práctica.')
figure('filtros.png', 'Consulta combinada de texto, categoría y stock crítico', 'Los tres filtros forman una sola consulta lógica; las suscripciones anteriores se cancelan al cambiar el término.')
figure('codigo-rxjs.png', 'Código del flujo reactivo del catálogo', 'Vista documental del archivo fuente local catalog.component.ts; el fragmento evidencia la combinación de filtros y el cambio de consulta.')
paragraph('3.3 Modal de producto y validación de campos', 'h2')
paragraph('El mismo diálogo sirve para crear y editar. Al crear, el SKU puede escribirse y el botón principal indica Guardar Producto. Al editar, los valores se precargan y el SKU queda bloqueado. El nombre exige entre 4 y 80 caracteres; el SKU utiliza tres letras mayúsculas, guion y cuatro dígitos. La consulta de disponibilidad impide guardar un SKU duplicado o cuya comprobación no pudo completarse.')
figure('formulario.png', 'Formulario reutilizable para registrar un producto', 'El formulario no permite editar existencias: el stock se obtiene del Kardex.')
figure('validaciones.png', 'Errores de identificación, precios y control condicional', 'Los mensajes de validación aparecen dentro del formulario; no corresponden a datos guardados.')
figure('edicion.png', 'Edición con SKU bloqueado', 'El identificador comercial permanece estable mientras se actualizan los campos permitidos.')
paragraph('Si el usuario modifica el formulario e intenta cerrarlo por el fondo, Escape o Cancelar, se solicita confirmación. La fecha de vencimiento se habilita y recibe validadores cuando se activa Producto perecedero; al desactivarlo se limpia y deja de ser obligatoria.')
figure('codigo-validacion.png', 'Validación asíncrona de SKU y reglas del formulario', 'Fragmento real de product-dialog.component.ts presentado en una vista documental; no simula un editor de código.')
figure('codigo-compartido.png', 'Validaciones compartidas entre clientes y servidor', 'El código real de packages/shared/index.js define reglas del producto y se reutiliza antes de aceptar operaciones.')
paragraph('3.4 Servicio HTTP y comprobaciones aisladas', 'h2')
paragraph('ProductosService ofrece buscarProductos, verificarSku, crearProducto y actualizarProducto. Las pruebas sustituyen el backend HTTP por HttpTestingController para comprobar URL, parámetros, método y tratamiento de respuestas, sin depender de una conexión externa. La documentación de Angular explica que el controlador permite esperar peticiones, completar respuestas simuladas y verificar que no existan solicitudes inesperadas (Angular, s. f.).')
paragraph('npm.cmd test -- --watch=false --browsers=ChromeHeadless\nnpm.cmd run test:api\nnpm.cmd run test:mobile\nnpm.cmd run build -- --configuration=production', 'code')
figure('codigo-jasmine.png', 'Casos Jasmine del servicio HTTP de productos', 'Fragmento real de productos.service.spec.ts; las respuestas se simulan mediante HttpTestingController.')
figure('pruebas.png', 'Salida de las pruebas de API, cola y concurrencia de conteo', 'Vista documental de la salida real del comando node --test: 23 casos aprobados. La prueba de fallo de almacenamiento provoca intencionalmente un mensaje de error y comprueba que no se acepte la mutación.')
paragraph('3.5 Kardex y reglas del servidor', 'h2')
paragraph('Una salida compara la cantidad solicitada con las existencias confirmadas. Si la supera, devuelve un conflicto y conserva los datos previos. Las entradas y salidas no se editan ni se borran por HTTP. Un ajuste inverso agrega un nuevo registro enlazado al original. Un producto con historial conserva su identidad al ser desactivado, y los identificadores de operación hacen seguros los reintentos.')
figure('kardex.png', 'Historial de movimientos y formulario de almacén', 'La cantidad disponible se deriva de entradas menos salidas. La auditoría conserva los registros originales.')
paragraph('3.6 Proveedores y valoración', 'h2')
paragraph('El supervisor dispone de un registro básico de proveedores y un resumen con productos, alertas, unidades y valoración a costo y venta. La diferencia entre ambas valoraciones representa un margen potencial del inventario; no debe interpretarse como beneficio realizado ni como un estado contable de resultados.')
figure('reportes.png', 'Resumen del inventario y su valoración', 'Los importes se calculan a partir de las existencias actuales y los precios registrados.')
paragraph('3.7 Aplicación móvil y conteos', 'h2')
paragraph('El operador selecciona un producto del catálogo local y registra entradas o salidas con cantidad, lote y motivo. Cuando no hay conexión, la operación queda pendiente y no se presenta como confirmada. Al recuperar acceso a la API se envían los pendientes en el orden de registro; el servidor puede rechazar una salida si otro dispositivo ya consumió las últimas unidades.')
paragraph('CameraView solicita permiso para leer códigos de barras. Cada lectura agrega una unidad al conteo; un código repetido incrementa la fila existente. Los conteos se envían como registros de revisión y no cambian el stock automáticamente. El supervisor utiliza un movimiento para aprobar una diferencia. Las comprobaciones de empaquetado no sustituyen la captura de ejecución en un teléfono (Expo, s. f.).')
paragraph('Evidencia de dispositivo pendiente: abrir la aplicación en un teléfono compatible, escanear dos veces un mismo código, comprobar una sola fila con cantidad 2 y ejecutar el escenario de desconexión y conflicto descrito en Guia_Capturas_Laboratorio_14.md. No se incluye una captura de navegador como sustituto de esta prueba.')
paragraph('3.8 Docker y automatización', 'h2')
paragraph('El Dockerfile utiliza node:20-alpine para instalar con npm ci y compilar la web. La etapa final usa nginx:alpine y copia únicamente la salida estática. nginx.conf redirige las rutas de la SPA a index.html y reenvía /api al servicio de inventario. Docker describe esta separación como una construcción por etapas que permite seleccionar los artefactos de la imagen final (Docker, s. f.).')
paragraph('Docker Compose inicia web y API y conserva los datos en un volumen. Se entrega además un workflow de GitHub Actions con trabajos dependientes de prueba, compilación y construcción de imagen. El workflow no publica en un registro. Su existencia en el código no demuestra una ejecución remota satisfactoria; ese resultado debe comprobarse en Actions después de crear y enviar el repositorio.')
figure('codigo-docker.png', 'Dockerfile con construcción por etapas', 'Archivo real de la entrega: compilación con node:20-alpine y servicio estático con nginx:alpine.')
figure('docker.png', 'Servicios web y API iniciados con Docker Compose', 'Vista documental de la salida real de docker compose ps. El servicio de API aparece saludable y los puertos locales son 3000 y 8080.')

paragraph('4. Comprobaciones y estado de evidencia', 'h1')
paragraph('La matriz registra los resultados observados en esta preparación. Los estados pendientes requieren evidencia externa; no se convierten en aprobados por disponer del código o por haber generado un bundle.')
table(['Comprobación', 'Resultado observado', 'Estado'], evidence['checks'])
paragraph('4.1 Datos para repetir las pruebas', 'h2')
table(['Caso', 'Entrada', 'Resultado esperado'], [
    ['SKU duplicado', 'MED-4821', 'Mensaje de SKU registrado; no se guarda otro producto.'],
    ['Nombre corto', 'ABC', 'Error de longitud mínima de cuatro caracteres.'],
    ['Precio sin margen', 'Compra 4; venta 4', 'Error de grupo y guardado bloqueado.'],
    ['Perecedero sin fecha', 'Activado; vencimiento vacío', 'Campo habilitado y obligatorio.'],
    ['Stock negativo', 'Salida mayor al stock actual', 'Conflicto; stock y archivo de datos conservados.'],
    ['Reintento de red', 'Mismo operationId y mismo contenido', 'Mismo resultado; sin duplicar movimiento.'],
    ['Escaneo repetido', 'Mismo código, dos lecturas', 'Una fila de conteo con cantidad 2.']
])

paragraph('5. Análisis de resultados y límites', 'h1')
paragraph('Las comprobaciones automatizadas permiten detectar errores de contrato HTTP, validación, permisos, stock e idempotencia. Las pruebas de la cola verifican su comportamiento ante reinicio, conflicto y envíos simultáneos dentro de la aplicación. La comprobación visual de la web complementa estas pruebas al mostrar la integración de filtros, campos y datos reales del servidor local.')
paragraph('El almacenamiento JSON está diseñado para una sola instancia del servidor. El bloqueo del proceso evita intercalar comprobaciones y escrituras dentro de esa instancia; no ofrece coordinación distribuida. La configuración de contenedores y los tokens de laboratorio permiten repetir la práctica, pero no sustituyen el diseño de identidad, recuperación y base de datos que exigiría un sistema institucional.')
paragraph(evidence.get('limitations', 'La ejecución en teléfono y la evidencia de Actions permanecen pendientes y se detallan en la matriz.'))

paragraph('6. Glosario', 'h1')
table(['Término', 'Aplicación en el laboratorio'], [
    ['SKU', 'Código comercial único con formato de tres letras y cuatro dígitos.'],
    ['Kardex', 'Historial de movimientos del que se calculan las existencias.'],
    ['FIFO', 'Envío del pendiente más antiguo antes de procesar el siguiente.'],
    ['Idempotencia', 'Repetir una operación con su misma identidad no duplica sus efectos.'],
    ['Borrado lógico', 'Desactivar un producto conservando su identidad e historial.'],
    ['Validación cruzada', 'Regla que compara costo y precio dentro del grupo del formulario.'],
    ['SPA', 'Aplicación web cuyas rutas se resuelven desde el mismo documento inicial.']
])
paragraph('7. Conclusiones', 'h1')
paragraph('La solución integra un catálogo Angular Material con búsqueda reactiva y un formulario reutilizable que concentra las reglas de identificación, rentabilidad y vencimiento. Las validaciones de la interfaz se complementan con las del servidor; el cálculo de stock queda separado de la edición comercial del producto.')
paragraph('La auditoría se conserva mediante movimientos inmutables y ajustes inversos. El rechazo de salidas sin existencias y la identidad estable de las operaciones reducen los errores causados por conflicto o reintento. La cola persistente permite diferir operaciones móviles sin presentarlas como confirmadas antes de recibir respuesta del servidor.')
paragraph('La entrega incluye código, pruebas, contenedores y documentación reproducible. La matriz diferencia los controles ejecutados de los que dependen del teléfono y del repositorio remoto, de modo que las conclusiones se apoyan en evidencia disponible y no en capturas simuladas.')
paragraph('8. Recomendaciones', 'h1')
paragraph('Repetir las comprobaciones después de cualquier cambio en las reglas compartidas, especialmente los escenarios de rechazo y conservación de datos. Mantener package-lock.json y ejecutar npm ci para reproducir las versiones comprobadas.')
paragraph('Completar las capturas nativas del teléfono con su API local y verificar Actions tras enviar el repositorio. Antes de utilizar datos reales, incorporar autenticación de usuarios, HTTPS, respaldos y una base de datos transaccional. Conservar los movimientos históricos y registrar las correcciones mediante ajustes auditables.')
paragraph('Referencias', 'h1')
for text in [
    'Angular. (s. f.). Test requests. https://angular.dev/guide/http/testing',
    'Angular Material. (s. f.). Dialog. https://material.angular.dev/components/dialog/overview',
    'Docker. (s. f.). Multi-stage builds. https://docs.docker.com/build/building/multi-stage/',
    'Expo. (s. f.). Camera. https://docs.expo.dev/versions/latest/sdk/camera/',
    'Meneses Yaranga, O. (2026). Laboratorio N.º 14: Sesión 14, examen final [Guía de prácticas de IS-882]. Universidad Nacional de San Cristóbal de Huamanga.',
    'Referencia de estructura y presentación: Informe_Laboratorio_12_IS882.docx, proporcionado por el estudiante.'
]: paragraph(text)

settings = doc.settings.element
flag = OxmlElement('w:updateFields')
flag.set(qn('w:val'), 'true')
settings.append(flag)
output.parent.mkdir(parents=True, exist_ok=True)
doc.save(output)

# Keep opaque template parts byte-for-byte, including original styles and page furniture.
with ZipFile(reference) as source, ZipFile(output) as generated:
    members = {item.filename: generated.read(item.filename) for item in generated.infolist()}
    allowed = {'word/document.xml', 'word/_rels/document.xml.rels', '[Content_Types].xml', 'word/settings.xml'}
    for item in source.infolist():
        if item.filename not in allowed:
            members[item.filename] = source.read(item.filename)
with ZipFile(output, 'w') as result:
    for name, content in members.items():
        result.writestr(name, content)
print(json.dumps({'output': str(output), 'figures': figure_number, 'paragraphs': len(doc.paragraphs), 'source_sha256': hashlib.sha256(reference.read_bytes()).hexdigest()}))
