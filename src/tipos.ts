/**
 * Los tipos públicos del SDK. Los que describen respuestas de la API salen de
 * `tipos-api.ts`, generado desde la especificación OpenAPI, así que no pueden
 * desviarse de lo que el servidor envía.
 */

import type { components } from './tipos-api';

type Esquemas = components['schemas'];

/** Una descarga masiva, tal como la devuelve la API. */
export type DescargaMasiva = Esquemas['DescargaMasiva'];
/** La respuesta al crear una descarga masiva: el trabajo y los comprobantes descartados. */
export type DescargaMasivaCreada = Esquemas['DescargaMasivaCreada'];
/** Un comprobante del periodo, leído de SIRE, con el estado de descarga de cada archivo. */
export type Comprobante = Esquemas['Comprobante'];
/** Lo que identifica a un comprobante para descargarlo. */
export type ComprobanteADescargar = Esquemas['ComprobanteADescargar'];
/** Un comprobante que la API descartó al crear el trabajo: tipo no descargable o repetido. */
export type ComprobanteOmitido = Esquemas['ComprobanteOmitido'];
/** El resultado de un comprobante dentro de una descarga masiva. */
export type ComprobanteDeDescarga = Esquemas['ComprobanteDeDescarga'];

export type Registro = DescargaMasiva['registro'];
export type TipoArchivo = DescargaMasiva['tiposArchivo'][number];
export type EstadoDescargaMasiva = DescargaMasiva['estado'];
export type EstadoComprobanteDeDescarga = ComprobanteDeDescarga['estado'];

/** Los códigos de error que puede responder la API. */
export type CodigoErrorApi = Esquemas['Error']['error']['codigo'];

/**
 * De dónde salen los archivos: `sunat`, siempre de SUNAT; `boveda`, solo de la Bóveda de
 * la empresa. Sin indicarla, la API entrega lo que la Bóveda tiene y pide a SUNAT el resto.
 */
export type Fuente = NonNullable<Esquemas['CrearDescargaMasiva']['fuente']>;

/**
 * De qué lista de SIRE sale el periodo: `propuesta`, la propuesta de SUNAT (por defecto);
 * `presentado`, el registro que la empresa generó y presentó en SIRE (lo anotado), que
 * difiere de la propuesta cuando la empresa la reemplazó o la ajustó. Un periodo que SUNAT
 * aún no tiene presentado se lista vacío.
 */
export type Listado = NonNullable<Esquemas['CrearDescargaMasiva']['listado']>;

/** Un comprobante con algún archivo fallido, y cuáles vale la pena volver a pedir. */
export type ComprobanteFallido = Comprobante & {
    /** Los archivos cuyo último intento falló (sin `COMPROBANTE_NO_ENCONTRADO`, salvo que se pida). */
    tiposFallidos: TipoArchivo[];
};

/**
 * El ritmo de una descarga masiva, como los Ajustes de Perunio Desktop. Perunio pide a SUNAT a
 * un ritmo compartido por todos sus clientes (4 solicitudes y 1 reintento por segundo en total,
 * 10 s antes de cada reintento), porque SUNAT cuenta juntas todas las solicitudes: con estos
 * ajustes un trabajo puede ir más despacio o esperar más, nunca más rápido. Lo que no se envía
 * queda como en el ritmo compartido. El trabajo devuelve el ritmo con que corre.
 */
export interface RitmoDescarga {
    /** Reintentos por archivo ante fallas pasajeras de SUNAT, un 429 incluido, de 0 a 20 (la API usa 3 si no se envía). */
    reintentosMaximos?: number;
    /** Segundos de espera antes de cada reintento, de 0 a 120 (la API espera 10). */
    segundosAntesDeReintentar?: number;
    /** Primeros intentos por segundo, como máximo, de 0.1 a 4, en décimas. */
    solicitudesPorSegundo?: number;
    /** Reintentos por segundo, como máximo, de 0.1 a 1, en décimas. */
    reintentosPorSegundo?: number;
    /**
     * Cuántos archivos pueden esperar respuesta de SUNAT a la vez, de 1 a 100 (la API usa 100).
     * Solo actúa cuando SUNAT responde lento; contra el 429 baja `solicitudesPorSegundo`.
     */
    maximoEnCurso?: number;
    /** Cuántos reintentos pueden esperar respuesta a la vez, de 1 a `maximoEnCurso`. */
    maximoReintentosEnCurso?: number;
}

const CAMPOS_RITMO = [
    'reintentosMaximos',
    'segundosAntesDeReintentar',
    'solicitudesPorSegundo',
    'reintentosPorSegundo',
    'maximoEnCurso',
    'maximoReintentosEnCurso',
] as const satisfies ReadonlyArray<keyof RitmoDescarga>;

/** Solo los ajustes de ritmo que se indicaron, para el cuerpo de la solicitud. */
export function ritmoDe(opciones: RitmoDescarga): RitmoDescarga {
    const ritmo: RitmoDescarga = {};
    for (const campo of CAMPOS_RITMO) {
        if (opciones[campo] !== undefined) ritmo[campo] = opciones[campo];
    }
    return ritmo;
}

/** Opciones que aceptan todas las llamadas. */
export interface OpcionesLlamada {
    /** Cancela la llamada (y la espera entre consultas) cuando se aborta. */
    senal?: AbortSignal | undefined;
}

/** Un archivo descargado con `descargarArchivo`. */
export interface ArchivoDescargado {
    /** El nombre que dio SUNAT, o `RUC-TIPO-SERIE-NUMERO.ext`. */
    nombre: string;
    tipoContenido: string;
    datos: ArrayBuffer;
    /** Descargas que quedan en el periodo del plan; `null` si el plan es ilimitado. */
    descargasRestantes: number | null;
    /** De dónde salió el archivo: la Bóveda de la empresa o SUNAT. */
    fuente: Fuente;
}

/** Lo que recibe `alProgresar` cada vez que el trabajo avanza. */
export interface Progreso {
    estado: EstadoDescargaMasiva;
    totalComprobantes: number;
    comprobantesProcesados: number;
    archivosDescargados: number;
    archivosFallidos: number;
    /** De 0 a 100. `null` mientras se lista el periodo, porque aún no se sabe el total. */
    porcentaje: number | null;
    /** El trabajo completo, tal como lo devolvió la API. */
    trabajo: DescargaMasiva;
}

export const ESTADOS_FINALES: readonly EstadoDescargaMasiva[] = ['completado', 'fallido', 'cancelado'];
export const TODOS_LOS_TIPOS: readonly TipoArchivo[] = ['xml', 'pdf', 'cdr'];
