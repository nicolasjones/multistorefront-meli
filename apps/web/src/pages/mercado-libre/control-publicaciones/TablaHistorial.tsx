import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { tokens } from '../../../tema/tokens'
import { textoMomentoControl, type EventoHistorial } from '../../../lib/controlPublicaciones'
import { CargaInfinita } from '../../../components/pagina/CargaInfinita'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../../components/estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../../components/pagina/ContenidoAdaptable'

type Props = {
  filas: EventoHistorial[]
  hayMas: boolean
  cargando: boolean
  cargandoMas: boolean
  hayError: boolean
  errorTanda: boolean
  hayFiltros: boolean
  verEmpresa: boolean
  recargar: () => void
  cargarMas: () => void
}

// Historial de cambios (F-MLP-09; prototipo MLControlPublicaciones, pestaña Historial): Cuándo, Persona, Qué hizo y Publicación, lo más
// reciente primero. Solo lectura: lo escriben las RPC del Registro. La referencia es texto, nunca un enlace (RF-MLP-20).
export function TablaHistorial({ filas, hayMas, cargando, cargandoMas, hayError, errorTanda, hayFiltros, verEmpresa, recargar, cargarMas }: Props) {
  const columnas = useMemo<ColumnaAdaptable<EventoHistorial>[]>(() => {
    const base: ColumnaAdaptable<EventoHistorial>[] = [
      { clave: 'cuando', encabezado: 'Cuándo', render: (e) => textoMomentoControl(e.creadoEn) },
      { clave: 'persona', encabezado: 'Persona', render: (e) => <Typography component="span" variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{e.personaNombre}</Typography> },
      { clave: 'quehizo', encabezado: 'Qué hizo', render: (e) => e.queHizo },
      {
        clave: 'publicacion',
        encabezado: 'Publicación',
        render: (e) => (
          <Box sx={{ minWidth: 0 }}>
            <Typography component="span" sx={{ fontWeight: 600 }}>{e.productoNombre}</Typography>
            <Typography component="span" variant="xs" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
              {[e.cuentaNombre, e.referencia].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        ),
      },
    ]
    if (verEmpresa) base.splice(1, 0, { clave: 'empresa', encabezado: 'Empresa', render: (e) => e.empresaNombre })
    return base
  }, [verEmpresa])

  if (cargando && filas.length === 0 && !hayError) return <EstadoCargaPagina />
  if (hayError) return <EstadoError descripcion="No pudimos cargar el historial." reintentar={recargar} />
  if (!cargando && filas.length === 0) return <EstadoVacio titulo={hayFiltros ? 'No hay movimientos con esos filtros' : 'Todavía no hay movimientos en el historial'} />
  return (
    <>
      <ContenidoAdaptable items={filas} columnas={columnas} obtenerClave={(e) => e.id} etiquetaTabla="Historial de cambios" />
      <CargaInfinita hayMas={hayMas} cargando={cargandoMas} hayError={errorTanda} onCargarMas={cargarMas} sustantivo="movimientos" cargados={filas.length} />
    </>
  )
}
