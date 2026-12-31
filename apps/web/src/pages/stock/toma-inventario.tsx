import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  Alert, Box, Button, FormControl, FormHelperText, InputLabel, MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EstadoCargaPagina, EstadoError, EstadoExito, EstadoVacio } from '../../components/estados/EstadosPagina'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { armarArbol, leerCategoriasSelector, opcionesCategoriaProducto, type Categoria } from '../../lib/categorias'
import { listarDepositosActivos, type DepositoOpcion } from '../../lib/depositos'
import { revisionEmpresaActiva, suscribirEmpresaActiva } from '../../lib/empresaActivaRevision'
import { supabaseClient } from '../../lib/supabase'
import {
  MENSAJE_TOMA_CONFIRMADA, SIN_CATEGORIA, armarItemsToma, cargarFilasToma, confirmarToma, diferenciaToma, mensajeDeErrorToma,
  rotularDiferencia, validarToma, type AjusteToma, type FilaToma,
} from '../../lib/tomaInventario'
import { MiniaturaProducto } from '../../components/base/MiniaturaProducto'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { ArbolCategoriasStock } from '../../components/stock/ArbolCategoriasStock'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { useArbolStock } from '../../hooks/useArbolStock'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { listarTomaDeRama, type FilaTomaCategoria, type TandaStock } from '../../lib/stockCategorias'
import { PestanasStock } from './PestanasStock'

type Resultado = { ajustes: AjusteToma[]; nombres: Record<string, string>; deposito: string | null }

// Ids que cubre una opción del selector: una categoría raíz incluye sus subcategorías.
function idsDeOpcion(categorias: readonly Categoria[], categoriaId: string): string[] {
  const raiz = armarArbol(categorias).find((nodo) => nodo.id === categoriaId)
  return raiz ? [raiz.id, ...raiz.hijos.map((hijo) => hijo.id)] : [categoriaId]
}

