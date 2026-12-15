// ¿La API de producción ya tiene todo lo que usa esta versión del SDK?
//   node scripts/comprobar-produccion.mjs            compara openapi/v1.json con producción
//   node scripts/comprobar-produccion.mjs a.json     compara otra copia (para probar)
//
// Una versión del SDK se publica solo cuando su API ya está en producción (PUBLICAR.md).
// Producción puede ir por delante: lo que tenga de más no importa. Lo que falta, sí: cada
// ruta, parámetro, campo, tipo y valor de enum de openapi/v1.json debe estar en
// https://api.perunio.pe/v1/openapi.json. Los textos (descripciones, ejemplos) no cuentan.
//
// Sale con 0 si está todo, con 2 si falta algo (aún no desplegado) y con 1 si no pudo
// comprobarlo.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCCION = 'https://api.perunio.pe/v1/openapi.json';
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const local = process.argv[2] ? resolve(process.argv[2]) : join(raiz, 'openapi/v1.json');

// Claves que son documentación, no contrato.
const SOLO_TEXTO = new Set(['description', 'summary', 'example', 'examples', 'title', 'externalDocs', 'tags', 'operationId', 'info', 'servers']);

/** Cada hecho del contrato como una ruta de texto: claves, tipos, valores de enum. */
function hechos(nodo, ruta = '', salida = new Set()) {
    if (Array.isArray(nodo)) {
        for (const elemento of nodo) hechos(elemento, `${ruta}/[]`, salida);
        return salida;
    }
    if (nodo === null || typeof nodo !== 'object') {
        salida.add(`${ruta} = ${JSON.stringify(nodo)}`);
        return salida;
    }
    salida.add(ruta || '/');
    for (const [clave, valor] of Object.entries(nodo)) {
        if (SOLO_TEXTO.has(clave) || clave.startsWith('x-')) continue;
        if (clave === 'required' && Array.isArray(valor)) continue;
        if (clave === 'enum' && Array.isArray(valor)) {
            for (const opcion of valor) salida.add(`${ruta}/enum ∋ ${JSON.stringify(opcion)}`);
            continue;
        }
        if (clave === 'parameters' && Array.isArray(valor)) {
            for (const parametro of valor) {
                const nombre = parametro.$ref ?? `${parametro.in}:${parametro.name}`;
                hechos(parametro, `${ruta}/parameters/${nombre}`, salida);
            }
            continue;
        }
        hechos(valor, `${ruta}/${clave.replaceAll('/', '~1')}`, salida);
    }
    return salida;
}

let produccion;
try {
    const respuesta = await fetch(PRODUCCION, { signal: AbortSignal.timeout(30_000) });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    produccion = await respuesta.json();
} catch (error) {
    console.error(`No se pudo leer ${PRODUCCION}: ${error.message}`);
    process.exit(1);
}

const enProduccion = hechos(produccion);
const faltan = [...hechos(JSON.parse(readFileSync(local, 'utf8')))].filter((hecho) => !enProduccion.has(hecho));

if (faltan.length === 0) {
    console.log('Producción ya tiene todo lo que usa esta versión del SDK.');
    process.exit(0);
}
console.log(`A producción le faltan ${faltan.length} cosas que usa esta versión del SDK; aún no está desplegada:`);
for (const hecho of faltan.slice(0, 20)) console.log(`  ${hecho}`);
if (faltan.length > 20) console.log(`  … y ${faltan.length - 20} más`);
process.exit(2);
