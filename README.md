# @perunio.dev/sdk

Cliente TypeScript de la [API Perunio](https://perunio.pe/desarrolladores): descarga el XML, PDF y CDR de los comprobantes SUNAT de una empresa, de compras (`rce`) y de ventas (`rvie`).

- Sin dependencias. Corre en Node.js 20+, Bun, Deno y el edge (Cloudflare Workers, Vercel).
- Tipos generados desde la especificación OpenAPI de la API.
- Para usar desde tu servidor: la clave da acceso a todos los comprobantes de la empresa, y el SDK no se crea dentro de un navegador.

```bash
npm install @perunio.dev/sdk
```

[`@perunio.dev/sdk` en npm](https://www.npmjs.com/package/@perunio.dev/sdk)

## Crear el cliente

La clave es de una empresa: créala en Perunio → **Integraciones → API**. Guárdala como secreto, nunca en el código.

```ts
import { ClientePerunio } from '@perunio.dev/sdk';

const perunio = new ClientePerunio(process.env.PERUNIO_API_KEY!);
```

## Descarga masiva

Todo un periodo en un ZIP: XML, PDF y CDR de cada comprobante.

```ts
import { guardarZip } from '@perunio.dev/sdk/node';

const trabajo = await perunio.descargaMasiva({ registro: 'rce', periodo: '202610' });
await trabajo.terminado();
await guardarZip(trabajo, 'compras-202610.zip');
```

Solo algunos comprobantes, o solo algunos archivos:

```ts
const trabajo = await perunio.descargaMasiva({
  registro: 'rce',
  periodo: '202610',
  comprobantes: [{ rucEmisor: '20100070970', codTipoCdp: '01', serie: 'F001', numero: '123' }],
  tiposArchivo: ['xml'],
});
```

Cada archivo descargado consume 1 descarga del plan. Un trabajo que falla o se cancela no consume nada.

Un trabajo toma como máximo 10 000 comprobantes (`MAXIMO_COMPROBANTES_POR_TRABAJO`). Un periodo con más falla con `DEMASIADOS_COMPROBANTES`, sin consumir nada: descárgalo con `descargarEnLotes`.

## Más de 10 000 comprobantes

`descargarEnLotes` lista el periodo (gratis) y lo descarga en lotes de hasta 10 000, una descarga masiva tras otra, cada una con su ZIP:

```ts
import { guardarZip } from '@perunio.dev/sdk/node';

const { trabajos, archivosDescargados } = await perunio.descargarEnLotes({
  registro: 'rce',
  periodo: '202610',
  claveEjecucion: 'rce-202610',
  alTerminarTrabajo: (trabajo, _final, lote) =>
    guardarZip(trabajo, `202610-rce-lote-${String(lote).padStart(2, '0')}.zip`),
});
```

Con `claveEjecucion`, si tu proceso se corta, vuelve a llamarla con la misma clave: continúa donde quedó, sin crear de nuevo los lotes ya creados ni volver a descargar (ni cobrar) los terminados. `alTerminarTrabajo` se llama también para ellos, para que guardes el ZIP que te falte. Un lote que había fallado se vuelve a crear.

También acepta `comprobantes` (cuantos sean), `tiposArchivo`, `listado`, `fuente`, el ritmo (ver «Ritmo de la descarga»), `tamanoLote` y `alProgresar(progreso, trabajo, lote)`. Si un lote falla mientras se espera, la descarga se detiene con su error; los lotes anteriores ya están descargados. Una empresa tiene un trabajo activo a la vez y la API acepta 20 creaciones por hora por clave: 100 000 comprobantes son 10 lotes.

## Reintentar los que fallaron

Si SUNAT no entregó algún archivo, el trabajo termina igual con todo lo demás. Para volver a pedir solo lo que falló, como en Registros de la app:

```ts
const { trabajos, siguenFallando } = await perunio.reintentarFallidos({
  registro: 'rce',
  periodo: '202610',
  alTerminarTrabajo: (trabajo) => guardarZip(trabajo, `reintento-${trabajo.id}.zip`),
});
```

Pide cada archivo solo una vez (no vuelve a cobrar lo que ya se descargó), deja fuera lo que SUNAT no tiene (`COMPROBANTE_NO_ENCONTRADO`) y repite hasta 3 vueltas. Para hacerlo a mano:

```ts
const fallidos = await perunio.obtenerComprobantesFallidos({ registro: 'rce', periodo: '202610' });
// cada uno trae tiposFallidos, por ejemplo ['pdf']
await perunio.descargaMasiva({ registro: 'rce', periodo: '202610', comprobantes: fallidos, tiposArchivo: ['pdf'] });
```

## Ritmo de la descarga

Los mismos ajustes que Perunio Desktop, en `descargaMasiva`, `descargarEnLotes` y `reintentarFallidos`:

```ts
const trabajo = await perunio.descargaMasiva({
  registro: 'rce',
  periodo: '202610',
  reintentosMaximos: 10,         // reintentos por archivo, de 0 a 20 (3 si no se indica)
  segundosAntesDeReintentar: 30, // espera antes de cada reintento, de 0 a 120 (10)
  solicitudesPorSegundo: 1,      // primeros intentos por segundo, de 0.1 a 4
});
console.log(trabajo.estado?.solicitudesPorSegundo); // 1
```

| Opción | Valores | Sin indicarla |
|---|---|---|
| `reintentosMaximos` | 0 a 20 | 3 |
| `segundosAntesDeReintentar` | 0 a 120 | 10 |
| `solicitudesPorSegundo` | 0.1 a 4, en décimas | el ritmo de Perunio |
| `reintentosPorSegundo` | 0.1 a 1, en décimas | el ritmo de Perunio |
| `maximoEnCurso` | 1 a 100 | 100 |
| `maximoReintentosEnCurso` | 1 a `maximoEnCurso` | sin tope propio |

SUNAT cuenta juntas todas las solicitudes que recibe, así que Perunio le pide a un ritmo compartido por todos sus clientes: 4 solicitudes y 1 reintento por segundo en total, con 10 s antes de cada reintento. Con estos ajustes un trabajo puede ir más despacio o esperar más, nunca más rápido. Son un máximo: con otros trabajos en curso puede ir más lento. Se fijan al crear el trabajo y el trabajo los devuelve con su valor. `descargarArchivo` acepta `segundosAntesDeReintentar` junto a `reintentos`.

## Progreso y cancelación

```ts
const dejarDeEscuchar = trabajo.alProgresar(({ estado, porcentaje, archivosDescargados }) => {
  console.log(estado, porcentaje, archivosDescargados); // porcentaje es null mientras se lista el periodo
});

await trabajo.cancelar();

// Retomar un trabajo por su id, por ejemplo después de reiniciar el proceso
const mismo = perunio.trabajo('6f1c…');
```

El trabajo se consulta solo mientras alguien escucha o espera, y deja de consultarse al terminar.

## Comprobantes del periodo

Leídos de SIRE en el momento. No consume descargas.

```ts
const comprobantes = await perunio.obtenerComprobantes({ registro: 'rvie', periodo: '202610' });
// fechaEmision, contraparte, montos, estadosDescarga, enBoveda…
```

## Propuesta o registro presentado

Un periodo se lista, por defecto, de la propuesta de SUNAT. Si la empresa reemplazó o ajustó la propuesta en SIRE, lo que anotó es otra lista: pídela con `listado: 'presentado'`, en `obtenerComprobantes`, `descargaMasiva` (sin `comprobantes`) y `reintentarFallidos`:

```ts
const anotados = await perunio.obtenerComprobantes({ registro: 'rce', periodo: '202610', listado: 'presentado' });
const trabajo = await perunio.descargaMasiva({ registro: 'rce', periodo: '202610', listado: 'presentado' });
```

Tarda más que la propuesta: SUNAT lo entrega como un archivo que genera a pedido. Un periodo que SUNAT aún no tiene presentado se lista vacío (la descarga masiva termina `completado` sin nada que descargar). Con `comprobantes`, la descarga masiva ya sabe qué bajar, y la API rechaza `listado`.

## Un archivo

```ts
import { guardarArchivo } from '@perunio.dev/sdk/node';

const archivo = await perunio.descargarArchivo({
  registro: 'rce', rucEmisor: '20100070970', codTipoCdp: '01', serie: 'F001', numero: '123', tipoArchivo: 'xml',
});
await guardarArchivo(archivo); // con el nombre que dio SUNAT
```

## Bóveda

Si la empresa tiene Bóveda en Perunio, los archivos que guarda salen de ella, sin pedirlos a SUNAT, y el resto de SUNAT. `fuente` lo cambia, en `descargarArchivo` y en `descargaMasiva`:

```ts
await perunio.descargarArchivo({ ...comprobante, tipoArchivo: 'xml', fuente: 'sunat' }); // siempre de SUNAT
await perunio.descargaMasiva({ registro: 'rce', periodo: '202610', fuente: 'boveda' }); // solo lo guardado
```

Con `fuente: 'boveda'`, un archivo que la Bóveda no tiene falla con `NO_EN_BOVEDA`, y una empresa sin Bóveda con `BOVEDA_NO_DISPONIBLE`. `archivo.fuente` dice de dónde salió, y `enBoveda` en cada comprobante del periodo, qué archivos tiene guardados.

## Errores

Todo error es un `ErrorPerunio`. Decide con `codigo`, que no cambia; `message` es para personas.

```ts
import { ErrorPerunio } from '@perunio.dev/sdk';

try {
  await perunio.descargaMasiva({ registro: 'rce', periodo: '202610' });
} catch (error) {
  if (error instanceof ErrorPerunio && error.codigo === 'TRABAJO_ACTIVO_EXISTENTE') {
    await perunio.trabajo(error.idTrabajo!).terminado();
  }
}
```

Los códigos de la API están en la [documentación](https://perunio.pe/desarrolladores#api). El SDK agrega `SIN_CLAVE`, `CLAVE_EN_NAVEGADOR`, `ERROR_DE_RED`, `RESPUESTA_INESPERADA` y `TRABAJO_CANCELADO`. Las fallas pasajeras (red, 429, 502, 503, 504) se reintentan solas; crear una descarga masiva lleva una `Idempotency-Key`, así que un reintento nunca la duplica.

## Opciones

| Opción | Por defecto | |
|---|---|---|
| `claveApi` | | La clave de la empresa |
| `urlBase` | `https://api.perunio.pe/v1` | Otra dirección, por ejemplo un entorno de pruebas |
| `fetch` | el global | Un `fetch` propio |
| `reintentos` | `3` | Ante fallas pasajeras |
| `intervaloConsultaMs` | `5000` | Cada cuánto consultar un trabajo en curso |

Toda llamada acepta `senal` (un `AbortSignal`) para cancelarla.

## Licencia

MIT