// Productos de una rama de la vista «Por categorías»: el contado se escribe acá y comparte estado con la confirmación.
function TablaTomaRama({ filas, contados, error, enviando, onContado, onFilas }: {
  filas: FilaTomaCategoria[]
  contados: Record<string, string>
  error: (id: string) => string | undefined
  enviando: boolean
  onContado: (id: string, valor: string) => void
  onFilas: (filas: FilaTomaCategoria[]) => void
}) {
  const imagenes = useImagenesProductos(filas.map((fila) => fila.producto_id))
  useEffect(() => { onFilas(filas) }, [filas, onFilas])
  return (
    <TableContainer tabIndex={0} role="region" aria-label="Productos de la categoría (se desplaza)">
      <Table size="small" aria-label="Productos de la categoría">
        <TableHead>
          <TableRow>
            <TableCell>Producto / SKU</TableCell>
            <TableCell align="right">Stock en el sistema</TableCell>
            <TableCell align="right">Contado</TableCell>
            <TableCell align="right">Diferencia</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {filas.map((fila) => {
            const diferencia = diferenciaToma(fila.sistema, contados[fila.producto_id])
            const mensaje = error(fila.producto_id)
            return (
              <TableRow key={fila.producto_id}>
                <TableCell>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <MiniaturaProducto alt="" src={imagenes.get(fila.producto_id)} />
                    <Box>
                      <Typography variant="body2">{fila.nombre}</Typography>
                      {fila.sku && <Typography variant="caption" color="text.secondary">{fila.sku}</Typography>}
                    </Box>
                  </Stack>
                </TableCell>
                <TableCell align="right">{fila.sistema}</TableCell>
                <TableCell align="right">
                  <TextField
                    size="small"
                    value={contados[fila.producto_id] ?? ''}
                    onChange={(evento) => onContado(fila.producto_id, evento.target.value)}
                    error={Boolean(mensaje)}
                    helperText={mensaje}
                    disabled={enviando}
                    slotProps={{ htmlInput: { 'aria-label': `Contado de ${fila.nombre}`, inputMode: 'numeric' } }}
                    sx={{ width: 140 }}
                  />
                </TableCell>
                <TableCell align="right">{diferencia === null ? '—' : rotularDiferencia(diferencia)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

// F-STK-11: pestaña «Toma de inventario» dentro de Stock. Se elige una categoría, se carga lo contado
// y «Confirmar» corrige las diferencias con ajustes (RPC `confirmar_toma_inventario`, todo o nada).
// La pantalla no está en el prototipo (se construye con el sistema de diseño). El depósito se elige acá (por defecto, el
// principal) y la toma opera sobre ese depósito. Los depósitos son de la organización (no de una empresa), pero al cambiar
// la empresa activa se recargan los depósitos y los productos y se descartan los contados (nunca se confirma un conteo
// armado con otro contexto). «Confirmar» se oculta sin edición; la autoridad es la base.
export function TomaInventario() {
  const { nivel, isLoading: cargandoNivel } = useNivelSeccion('stock')
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [categoriasListas, setCategoriasListas] = useState(false)
  const [errorCategorias, setErrorCategorias] = useState(false)
  const [categoriaId, setCategoriaId] = useState('')
  const [depositos, setDepositos] = useState<DepositoOpcion[]>([])
  const [depositosListos, setDepositosListos] = useState(false)
  const [errorDepositos, setErrorDepositos] = useState(false)
  const [depositoId, setDepositoId] = useState('')
  const [recargaDepositos, setRecargaDepositos] = useState(0)
  const revisionEmpresa = useSyncExternalStore(suscribirEmpresaActiva, revisionEmpresaActiva, revisionEmpresaActiva)
  const [filas, setFilas] = useState<FilaToma[]>([])
  const [cargandoFilas, setCargandoFilas] = useState(false)
  const [errorFilas, setErrorFilas] = useState<string | null>(null)
  const [contados, setContados] = useState<Record<string, string>>({})
  const [intentoConfirmar, setIntentoConfirmar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [recargaCategorias, setRecargaCategorias] = useState(0)
  const [recargaFilas, setRecargaFilas] = useState(0)
  const imagenes = useImagenesProductos(filas.map((fila) => fila.producto_id))
  // Vista «Por categorías» (F-STK-19): el conteo es por el depósito elegido y la tienda sigue a la empresa activa.
  const [vista, setVista] = useState<'lista' | 'categorias'>('lista')
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const [filasArbol, setFilasArbol] = useState<Record<string, FilaTomaCategoria>>({})
  const filtrosArbol = useMemo(() => ({ empresaId, depositoId: depositoId || null, soloActivos: true }), [empresaId, depositoId])
  const arbol = useArbolStock(filtrosArbol, vista === 'categorias' && depositoId !== '')
  // Cambió la tienda o el depósito: lo contado y lo cargado se descartan (nunca se confirma un conteo de otro contexto).
  const [contextoArbol, setContextoArbol] = useState(arbol.clave)
  if (contextoArbol !== arbol.clave) {
    setContextoArbol(arbol.clave)
    setFilasArbol({})
    setContados({})
    setIntentoConfirmar(false)
  }
  const cargarProductosRama = useCallback(
    (categoriaId: string | null, desde: number, limite: number): Promise<TandaStock<FilaTomaCategoria>> => listarTomaDeRama(filtrosArbol, categoriaId, desde, limite),
    [filtrosArbol],
  )
  const registrarFilasArbol = useCallback((lista: FilaTomaCategoria[]) => {
    setFilasArbol((previas) => {
      if (lista.every((fila) => previas[fila.producto_id])) return previas
      const siguientes = { ...previas }
      for (const fila of lista) siguientes[fila.producto_id] = fila
      return siguientes
    })
  }, [])

  useEffect(() => {
    let vigente = true
    setErrorCategorias(false)
    leerCategoriasSelector(supabaseClient)
      .then((lista) => { if (vigente) { setCategorias(lista); setCategoriasListas(true) } })
      .catch((error) => {
        console.error('No pudimos cargar las categorías.', error)
        if (vigente) setErrorCategorias(true)
      })
    return () => { vigente = false }
  }, [recargaCategorias])

  // Depósitos activos: se recargan al reintentar y al cambiar la empresa activa; se conserva el elegido si sigue
  // existiendo y, si no, se vuelve al principal.
  useEffect(() => {
    let vigente = true
    setErrorDepositos(false)
    listarDepositosActivos()
      .then((lista) => {
        if (!vigente) return
        setDepositos(lista)
        setDepositosListos(true)
        setDepositoId((actual) => (lista.some((deposito) => deposito.id === actual)
          ? actual
          : (lista.find((deposito) => deposito.por_defecto) ?? lista[0])?.id ?? ''))
      })
      .catch((error) => {
        console.error('No pudimos cargar los depósitos.', error)
        if (vigente) setErrorDepositos(true)
      })
    return () => { vigente = false }
  }, [recargaDepositos, revisionEmpresa])

  useEffect(() => {
    if (categoriaId === '' || depositoId === '') { setFilas([]); return }
    let vigente = true
    setCargandoFilas(true)
    setErrorFilas(null)
    setContados({})
    setIntentoConfirmar(false)
    cargarFilasToma(categoriaId === SIN_CATEGORIA ? [] : idsDeOpcion(categorias, categoriaId), categoriaId === SIN_CATEGORIA, depositoId)
      .then((lista) => { if (vigente) { setFilas(lista); setCargandoFilas(false) } })
      .catch((error) => {
        console.error('No pudimos cargar los productos de la toma.', error)
        if (vigente) {
          setErrorFilas(error instanceof Error && error.message.startsWith('La categoría tiene más')
            ? error.message : 'No pudimos cargar los productos de esta categoría.')
          setCargandoFilas(false)
        }
      })
    return () => { vigente = false }
  // `categorias` solo se lee para resolver las subcategorías; cambiar de categoría, de depósito o de empresa, o reintentar, recarga.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoriaId, depositoId, recargaFilas, revisionEmpresa])

  const opciones = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])
  const erroresContado = validarToma(contados)
  const filasConteo = useMemo(() => (vista === 'lista' ? filas : Object.values(filasArbol)), [vista, filas, filasArbol])
  const hayContados = armarItemsToma(filasConteo, contados).length > 0
  const puedeConfirmar = nivel === 'edicion'

  const confirmar = useCallback(async () => {
    if (enviando) return
    setIntentoConfirmar(true)
    if (Object.keys(validarToma(contados)).length > 0) return
    const items = armarItemsToma(filasConteo, contados)
    if (items.length === 0) return
    setEnviando(true)
    setErrorEnvio(null)
    try {
      const ajustes = await confirmarToma(items, depositoId)
      setResultado({
        ajustes,
        nombres: Object.fromEntries(filasConteo.map((fila) => [fila.producto_id, fila.nombre])),
        deposito: depositos.find((deposito) => deposito.id === depositoId)?.nombre ?? null,
      })
    } catch (error) {
      setErrorEnvio(mensajeDeErrorToma(error, 'No pudimos confirmar la toma. No se guardó ningún ajuste: probá de nuevo.'))
    } finally {
      setEnviando(false)
    }
  }, [contados, depositoId, depositos, enviando, filasConteo])

  const nuevaToma = () => {
    setResultado(null)
    setContados({})
    setIntentoConfirmar(false)
    setErrorEnvio(null)
    setRecargaFilas((valor) => valor + 1)
  }

  return (
    <Box>
      <EncabezadoPagina titulo="Stock" contexto={<ContextoOrganizacionActiva />} />
      <ContenedorSeccion>
        <PestanasStock activa="toma" />
        {resultado ? (
          <ResultadoToma resultado={resultado} onNueva={nuevaToma} />
        ) : errorCategorias || errorDepositos ? (
          <EstadoError reintentar={() => { setRecargaCategorias((valor) => valor + 1); setRecargaDepositos((valor) => valor + 1) }} />
        ) : !categoriasListas || !depositosListos || cargandoNivel ? (
          <EstadoCargaPagina />
        ) : (
          <Stack spacing={2}>
            {!puedeConfirmar && (
              <Alert severity="info">Tu rol puede ver la toma, pero no confirmarla.</Alert>
            )}
            <FormControl sx={{ maxWidth: 420 }}>
              <InputLabel id="toma-deposito-etiqueta">Depósito</InputLabel>
              <Select
                labelId="toma-deposito-etiqueta"
                label="Depósito"
                value={depositoId}
                onChange={(evento) => setDepositoId(evento.target.value)}
              >
                {depositos.map((deposito) => (
                  <MenuItem key={deposito.id} value={deposito.id}>{deposito.por_defecto ? `${deposito.nombre} (principal)` : deposito.nombre}</MenuItem>
                ))}
              </Select>
              <FormHelperText>La toma corrige el stock de este depósito.</FormHelperText>
            </FormControl>
            <ToggleButtonGroup
              exclusive
              size="small"
              aria-label="Vista de la toma"
              value={vista}
              onChange={(_, valor: 'lista' | 'categorias' | null) => { if (valor) setVista(valor) }}
              sx={{ alignSelf: 'flex-start' }}
            >
              <ToggleButton value="lista">Por categoría</ToggleButton>
              <ToggleButton value="categorias">Por categorías (árbol)</ToggleButton>
            </ToggleButtonGroup>
            {vista === 'categorias' ? (
              <Stack spacing={2}>
                {cargandoTiendas || errorTiendas || empresas.length > 0 ? (
                  <FiltroEmpresa
                    variante="desplegable"
                    empresas={empresas}
                    valor={empresaId}
                    onCambiar={elegirEmpresa}
                    cargando={cargandoTiendas}
                    hayError={errorTiendas}
                    textoAyuda="Las categorías se ven por tienda. El conteo es por el depósito elegido."
                  />
                ) : null}
                {depositos.length === 0 ? (
                  <EstadoVacio titulo="No hay depósitos activos" descripcion="Activá un depósito desde Stock · Depósitos para hacer la toma." />
                ) : (
                  <ArbolCategoriasStock<FilaTomaCategoria>
                    nodos={arbol.nodos}
                    cargando={arbol.cargando}
                    hayError={arbol.hayError}
                    onReintentar={arbol.reintentar}
                    claveRecarga={arbol.clave}
                    limite={50}
                    cargarProductos={cargarProductosRama}
                    renderProductos={(filasRama) => (
                      <TablaTomaRama
                        filas={filasRama}
                        contados={contados}
                        error={(id) => (intentoConfirmar || contados[id] ? erroresContado[id] : undefined)}
                        enviando={enviando}
                        onContado={(id, valor) => setContados((previo) => ({ ...previo, [id]: valor }))}
                        onFilas={registrarFilasArbol}
                      />
                    )}
                  />
                )}
                {errorEnvio && <Alert severity="error">{errorEnvio}</Alert>}
                {puedeConfirmar && (
                  <Box>
                    <Button variant="contained" onClick={confirmar} disabled={enviando || !hayContados}>
                      {enviando ? 'Confirmando…' : 'Confirmar'}
                    </Button>
                    {!hayContados && (
                      <Typography variant="caption" color="text.secondary" sx={{ ml: 2 }}>
                        Cargá el contado de al menos un producto. Los que dejes vacíos no se tocan.
                      </Typography>
                    )}
                  </Box>
                )}
              </Stack>
            ) : null}
            {vista === 'lista' ? (
            <Stack spacing={2}>
            <FormControl sx={{ maxWidth: 420 }}>
              <InputLabel id="toma-categoria-etiqueta">Categoría</InputLabel>
              <Select
                labelId="toma-categoria-etiqueta"
                label="Categoría"
                value={categoriaId}
                onChange={(evento) => setCategoriaId(evento.target.value)}
              >
                {opciones.map((opcion) => <MenuItem key={opcion.id} value={opcion.id}>{opcion.ruta}</MenuItem>)}
                <MenuItem value={SIN_CATEGORIA}>Sin categoría</MenuItem>
              </Select>
            </FormControl>
            {depositos.length === 0 ? (
              <EstadoVacio titulo="No hay depósitos activos" descripcion="Activá un depósito desde Stock · Depósitos para hacer la toma." />
            ) : categoriaId === '' ? (
              <EstadoVacio titulo="Elegí una categoría" descripcion="Vas a contar sus productos y corregir las diferencias con ajustes." />
            ) : cargandoFilas ? (
              <EstadoCargaPagina />
            ) : errorFilas ? (
              <EstadoError titulo={errorFilas} reintentar={() => setRecargaFilas((valor) => valor + 1)} />
            ) : filas.length === 0 ? (
              <EstadoVacio titulo={categoriaId === SIN_CATEGORIA ? 'No hay productos sin categoría' : 'Esta categoría no tiene productos'} descripcion="Elegí otra categoría para hacer la toma." />
            ) : (
              <>
                <TableContainer tabIndex={0} role="region" aria-label="Productos de la toma de inventario (se desplaza)">
                  <Table size="small" aria-label="Productos de la toma de inventario">
                    <TableHead>
                      <TableRow>
                        <TableCell>Producto / SKU</TableCell>
                        <TableCell align="right">Stock en el sistema</TableCell>
                        <TableCell align="right">Contado</TableCell>
                        <TableCell align="right">Diferencia</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {filas.map((fila) => {
                        const diferencia = diferenciaToma(fila.sistema, contados[fila.producto_id])
                        const error = intentoConfirmar || contados[fila.producto_id] ? erroresContado[fila.producto_id] : undefined
                        return (
                          <TableRow key={fila.producto_id}>
                            <TableCell>
                              <Stack direction="row" spacing={1.5} alignItems="center">
                                <MiniaturaProducto alt="" src={imagenes.get(fila.producto_id)} />
                                <Box>
                                  <Typography variant="body2">{fila.nombre}</Typography>
                                  {fila.sku && <Typography variant="caption" color="text.secondary">{fila.sku}</Typography>}
                                </Box>
                              </Stack>
                            </TableCell>
                            <TableCell align="right">{fila.sistema}</TableCell>
                            <TableCell align="right">
                              <TextField
                                size="small"
                                value={contados[fila.producto_id] ?? ''}
                                onChange={(evento) => setContados((previo) => ({ ...previo, [fila.producto_id]: evento.target.value }))}
                                error={Boolean(error)}
                                helperText={error}
                                disabled={enviando}
                                slotProps={{ htmlInput: { 'aria-label': `Contado de ${fila.nombre}`, inputMode: 'numeric' } }}
                                sx={{ width: 140 }}
                              />
                            </TableCell>
                            <TableCell align="right">{diferencia === null ? '—' : rotularDiferencia(diferencia)}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
                {errorEnvio && <Alert severity="error">{errorEnvio}</Alert>}
                {puedeConfirmar && (
                  <Box>
                    <Button variant="contained" onClick={confirmar} disabled={enviando || !hayContados}>
                      {enviando ? 'Confirmando…' : 'Confirmar'}
                    </Button>
                    {!hayContados && (
                      <Typography variant="caption" color="text.secondary" sx={{ ml: 2 }}>
                        Cargá el contado de al menos un producto. Los que dejes vacíos no se tocan.
                      </Typography>
                    )}
                  </Box>
                )}
              </>
            )}
            </Stack>
            ) : null}
          </Stack>
        )}
      </ContenedorSeccion>
    </Box>
  )
}

function ResultadoToma({ resultado, onNueva }: { resultado: Resultado; onNueva: () => void }) {
  const { ajustes, nombres } = resultado
  return (
    <Stack spacing={2}>
      <EstadoExito
        titulo={MENSAJE_TOMA_CONFIRMADA}
        descripcion={ajustes.length === 0
          ? 'No había diferencias: no se generó ningún ajuste.'
          : `Se generaron ${ajustes.length} ${ajustes.length === 1 ? 'ajuste' : 'ajustes'}${resultado.deposito ? ` en ${resultado.deposito}` : ''}. Los ves también en Movimientos.`}
      />
      {ajustes.length > 0 && (
        <TableContainer tabIndex={0} role="region" aria-label="Ajustes generados por la toma (se desplaza)">
          <Table size="small" aria-label="Ajustes generados por la toma">
            <TableHead>
              <TableRow>
                <TableCell>Producto</TableCell>
                <TableCell align="right">Diferencia</TableCell>
                <TableCell align="right">Saldo</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {ajustes.map((ajuste) => (
                <TableRow key={ajuste.movimiento_id}>
                  <TableCell>{nombres[ajuste.producto] ?? ajuste.producto}</TableCell>
                  <TableCell align="right">{rotularDiferencia(ajuste.diferencia)}</TableCell>
                  <TableCell align="right">{ajuste.saldo}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Box><Button variant="outlined" onClick={onNueva}>Hacer otra toma</Button></Box>
    </Stack>
  )
}
