import { useEffect, useMemo, useState } from 'react'
import { Card, CardContent, Chip, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { useListadoPorCursor } from '../../hooks/useListadoPorCursor'
import { useOrganizacionDeTrabajo } from '../../hooks/useOrganizacionDeTrabajo'
import { formatearCotizacion, formatearVariacion } from '../../lib/cotizacion'
import {
  type CargaCotizacion,
  type TonoVariacion,
  etiquetaTipoCarga,
  formatearFechaHoraCarga,
  listarCotizacionesRpc,
  textoPreciosCargaTipo,
  tonoVariacion,
} from '../../lib/cotizacionHistorial'
import { supabaseClient } from '../../lib/supabase'

const TANDA = 20
const ESPERA_BUSQUEDA_MS = 300
const COLOR_CHIP: Record<TonoVariacion, 'warning' | 'success' | 'default'> = { sube: 'warning', baja: 'success', igual: 'default' }

type Props = {
  // Tipos de dólar de la organización: cada uno es una opción del filtro.
  tipos: ReadonlyArray<{ id: string; nombre: string }>
  // Empresa con la que se piden las cargas del General (alcance «una por empresa»); nula si no hay.
  empresaId: string | null
  // Alcance «una por empresa» sin empresa elegida («Todas mis empresas»): el General es de una empresa, así que su filtro se deshabilita.
  variaPorEmpresa?: boolean
  habilitado: boolean
  // Cambia al guardar cotizaciones o asignar un valor propio: vuelve a la primera tanda.
  version: number
}

const columnas: ColumnaAdaptable<CargaCotizacion>[] = [
  { clave: 'fecha', encabezado: 'Fecha', render: (carga) => formatearFechaHoraCarga(carga.cargadaEn) },
  { clave: 'tipo', encabezado: 'Tipo de dólar', render: (carga) => <Chip size="small" variant="outlined" label={etiquetaTipoCarga(carga)} /> },
  {
    clave: 'valor',
    encabezado: 'Valor',
    align: 'right',
    render: (carga) => <Typography component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatearCotizacion(carga.valor)}</Typography>,
  },
  {
    clave: 'variacion',
    encabezado: 'Variación',
    render: (carga) => <Chip size="small" color={COLOR_CHIP[tonoVariacion(carga.variacionPct)]} label={formatearVariacion(carga.variacionPct)} />,
  },
  { clave: 'cargo', encabezado: 'Cargó', render: (carga) => carga.cargadaPorNombre ?? '—' },
  { clave: 'precios', encabezado: 'Precios', render: (carga) => textoPreciosCargaTipo(carga) },
  // Mercado Libre todavía no es un canal elegible para el dólar (D14): siempre «—».
  { clave: 'mercadoLibre', encabezado: 'Mercado Libre', render: () => '—' },
]

