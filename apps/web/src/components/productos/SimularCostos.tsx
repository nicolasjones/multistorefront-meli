import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup,
  Typography,
} from '@mui/material'
import { EstadoCargaPagina, EstadoExito, EstadoVacio } from '../estados/EstadosPagina'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { useCapacidadesPrecios } from '../../hooks/useCapacidadesPrecios'
import { useCategorias } from '../../hooks/useCategorias'
import { useProveedoresBasico } from '../../hooks/useProveedoresBasico'
import { useVersionEmpresaActiva } from '../../hooks/useVersionEmpresaActiva'
import { MOTIVO_PRECIOS_MASIVOS_APAGADOS, MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS } from '../../lib/capacidadesPrecios'
import { opcionesCategoriaProducto } from '../../lib/categorias'
import { formatearNumeroImporte } from '../../lib/formatoImporte'
import {
  type FilaSimulacion, type ParametrosSimulacion, type VistaSimulacion, aplicarTanda, claveDeTanda, etiquetaModo, leerPorcentajeCosto,
  invalidaLaVista, TAMANO_TANDA, tandasDeAplicacion, mensajeErrorSimulacion, parametrosSimulacion, simularCostos,
} from '../../lib/recalculoPrecios'
import { supabaseClient } from '../../lib/supabase'

const FILAS_POR_TANDA = 25

const dinero = (valor: number | null | undefined, moneda: string | null) =>
  valor === null || valor === undefined ? '—' : `${formatearNumeroImporte(valor, { centavos: 'siempre' })}${moneda ? ` ${moneda}` : ''}`

