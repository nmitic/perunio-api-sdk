import { describe, expect, it } from 'vitest';
import { ErrorPerunio, MAXIMO_COMPROBANTES_POR_TRABAJO, type ComprobanteADescargar, type DescargaMasiva } from '../src/indice';
import { apiFalsa, errorApi, json, trabajo, type Llamada } from './api-falsa';

const comprobante = (n: number): ComprobanteADescargar => ({ rucEmisor: '20100070970', codTipoCdp: '01', serie: 'F001', numero: String(n) });
const comprobantes = (cuantos: number, desde = 1) => Array.from({ length: cuantos }, (_, i) => comprobante(desde + i));
const idDe = (n: number) => `6f1c0000-0000-0000-0000-00000000000${n}`;

/** Cada POST crea el trabajo `n`, que la API da por completado al consultarlo, con un archivo por comprobante. */
function apiDeLotes(estadoCreado: (n: number, llamada: Llamada) => Partial<DescargaMasiva> = () => ({})) {
    const api = apiFalsa();
    let creados = 0;
    api.en('POST /descargas-masivas', (llamada: Llamada) => {
        const n = ++creados;
        const enviados = (llamada.cuerpo as { comprobantes: unknown[] }).comprobantes.length;
        const creado = trabajo({ id: idDe(n), modo: 'comprobantes', listado: null, totalComprobantes: enviados, ...estadoCreado(n, llamada) });
        api.en(`GET /descargas-masivas/${idDe(n)}`, json({ ...creado, estado: 'completado', comprobantesProcesados: enviados, archivosDescargados: enviados }));
        return json({ ...creado, comprobantesOmitidos: [] }, creado.estado === 'en_cola' ? 202 : 200);
    });
    return api;
}

const posts = (llamadas: Llamada[]) => llamadas.filter((l) => l.metodo === 'POST');
const enviados = (llamada: Llamada) => (llamada.cuerpo as { comprobantes: ComprobanteADescargar[] }).comprobantes.map((c) => Number(c.numero));