// «Historial de cargas» de la vista «Por proveedor» (F-PRE-17, FR-005; CotizacionProveedor.dc.html): el mismo historial de la
// pantalla de cotización, ahora con el tipo de dólar. Filtro `Todos` | `General` | un tipo | `Propio` y búsqueda por nombre del tipo
// o del proveedor. Carga por tandas con «Cargar más» (sin paginación numerada); buscar o filtrar vuelve a la primera tanda, y
// cambiar de organización o de empresa descarta lo acumulado. La `Variación` de cada fila la mide el servidor contra la carga anterior
// de su misma serie. Los tipos y los valores propios son de la organización; el General sigue a la empresa activa.
export function HistorialCargasTipos({ tipos, empresaId, variaPorEmpresa = false, habilitado, version }: Props) {
  const { organizacionId } = useOrganizacionDeTrabajo()
  const [tipo, setTipo] = useState('todos')
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')

  useEffect(() => {
    if (texto === buscar) return undefined
    const espera = setTimeout(() => setBuscar(texto.trim()), ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [texto, buscar])

  // Un tipo que ya no existe (se eliminó) no puede quedar elegido: vuelve a «Todos».
  const filtroValido = tipo === 'todos' || (tipo === 'general' && !variaPorEmpresa) || tipo === 'propio' || tipos.some((t) => t.id === tipo)
  const tipoEfectivo = filtroValido ? tipo : 'todos'

  const clave = useMemo(
    () => JSON.stringify([habilitado, organizacionId, empresaId, tipoEfectivo, buscar, version]),
    [habilitado, organizacionId, empresaId, tipoEfectivo, buscar, version],
  )
  const listado = useListadoPorCursor<CargaCotizacion, string>({
    clave,
    leer: async (cursor) => {
      if (!habilitado) return { total: 0, filas: [], siguiente: null }
      const pagina = await listarCotizacionesRpc(supabaseClient, cursor, TANDA, empresaId, { tipo: tipoEfectivo, buscar: buscar || undefined })
      return { total: pagina.filas.length, filas: pagina.filas, siguiente: pagina.siguienteCursor }
    },
    idDe: (carga) => carga.id,
  })

  let contenido
  if (listado.fase === 'error' || listado.fase === 'sin_acceso') contenido = <EstadoError descripcion="No pudimos leer el historial de cargas." reintentar={listado.reintentar} />
  else if (listado.fase === 'cargando') contenido = <EstadoCargaPagina />
  else if (listado.filas.length === 0) {
    contenido = (
      <EstadoVacio
        titulo={buscar || tipoEfectivo !== 'todos' ? 'No hay cargas con ese filtro' : 'Todavía no hay cargas'}
        descripcion={buscar || tipoEfectivo !== 'todos' ? 'Probá con otro tipo o con otra búsqueda.' : 'Cuando se guarde una cotización la vas a ver acá.'}
      />
    )
  } else {
    contenido = (
      <>
        <Typography variant="xs" aria-live="polite">{`${listado.filas.length} ${listado.filas.length === 1 ? 'carga mostrada' : 'cargas mostradas'}`}</Typography>
        <ContenidoAdaptable items={listado.filas} columnas={columnas} obtenerClave={(carga) => carga.id} etiquetaTabla="Historial de cargas por tipo de dólar" />
        <CargaInfinita
          hayMas={listado.hayMas}
          cargando={listado.cargandoMas}
          hayError={listado.errorMas}
          onCargarMas={listado.cargarMas}
          cargados={listado.filas.length}
          sustantivo="cargas"
          textoFin="No hay más cargas."
        />
      </>
    )
  }

  return (
    <Card variant="outlined" component="section" aria-labelledby="titulo-historial-tipos">
      <CardContent>
        <Stack spacing={2}>
          <Stack spacing={0.25}>
            <Typography id="titulo-historial-tipos" component="h2" variant="t3">Historial de cargas</Typography>
            <Typography variant="s">El mismo de la pantalla de cotización, ahora con el tipo de dólar.</Typography>
            {variaPorEmpresa ? <Typography variant="s">«General» es de cada empresa: elegí una empresa para filtrarlo.</Typography> : null}
          </Stack>
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5} sx={{ alignItems: 'center' }}>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={tipoEfectivo}
              aria-label="Filtrar el historial por tipo de dólar"
              sx={{ flexWrap: 'wrap' }}
              onChange={(_, nuevo: string | null) => { if (nuevo) setTipo(nuevo) }}
            >
              <ToggleButton value="todos">Todos</ToggleButton>
              <ToggleButton value="general" disabled={variaPorEmpresa} title={variaPorEmpresa ? 'Elegí una empresa' : undefined}>General</ToggleButton>
              {tipos.map((t) => <ToggleButton key={t.id} value={t.id}>{t.nombre}</ToggleButton>)}
              <ToggleButton value="propio">Propio</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              size="small"
              label="Buscar"
              value={texto}
              placeholder="Ej.: Blue"
              onChange={(evento) => setTexto(evento.target.value)}
              slotProps={{ htmlInput: { maxLength: 80 } }}
              sx={{ width: 220 }}
            />
          </Stack>
          {contenido}
        </Stack>
      </CardContent>
    </Card>
  )
}
