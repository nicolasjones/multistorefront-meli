import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Link as RouterLink } from 'react-router'
import {
  Alert, Box, Button, Card, FormControl, InputLabel, Link, MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EstadoCargaPagina, EstadoError, EstadoExito, EstadoVacio } from '../../components/estados/EstadosPagina'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { leerCategoriasSelector, opcionesCategoriaProducto, type Categoria } from '../../lib/categorias'
import { listarDepositosActivos, type DepositoOpcion } from '../../lib/depositos'
import { revisionEmpresaActiva, suscribirEmpresaActiva } from '../../lib/empresaActivaRevision'
import { supabaseClient } from '../../lib/supabase'
import {
  MENSAJE_TOMA_CONFIRMADA, SIN_CATEGORIA, armarItemsToma, confirmarToma, diferenciaToma, mensajeDeErrorToma,
  rotularDiferencia, validarToma, type AjusteToma,
} from '../../lib/tomaInventario'
import { CeldaProducto } from '../../components/stock/CeldaProducto'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { ContenidoAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { useTandas } from '../../hooks/useTandas'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { ArbolCategoriasStock, type ColumnaStock } from '../../components/stock/ArbolCategoriasStock'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { useArbolStock } from '../../hooks/useArbolStock'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { listarTomaDeRama, notaDeTienda, type FilaTomaCategoria, type TandaStock } from '../../lib/stockCategorias'
import { PestanasStock } from './PestanasStock'

type Resultado = { ajustes: AjusteToma[]; nombres: Record<string, string>; deposito: string | null }

// Tanda de la lista y de cada categoría.
const TANDA_TOMA = 50
const TODAS_LAS_CATEGORIAS = 'todas'

// F-STK-11: «Toma de inventario» (pantalla `StockTomaInventario` del prototipo). La lista muestra todos los productos (con
// filtro opcional por categoría), se carga lo contado y «Confirmar» corrige las diferencias con ajustes (RPC
// `confirmar_toma_inventario`, todo o nada). El depósito se elige acá (por defecto, el principal) y la toma opera sobre ese
// depósito; la tienda filtra qué productos se ven. Al cambiar la empresa activa, la tienda, el depósito o la categoría se
// recargan los productos y se descartan los contados (nunca se confirma un conteo armado con otro contexto).
export function TomaInventario() {
  const { nivel, isLoading: cargandoNivel } = useNivelSeccion('stock')
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [categoriasListas, setCategoriasListas] = useState(false)
  const [errorCategorias, setErrorCategorias] = useState(false)
  const [categoriaId, setCategoriaId] = useState(TODAS_LAS_CATEGORIAS)
  const [depositos, setDepositos] = useState<DepositoOpcion[]>([])
  const [depositosListos, setDepositosListos] = useState(false)
  const [errorDepositos, setErrorDepositos] = useState(false)
  const [depositoId, setDepositoId] = useState('')
  const [recargaDepositos, setRecargaDepositos] = useState(0)
  const revisionEmpresa = useSyncExternalStore(suscribirEmpresaActiva, revisionEmpresaActiva, revisionEmpresaActiva)
  const [contados, setContados] = useState<Record<string, string>>({})
  const [intentoConfirmar, setIntentoConfirmar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [recargaCategorias, setRecargaCategorias] = useState(0)
  const [recargaFilas, setRecargaFilas] = useState(0)
  // La tienda sigue a la empresa activa; el conteo es por el depósito elegido.
  const [vista, setVista] = useState<'lista' | 'categorias'>('lista')
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  // Productos ya traídos (lista o árbol): sobre ellos se arma lo que se confirma.
  const [filasVistas, setFilasVistas] = useState<Record<string, FilaTomaCategoria>>({})
  const filtrosArbol = useMemo(() => ({ empresaId, depositoId: depositoId || null, soloActivos: true }), [empresaId, depositoId])
  const arbol = useArbolStock(filtrosArbol, depositoId !== '' && (vista === 'categorias' || empresaId !== null))
  const claveContexto = `${empresaId ?? 'todas'}|${depositoId}|${revisionEmpresa}|${recargaFilas}|${categoriaId}`
  const lista = useTandas<FilaTomaCategoria>(
    (desde, limite) => listarTomaDeRama(
      filtrosArbol,
      categoriaId === TODAS_LAS_CATEGORIAS ? undefined : categoriaId === SIN_CATEGORIA ? null : categoriaId,
      desde, limite, false,
    ),
    claveContexto,
    TANDA_TOMA,
    depositoId !== '',
  )
  // Cambió la tienda, el depósito, la categoría o la empresa: lo contado y lo cargado se descartan.
  const [contextoVisto, setContextoVisto] = useState(claveContexto)
  if (contextoVisto !== claveContexto) {
    setContextoVisto(claveContexto)
    setFilasVistas({})
    setContados({})
    setIntentoConfirmar(false)
  }
  const cargarProductosRama = useCallback(
    (categoria: string | null, desde: number, limite: number): Promise<TandaStock<FilaTomaCategoria>> => listarTomaDeRama(filtrosArbol, categoria, desde, limite),
    [filtrosArbol],
  )
  const registrarFilas = useCallback((nuevas: FilaTomaCategoria[]) => {
    setFilasVistas((previas) => {
      if (nuevas.every((fila) => previas[fila.producto_id])) return previas
      const siguientes = { ...previas }
      for (const fila of nuevas) siguientes[fila.producto_id] = fila
      return siguientes
    })
  }, [])
  useEffect(() => { if (lista.filas.length > 0) registrarFilas(lista.filas) }, [lista.filas, registrarFilas])
  const imagenes = useImagenesProductos(lista.filas.map((fila) => fila.producto_id))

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

  const opciones = useMemo(() => opcionesCategoriaProducto(categorias), [categorias])
  const erroresContado = validarToma(contados)
  const filasConteo = useMemo(() => Object.values(filasVistas), [filasVistas])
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
    if (vista === 'categorias' || empresaId !== null) arbol.reintentar()
  }

  // Columnas de la toma, iguales en la lista y en la vista por categorías (orden del prototipo).
  const columnas = (miniaturas: ReadonlyMap<string, string>): Array<ColumnaStock<FilaTomaCategoria>> => [
    {
      clave: 'producto',
      encabezado: 'Producto',
      render: (fila) => <CeldaProducto nombre={fila.nombre} sku={fila.sku} categoria={fila.categoria} imagen={miniaturas.get(fila.producto_id)} />,
    },
    {
      clave: 'sistema',
      encabezado: 'Stock en el sistema',
      align: 'right',
      render: (fila) => <Typography variant="b">{fila.sistema}</Typography>,
      total: (nodo) => <Typography variant="b" sx={{ fontWeight: 700 }}>{nodo.stock}</Typography>,
    },
    {
      clave: 'contado',
      encabezado: 'Contado',
      align: 'right',
      render: (fila) => {
        const error = intentoConfirmar || contados[fila.producto_id] ? erroresContado[fila.producto_id] : undefined
        return (
          <TextField
            size="small"
            placeholder="—"
            value={contados[fila.producto_id] ?? ''}
            onChange={(evento) => setContados((previo) => ({ ...previo, [fila.producto_id]: evento.target.value }))}
            error={Boolean(error)}
            helperText={error}
            disabled={enviando}
            slotProps={{ htmlInput: { 'aria-label': `Contado de ${fila.nombre}`, inputMode: 'numeric' } }}
            sx={{ width: 110 }}
          />
        )
      },
    },
    {
      clave: 'diferencia',
      encabezado: 'Diferencia',
      align: 'right',
      render: (fila) => {
        const diferencia = diferenciaToma(fila.sistema, contados[fila.producto_id])
        return <Typography variant="b">{diferencia === null ? '—' : rotularDiferencia(diferencia)}</Typography>
      },
    },
  ]

  return (
    <Box>
      <Link component={RouterLink} to="/stock" variant="s" underline="hover" sx={{ display: 'inline-block', mb: 1 }}>← Stock</Link>
      <EncabezadoPagina
        titulo="Toma de inventario"
        descripcion="Contás los productos y corregís las diferencias con ajustes."
        contexto={<ContextoOrganizacionActiva />}
      />
      <ContenedorSeccion>
        <PestanasStock activa="toma" />
        {resultado ? (
          <ResultadoToma resultado={resultado} onNueva={nuevaToma} />
        ) : errorCategorias || errorDepositos ? (
          <EstadoError reintentar={() => { setRecargaCategorias((valor) => valor + 1); setRecargaDepositos((valor) => valor + 1) }} />
        ) : !categoriasListas || !depositosListos || cargandoNivel ? (
          <EstadoCargaPagina />
        ) : depositos.length === 0 ? (
          <EstadoVacio titulo="No hay depósitos activos" descripcion="Activá un depósito desde Stock · Depósitos para hacer la toma." />
        ) : (
          <Stack spacing={2}>
            {!puedeConfirmar && (
              <Alert severity="info">Tu rol puede ver la toma, pero no confirmarla.</Alert>
            )}
            <Card variant="outlined">
              <Stack spacing={1.5} sx={{ p: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                  <Typography component="span" variant="xs">Depósito</Typography>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    aria-label="Depósito"
                    value={depositoId}
                    onChange={(_, valor: string | null) => { if (valor) setDepositoId(valor) }}
                    sx={{ flexWrap: 'wrap' }}
                  >
                    {depositos.map((deposito) => <ToggleButton key={deposito.id} value={deposito.id}>{deposito.nombre}</ToggleButton>)}
                  </ToggleButtonGroup>
                </Stack>
                <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    aria-label="Vista de la toma"
                    value={vista}
                    onChange={(_, valor: 'lista' | 'categorias' | null) => { if (valor) setVista(valor) }}
                  >
                    <ToggleButton value="lista">Lista</ToggleButton>
                    <ToggleButton value="categorias">Por categorías</ToggleButton>
                  </ToggleButtonGroup>
                  {cargandoTiendas || errorTiendas || empresas.length > 0 ? (
                    <FiltroEmpresa
                      variante="desplegable"
                      empresas={empresas}
                      valor={empresaId}
                      onCambiar={elegirEmpresa}
                      cargando={cargandoTiendas}
                      hayError={errorTiendas}
                      textoAyuda={notaDeTienda(arbol.nodos?.[0]?.fuera_de_tienda ?? 0, empresaId)}
                    />
                  ) : null}
                </Stack>
                {vista === 'lista' ? (
                  <FormControl size="small" sx={{ maxWidth: 420 }}>
                    <InputLabel id="toma-categoria-etiqueta">Categoría</InputLabel>
                    <Select
                      labelId="toma-categoria-etiqueta"
                      label="Categoría"
                      value={categoriaId}
                      onChange={(evento) => setCategoriaId(evento.target.value)}
                    >
                      <MenuItem value={TODAS_LAS_CATEGORIAS}>Todas las categorías</MenuItem>
                      {opciones.map((opcion) => <MenuItem key={opcion.id} value={opcion.id}>{opcion.ruta}</MenuItem>)}
                      <MenuItem value={SIN_CATEGORIA}>Sin categoría</MenuItem>
                    </Select>
                  </FormControl>
                ) : null}
              </Stack>
              {vista === 'categorias' ? (
                <ArbolCategoriasStock<FilaTomaCategoria>
                  etiqueta="Toma de inventario por categorías"
                  nodos={arbol.nodos}
                  cargando={arbol.cargando}
                  hayError={arbol.hayError}
                  onReintentar={arbol.reintentar}
                  claveRecarga={claveContexto}
                  limite={TANDA_TOMA}
                  columnas={columnas}
                  cargarProductos={cargarProductosRama}
                  onFilas={registrarFilas}
                />
              ) : lista.total === null ? (
                lista.hayError
                  ? <EstadoError titulo="No pudimos cargar los productos de la toma." reintentar={lista.reintentar} />
                  : <EstadoCargaPagina />
              ) : lista.filas.length === 0 ? (
                <EstadoVacio titulo="Sin resultados" descripcion="Probá con otra categoría o tienda." />
              ) : (
                <>
                  <ContenidoAdaptable
                    items={lista.filas}
                    columnas={columnas(imagenes)}
                    obtenerClave={(fila) => fila.producto_id}
                    etiquetaTabla="Productos de la toma de inventario"
                  />
                  <CargaInfinita
                    hayMas={lista.hayMas}
                    cargando={lista.cargando}
                    hayError={lista.hayError}
                    onCargarMas={lista.cargarMas}
                  />
                </>
              )}
            </Card>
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
