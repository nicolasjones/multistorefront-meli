import { useCallback, useMemo, useState } from 'react'
import { Link as RouterLink } from 'react-router'
import { Box, Button, Card, Link, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useFiltroPorEmpresaActiva } from '../../hooks/useFiltroPorEmpresaActiva'
import { useOrganizacionActiva } from '../../hooks/useOrganizacionActiva'
import { formatearFecha } from '../../lib/formatoRanking'
import { TAMANO_PAGINA_MAS_VENDIDOS, periodoInicial } from '../../lib/masVendidos'
import { ATAJOS_PERIODO, rangoDeAtajo, validarRango, type AtajoPeriodo, type ErroresRango, type RangoFechas } from '../../lib/periodosRanking'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../../components/estados/EstadosPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContenidoAdaptable } from '../../components/pagina/ContenidoAdaptable'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { FiltroEmpresa } from '../../components/pagina/FiltroEmpresa'
import { CeldaProducto } from '../../components/stock/CeldaProducto'
import { CargaInfinita } from '../../components/pagina/CargaInfinita'
import { useTandas } from '../../hooks/useTandas'
import { useImagenesProductos } from '../../hooks/useImagenesProductos'
import { ArbolCategoriasStock, type ColumnaStock } from '../../components/stock/ArbolCategoriasStock'
import { useArbolStock } from '../../hooks/useArbolStock'
import { listarMasVendidosDeRama, notaDeTienda, type FilaMasVendidoCategoria, type TandaStock } from '../../lib/stockCategorias'
import { PestanasStock } from './PestanasStock'
import { SOLO_LECTORES } from '../../components/base/solo-lectores'

// Reporte de productos más vendidos (F-STK-18, MSF-414; pantalla `StockMasVendidos` del prototipo).
// «Posición», el rango Desde/Hasta y el contador salen de FR-402…FR-407.
//
// QUÉ MUESTRA: las unidades de las líneas de las FACTURAS que cuentan, del período elegido y de
// las tiendas visibles para quien consulta. El orden (unidades descendente y, en empate, el
// nombre) y la posición global los calcula la base (`public.listar_mas_vendidos_categoria`): la pantalla
// no reordena ni recalcula nada, solo va sumando tandas de 25 (carga infinita).
//
// EMPRESA ACTIVA (Principio VIII, FR-406): el filtro de tienda sigue a la empresa activa de la
// barra superior (`useFiltroPorEmpresaActiva`). Cuando cambia el ámbito —organización, tienda o
// período— la pantalla se reencuadra: vuelve a la primera página y descarta lo anterior, así que
// nunca muestra filas ni totales de la tienda o del período anterior.
const ANCHO_CAMPO_FECHA = 170
const formatoUnidades = new Intl.NumberFormat('es-AR')

const cifra = (valor: number) => <Typography variant="b" sx={{ fontWeight: 700 }}>{formatoUnidades.format(valor)}</Typography>

// Columnas del reporte, iguales en la lista y en la vista por categorías.
const columnasMasVendidos = (imagenes: ReadonlyMap<string, string>): Array<ColumnaStock<FilaMasVendidoCategoria>> => [
  {
    clave: 'producto',
    encabezado: 'Producto',
    render: (fila) => <CeldaProducto nombre={fila.nombre} sku={fila.sku} categoria={fila.categoria} imagen={imagenes.get(fila.producto_id)} />,
  },
  { clave: 'posicion', encabezado: 'Posición', align: 'right', render: (fila) => <Typography variant="b">{fila.posicion}</Typography> },
  { clave: 'unidades', encabezado: 'Unidades vendidas', align: 'right', render: (fila) => <Typography variant="b">{formatoUnidades.format(fila.unidades)}</Typography>, total: (nodo) => cifra(nodo.vendidas ?? 0) },
  { clave: 'stock', encabezado: 'Stock actual', align: 'right', render: (fila) => <Typography variant="b">{formatoUnidades.format(fila.stock)}</Typography>, total: (nodo) => cifra(nodo.stock) },
]

