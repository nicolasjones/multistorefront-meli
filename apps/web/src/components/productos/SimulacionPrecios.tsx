import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, Paper, Stack, TextField, Typography,
} from '@mui/material'
import { useCategorias } from '../../hooks/useCategorias'
import { useVersionEmpresaActiva } from '../../hooks/useVersionEmpresaActiva'
import { opcionesCategoriaProducto } from '../../lib/categorias'
import { formatearNumeroImporte } from '../../lib/formatoImporte'
import { leerPorcentaje } from '../../lib/preciosMasivos'
import {
  type AlcanceSimulacion, type FilaSimulacion, type ParametrosSimulacion, type VistaSimulacion, TOPE_SIMULACION,
  aplicarSimulacion, mensajeErrorSimulacion, previsualizarSimulacion,
} from '../../lib/simulacionPrecios'
import { supabaseClient } from '../../lib/supabase'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'

const FILAS_POR_TANDA = 25

const dinero = (valor: number | null | undefined) => (valor === null || valor === undefined ? '—' : formatearNumeroImporte(Number(valor), { centavos: 'siempre' }))
const conMoneda = (valor: number | null | undefined, moneda: string | null) => (valor === null || valor === undefined ? '—' : `${moneda === 'USD' ? 'US$' : '$'} ${dinero(valor)}`)

type Proveedor = { id: string; razon_social: string }