describe('descargarEnLotes', () => {
    it('reparte los comprobantes en lotes, uno tras otro, y suma lo descargado', async () => {
        const api = apiDeLotes();
        const terminados: Array<[number, string]> = [];
        const resumen = await api.cliente().descargarEnLotes({
            registro: 'rce', periodo: '202610', tiposArchivo: ['xml'], comprobantes: comprobantes(25), tamanoLote: 10,
            alTerminarTrabajo: (t, final, lote) => void terminados.push([lote, final.estado]),
        });

        const creaciones = posts(api.llamadas);
        expect(creaciones.map((l) => enviados(l).length)).toEqual([10, 10, 5]);
        expect(enviados(creaciones[2]!)).toEqual([21, 22, 23, 24, 25]);
        expect(creaciones[0]!.cuerpo).toMatchObject({ registro: 'rce', periodo: '202610', tiposArchivo: ['xml'] });
        // Cada lote espera al anterior: su POST va después de que el anterior terminó.
        const orden = api.llamadas.map((l) => `${l.metodo} ${l.url.pathname.split('/').pop()}`);
        expect(orden.indexOf(`GET ${idDe(1)}`)).toBeLessThan(orden.lastIndexOf('POST descargas-masivas'));
        expect(terminados).toEqual([[1, 'completado'], [2, 'completado'], [3, 'completado']]);
        expect(resumen.trabajos.map((t) => t.id)).toEqual([idDe(1), idDe(2), idDe(3)]);
        expect(resumen.archivosDescargados).toBe(25);
        expect(resumen.comprobantesOmitidos).toEqual([]);
    });

    it('sin comprobantes, lista el periodo con su listado y pide solo los descargables, sin repetir', async () => {
        const fila = (n: number, descargable = true) => ({ ...comprobante(n), descargable, moneda: 'PEN' });
        const api = apiDeLotes().en('GET /comprobantes', json({ datos: [fila(1), fila(2, false), fila(3), fila(1)] }));
        const resumen = await api.cliente().descargarEnLotes({ registro: 'rvie', periodo: '202610', listado: 'presentado' });

        const listado = api.llamadas.find((l) => l.url.pathname.endsWith('/comprobantes'))!;
        expect(listado.url.searchParams.get('listado')).toBe('presentado');
        const [creacion] = posts(api.llamadas);
        expect(enviados(creacion!)).toEqual([1, 3]);
        // Los lotes llevan `comprobantes`, y con ellos la API rechaza `listado`.
        expect(creacion!.cuerpo).not.toHaveProperty('listado');
        expect(resumen.comprobantesOmitidos).toEqual([
            { ...comprobante(2), motivo: 'NO_DESCARGABLE' },
            { ...comprobante(1), motivo: 'REPETIDO' },
        ]);
    });

    it('cada lote lleva el ritmo indicado', async () => {
        const ritmo = { reintentosMaximos: 20, segundosAntesDeReintentar: 20, solicitudesPorSegundo: 1, reintentosPorSegundo: 0.5, maximoEnCurso: 10, maximoReintentosEnCurso: 5 };
        const api = apiDeLotes();
        await api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610', comprobantes: comprobantes(3), tamanoLote: 2, ...ritmo });
        const lotes = posts(api.llamadas);
        expect(lotes).toHaveLength(2);
        for (const lote of lotes) expect(lote.cuerpo).toMatchObject(ritmo);
    });

    it('un periodo vacío no crea ningún trabajo', async () => {
        const api = apiDeLotes().en('GET /comprobantes', json({ datos: [] }));
        const resumen = await api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610' });
        expect(posts(api.llamadas)).toHaveLength(0);
        expect(resumen).toEqual({ trabajos: [], archivosDescargados: 0, comprobantesOmitidos: [] });
    });

    it('con claveEjecucion, cada lote lleva su Idempotency-Key, la misma en cada llamada', async () => {
        const api = apiDeLotes();
        await api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610', comprobantes: comprobantes(3), tamanoLote: 2, claveEjecucion: 'rce-202610' });
        expect(posts(api.llamadas).map((l) => l.encabezados['idempotency-key'])).toEqual([
            'rce-202610-lote-1-intento-1',
            'rce-202610-lote-2-intento-1',
        ]);
    });

    it('al continuar, un lote ya terminado no se descarga de nuevo, pero se entrega para guardar su ZIP', async () => {
        // El lote 1 terminó en la llamada anterior: la API devuelve ese trabajo (200), ya completado.
        const api = apiDeLotes((n) => (n === 1 ? { estado: 'completado', archivosDescargados: 2 } : {}));
        const terminados: number[] = [];
        const resumen = await api.cliente().descargarEnLotes({
            registro: 'rce', periodo: '202610', comprobantes: comprobantes(3), tamanoLote: 2, claveEjecucion: 'k',
            alTerminarTrabajo: (_t, _f, lote) => void terminados.push(lote),
        });
        expect(posts(api.llamadas)).toHaveLength(2);
        expect(api.llamadas.some((l) => l.metodo === 'GET' && l.url.pathname.endsWith(idDe(1)))).toBe(false);
        expect(terminados).toEqual([1, 2]);
        expect(resumen.archivosDescargados).toBe(3);
    });

    it('al continuar, un lote que había fallado se vuelve a crear con otro intento', async () => {
        const api = apiDeLotes((n) => (n === 1 ? { estado: 'fallido', error: { codigo: 'CUOTA_AGOTADA', mensaje: 'x' } } : {}));
        const resumen = await api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610', comprobantes: comprobantes(2), claveEjecucion: 'k' });
        const creaciones = posts(api.llamadas);
        expect(creaciones.map((l) => l.encabezados['idempotency-key'])).toEqual(['k-lote-1-intento-1', 'k-lote-1-intento-2']);
        expect(enviados(creaciones[1]!)).toEqual([1, 2]);
        expect(resumen.trabajos.map((t) => t.id)).toEqual([idDe(2)]);
    });

    it('si el periodo cambió, adopta el trabajo que la clave ya creó y sigue con lo que le falta', async () => {
        // La llamada anterior creó el lote 1 con 1 y 2; ahora el periodo lista 0, 1, 2 y 3.
        const anterior = idDe(9);
        const api = apiDeLotes()
            .en('GET /comprobantes', json({ datos: [comprobante(0), comprobante(1), comprobante(2), comprobante(3)].map((c) => ({ ...c, descargable: true })) }))
            .en(`GET /descargas-masivas/${anterior}`, json(trabajo({ id: anterior, estado: 'completado', modo: 'comprobantes', archivosDescargados: 2 })))
            .en(`GET /descargas-masivas/${anterior}/comprobantes`, json({ datos: [comprobante(1), comprobante(2)].map((c) => ({ ...c, estado: 'descargado' })), siguienteCursor: null }));
        const crear = api.fetch;
        let primera = true;
        const fetchConConflicto: typeof fetch = async (entrada, init) => {
            if (primera && init?.method === 'POST') {
                primera = false;
                return errorApi(409, 'CLAVE_IDEMPOTENCIA_REUSADA', { idTrabajo: anterior });
            }
            return crear(entrada, init);
        };
        const { ClientePerunio } = await import('../src/indice');
        const cliente = new ClientePerunio({ claveApi: 'prn_live_prueba', fetch: fetchConConflicto, reintentos: 0, intervaloConsultaMs: 1 });

        const resumen = await cliente.descargarEnLotes({ registro: 'rce', periodo: '202610', tamanoLote: 2, claveEjecucion: 'k' });

        const creaciones = posts(api.llamadas);
        expect(creaciones.map(enviados)).toEqual([[0, 3]]);
        expect(creaciones[0]!.encabezados['idempotency-key']).toBe('k-lote-2-intento-1');
        expect(resumen.trabajos.map((t) => t.id)).toEqual([anterior, idDe(1)]);
        expect(resumen.archivosDescargados).toBe(4);
    });

    it('un lote que falla mientras se espera detiene la descarga con su error', async () => {
        const api = apiFalsa()
            .en('POST /descargas-masivas', json({ ...trabajo({ modo: 'comprobantes' }), comprobantesOmitidos: [] }, 202))
            .en(`GET /descargas-masivas/${trabajo().id}`, json(trabajo({ estado: 'fallido', error: { codigo: 'SUNAT_NO_DISPONIBLE', mensaje: 'caído' } })));
        const promesa = api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610', comprobantes: comprobantes(3), tamanoLote: 2 });
        await expect(promesa).rejects.toMatchObject({ codigo: 'SUNAT_NO_DISPONIBLE' });
        expect(posts(api.llamadas)).toHaveLength(1);
    });

    it('se cancela con la señal', async () => {
        const api = apiFalsa()
            .en('POST /descargas-masivas', json({ ...trabajo({ modo: 'comprobantes' }), comprobantesOmitidos: [] }, 202))
            .en(`GET /descargas-masivas/${trabajo().id}`, json(trabajo({ estado: 'procesando' })));
        const control = new AbortController();
        const promesa = api.cliente().descargarEnLotes({
            registro: 'rce', periodo: '202610', comprobantes: comprobantes(3), senal: control.signal,
            alProgresar: () => control.abort(new Error('basta')),
        });
        await expect(promesa).rejects.toThrow('basta');
    });

    it('un lote sin nada descargable no crea trabajo y sigue con el siguiente', async () => {
        const omitido = { ...comprobante(1), codTipoCdp: '50', motivo: 'NO_DESCARGABLE' };
        const api = apiDeLotes();
        const crear = api.fetch;
        let primera = true;
        const fetchFalso: typeof fetch = async (entrada, init) => {
            if (primera && init?.method === 'POST') {
                primera = false;
                return errorApi(400, 'NO_DESCARGABLE', { comprobantesOmitidos: [omitido] });
            }
            return crear(entrada, init);
        };
        const { ClientePerunio } = await import('../src/indice');
        const cliente = new ClientePerunio({ claveApi: 'prn_live_prueba', fetch: fetchFalso, reintentos: 0, intervaloConsultaMs: 1 });
        const resumen = await cliente.descargarEnLotes({ registro: 'rce', periodo: '202610', comprobantes: comprobantes(2), tamanoLote: 1 });
        expect(resumen.comprobantesOmitidos).toEqual([omitido]);
        expect(resumen.trabajos).toHaveLength(1);
    });

    it.each([
        ['un lote de 0', { tamanoLote: 0 }],
        [`un lote de más de ${MAXIMO_COMPROBANTES_POR_TRABAJO}`, { tamanoLote: MAXIMO_COMPROBANTES_POR_TRABAJO + 1 }],
        ['listado con comprobantes', { comprobantes: comprobantes(1), listado: 'presentado' as const }],
        ['una clave con espacios', { claveEjecucion: 'mi clave' }],
        ['una clave de más de 64', { claveEjecucion: 'k'.repeat(65) }],
    ])('rechaza %s sin llamar a la API', async (_caso, cambios) => {
        const api = apiFalsa();
        const promesa = api.cliente().descargarEnLotes({ registro: 'rce', periodo: '202610', ...cambios });
        await expect(promesa).rejects.toBeInstanceOf(ErrorPerunio);
        await expect(promesa).rejects.toMatchObject({ codigo: 'SOLICITUD_INVALIDA' });
        expect(api.llamadas).toHaveLength(0);
    });
});

describe('un periodo de más de 10 000 con descargaMasiva', () => {
    it('falla con DEMASIADOS_COMPROBANTES y los detalles para repartirlo', async () => {
        const api = apiFalsa()
            .en('POST /descargas-masivas', json({ ...trabajo({ estado: 'listando' }), comprobantesOmitidos: [] }, 202))
            .en(`GET /descargas-masivas/${trabajo().id}`, json(trabajo({
                estado: 'fallido', totalComprobantes: 12_345,
                error: { codigo: 'DEMASIADOS_COMPROBANTES', mensaje: 'usa descargarEnLotes', detalles: { total: 12_345, maximo: 10_000 } },
            })));
        const descarga = await api.cliente().descargaMasiva({ registro: 'rce', periodo: '202610' });
        await expect(descarga.terminado()).rejects.toMatchObject({
            codigo: 'DEMASIADOS_COMPROBANTES',
            detalles: { total: 12_345, maximo: 10_000 },
        });
    });
});
