/**
 * `descargarEnLotes`: una descarga de cualquier tamaño, repartida en descargas masivas de
 * hasta 10 000 comprobantes, lo más que la API acepta en un trabajo. Sin `comprobantes`,
 * lista el periodo (gratis) y lo reparte; la API rechaza un periodo de más de 10 000
 * descargado de una vez (`DEMASIADOS_COMPROBANTES`).
 *
 * Con `claveEjecucion`, volver a llamarla con la misma clave continúa donde quedó: cada
 * lote lleva una `Idempotency-Key` derivada de ella, así que la API devuelve los trabajos
 * ya creados en vez de crear otros, y nada se descarga (ni se cobra) dos veces.
 */

import { ErrorPerunio } from './errores';
import { obtenerComprobantes } from './recursos/comprobantes';
import { crearDescargaMasiva } from './recursos/descargas-masivas';
import { TrabajoDescargaMasiva, type OpcionesTrabajo } from './trabajo';
import type { Transporte } from './transporte';
import type {
    Comprobante,
    ComprobanteADescargar,
    ComprobanteOmitido,
    DescargaMasiva,
    EstadoDescargaMasiva,
    Fuente,
    Listado,
    OpcionesLlamada,
    Progreso,
    Registro,
    TipoArchivo,
} from './tipos';

/** Lo más que acepta un trabajo de la API, con `comprobantes` o del periodo. */
export const MAXIMO_COMPROBANTES_POR_TRABAJO = 10_000;

export interface OpcionesLotes extends OpcionesLlamada {
    registro: Registro;
    /** AAAAMM, por ejemplo `"202610"`. */
    periodo: string;
    /**
     * Los comprobantes a descargar, cuantos sean. Sin ellos se lista el periodo con
     * `obtenerComprobantes` (no consume descargas) y se descargan todos los descargables.
     * Acepta las filas de `obtenerComprobantes` tal cual.
     */
    comprobantes?: ComprobanteADescargar[];
    /** Sin `comprobantes`, de qué lista de SIRE sale el periodo: la propuesta (por defecto) o el registro presentado. */
    listado?: Listado;
    /** Por defecto XML, PDF y CDR. Cada archivo descargado consume 1 descarga del plan. */
    tiposArchivo?: TipoArchivo[];
    /** Reintentos por archivo dentro de cada lote, de 0 a 8 (la API usa 3 si no se envía). */
    reintentosMaximos?: number;
    /** De dónde sacar los archivos, como en `descargaMasiva`. */
    fuente?: Fuente;
    /** Comprobantes por lote, de 1 a 10 000. Por defecto 10 000. */
    tamanoLote?: number;
    /**
     * Una clave tuya para esta descarga (hasta 64 caracteres ASCII visibles), por ejemplo
     * `"rce-202610"`. Si tu proceso se corta, vuelve a llamar con la misma clave: los lotes ya
     * creados no se crean de nuevo, el que estaba en curso se sigue esperando y los terminados
     * no se descargan otra vez (`alTerminarTrabajo` se llama también para ellos, para que
     * guardes su ZIP si no lo tienes). Un lote que había fallado o se canceló se vuelve a
     * crear. Sin clave, cada llamada es una descarga nueva.
     */
    claveEjecucion?: string;
    /** El avance del lote en curso. */
    alProgresar?: (progreso: Progreso, trabajo: TrabajoDescargaMasiva, lote: number) => void;
    /**
     * Cuando termina cada lote, por ejemplo para guardar su ZIP como `202610-rce-lote-01.zip`.
     * El SDK espera a que la promesa termine antes de seguir con el siguiente lote.
     */
    alTerminarTrabajo?: (trabajo: TrabajoDescargaMasiva, final: DescargaMasiva, lote: number) => void | Promise<void>;
}

export interface ResumenLotes {
    /** Una descarga masiva por lote, en orden. Cada una tiene su propio ZIP. */
    trabajos: TrabajoDescargaMasiva[];
    /** Archivos descargados en total. */
    archivosDescargados: number;
    /** Los comprobantes que no se pidieron: tipo no descargable o repetidos. */
    comprobantesOmitidos: ComprobanteOmitido[];
}

