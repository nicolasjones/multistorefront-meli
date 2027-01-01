import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, ToggleButton, Typography } from '@mui/material'
import { useEscalasListado } from '../../hooks/useEscalasListado'
import { useEscalasProducto } from '../../hooks/useEscalasProducto'
import { useConceptosEscala } from '../../hooks/useConceptosEscala'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import type { ConceptoEscala } from '../../lib/conceptosEscala'
import { formatearPct } from '../../lib/conceptosEscala'
import { guardarEscalasProducto, hayCambiosEscalasProducto, mensajeErrorEscalasProducto, validarEscalasProducto } from '../../lib/escalasCantidad'
import { type EscalaPropia, type FilaEscalasListado, conEscalaCambiada, textoCelda, valorDeCelda } from '../../lib/escalasListado'
import { supabaseClient } from '../../lib/supabase'
import { tokens } from '../../tema/tokens'
import { MiniaturaProducto } from '../base/MiniaturaProducto'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'

const DialogoProducto = lazy(() => import('./DialogoProducto').then((modulo) => ({ default: modulo.DialogoProducto })))
const ESPERA_BUSQUEDA_MS = 300

type Celda = { fila: FilaEscalasListado; concepto: ConceptoEscala }

type VentanaProps = { celda: Celda; soloLectura: boolean; onCerrar: () => void; onGuardado: (productoId: string, escalas: EscalaPropia[]) => void }

// Ventana de una casilla: cambia, agrega o quita la escala de ESE producto y concepto. Guarda con `guardar_escalas_producto` (el conjunto
// completo del producto y su versión: otra edición concurrente da 40001 y se recarga lo vigente).
function VentanaEscala({ celda, soloLectura, onCerrar, onGuardado }: VentanaProps) {
  const { fila, concepto } = celda
  const { datos, cargando, hayError, recargar } = useEscalasProducto(fila.productoId)
  const propia = datos?.escalas.find((e) => e.conceptoId === concepto.id)
  const [unidades, setUnidades] = useState<string | null>(null)
  const [descuento, setDescuento] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const textoUnidades = unidades ?? propia?.unidades ?? ''
  const textoDescuento = descuento ?? propia?.descuento ?? ''

  const nuevas = useMemo(
    () => (datos ? conEscalaCambiada(datos.escalas, concepto, { unidades: textoUnidades, descuento: textoDescuento }) : []),
    [datos, concepto, textoUnidades, textoDescuento],
  )
  const validacion = useMemo(() => validarEscalasProducto(nuevas), [nuevas])
  const errores = validacion.porConcepto[concepto.id] ?? {}
  const hayCambios = datos ? !propia || hayCambiosEscalasProducto(datos.escalas, nuevas) : false

  const guardar = async (escalas: typeof nuevas) => {
    if (!datos) return
    setGuardando(true)
    setError(null)
    try {
      await guardarEscalasProducto(supabaseClient, fila.productoId, datos.version, escalas)
      onGuardado(fila.productoId, escalas.map((e) => ({ conceptoId: e.conceptoId, unidadesPropias: e.unidades.trim() === '' ? null : Number(e.unidades), descuentoPropio: e.descuento.trim() === '' ? null : Number(e.descuento.trim().replace(',', '.')) })))
      onCerrar()
    } catch (e) {
      console.error('No pudimos guardar la escala del producto.', e)
      setError(mensajeErrorEscalasProducto(e))
      if ((e as { code?: string })?.code === '40001') {
        setUnidades(null)
        setDescuento(null)
        await recargar()
      }
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog open onClose={onCerrar} fullWidth maxWidth="xs" aria-labelledby="titulo-ventana-escala">
      <DialogTitle id="titulo-ventana-escala">
        {concepto.nombre}
        <Typography variant="xs" component="div">{fila.nombre}</Typography>
      </DialogTitle>
      <DialogContent>
        {cargando ? <EstadoCargaPagina /> : hayError || !datos ? (
          <EstadoError descripcion="No pudimos leer las escalas del producto." reintentar={() => void recargar()} />
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Desde unidades"
              size="small"
              value={textoUnidades}
              onChange={(e) => setUnidades(e.target.value)}
              placeholder={String(concepto.unidades)}
              disabled={soloLectura}
              error={Boolean(errores.unidades)}
              helperText={errores.unidades}
              slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 9 } }}
            />
            <TextField
              label="Descuento"
              size="small"
              value={textoDescuento}
              onChange={(e) => setDescuento(e.target.value)}
              placeholder={formatearPct(concepto.descuentoPct)}
              disabled={soloLectura}
              error={Boolean(errores.descuento)}
              helperText={errores.descuento}
              slotProps={{ htmlInput: { inputMode: 'decimal', maxLength: 14 }, input: { endAdornment: <Typography variant="xs">%</Typography> } }}
            />
            <Typography variant="xs">
              {`Vacío: usa el general (${concepto.unidades} u. · ${formatearPct(concepto.descuentoPct)} %). Cambia solo este producto.`}
            </Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {!soloLectura && propia ? (
          <Button color="error" disabled={guardando || !datos} onClick={() => datos && void guardar(conEscalaCambiada(datos.escalas, concepto, null))} sx={{ mr: 'auto' }}>
            Quitar escala
          </Button>
        ) : null}
        <Button onClick={onCerrar}>Cancelar</Button>
        {!soloLectura ? (
          <Button variant="contained" disabled={guardando || !datos || validacion.hayErrores || !hayCambios} onClick={() => void guardar(nuevas)}>
            Guardar
          </Button>
        ) : null}
      </DialogActions>
    </Dialog>
  )
}

