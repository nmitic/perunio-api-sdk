# Cambios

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
