# Cambios

## Sin publicar

- El ritmo de una descarga masiva, como los Ajustes de Perunio Desktop, en `descargaMasiva`, `descargarEnLotes` y `reintentarFallidos`: `segundosAntesDeReintentar` (0 a 120), `solicitudesPorSegundo` (0.1 a 2), `reintentosPorSegundo` (0.1 a 1), `maximoEnCurso` (1 a 100) y `maximoReintentosEnCurso`. Solo pueden hacer un trabajo más lento que el ritmo compartido de Perunio, nunca más rápido. Tipo `RitmoDescarga`.
- `reintentosMaximos` acepta hasta 20 (antes 8). Antes de cada reintento la API espera siempre lo mismo (10 s por defecto), también ante un 429; ya no espera cada vez más.
- `DescargaMasiva` trae el ritmo con que corre el trabajo.
- `descargarArchivo` acepta `segundosAntesDeReintentar`.

## 0.4.0

- `descargarEnLotes`: una descarga de cualquier tamaño, en descargas masivas de hasta 10 000 comprobantes, una tras otra. Sin `comprobantes`, lista el periodo (gratis) y lo descarga entero. Con `claveEjecucion`, volver a llamarla continúa donde quedó, sin descargar ni cobrar nada dos veces.
- `MAXIMO_COMPROBANTES_POR_TRABAJO` (10 000) y los tipos `OpcionesLotes` y `ResumenLotes`.
- Código `DEMASIADOS_COMPROBANTES`: la API ya no descarga de una vez un periodo de más de 10 000 comprobantes; el trabajo falla sin consumir nada. `ErrorPerunio.detalles` trae `{ total, maximo }`, también en el error de `terminado()`.
- Con `listado: "presentado"`, un periodo que SUNAT aún no tiene presentado ya no falla con `REGISTRO_NO_PRESENTADO`: se lista vacío y la descarga masiva termina `completado` sin nada que descargar. El código sigue en el tipo, pero la API ya no lo envía. Solo cambian la documentación y los tipos generados.

## 0.3.0

- `listado` en `obtenerComprobantes`, `obtenerComprobantesFallidos`, `reintentarFallidos` y `descargaMasiva` (sin `comprobantes`): `propuesta` (por defecto) o `presentado`, el registro que la empresa presentó en SIRE.
- `DescargaMasiva.listado`: la lista de SIRE de un trabajo del periodo (`null` con `comprobantes`).
- Tipo `Listado` y código `REGISTRO_NO_PRESENTADO`.

## 0.2.0

- `fuente` en `descargarArchivo` y `descargaMasiva`: `boveda` (solo la Bóveda de la empresa) o `sunat` (siempre SUNAT). Sin ella, la API entrega lo que la Bóveda tiene y pide a SUNAT el resto.
- `ArchivoDescargado.fuente`: de dónde salió el archivo.
- `Comprobante.enBoveda`: los archivos que la Bóveda tiene de cada comprobante.
- Códigos `NO_EN_BOVEDA` y `BOVEDA_NO_DISPONIBLE`.

## 0.1.0

Primera versión.

- `ClientePerunio` con `descargaMasiva`, `trabajo`, `listarDescargasMasivas`, `obtenerComprobantes`, `obtenerComprobantesFallidos`, `reintentarFallidos` y `descargarArchivo`.
- `TrabajoDescargaMasiva` con `alProgresar`, `terminado`, `actualizar`, `cancelar`, `descargarZip`, `flujoZip` y `comprobantes`.
- `@perunio.dev/sdk/node`: `guardarZip` y `guardarArchivo`.
- Reintentos ante fallas pasajeras, `Idempotency-Key` automática y `ErrorPerunio` con el código de la API.