// «Simular un aumento o una baja de costos» (F-PRE-20): cambiar el costo en un porcentaje recalcula los precios de los productos
// calculados (los a mano solo cambian el costo); la tabla «Revisar antes de aplicar» no escribe nada hasta confirmar. Con 0 % lista solo
// los calculados desactualizados (recálculo). Es de la organización: no se filtra por empresa; al cambiarla se descarta la simulación.
export function SimulacionPrecios({ puedeAplicar }: { puedeAplicar: boolean }) {
  const version = useVersionEmpresaActiva()
  const { categorias } = useCategorias()
  const opcionesCategoria = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [alcance, setAlcance] = useState<AlcanceSimulacion>('todos')
  const [alcanceId, setAlcanceId] = useState('')
  const [textoCambio, setTextoCambio] = useState('')

  const [vista, setVista] = useState<VistaSimulacion | null>(null)
  const [parametrosVista, setParametrosVista] = useState<ParametrosSimulacion | null>(null)
  const [generando, setGenerando] = useState(false)
  const [errorVista, setErrorVista] = useState<string | null>(null)
  const [visibles, setVisibles] = useState(FILAS_POR_TANDA)
  const [confirmando, setConfirmando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [errorAplicar, setErrorAplicar] = useState<string | null>(null)
  const [aplicados, setAplicados] = useState<number | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // Una clave por intento: un doble clic o un reintento tras un corte de red no aplica dos veces.
  const clave = useRef<string>(crypto.randomUUID())
  const primeraVersion = useRef(version)

  useEffect(() => {
    let vigente = true
    void (async () => {
      try {
        const { data, error } = await supabaseClient.schema('dominio').from('proveedores').select('id, razon_social').order('razon_social')
        if (vigente && !error) setProveedores((data ?? []) as Proveedor[])
      } catch (error) {
        console.error('No pudimos leer los proveedores.', error)
      }
    })()
    return () => { vigente = false }
  }, [version])

  const descartar = useCallback(() => {
    setVista(null)
    setParametrosVista(null)
    setErrorVista(null)
    setErrorAplicar(null)
    setVisibles(FILAS_POR_TANDA)
    setConfirmando(false)
  }, [])

  // Empresa activa: se descarta la simulación (y se cierra el diálogo) con aviso; nada se aplica con datos de la empresa anterior.
  useEffect(() => {
    if (primeraVersion.current === version) return
    primeraVersion.current = version
    setAplicados(null)
    setAlcanceId('')
    setAviso((actual) => (vista !== null || confirmando ? 'Cambiaste de empresa: se descartó la simulación. Volvé a simularla.' : actual))
    descartar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, descartar])

  const cambio = leerPorcentaje(textoCambio)
  const parametros: ParametrosSimulacion | null =
    cambio === null || (alcance !== 'todos' && alcanceId === '') ? null : { alcance, ...(alcance === 'todos' ? {} : { alcance_id: alcanceId }), cambio_costo_pct: cambio }

  const simular = async () => {
    if (parametros === null) return
    setGenerando(true)
    descartar()
    setAplicados(null)
    setAviso(null)
    try {
      setVista(await previsualizarSimulacion(supabaseClient, parametros))
      setParametrosVista(parametros)
      clave.current = crypto.randomUUID()
    } catch (error) {
      setErrorVista(mensajeErrorSimulacion(error))
    } finally {
      setGenerando(false)
    }
  }

  const aplicar = async () => {
    if (vista === null || parametrosVista === null) return
    setAplicando(true)
    setErrorAplicar(null)
    try {
      const resultado = await aplicarSimulacion(supabaseClient, parametrosVista, vista, clave.current)
      setAplicados(resultado.aplicados)
      descartar()
      clave.current = crypto.randomUUID()
    } catch (error) {
      setConfirmando(false)
      setErrorAplicar(mensajeErrorSimulacion(error))
      // Un conflicto deja la vista vieja: se descarta para que no se reconfirme lo que ya no vale.
      setVista(null)
      setParametrosVista(null)
    } finally {
      setAplicando(false)
    }
  }

  const columnas: ColumnaAdaptable<FilaSimulacion>[] = [
    { clave: 'producto', encabezado: 'Producto', render: (f) => f.nombre ?? '—' },
    { clave: 'proveedor', encabezado: 'Proveedor', render: (f) => f.proveedor_nombre ?? '—' },
    { clave: 'costo_hoy', encabezado: 'Costo hoy', align: 'right', render: (f) => conMoneda(f.costo_antes, f.moneda) },
    { clave: 'costo_nuevo', encabezado: 'Costo nuevo', align: 'right', render: (f) => conMoneda(f.costo_despues, f.moneda) },
    { clave: 'precio_hoy', encabezado: 'Precio hoy', align: 'right', render: (f) => conMoneda(f.lista_antes, f.moneda) },
    {
      clave: 'precio_nuevo',
      encabezado: 'Precio nuevo',
      align: 'right',
      render: (f) => (f.no_calculable ? <EtiquetaEstado texto={`No se puede calcular: ${f.no_calculable}`} variante="error" /> : conMoneda(f.lista_despues, f.moneda)),
    },
    { clave: 'modo', encabezado: 'Modo', render: (f) => <EtiquetaEstado texto={f.modo === 'calculado' ? 'Calculado' : 'A mano'} variante={f.modo === 'calculado' ? 'exito' : 'neutral'} /> },
  ]
  const filasMostradas = vista?.filas.slice(0, visibles) ?? []
  const excedeTope = errorVista !== null && errorVista.includes('5.000')

  return (
    <Paper variant="outlined" component="section" aria-label="Simular un aumento o una baja de costos">
      <Stack spacing={2} sx={{ p: 2 }}>
        <Box>
          <Typography variant="subtitle1" component="h2">Simular un aumento o una baja de costos</Typography>
          <Typography variant="body2" color="text.secondary">
            Cambiá el costo en un porcentaje y mirá cómo quedan los precios calculados. Los productos a mano cambian su costo y su precio no. Con 0 % ves solo los precios calculados desactualizados.
          </Typography>
        </Box>
        {aviso ? <Alert severity="info" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
        {aplicados !== null ? <Alert severity="success" onClose={() => setAplicados(null)}>{`Listo: se aplicaron ${aplicados} ${aplicados === 1 ? 'precio' : 'precios'}.`}</Alert> : null}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'flex-start' }}>
          <TextField select size="small" label="A quién" value={alcance} onChange={(e) => { setAlcance(e.target.value as AlcanceSimulacion); setAlcanceId(''); descartar() }} sx={{ minWidth: 220 }}>
            <MenuItem value="todos">Todos los productos</MenuItem>
            <MenuItem value="proveedor">Un proveedor</MenuItem>
            <MenuItem value="categoria">Una categoría</MenuItem>
          </TextField>
          {alcance === 'proveedor' ? (
            <TextField select size="small" label="Proveedor" value={alcanceId} onChange={(e) => { setAlcanceId(e.target.value); descartar() }} sx={{ minWidth: 240 }}>
              {proveedores.map((p) => <MenuItem key={p.id} value={p.id}>{p.razon_social}</MenuItem>)}
            </TextField>
          ) : null}
          {alcance === 'categoria' ? (
            <TextField select size="small" label="Categoría" value={alcanceId} onChange={(e) => { setAlcanceId(e.target.value); descartar() }} sx={{ minWidth: 240 }}>
              {opcionesCategoria.map((c) => <MenuItem key={c.id} value={c.id}>{c.ruta}</MenuItem>)}
            </TextField>
          ) : null}
          <TextField
            size="small"
            label="Cambio del costo (%)"
            value={textoCambio}
            onChange={(e) => { setTextoCambio(e.target.value); descartar() }}
            error={textoCambio.trim() !== '' && cambio === null}
            helperText={textoCambio.trim() !== '' && cambio === null ? 'Ingresá un porcentaje mayor a −100 (negativo baja el costo).' : 'Negativo baja; 0 recalcula los desactualizados.'}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            autoComplete="off"
          />
          <Button variant="contained" disabled={parametros === null || generando} onClick={() => void simular()}>Simular</Button>
        </Stack>

        {errorAplicar ? <Alert severity="error" role="alert">{errorAplicar}</Alert> : null}
        {errorVista ? <EstadoError titulo={excedeTope ? `Hay más de ${TOPE_SIMULACION.toLocaleString('es-AR')} productos en el alcance.` : 'No pudimos simular.'} descripcion={errorVista} reintentar={excedeTope ? undefined : () => void simular()} /> : null}
        {generando ? <EstadoCargaPagina etiqueta="Simulando" /> : null}

        {vista !== null && !generando ? (
          <Stack spacing={2} aria-live="polite" component="section" aria-label="Revisar antes de aplicar">
            <Typography variant="subtitle1" component="h3">Revisar antes de aplicar</Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <EtiquetaEstado texto={`${vista.afectados} se actualizan`} variante="exito" />
              <EtiquetaEstado texto={`${vista.sin_cambio} sin cambio`} variante="neutral" />
              {vista.no_calculables > 0 ? <EtiquetaEstado texto={`${vista.no_calculables} no se pueden calcular`} variante="error" /> : null}
            </Stack>
            {vista.filas.length === 0 ? (
              <EstadoVacio titulo="No hay precios para revisar con este alcance." />
            ) : (
              <>
                <ContenidoAdaptable items={filasMostradas} columnas={columnas} obtenerClave={(f) => f.producto_id} etiquetaTabla="Revisar antes de aplicar" />
                <Typography variant="body2" color="text.secondary" role="status">{`Mostrando ${filasMostradas.length} de ${vista.filas.length}`}</Typography>
                <CargaInfinita hayMas={visibles < vista.filas.length} cargando={false} onCargarMas={() => setVisibles((actual) => actual + FILAS_POR_TANDA)} />
              </>
            )}
            <Stack direction="row" spacing={1}>
              {puedeAplicar ? (
                <Button variant="contained" disabled={vista.afectados === 0 || aplicando} onClick={() => setConfirmando(true)}>{`Aplicar ${vista.afectados} precios`}</Button>
              ) : null}
              <Button variant="outlined" onClick={descartar} disabled={aplicando}>Descartar</Button>
            </Stack>
          </Stack>
        ) : null}
      </Stack>

      <Dialog open={confirmando} onClose={() => { if (!aplicando) setConfirmando(false) }} aria-labelledby="titulo-aplicar-simulacion">
        <DialogTitle id="titulo-aplicar-simulacion">{`¿Aplicar ${vista?.afectados ?? 0} precios?`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Se cambian los costos y los precios de la vista previa, todo o nada. Los productos a mano conservan su precio. Cada cambio queda en el historial.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmando(false)} disabled={aplicando}>Cancelar</Button>
          <Button variant="contained" onClick={() => void aplicar()} disabled={aplicando}>Aplicar</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  )
}