const LARGO_MAXIMO_CLAVE = 64;
const ESTADOS_SIN_ENTREGA: readonly EstadoDescargaMasiva[] = ['fallido', 'cancelado'];

export async function descargarEnLotes(
    transporte: Transporte,
    opcionesTrabajo: OpcionesTrabajo,
    opciones: OpcionesLotes,
): Promise<ResumenLotes> {
    const tamano = opciones.tamanoLote ?? MAXIMO_COMPROBANTES_POR_TRABAJO;
    validar(opciones, tamano);

    const lista: Array<ComprobanteADescargar | Comprobante> = opciones.comprobantes ?? await obtenerComprobantes(transporte, {
        registro: opciones.registro,
        periodo: opciones.periodo,
        senal: opciones.senal,
        ...(opciones.listado === undefined ? {} : { listado: opciones.listado }),
    });
    const { pendientes, omitidos } = repartir(lista);

    const trabajos: TrabajoDescargaMasiva[] = [];
    let archivosDescargados = 0;
    for (let lote = 1; pendientes.size > 0; lote++) {
        const comprobantes = [...pendientes.values()].slice(0, tamano);
        const creado = await crearLote(transporte, opcionesTrabajo, opciones, lote, comprobantes);
        omitidos.push(...creado.omitidos);
        for (const clave of creado.cubiertos) pendientes.delete(clave);
        if (!creado.trabajo) continue;

        const { trabajo } = creado;
        trabajos.push(trabajo);
        const dejar = opciones.alProgresar ? trabajo.alProgresar((p) => opciones.alProgresar!(p, trabajo, lote)) : undefined;
        try {
            // Una descarga masiva a la vez por empresa: los lotes van uno tras otro.
            const final = await trabajo.terminado({ senal: opciones.senal });
            archivosDescargados += final.archivosDescargados;
            await opciones.alTerminarTrabajo?.(trabajo, final, lote);
        } finally {
            dejar?.();
        }
    }

    return { trabajos, archivosDescargados, comprobantesOmitidos: omitidos };
}

interface LoteCreado {
    /** El trabajo del lote; ninguno cuando la API no aceptó ninguno de sus comprobantes. */
    trabajo: TrabajoDescargaMasiva | null;
    /** Los comprobantes que este lote resuelve (descargados por él, o descartados). */
    cubiertos: string[];
    omitidos: ComprobanteOmitido[];
}

/**
 * Crea el trabajo del lote `lote`, o recupera el que una llamada anterior con la misma
 * `claveEjecucion` ya creó. Cada intento de un lote tiene su clave: si el trabajo de un
 * intento terminó sin entregar nada (fallido o cancelado), se crea el siguiente.
 */
