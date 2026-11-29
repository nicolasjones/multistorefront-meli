import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Typography } from '@mui/material'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { formatearImporte } from '../../lib/formatoImporte'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { formatearAjuste } from '../../lib/listasPrecios'
import { supabaseClient } from '../../lib/supabase'
import { MENSAJE_SIN_VENTAS, type RangoFechas } from '../../lib/ventas-reportes'
import {
  type FilaMargenPorLista,
  type FilaVentasPorLista,
  MENSAJE_ERROR_MARGEN_POR_LISTA,
  NOTA_MARGEN_POR_LISTA,
  NOTA_VENTAS_POR_LISTA,
  leerMargenPorLista,
  leerVentasPorLista,
  mensajeErrorVentasPorLista,
} from '../../lib/ventasPorLista'

type Props = {
  rango: RangoFechas
  empresaId: string | null
  // El filtro de empresa todavía está cargando: no se consulta hasta saber la tienda (si no, habría dos consultas).
  cargandoEmpresa: boolean
}

const columnas: ColumnaAdaptable<FilaConMargen>[] = [
  { clave: 'lista', encabezado: 'Lista', render: (f) => f.listaNombre ?? 'Sin lista' },
  { clave: 'ajuste', encabezado: 'Ajuste actual', align: 'right', render: (f) => (f.ajustePctActual === null ? '—' : formatearAjuste(f.ajustePctActual)) },
  { clave: 'comprobantes', encabezado: 'Comprobantes', align: 'right', render: (f) => f.comprobantes },
  { clave: 'unidades', encabezado: 'Unidades', align: 'right', render: (f) => f.unidades },
  { clave: 'ventas', encabezado: 'Ventas netas', align: 'right', render: (f) => formatearImporte(f.ventasNetas) },
  { clave: 'ajusteOtorgado', encabezado: 'Ajuste otorgado', align: 'right', render: (f) => (f.listaId === null ? '—' : formatearImporte(f.ajusteOtorgado)) },
]

type FilaConMargen = FilaVentasPorLista & { margen: FilaMargenPorLista | null }

// Sin margen que mostrar: no hay fila de margen o ninguna línea de la lista tiene costo guardado (un «0,00» sería engañoso).
const sinMargen = (f: FilaConMargen) => f.margen === null || (f.margen.ventasConCosto === 0 && f.margen.costo === 0)

// Columnas de margen, solo con la sección Rentabilidad (el costo es secreto de esa sección).
const columnasMargen: ColumnaAdaptable<FilaConMargen>[] = [
  { clave: 'margen', encabezado: 'Margen', align: 'right', render: (f) => (sinMargen(f) ? '—' : formatearImporte(f.margen!.margen)) },
  {
    clave: 'margenPct',
    encabezado: 'Margen %',
    align: 'right',
    render: (f) => (sinMargen(f) || f.margen!.margenPct === null ? '—' : `${f.margen!.margenPct.toLocaleString('es-AR')} %`),
  },
  {
    clave: 'sinCosto',
    encabezado: 'Sin costo',
    align: 'right',
    render: (f) => (f.margen === null || f.margen.lineasSinCosto === 0 ? '—' : `${f.margen!.lineasSinCosto} (${formatearImporte(f.margen!.ventasSinCosto)})`),
  },
]

// Pestaña «Ventas por lista de precios» de Reportes de ventas (MSF-975): una fila por lista del período y una fila «Sin lista» para
// comparar. Sigue a la empresa activa de la barra superior y al período: cualquier cambio vuelve a consultar y nunca quedan filas de la
// empresa anterior. Última petición gana.
export function VentasPorLista({ rango, empresaId, cargandoEmpresa }: Props) {
  const { nivel, isLoading: cargandoNivel } = useNivelSeccion('rentabilidad')
  const veMargen = nivel === 'lectura' || nivel === 'edicion'
  const [filas, setFilas] = useState<FilaConMargen[]>([])
  const [margenFallo, setMargenFallo] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)
  const ultimaPeticion = useRef(0)

  useEffect(() => {
    if (cargandoEmpresa || cargandoNivel) return
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setError(null)
    setFilas([])
    setMargenFallo(false)
    const parametros = { desde: rango.desde, hasta: rango.hasta, empresaId }
    // El margen es un complemento: si falla (o no hay permiso), las ventas se muestran igual y se avisa.
    const margen = veMargen
      ? leerMargenPorLista(supabaseClient, parametros).catch(() => {
          if (peticion === ultimaPeticion.current) setMargenFallo(true)
          return null
        })
      : Promise.resolve(null)
    Promise.all([leerVentasPorLista(supabaseClient, parametros), margen])
      .then(([leidas, margenes]) => {
        if (peticion !== ultimaPeticion.current) return
        const porLista = new Map((margenes ?? []).map((m) => [m.listaId, m]))
        setFilas(leidas.map((f) => ({ ...f, margen: porLista.get(f.listaId) ?? null })))
      })
      .catch((excepcion: unknown) => {
        if (peticion === ultimaPeticion.current) setError(mensajeErrorVentasPorLista(excepcion))
      })
      .finally(() => {
        if (peticion === ultimaPeticion.current) setCargando(false)
      })
  }, [rango.desde, rango.hasta, empresaId, cargandoEmpresa, cargandoNivel, veMargen, intento])

  return (
    <Box component="section" aria-label="Ventas por lista de precios" aria-busy={cargando || cargandoEmpresa || cargandoNivel}>
      {cargando || cargandoEmpresa || cargandoNivel ? (
        <EstadoCargaPagina />
      ) : error ? (
        <EstadoError descripcion={error} reintentar={() => setIntento((n) => n + 1)} />
      ) : filas.length === 0 ? (
        <EstadoVacio titulo={MENSAJE_SIN_VENTAS} />
      ) : (
        <>
          <ContenidoAdaptable items={filas} columnas={veMargen && !margenFallo ? [...columnas, ...columnasMargen] : columnas} obtenerClave={(f) => f.listaId ?? 'sin-lista'} etiquetaTabla="Ventas por lista de precios" />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{NOTA_VENTAS_POR_LISTA}</Typography>
          {veMargen && !margenFallo && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{NOTA_MARGEN_POR_LISTA}</Typography>}
          {veMargen && margenFallo && <Alert severity="warning" sx={{ mt: 1 }}>{MENSAJE_ERROR_MARGEN_POR_LISTA}</Alert>}
        </>
      )}
    </Box>
  )
}