export function MasVendidosStock() {
  const { empresas, valor: empresaId, cambiar: elegirEmpresa, cargando: cargandoTiendas, hayError: errorTiendas } = useFiltroPorEmpresaActiva()
  const { organizacionActiva } = useOrganizacionActiva()
  const [borrador, setBorrador] = useState<RangoFechas>(() => periodoInicial())
  const [aplicado, setAplicado] = useState<RangoFechas>(borrador)
  const [errores, setErrores] = useState<ErroresRango>({})
  const [vista, setVista] = useState<'lista' | 'categorias'>('lista')

  // Al cambiar la organización, la tienda o el período se descarta lo cargado (FR-406): nunca quedan filas ni totales del
  // ámbito anterior. La lista y el árbol leen lo mismo.
  const ambito = `${organizacionActiva?.id ?? ''}|${empresaId ?? 'todas'}|${aplicado.desde}|${aplicado.hasta}`
  const filtrosArbol = useMemo(() => ({ empresaId, periodo: aplicado, soloVendidos: true }), [empresaId, aplicado])
  const listado = useTandas<FilaMasVendidoCategoria>(
    (desde, limite) => listarMasVendidosDeRama(filtrosArbol, undefined, desde, limite),
    ambito,
    TAMANO_PAGINA_MAS_VENDIDOS,
  )
  const total = listado.total ?? 0
  const sinDatos = listado.total === null
  const imagenes = useImagenesProductos(listado.filas.map((fila) => fila.producto_id))
  const arbol = useArbolStock(filtrosArbol, vista === 'categorias' || empresaId !== null)
  const cargarProductosRama = useCallback(
    (categoriaId: string | null, desde: number, limite: number): Promise<TandaStock<FilaMasVendidoCategoria>> => listarMasVendidosDeRama(filtrosArbol, categoriaId, desde, limite),
    [filtrosArbol],
  )

  const aplicar = (rango: RangoFechas) => {
    const nuevos = validarRango(rango)
    setErrores(nuevos)
    if (Object.keys(nuevos).length > 0) return
    setAplicado(rango)
  }

  const elegirAtajo = (atajo: AtajoPeriodo) => {
    const rango = rangoDeAtajo(atajo)
    setBorrador(rango)
    aplicar(rango)
  }

  const contenido = () => {
    if (vista === 'categorias') {
      return (
        <ArbolCategoriasStock<FilaMasVendidoCategoria>
          etiqueta="Más vendidos por categorías"
          nodos={arbol.nodos}
          cargando={arbol.cargando}
          hayError={arbol.hayError}
          onReintentar={arbol.reintentar}
          claveRecarga={arbol.clave}
          columnas={columnasMasVendidos}
          cargarProductos={cargarProductosRama}
        />
      )
    }
    if (sinDatos) {
      return listado.hayError
        ? <EstadoError descripcion="No pudimos cargar los productos más vendidos." reintentar={listado.reintentar} />
        : <EstadoCargaPagina />
    }
    if (listado.filas.length === 0) {
      return (
        <EstadoVacio
          titulo="No hay ventas en el período"
          descripcion="Probá con otro rango de fechas o con otra tienda."
        />
      )
    }
    return (
      <Box aria-busy={listado.cargando}>
        <ContenidoAdaptable
          items={listado.filas}
          columnas={columnasMasVendidos(imagenes)}
          obtenerClave={(fila) => fila.producto_id}
          etiquetaTabla="Productos más vendidos"
        />
        <CargaInfinita
          hayMas={listado.hayMas}
          cargando={listado.cargando}
          hayError={listado.hayError}
          onCargarMas={listado.cargarMas}
        />
        <Typography variant="xs" component="p" sx={{ px: 2, pb: 1 }}>
          {`Unidades vendidas del ${formatearFecha(aplicado.desde)} al ${formatearFecha(aplicado.hasta)}. Cuentan las facturas que no están en borrador ni anuladas; los presupuestos no suman.`}
        </Typography>
      </Box>
    )
  }

  const anuncio = sinDatos ? '' : `${total} ${total === 1 ? 'producto' : 'productos'}`

  return (
    <Box>
      <Link component={RouterLink} to="/stock" variant="s" underline="hover" sx={{ display: 'inline-block', mb: 1 }}>← Stock</Link>
      <EncabezadoPagina
        titulo="Productos más vendidos"
        descripcion="Unidades vendidas por producto en el período, según las facturas que cuentan."
        contexto={<ContextoOrganizacionActiva />}
      />
      <ContenedorSeccion>
        <PestanasStock activa="mas-vendidos" />
        <Card variant="outlined">
          <Stack spacing={1.5} sx={{ p: 2 }}>
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" role="group" aria-label="Atajos de período">
              {ATAJOS_PERIODO.map((atajo) => (
                <Button key={atajo.valor} size="small" variant="outlined" onClick={() => elegirAtajo(atajo.valor)}>{atajo.etiqueta}</Button>
              ))}
            </Stack>
            <Box component="form" onSubmit={(evento) => { evento.preventDefault(); aplicar(borrador) }} noValidate aria-label="Período del reporte">
              <Stack direction="row" spacing={1.25} alignItems="flex-start" useFlexGap flexWrap="wrap">
                <TextField
                  type="date" label="Desde" size="small" value={borrador.desde}
                  onChange={(evento) => setBorrador((actual) => ({ ...actual, desde: evento.target.value }))}
                  error={Boolean(errores.desde)} helperText={errores.desde}
                  slotProps={{ inputLabel: { shrink: true } }} sx={{ width: ANCHO_CAMPO_FECHA }}
                />
                <TextField
                  type="date" label="Hasta" size="small" value={borrador.hasta}
                  onChange={(evento) => setBorrador((actual) => ({ ...actual, hasta: evento.target.value }))}
                  error={Boolean(errores.hasta)} helperText={errores.hasta}
                  slotProps={{ inputLabel: { shrink: true } }} sx={{ width: ANCHO_CAMPO_FECHA }}
                />
                <Button type="submit" variant="contained" disabled={listado.cargando}>Aplicar</Button>
              </Stack>
            </Box>
            <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
              <ToggleButtonGroup
                exclusive
                size="small"
                aria-label="Vista de más vendidos"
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
              <Box sx={{ flexGrow: 1 }} />
              {anuncio ? <Typography component="span" variant="s">{anuncio}</Typography> : null}
            </Stack>
          </Stack>
          <Box role="status" aria-live="polite" sx={SOLO_LECTORES}>
            {anuncio ? `${anuncio} más vendidos` : ''}
          </Box>
          {contenido()}
        </Card>
      </ContenedorSeccion>
    </Box>
  )
}
