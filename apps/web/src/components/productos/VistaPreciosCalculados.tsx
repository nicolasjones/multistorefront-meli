import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Box, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useVersionEmpresaActiva } from '../../hooks/useVersionEmpresaActiva'
import { type MargenCategoria, guardarMargenCategoria, leerMargen, listarMargenesCategoria, mensajeErrorMargen } from '../../lib/precioCalculado'
import { supabaseClient } from '../../lib/supabase'
import { ControlSegmentado } from '../base/ControlSegmentado'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { HistorialPrecios } from './HistorialPrecios'
import { ImportarLista } from './ImportarLista'
import { SimularCostos } from './SimularCostos'

// Profundidad de cada categoría (0 = raíz) para sangrar el árbol de hasta tres niveles.
function conProfundidad(filas: MargenCategoria[]): Array<MargenCategoria & { nivel: number }> {
  const porId = new Map(filas.map((f) => [f.categoria_id, f]))
  const hijos = new Map<string | null, MargenCategoria[]>()
  for (const f of filas) {
    const padre = f.padre_id && porId.has(f.padre_id) ? f.padre_id : null
    hijos.set(padre, [...(hijos.get(padre) ?? []), f])
  }
  const salida: Array<MargenCategoria & { nivel: number }> = []
  const recorrer = (padre: string | null, nivel: number) => {
    for (const f of hijos.get(padre) ?? []) {
      salida.push({ ...f, nivel })
      recorrer(f.categoria_id, nivel + 1)
    }
  }
  recorrer(null, 0)
  return salida
}

const textoMargen = (valor: number | string | null) => (valor === null ? '' : String(Number(valor)))

// Cuarta vista del listado de Productos: «Precios calculados» (MSF-1074). «Márgenes» (F-PRE-19): el % que heredan los productos calculados de la
// categoría y de sus subcategorías; guardar un margen NO cambia ningún precio. «Simular aumento» (F-PRE-20): simula y aplica un cambio de costos. «Importar lista» y «Historial» (F-PRE-21): costos desde el Excel del proveedor y registro de cambios. Es de la organización: no se
// filtra por empresa; al cambiar de empresa se recarga.
export function VistaPreciosCalculados({ puedeEditar }: { puedeEditar: boolean }) {
  const [pestana, setPestana] = useState<'margenes' | 'simular' | 'importar' | 'historial'>('margenes')
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">Nada cambia sin revisar y aceptar: cargar un margen o simular un cambio de costos no modifica ningún precio hasta que lo aplicás.</Typography>
      <ControlSegmentado
        etiqueta="Precios calculados"
        valor={pestana}
        opciones={[{ valor: 'margenes', etiqueta: 'Márgenes' }, { valor: 'simular', etiqueta: 'Simular aumento' }, { valor: 'importar', etiqueta: 'Importar lista' }, { valor: 'historial', etiqueta: 'Historial' }]}
        onCambiar={setPestana}
      />
      {pestana === 'margenes' ? <MargenesPorCategoria puedeEditar={puedeEditar} /> : null}
      {pestana === 'simular' ? <SimularCostos puedeEditar={puedeEditar} /> : null}
      {pestana === 'importar' ? <ImportarLista puedeEditar={puedeEditar} /> : null}
      {pestana === 'historial' ? <HistorialPrecios /> : null}
    </Stack>
  )
}

function MargenesPorCategoria({ puedeEditar }: { puedeEditar: boolean }) {
  const version = useVersionEmpresaActiva()
  const [filas, setFilas] = useState<MargenCategoria[] | null>(null)
  const [hayError, setHayError] = useState(false)
  const [edicion, setEdicion] = useState<Record<string, string>>({})
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [guardando, setGuardando] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setHayError(false)
    try {
      setFilas(await listarMargenesCategoria(supabaseClient))
    } catch (error) {
      console.error('No pudimos leer los márgenes por categoría.', error)
      setHayError(true)
    }
  }, [])

  useEffect(() => {
    setFilas(null)
    setEdicion({})
    setErrores({})
    setAviso(null)
    void cargar()
  }, [cargar, version])

  const arbol = useMemo(() => conProfundidad(filas ?? []), [filas])

  const guardar = async (fila: MargenCategoria) => {
    const texto = edicion[fila.categoria_id] ?? textoMargen(fila.margen_pct)
    const margen = leerMargen(texto)
    if (margen === undefined || (margen !== null && margen > 1000)) {
      setErrores((actual) => ({ ...actual, [fila.categoria_id]: 'Ingresá un margen de 0 a 1000.' }))
      return
    }
    setGuardando(fila.categoria_id)
    setErrores((actual) => ({ ...actual, [fila.categoria_id]: '' }))
    try {
      await guardarMargenCategoria(supabaseClient, fila.categoria_id, margen)
      setAviso(margen === null ? `Se quitó el margen de ${fila.nombre}.` : `Margen de ${fila.nombre} guardado. Ningún precio cambió.`)
      setEdicion((actual) => {
        const { [fila.categoria_id]: _descartado, ...resto } = actual
        return resto
      })
      await cargar()
    } catch (error) {
      console.error('No pudimos guardar el margen.', error)
      setErrores((actual) => ({ ...actual, [fila.categoria_id]: mensajeErrorMargen(error) }))
    } finally {
      setGuardando(null)
    }
  }

  if (hayError) return <EstadoError reintentar={() => void cargar()} />
  if (filas === null) return <EstadoCargaPagina etiqueta="Cargando márgenes por categoría" />

  return (
    <Stack spacing={2}>

      {aviso ? <Alert severity="success" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
      <Paper variant="outlined" component="section" aria-label="Margen por categoría">
        <Box sx={{ p: 2 }}>
          <Typography variant="subtitle1" component="h2">Margen por categoría</Typography>
          <Typography variant="body2" color="text.secondary">Lo heredan los productos calculados de la categoría y de sus subcategorías, salvo que el producto tenga su propio margen.</Typography>
        </Box>
        {arbol.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay categorías" descripcion="Creá categorías para cargarles un margen." />
        ) : (
          <Table size="small" aria-label="Margen por categoría">
            <TableHead>
              <TableRow>
                <TableCell>Categoría</TableCell>
                <TableCell>Productos calculados</TableCell>
                <TableCell>Margen (%)</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {arbol.map((fila) => {
                const valor = edicion[fila.categoria_id] ?? textoMargen(fila.margen_pct)
                const cambio = valor.trim() !== textoMargen(fila.margen_pct)
                return (
                  <TableRow key={fila.categoria_id}>
                    <TableCell sx={{ pl: 2 + fila.nivel * 3 }}>{fila.nombre}</TableCell>
                    <TableCell>{Number(fila.productos_calculados)}</TableCell>
                    <TableCell>
                      <TextField
                        size="small"
                        value={valor}
                        onChange={(e) => setEdicion((actual) => ({ ...actual, [fila.categoria_id]: e.target.value }))}
                        disabled={!puedeEditar || guardando !== null}
                        error={Boolean(errores[fila.categoria_id])}
                        helperText={errores[fila.categoria_id] || undefined}
                        slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': `Margen de ${fila.nombre}` } }}
                        autoComplete="off"
                      />
                    </TableCell>
                    <TableCell>
                      {puedeEditar ? (
                        <Button size="small" variant="outlined" disabled={!cambio || guardando !== null} onClick={() => void guardar(fila)} aria-label={`Guardar margen de ${fila.nombre}`}>
                          Guardar
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  )
}
