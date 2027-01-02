import { useEffect, useMemo, useState } from 'react'
import { Alert, Box, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { useListadoPorCursor } from '../../hooks/useListadoPorCursor'
import { useProveedoresBasico } from '../../hooks/useProveedoresBasico'
import { useVersionEmpresaActiva } from '../../hooks/useVersionEmpresaActiva'
import { formatearNumeroImporte } from '../../lib/formatoImporte'
import { type CursorHistorial, type FilaHistorial, cursorSiguiente, etiquetaOrigen, listarHistorial } from '../../lib/importacionCostos'
import { supabaseClient } from '../../lib/supabase'

const importe = (valor: number | null, moneda: string | null) =>
  valor === null ? '—' : `${formatearNumeroImporte(valor, { centavos: 'siempre' })}${moneda ? ` ${moneda}` : ''}`

const fecha = (texto: string) => new Date(texto).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })

// «Historial de costos y precios» (MSF-1074, F-PRE-21): del más reciente al más antiguo, por tandas (carga infinita), con filtro por proveedor y
// búsqueda de producto. Es de la organización: no se filtra por empresa; al cambiar de empresa se vuelve a cargar desde el principio.
export function HistorialPrecios() {
  const version = useVersionEmpresaActiva()
  const { proveedores } = useProveedoresBasico()
  const [proveedor, setProveedor] = useState('')
  const [texto, setTexto] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [sinAcceso, setSinAcceso] = useState(false)
  // La búsqueda se aplica al dejar de escribir: no se pide una tanda por tecla.
  useEffect(() => {
    const espera = window.setTimeout(() => setBusqueda(texto), 300)
    return () => window.clearTimeout(espera)
  }, [texto])

  const listado = useListadoPorCursor<FilaHistorial, CursorHistorial>({
    clave: JSON.stringify([proveedor, busqueda, version]),
    leer: async (cursor) => {
      try {
        const tanda = await listarHistorial(supabaseClient, { proveedor, busqueda }, cursor)
        setSinAcceso(false)
        return { total: tanda.total, filas: tanda.filas, siguiente: cursorSiguiente(tanda) }
      } catch (error) {
        setSinAcceso((error as { code?: string } | null)?.code === '42501')
        throw error
      }
    },
    idDe: (fila) => fila.id,
  })

  const columnas = useMemo<ColumnaAdaptable<FilaHistorial>[]>(() => [
    { clave: 'fecha', encabezado: 'Fecha', render: (f) => fecha(f.creado_en) },
    { clave: 'producto', encabezado: 'Producto', render: (f) => f.producto_nombre },
    { clave: 'proveedor', encabezado: 'Proveedor', render: (f) => f.proveedor_nombre ?? '—' },
    {
      clave: 'cambio',
      encabezado: 'Qué cambió',
      render: (f) => `${f.campo === 'costo' ? 'Costo' : 'Precio'}: ${importe(f.valor_anterior, f.moneda)} → ${importe(f.valor_nuevo, f.moneda)}`,
    },
    { clave: 'origen', encabezado: 'Origen', render: (f) => <EtiquetaEstado texto={etiquetaOrigen(f.origen)} variante="neutral" /> },
    { clave: 'quien', encabezado: 'Quién', render: (f) => f.usuario },
  ], [])

  return (
    <Paper variant="outlined" component="section" aria-label="Historial de costos y precios">
      <Stack spacing={2} sx={{ p: 2 }}>
        <Box>
          <Typography variant="subtitle1" component="h2">Historial de costos y precios</Typography>
          <Typography variant="body2" color="text.secondary">Qué cambió, cuándo, con qué origen y quién lo hizo. No se puede modificar ni borrar.</Typography>
        </Box>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField select size="small" label="Proveedor" value={proveedor} onChange={(evento) => setProveedor(evento.target.value)} sx={{ minWidth: 220 }}>
            <MenuItem value="">Todos los proveedores</MenuItem>
            {proveedores.map((p) => <MenuItem key={p.id} value={p.id}>{p.razon_social}</MenuItem>)}
          </TextField>
          <TextField size="small" label="Buscar producto" value={texto} onChange={(evento) => setTexto(evento.target.value)} autoComplete="off" sx={{ minWidth: 240 }} />
        </Stack>

        {listado.fase === 'cargando' ? <EstadoCargaPagina etiqueta="Cargando el historial" /> : null}
        {listado.fase === 'error' && sinAcceso ? <Alert severity="info">Tu rol no puede ver el historial de costos y precios.</Alert> : null}
        {listado.fase === 'error' && !sinAcceso ? <EstadoError reintentar={listado.reintentar} /> : null}
        {listado.fase === 'lista' ? (
          listado.filas.length === 0 ? (
            <EstadoVacio titulo="Todavía no hay cambios registrados." descripcion="Acá aparecen los cambios de costo y precio que se hacen desde la ficha, al simular, al recalcular y al importar una lista." />
          ) : (
            <>
              <ContenidoAdaptable items={listado.filas} columnas={columnas} obtenerClave={(fila) => fila.id} etiquetaTabla="Historial de costos y precios" />
              <Typography variant="body2" color="text.secondary" role="status">{`Mostrando ${listado.filas.length} de ${listado.total}`}</Typography>
              <CargaInfinita
                hayMas={listado.hayMas}
                cargando={listado.cargandoMas}
                hayError={listado.errorMas}
                onCargarMas={listado.cargarMas}
                sustantivo="cambios"
                cargados={listado.filas.length}
              />
            </>
          )
        ) : null}
      </Stack>
    </Paper>
  )
}
