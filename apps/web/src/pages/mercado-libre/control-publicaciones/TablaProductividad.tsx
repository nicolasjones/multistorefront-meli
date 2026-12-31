import { useMemo } from 'react'
import { Box, LinearProgress, Stack, Typography } from '@mui/material'
import type { ProductividadPersona } from '../../../lib/controlPublicaciones'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../../components/estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../../components/pagina/ContenidoAdaptable'

type Props = { filas: ProductividadPersona[]; cargando: boolean; hayError: boolean; recargar: () => void }

const formatoPorcentaje = new Intl.NumberFormat('es-AR', { style: 'percent', maximumFractionDigits: 1 })

// Productividad por persona (F-MLP-10; prototipo MLControlPublicaciones, pestaña Productividad): Persona, Cargadas, Subidas, Vinculadas,
// Pendientes de publicar, Unidades y Comparación (barra con la parte de las cargadas sobre el total filtrado). Una fila por persona, así
// que no hay carga por tandas: lo que se ve es el agregado completo del filtro. Solo lectura.
export function TablaProductividad({ filas, cargando, hayError, recargar }: Props) {
  const columnas = useMemo<ColumnaAdaptable<ProductividadPersona>[]>(() => [
    { clave: 'persona', encabezado: 'Persona', render: (f) => f.personaNombre },
    { clave: 'cargadas', encabezado: 'Cargadas', align: 'right', render: (f) => f.cargadas },
    { clave: 'subidas', encabezado: 'Subidas', align: 'right', render: (f) => f.subidas },
    { clave: 'vinculadas', encabezado: 'Vinculadas', align: 'right', render: (f) => f.vinculadas },
    { clave: 'pendientes', encabezado: 'Pendientes de publicar', align: 'right', render: (f) => f.pendientes },
    { clave: 'unidades', encabezado: 'Unidades', align: 'right', render: (f) => f.unidades },
    {
      clave: 'comparacion',
      encabezado: 'Comparación',
      render: (f) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 140 }}>
          <Box sx={{ flexGrow: 1 }}>
            <LinearProgress variant="determinate" value={Math.round(f.comparacion * 100)} aria-label={`Parte de las cargadas de ${f.personaNombre}`} />
          </Box>
          <Typography component="span" variant="xs" color="text.secondary">{formatoPorcentaje.format(f.comparacion)}</Typography>
        </Stack>
      ),
    },
  ], [])

  if (cargando && filas.length === 0 && !hayError) return <EstadoCargaPagina />
  if (hayError) return <EstadoError descripcion="No pudimos calcular la productividad." reintentar={recargar} />
  if (filas.length === 0) return <EstadoVacio titulo="Sin publicaciones en el período" />
  return <ContenidoAdaptable items={filas} columnas={columnas} obtenerClave={(f) => f.personaId} etiquetaTabla="Productividad por persona" />
}