// «Simular un aumento o una baja de costos» (MSF-1074, F-PRE-20): elige a quién y cuánto cambia el costo, muestra «Revisar antes de aplicar»
// con cómo queda cada producto y recién al confirmar aplica (en tandas de hasta 500 productos). 0 % = recálculo de los precios desactualizados. Es de la organización:
// no se filtra por empresa; al cambiar de empresa se descarta la simulación y se cierra el diálogo con aviso.
export function SimularCostos({ puedeEditar }: { puedeEditar: boolean }) {
  const version = useVersionEmpresaActiva()
  const { capacidades, cargando: cargandoCapacidades, hayError: errorCapacidades } = useCapacidadesPrecios()
  const { categorias } = useCategorias()
  const { proveedores } = useProveedoresBasico()
  const opcionesCategoria = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])

  const [tipoAlcance, setTipoAlcance] = useState<'todos' | 'proveedor' | 'categoria'>('todos')
  const [elegido, setElegido] = useState('')
  const alcance = tipoAlcance === 'todos' || elegido === '' ? 'todos' : `${tipoAlcance}:${elegido}`
  const alcanceCompleto = tipoAlcance === 'todos' || elegido !== ''
  const [textoPorcentaje, setTextoPorcentaje] = useState('')
  const [vista, setVista] = useState<VistaSimulacion | null>(null)
  const [parametrosVista, setParametrosVista] = useState<ParametrosSimulacion | null>(null)
  const [generando, setGenerando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  // Carga infinita del lado del cliente: la vista previa se confirma entera (tope de 5.000), pero se dibuja por tandas.
  const [visibles, setVisibles] = useState(FILAS_POR_TANDA)
  // La aplicación va en tandas de hasta 500 productos; si una falla, se reintenta esa misma con su misma clave.
  const progreso = useRef({ hechas: 0, aplicados: 0 })
  const [tandaActual, setTandaActual] = useState<{ n: number; total: number } | null>(null)
  const [aplicados, setAplicados] = useState<{ cantidad: number; recalculo: boolean } | null>(null)
  // Una clave por vista previa: un doble clic o un reintento tras un corte de red no aplica dos veces.
  const clave = useRef<string>(crypto.randomUUID())
  // Invalida lo que vuelva de una petición hecha antes de cambiar de empresa.
  const generacion = useRef(0)

  const porcentaje = leerPorcentajeCosto(textoPorcentaje)

  const descartar = () => {
    progreso.current = { hechas: 0, aplicados: 0 }
    setVisibles(FILAS_POR_TANDA)
    setVista(null)
    setParametrosVista(null)
    setError(null)
    setConfirmando(false)
  }

  // Cambiar «A quién» o el porcentaje invalida la simulación en vuelo: su respuesta ya no es de lo que se ve en los campos.
  const cambiarCampo = (aplicarCambio: () => void) => {
    generacion.current += 1
    setGenerando(false)
    aplicarCambio()
    descartar()
  }

  // Empresa activa: la simulación y el diálogo abiertos son de la pantalla anterior; se descartan con aviso y nada se aplica con esos datos.
  const versionAnterior = useRef(version)
  useEffect(() => {
    if (versionAnterior.current === version) return
    versionAnterior.current = version
    generacion.current += 1
    const habiaAlgo = vista !== null || confirmando
    const estabaAplicando = aplicando
    descartar()
    setAplicados(null)
    setGenerando(false)
    setAplicando(false)
    setTandaActual(null)
    setAviso(estabaAplicando
      ? 'Cambiaste de empresa mientras se aplicaba la simulación: la aplicación estaba en curso y pudo haberse aplicado en parte. Revisá el resultado en los costos y precios antes de volver a simular.'
      : habiaAlgo ? 'Cambiaste de empresa: descartamos la simulación. Volvé a simular para ver los datos actuales.' : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  const simular = async () => {
    if (porcentaje === null) return
    const parametros = parametrosSimulacion(alcance, porcentaje)
    descartar()
    const actual = generacion.current
    setGenerando(true)
    setAviso(null)
    setAplicados(null)
    try {
      const resultado = await simularCostos(supabaseClient, parametros)
      if (actual !== generacion.current) return
      setVista(resultado)
      setParametrosVista(parametros)
      clave.current = crypto.randomUUID()
    } catch (excepcion) {
      if (actual !== generacion.current) return
      setError(mensajeErrorSimulacion(excepcion))
    } finally {
      if (actual === generacion.current) setGenerando(false)
    }
  }

  const confirmar = async () => {
    if (vista === null || parametrosVista === null) return
    const actual = generacion.current
    const tandas = tandasDeAplicacion(vista)
    setAplicando(true)
    setError(null)
    try {
      for (let indice = progreso.current.hechas; indice < tandas.length; indice += 1) {
        setTandaActual({ n: indice + 1, total: tandas.length })
        const resultado = await aplicarTanda(supabaseClient, parametrosVista, tandas[indice], claveDeTanda(clave.current, indice), bajoMinimo > 0)
        if (actual !== generacion.current) return
        progreso.current = { hechas: indice + 1, aplicados: progreso.current.aplicados + resultado.aplicados }
      }
      setAplicados({ cantidad: progreso.current.aplicados, recalculo: parametrosVista.porcentaje === 0 })
      descartar()
    } catch (excepcion) {
      if (actual !== generacion.current) return
      const parcial = progreso.current.aplicados
      const invalida = invalidaLaVista(excepcion)
      const detalle = parcial > 0
        ? ` Se aplicaron ${parcial} de ${vista.afectados} productos antes del error${invalida ? '; el resto no se aplicó' : ': podés reintentar la tanda que falló'}.`
        : ''
      setError(`${mensajeErrorSimulacion(excepcion)}${detalle}`)
      setConfirmando(false)
      // Un conflicto o un dato inválido invalida lo que se revisó: hay que simular de nuevo (otra clave). Ante un corte de red o un error
      // desconocido se conserva la vista previa, el avance y la MISMA clave de la tanda: reintentar no aplica dos veces.
      if (invalida) {
        setVista(null)
        setParametrosVista(null)
      }
    } finally {
      if (actual === generacion.current) {
        setAplicando(false)
        setTandaActual(null)
      }
    }
  }

  const columnas: ColumnaAdaptable<FilaSimulacion>[] = [
    { clave: 'producto', encabezado: 'Producto', render: (f) => f.nombre ?? '—' },
    { clave: 'proveedor', encabezado: 'Proveedor', render: (f) => f.proveedor_nombre ?? '—' },
    { clave: 'costo_hoy', encabezado: 'Costo hoy', align: 'right', render: (f) => dinero(f.costo_antes, f.moneda) },
    { clave: 'costo_nuevo', encabezado: 'Costo nuevo', align: 'right', render: (f) => (f.no_calculable ? '—' : dinero(f.costo_despues, f.moneda)) },
    { clave: 'precio_hoy', encabezado: 'Precio hoy', align: 'right', render: (f) => dinero(f.lista_antes, f.moneda) },
    {
      clave: 'precio_nuevo',
      encabezado: 'Precio nuevo',
      align: 'right',
      render: (f) => f.no_calculable
        ? <EtiquetaEstado texto={`No se puede calcular: ${f.no_calculable}`} variante="aviso" />
        : dinero(f.lista_despues, f.moneda),
    },
    { clave: 'modo', encabezado: 'Modo', render: (f) => etiquetaModo(f.modo) },
  ]

  const bajoMinimo = vista?.bajo_minimo ?? 0
  const puedeAplicar = puedeEditar && vista !== null && vista.afectados > 0 && vista.con_error === 0 && !aplicando
  const textoAplicar = vista === null ? '' : `Aplicar ${vista.afectados} ${vista.afectados === 1 ? 'precio' : 'precios'}`

  if (cargandoCapacidades) return <EstadoCargaPagina etiqueta="Verificando permisos" />
  const bloqueo = errorCapacidades
    ? 'No pudimos verificar si la actualización de precios está activa. Recargá la página.'
    : !capacidades.preciosMasivos
      ? MOTIVO_PRECIOS_MASIVOS_APAGADOS
      : !capacidades.edicionEnTodasLasTiendas
        ? MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS
        : null
  if (bloqueo) return <Alert severity={errorCapacidades ? 'warning' : 'info'}>{bloqueo}</Alert>

  return (
    <Stack spacing={2}>
      {aviso ? <Alert severity="info" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
      {aplicados !== null ? (
        <EstadoExito
          titulo={aplicados.cantidad === 1 ? 'Listo: se aplicó 1 precio.' : `Listo: se aplicaron ${aplicados.cantidad} precios.`}
          descripcion={aplicados.recalculo ? 'Los precios desactualizados quedaron al día.' : 'Los costos y los precios calculados quedaron actualizados.'}
        />
      ) : null}
      <Paper variant="outlined" component="section" aria-label="Simular un aumento o una baja de costos" sx={{ p: 2 }}>
        <Typography variant="subtitle1" component="h2" sx={{ mb: 1.5 }}>Simular un aumento o una baja de costos</Typography>
        <Stack spacing={2} sx={{ maxWidth: 480 }}>
          <Box>
            <Typography id="etiqueta-a-quien" variant="body2" sx={{ mb: 0.5 }}>A quién</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={tipoAlcance}
              aria-labelledby="etiqueta-a-quien"
              onChange={(_evento, valor: 'todos' | 'proveedor' | 'categoria' | null) => {
                if (valor === null) return
                cambiarCampo(() => { setTipoAlcance(valor); setElegido('') })
              }}
            >
              <ToggleButton value="todos">Todos los productos</ToggleButton>
              <ToggleButton value="proveedor">Un proveedor</ToggleButton>
              <ToggleButton value="categoria">Una categoría</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          {tipoAlcance === 'proveedor' ? (
            <TextField select size="small" label="Proveedor" value={elegido} onChange={(evento) => cambiarCampo(() => setElegido(evento.target.value))}>
              {proveedores.filter((p) => p.activo).map((p) => <MenuItem key={p.id} value={p.id}>{p.razon_social}</MenuItem>)}
            </TextField>
          ) : null}
          {tipoAlcance === 'categoria' ? (
            <TextField
              select
              size="small"
              label="Categoría"
              value={elegido}
              onChange={(evento) => cambiarCampo(() => setElegido(evento.target.value))}
              helperText="Incluye sus subcategorías."
            >
              {opcionesCategoria.map((c) => <MenuItem key={c.id} value={c.id}>{c.ruta}</MenuItem>)}
            </TextField>
          ) : null}
          <TextField
            size="small"
            label="Cambio del costo"
            value={textoPorcentaje}
            onChange={(evento) => cambiarCampo(() => setTextoPorcentaje(evento.target.value))}
            error={textoPorcentaje.trim() !== '' && porcentaje === null}
            helperText={textoPorcentaje.trim() !== '' && porcentaje === null
              ? 'Ingresá un número mayor a −100, con hasta 2 decimales.'
              : 'En %. Negativo para bajar. Con 0 se recalculan los precios desactualizados.'}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            autoComplete="off"
          />
          <Box>
            <Button variant="contained" disabled={porcentaje === null || !alcanceCompleto || generando} onClick={() => void simular()}>Simular</Button>
          </Box>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Solo productos activos con costo. Abajo se ve cómo quedarían: se guarda recién al aplicar.</Typography>
      </Paper>

      {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
      {generando ? <EstadoCargaPagina etiqueta="Simulando" /> : null}

      {vista !== null && !generando ? (
        <Paper variant="outlined" component="section" aria-label="Revisar antes de aplicar">
          <Stack spacing={2} sx={{ p: 2 }} aria-live="polite">
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Typography variant="subtitle1" component="h2">Revisar antes de aplicar</Typography>
              <Button variant="contained" disabled={!puedeAplicar} onClick={() => setConfirmando(true)}>{textoAplicar}</Button>
            </Stack>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <EtiquetaEstado texto={`${vista.afectados} se actualizan`} variante="exito" />
              <EtiquetaEstado texto={`${vista.sin_cambio} sin cambio`} variante="neutral" />
              {vista.no_calculables > 0 ? <EtiquetaEstado texto={`${vista.no_calculables} no se pueden calcular`} variante="aviso" /> : null}
              {bajoMinimo > 0 ? <EtiquetaEstado texto={`${bajoMinimo} ${bajoMinimo === 1 ? 'queda' : 'quedan'} bajo el margen mínimo`} variante="aviso" /> : null}
            </Stack>
            {!puedeEditar ? <Alert severity="info">Con tu rol podés simular, pero no aplicar: aplicar exige editar Rentabilidad.</Alert> : null}
            {vista.filas.length === 0 ? (
              <EstadoVacio
                titulo={parametrosVista?.porcentaje === 0 ? 'Todos los precios calculados están al día.' : 'No hay productos con costo para este alcance.'}
              />
            ) : (
              <>
                <ContenidoAdaptable
                  items={vista.filas.slice(0, visibles)}
                  columnas={columnas}
                  obtenerClave={(fila, indice) => fila.producto_id ?? `fila-${indice}`}
                  etiquetaTabla="Revisar antes de aplicar"
                />
                <Typography variant="body2" color="text.secondary" role="status">{`Mostrando ${Math.min(visibles, vista.filas.length)} de ${vista.filas.length}`}</Typography>
                <CargaInfinita
                  hayMas={visibles < vista.filas.length}
                  cargando={false}
                  onCargarMas={() => setVisibles((actual) => actual + FILAS_POR_TANDA)}
                />
              </>
            )}
          </Stack>
        </Paper>
      ) : null}

      <Dialog open={confirmando} onClose={() => { if (!aplicando) setConfirmando(false) }} aria-labelledby="titulo-confirmar-simulacion">
        <DialogTitle id="titulo-confirmar-simulacion">{`¿Aplicar ${vista?.afectados ?? 0} ${vista?.afectados === 1 ? 'precio' : 'precios'}?`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Se van a actualizar {vista?.afectados ?? 0} {vista?.afectados === 1 ? 'producto' : 'productos'}. Los productos a mano cambian su costo pero no su precio.
            {(vista?.afectados ?? 0) > TAMANO_TANDA
              ? `Se aplica en ${Math.ceil((vista?.afectados ?? 0) / TAMANO_TANDA)} tandas de hasta ${TAMANO_TANDA} productos: cada tanda es todo o nada y, si una falla, las anteriores quedan aplicadas y podés reintentar la que falló.`
              : 'Se aplica todo junto: si algo falla, no se cambia nada.'}
          </DialogContentText>
          {tandaActual !== null && tandaActual.total > 1 ? (
            <DialogContentText sx={{ mt: 1 }} role="status">{`Aplicando tanda ${tandaActual.n} de ${tandaActual.total}…`}</DialogContentText>
          ) : null}
          {bajoMinimo > 0 ? (
            <DialogContentText sx={{ mt: 1 }}>
              {bajoMinimo === 1 ? 'Queda 1 producto bajo el margen mínimo.' : `Quedan ${bajoMinimo} productos bajo el margen mínimo.`} Se aplica igual: no se bloquea nada.
            </DialogContentText>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmando(false)} disabled={aplicando}>Cancelar</Button>
          <Button variant="contained" onClick={() => void confirmar()} disabled={aplicando}>{aplicando ? 'Aplicando…' : 'Aplicar'}</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}