async function crearLote(
    transporte: Transporte,
    opcionesTrabajo: OpcionesTrabajo,
    opciones: OpcionesLotes,
    lote: number,
    comprobantes: ComprobanteADescargar[],
): Promise<LoteCreado> {
    for (let intento = 1; ; intento++) {
        const claveIdempotencia = opciones.claveEjecucion === undefined
            ? undefined
            : `${opciones.claveEjecucion}-lote-${lote}-intento-${intento}`;
        try {
            const trabajo = await crearDescargaMasiva(transporte, opcionesTrabajo, {
                registro: opciones.registro,
                periodo: opciones.periodo,
                comprobantes,
                senal: opciones.senal,
                ...(opciones.tiposArchivo === undefined ? {} : { tiposArchivo: opciones.tiposArchivo }),
                ...(opciones.reintentosMaximos === undefined ? {} : { reintentosMaximos: opciones.reintentosMaximos }),
                ...(opciones.fuente === undefined ? {} : { fuente: opciones.fuente }),
                ...(claveIdempotencia === undefined ? {} : { claveIdempotencia }),
            });
            // La misma clave y el mismo cuerpo de una llamada anterior: su trabajo. Si no entregó nada, otro intento.
            if (claveIdempotencia && sinEntrega(trabajo.estado)) continue;
            return { trabajo, cubiertos: comprobantes.map(claveDe), omitidos: trabajo.comprobantesOmitidos };
        } catch (error) {
            if (!(error instanceof ErrorPerunio)) throw error;
            if (error.codigo === 'NO_DESCARGABLE') {
                // Ninguno del lote se puede descargar: la API no creó trabajo.
                const omitidos = (error.detalles as { comprobantesOmitidos?: ComprobanteOmitido[] } | undefined)?.comprobantesOmitidos ?? [];
                return { trabajo: null, cubiertos: comprobantes.map(claveDe), omitidos };
            }
            // La clave ya se usó con otros comprobantes: el periodo cambió desde la llamada
            // anterior. Ese trabajo vale por lo que tiene; el resto sigue en los próximos lotes.
            if (error.codigo === 'CLAVE_IDEMPOTENCIA_REUSADA' && claveIdempotencia && error.idTrabajo) {
                const trabajo = new TrabajoDescargaMasiva(error.idTrabajo, transporte, opcionesTrabajo);
                if (sinEntrega((await trabajo.actualizar({ senal: opciones.senal })))) continue;
                const cubiertos: string[] = [];
                for await (const item of trabajo.comprobantes({ senal: opciones.senal })) cubiertos.push(claveDe(item));
                return { trabajo, cubiertos, omitidos: [] };
            }
            throw error;
        }
    }
}

function sinEntrega(trabajo: DescargaMasiva | null): boolean {
    return !!trabajo && ESTADOS_SIN_ENTREGA.includes(trabajo.estado);
}

/** Los comprobantes a pedir, sin repetidos ni los que SUNAT no entrega, en el orden dado. */
function repartir(lista: Array<ComprobanteADescargar | Comprobante>): {
    pendientes: Map<string, ComprobanteADescargar>;
    omitidos: ComprobanteOmitido[];
} {
    const pendientes = new Map<string, ComprobanteADescargar>();
    const omitidos: ComprobanteOmitido[] = [];
    for (const fila of lista) {
        const comprobante = identidad(fila);
        const clave = claveDe(comprobante);
        if ('descargable' in fila && fila.descargable === false) omitidos.push({ ...comprobante, motivo: 'NO_DESCARGABLE' });
        else if (pendientes.has(clave)) omitidos.push({ ...comprobante, motivo: 'REPETIDO' });
        else pendientes.set(clave, comprobante);
    }
    return { pendientes, omitidos };
}

const identidad = ({ rucEmisor, codTipoCdp, serie, numero }: ComprobanteADescargar): ComprobanteADescargar =>
    ({ rucEmisor, codTipoCdp, serie, numero });

/** La identidad de un comprobante, como la API distingue los repetidos. */
const claveDe = ({ rucEmisor, codTipoCdp, serie, numero }: ComprobanteADescargar) => `${rucEmisor}-${codTipoCdp}-${serie}-${numero}`;

function validar(opciones: OpcionesLotes, tamano: number): void {
    const invalida = (mensaje: string) => new ErrorPerunio('SOLICITUD_INVALIDA', mensaje);
    if (!Number.isInteger(tamano) || tamano < 1 || tamano > MAXIMO_COMPROBANTES_POR_TRABAJO) {
        throw invalida(`\`tamanoLote\` va de 1 a ${MAXIMO_COMPROBANTES_POR_TRABAJO}.`);
    }
    if (opciones.comprobantes && opciones.listado !== undefined) {
        throw invalida('`listado` solo se usa sin `comprobantes`: elige de qué lista de SIRE se lista el periodo.');
    }
    const clave = opciones.claveEjecucion;
    if (clave !== undefined && !new RegExp(`^[\\x21-\\x7e]{1,${LARGO_MAXIMO_CLAVE}}$`).test(clave)) {
        throw invalida(`\`claveEjecucion\` lleva de 1 a ${LARGO_MAXIMO_CLAVE} caracteres ASCII visibles, sin espacios.`);
    }
}
