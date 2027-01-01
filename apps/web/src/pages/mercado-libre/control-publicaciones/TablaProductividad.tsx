import { useMemo } from 'react'
import { Box, LinearProgress, Stack, Typography } from '@mui/material'
import { tokens } from '../../../tema/tokens'
import type { ProductividadPersona } from '../../../lib/controlPublicaciones'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../../components/estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../../../components/pagina/ContenidoAdaptable'

type Props = { filas: ProductividadPersona[]; cargando: boolean; hayError: boolean; recargar: () => void }

const formatoPorcentaje = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// Décimas de punto porcentual por persona, repartidas por el método del resto mayor para que lo mostrado sume exactamente 100,0 %.
function decimasDePorcentaje(filas: ProductividadPersona[]): Map<string, number> {
  const exactas = filas.map((f) => ({ id: f.personaId, valor: f.comparacion * 1000 }))
  const base = exactas.map((e) => ({ ...e, piso: Math.floor(e.valor + 1e-9) }))
  let faltan = Math.round(exactas.reduce((s, e) => s + e.valor, 0)) - base.reduce((s, e) => s + e.piso, 0)
  const porResto = [...base].sort((a, b) => (b.valor - b.piso) - (a.valor - a.piso))
  for (const e of porResto) { if (faltan <= 0) break; e.piso += 1; faltan -= 1 }
  return new Map(base.map((e) => [e.id, e.piso]))
}

// Productividad por persona (F-MLP-10; prototipo MLControlPublicaciones, pestaña Productividad): Persona, Cargadas, Subidas, Vinculadas,
// Pendientes de publicar, Unidades y Comparación (barra con la parte de las cargadas sobre el total filtrado). Una fila por persona, así
// que no hay carga por tandas: lo que se ve es el agregado completo del filtro. Solo lectura.
export function TablaProductividad({ filas, cargando, hayError, recargar }: Props) {
  const decimas = useMemo(() => decimasDePorcentaje(filas), [filas])
  const columnas = useMemo<ColumnaAdaptable<ProductividadPersona>[]>(() => [
    { clave: 'persona', encabezado: 'Persona', render: (f) => <Typography component="span" variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{f.personaNombre}</Typography> },
    { clave: 'cargadas', encabezado: 'Cargadas', align: 'right', render: (f) => f.cargadas },
    { clave: 'subidas', encabezado: 'Subidas', align: 'right', render: (f) => f.subidas },
    { clave: 'vinculadas', encabezado: 'Vinculadas', align: 'right', render: (f) => f.vinculadas },
    { clave: 'pendientes', encabezado: 'Pendientes de publicar', align: 'right', render: (f) => f.pendientes },
    { clave: 'unidades', encabezado: 'Unidades', align: 'right', render: (f) => f.unidades },
    {
      clave: 'comparacion',
      encabezado: 'Comparación',
      render: (f) => {
        const porcentaje = (decimas.get(f.personaId) ?? 0) / 10
        return (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 140, width: { md: 320 } }}>
          <Box sx={{ flexGrow: 1 }}>
            <LinearProgress variant="determinate" value={porcentaje} aria-label={`Parte de las cargadas de ${f.personaNombre}`} />
          </Box>
          <Typography component="span" variant="xs" color="text.secondary">{formatoPorcentaje.format(porcentaje)} %</Typography>
        </Stack>
        )
      },
    },
  ], [decimas])

  if (cargando && filas.length === 0 && !hayError) return <EstadoCargaPagina />
  if (hayError) return <EstadoError descripcion="No pudimos calcular la productividad." reintentar={recargar} />
  if (filas.length === 0) return <EstadoVacio titulo="Sin publicaciones en el período" />
  return <ContenidoAdaptable items={filas} columnas={columnas} obtenerClave={(f) => f.personaId} etiquetaTabla="Productividad por persona" />
}