type Props = { soloLectura: boolean }

// Cuarta vista de Productos (F-PRE-29): una fila por producto y una columna por concepto. Empresa activa: no aplica (productos, conceptos
// y escalas son de la organización): cambiar la empresa no recarga la lista ni cierra la ventana.
export function VistaDescuentosPorCantidad({ soloLectura }: Props) {
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [soloPropios, setSoloPropios] = useState(false)
  const [celda, setCelda] = useState<Celda | null>(null)
  const [fichaId, setFichaId] = useState<string | undefined>(undefined)
  useEffect(() => {
    const espera = setTimeout(() => setBuscar(texto), ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
  }, [texto])

  const { conceptos, cargando: cargandoConceptos, hayError: errorConceptos, recargar: recargarConceptos } = useConceptosEscala(true)
  const listado = useEscalasListado(buscar, soloPropios)
  const imagenes = useImagenesProductos(listado.filas.map((f) => f.productoId))

  const columnas: Array<ColumnaAdaptable<FilaEscalasListado>> = [
    {
      clave: 'producto',
      encabezado: 'Producto',
      render: (fila) => (
        <Stack direction="row" spacing={1.5} alignItems="center">
          <MiniaturaProducto alt="" src={imagenes.get(fila.productoId)} />
          <Stack>
            <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{fila.nombre}</Typography>
            <Typography variant="xs">{fila.sku ?? '—'}</Typography>
          </Stack>
        </Stack>
      ),
    },
    ...conceptos.map((concepto): ColumnaAdaptable<FilaEscalasListado> => ({
      clave: concepto.id,
      encabezado: `${concepto.nombre} (general: ${concepto.unidades} u. · ${formatearPct(concepto.descuentoPct)} %)`,
      render: (fila) => {
        const valor = valorDeCelda(fila, concepto)
        return (
          <Button
            size="small"
            variant={valor.tipo === 'sin_escala' ? 'outlined' : 'contained'}
            color={valor.tipo === 'propio' ? 'primary' : 'inherit'}
            onClick={() => setCelda({ fila, concepto })}
            aria-label={`${concepto.nombre} de ${fila.nombre}: ${valor.tipo === 'sin_escala' ? 'sin escala' : textoCelda(valor)}${valor.tipo === 'propio' ? ' (propio)' : ''}`}
          >
            {textoCelda(valor)}
          </Button>
        )
      },
    })),
    {
      clave: 'ficha',
      encabezado: '',
      render: (fila) => <Button size="small" onClick={() => setFichaId(fila.productoId)} aria-label={`Ver ficha de ${fila.nombre}`}>Ver ficha</Button>,
    },
  ]

  const hayFiltros = buscar.trim() !== '' || soloPropios
  return (
    <Stack spacing={2}>
      <Typography variant="b">Descuentos por cantidad de cada producto. Tocá una casilla para cambiarla.</Typography>
      <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap" alignItems="center">
        <TextField
          size="small"
          label="Buscar producto por nombre o código"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 100 } }}
          sx={{ minWidth: { xs: '100%', sm: 320 } }}
        />
        <ToggleButton size="small" value="propios" selected={soloPropios} onChange={() => setSoloPropios((v) => !v)}>
          {`Solo los que tienen valores propios${listado.contadores ? ` · ${listado.contadores.conPropios}` : ''}`}
        </ToggleButton>
      </Stack>
      <Typography variant="xs">
        {listado.contadores ? `${listado.contadores.total} ${listado.contadores.total === 1 ? 'producto' : 'productos'}. ` : ''}
        En azul: valor propio del producto. En gris: el general.
      </Typography>
      {errorConceptos ? (
        <EstadoError descripcion="No pudimos cargar los conceptos." reintentar={() => void recargarConceptos()} />
      ) : listado.error === 'primera' ? (
        <EstadoError descripcion="No pudimos cargar los productos." reintentar={() => void listado.cargarPrimera()} />
      ) : (listado.cargando && listado.filas.length === 0) || cargandoConceptos ? (
        <EstadoCargaPagina />
      ) : listado.filas.length === 0 ? (
        <EstadoVacio titulo={hayFiltros ? 'Ningún producto coincide.' : 'Todavía no hay productos.'} />
      ) : (
        <ContenidoAdaptable items={listado.filas} columnas={columnas} obtenerClave={(f) => f.productoId} etiquetaTabla="Descuentos por cantidad" />
      )}
      <CargaInfinita
        hayMas={listado.hayMas}
        cargando={listado.cargando && listado.filas.length > 0}
        hayError={listado.error === 'mas'}
        onCargarMas={() => void listado.cargarMas()}
        mostrarFin={listado.filas.length > 0}
        cargados={listado.filas.length}
      />
      {celda ? (
        <VentanaEscala celda={celda} soloLectura={soloLectura} onCerrar={() => setCelda(null)} onGuardado={listado.actualizarFila} />
      ) : null}
      {fichaId ? (
        <Suspense fallback={null}>
          <DialogoProducto productoId={fichaId} onCerrar={() => setFichaId(undefined)} onGuardado={() => void listado.refrescar()} />
        </Suspense>
      ) : null}
    </Stack>
  )
}
