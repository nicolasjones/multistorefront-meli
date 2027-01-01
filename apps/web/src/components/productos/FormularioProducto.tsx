import { type ChangeEvent, type ComponentProps, type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useCotizacionInicial } from '../../hooks/useCotizacionInicial'
import { useDolarProveedor } from '../../hooks/useDolarProveedor'
import { type ProveedorBasico, useProveedoresBasico } from '../../hooks/useProveedoresBasico'
import { useEmpresas } from '../../hooks/useEmpresas'
import { useCategorias } from '../../hooks/useCategorias'
import { useAlicuotas } from '../../hooks/useAlicuotas'
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, FormControl, FormControlLabel,
  FormHelperText, FormLabel, Radio, RadioGroup, Stack, TextField, Typography,
} from '@mui/material'
import {
  type CampoProducto,
  AYUDA_SKU,
  DISPONIBILIDADES,
  type Disponibilidad,
  type DisponibilidadManual,
  type ErroresProducto,
  type FormularioProducto as DatosFormulario,
  AVISO_FALTAN_DATOS,
  esConflicto,
  hayCambios,
  esCodigoBarrasRepetido,
  esSkuRepetido,
  mensajeDeError,
  parsearDescuentoMaximo,
  parsearImporte,
  validarProducto,
} from '../../lib/productos'
import { type CambiosImagenes, type ImagenExistente, SIN_CAMBIOS_IMAGENES, hayCambiosImagenes } from '../../lib/productoImagenes'
import { EstadoError } from '../estados/EstadosPagina'
import { DescuentoMaximoProducto } from './DescuentoMaximoProducto'
import { MargenMinimoProducto } from './MargenMinimoProducto'
import { GuardadoCancelado } from '../../lib/margenMinimo'
import { PrecioCostoBloque } from '../precios/PrecioCostoBloque'
import { type CalculoFormulario, aParametrosCalculo, validarCalculo } from '../../lib/precioCalculado'
import { useVistaPreviaPrecio } from '../../hooks/useVistaPreviaPrecio'
import { EscalasCantidad } from './EscalasCantidad'
import { IvaProducto } from '../precios/IvaProducto'
import { SIN_ALICUOTA_PRODUCTO } from '../../lib/iva'
import { TituloDialogo } from '../base/TituloDialogo'
import { empresasCambiaron } from '../../lib/productoEmpresas'
import { EmpresasProducto } from './EmpresasProducto'
import { SelectorCategoria } from './SelectorCategoria'
import { ImagenesProducto } from './ImagenesProducto'
import { BloqueRelacionados } from './BloqueRelacionados'
import { BloqueVariantes } from './BloqueVariantes'
import { type ErrorVariante, ErrorGuardarVariantes, type FilaVariante, erroresPorFila, mensajeErrorVariantes, variantesCambiaron } from '../../lib/productos-variantes'
import { type Relacionado, relacionadosCambiaron } from '../../lib/productos-relacionados'

type Props = {
  inicial: DatosFormulario
  // Imágenes ya guardadas del producto (edición); en el alta no hay.
  imagenesExistentes?: readonly ImagenExistente[]
  // Empresas que ya venden el producto (edición); en el alta no hay (F-CAT-07).
  empresasIniciales?: readonly string[]
  // Categoría actual del producto (edición, F-CAT-08); '' = sin categoría. En el alta no hay.
  categoriaInicial?: string
  // Alícuota propia del producto (edición, F-PRE-12); '' = hereda la de su categoría.
  alicuotaInicial?: string
  // Disponibilidad vigente del producto (edición, F-CAT-17); la deriva la base. En el alta no hay.
  disponibilidadActual?: Disponibilidad | null
  // Productos relacionados del producto (edición, F-CAT-18); en el alta no hay. `productoId` lo excluye del buscador.
  productoId?: string | null
  relacionadosIniciales?: readonly Relacionado[]
  // La lectura de los relacionados falló (edición): el bloque ofrece reintentar y no se guardan.
  errorRelacionados?: boolean
  // Variantes del producto (edición, F-CAT-15); en el alta no hay. Stock: se ve con lectura/edición en Stock y se
  // edita solo con edición (la base lo exige igual). `errorVariantes`: la lectura falló, el bloque ofrece reintentar.
  variantesIniciales?: readonly FilaVariante[]
  errorVariantes?: boolean
  verStock?: boolean
  editarStock?: boolean
  // Costo visible y editable solo con edición en Rentabilidad (FR-003); la base lo exige igual.
  conCosto: boolean
  // El costo se ve con lectura en Rentabilidad pero solo se edita con edición (por defecto, igual a conCosto).
  costoEditable?: boolean
  etiquetaGuardar: string
  // Rechaza con el error del servidor; el formulario conserva lo escrito.
  onGuardar: (formulario: DatosFormulario, imagenes: CambiosImagenes, empresaIds: string[], categoriaId: string | null, alicuotaId: string | null, relacionadosIds: string[], variantes: FilaVariante[], calculo: Record<string, unknown> | null) => Promise<void>
  rutaCancelar: string
  // Dentro de un popup no se navega: al cancelar (o descartar) se avisa al que lo abrió.
  onCancelar?: () => void
  // Solo lectura (FR-011): ficha visible, sin acción de guardar.
  soloLectura?: boolean
  // Ante un conflicto de edición concurrente (`PT412`, antes `40001`) se ofrece recargar el producto.
  onRecargar?: () => void
  // MSF-1074: parámetros del precio calculado de la ficha. Sin ellos (o sin `rentabilidad` en edición) no hay precio calculado.
  calculoInicial?: CalculoFormulario
}

const ETIQUETAS: Readonly<Record<CampoProducto, string>> = {
  nombre: 'Nombre',
  descripcion: 'Descripción',
  sku: 'SKU',
  compatible_con: 'Compatible con',
  moneda: 'Moneda',
  precio_lista: 'Precio de lista (sin IVA)',
  costo: 'Costo',
  proveedor_id: 'Proveedor',
  codigo_proveedor: 'Código del proveedor',
  codigo_barras: 'Código de barras (EAN-13)',
  codigo_web: 'Código web',
  disponibilidad_manual: 'Disponibilidad',
  descuento_maximo: 'Descuento máximo',
  margen_minimo: 'Margen mínimo',
}

// Formulario compartido por el alta y (F-CAT-04) la edición de productos
// (FR-001, FR-003, FR-004). Sin stock inicial (FR-002).
const AYUDA_COSTO = 'Si lo dejás vacío se conserva el costo actual: todavía no se puede quitar un costo ya cargado.'

export function FormularioProducto({ inicial, imagenesExistentes = [], empresasIniciales = [], categoriaInicial = '', alicuotaInicial = SIN_ALICUOTA_PRODUCTO, disponibilidadActual = null, productoId = null, relacionadosIniciales = [], errorRelacionados = false, variantesIniciales = [], errorVariantes = false, verStock = false, editarStock = false, conCosto, costoEditable = conCosto, etiquetaGuardar, onGuardar, rutaCancelar, onCancelar, soloLectura = false, onRecargar, calculoInicial }: Props) {
  const navigate = useNavigate()
  const salir = () => (onCancelar ? onCancelar() : navigate(rutaCancelar))
  const [formulario, setFormulario] = useState<DatosFormulario>(inicial)
  const [errores, setErrores] = useState<ErroresProducto>({})
  const [errorServidor, setErrorServidor] = useState<string | null>(null)
  const [errorSku, setErrorSku] = useState<string | null>(null)
  const [errorCodigoBarras, setErrorCodigoBarras] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Mientras se optimizan imágenes recién elegidas no se guarda: el guardado las dejaría afuera.
  const [optimizandoImagenes, setOptimizandoImagenes] = useState(false)
  const [conflicto, setConflicto] = useState(false)
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false)
  // El estado asíncrono llega tarde a un segundo clic inmediato: el ref lo frena.
  const enVuelo = useRef(false)
  const refs = useRef<Partial<Record<CampoProducto, HTMLInputElement | null>>>({})
  const [imagenes, setImagenes] = useState<CambiosImagenes>(SIN_CAMBIOS_IMAGENES)
  const { proveedores, cargando: cargandoProveedores, hayError: errorProveedores, recargar: recargarProveedores } = useProveedoresBasico()
  // Solo activos para asignaciones nuevas; el proveedor ya asignado se conserva aunque se haya desactivado (US3-3).
  const opcionesProveedor = proveedores.filter((p) => p.activo || p.id === inicial.proveedor_id)
  const proveedorElegido = proveedores.find((p) => p.id === formulario.proveedor_id) ?? null
  const cotizacion = useCotizacionInicial()
  // R1: un producto en USD de un proveedor con su propio dólar (un tipo o un valor propio) se calcula con ese dólar; el resto, con el General.
  const dolarProveedor = useDolarProveedor(formulario.proveedor_id, formulario.moneda === 'USD')
  const usaDolarDelProveedor = formulario.moneda === 'USD' && dolarProveedor.valor !== null
  // Mientras se lee el dólar del proveedor, o si la lectura falla, no se muestra el General: el servidor guarda con el dólar del proveedor.
  const esperaDolarProveedor = dolarProveedor.cargando || dolarProveedor.hayError
  const cotizacionEfectiva = esperaDolarProveedor ? null : usaDolarDelProveedor ? { valor: dolarProveedor.valor as number, fecha: '' } : cotizacion.cotizacion
  const [empresaIds, setEmpresaIds] = useState<string[]>(() => [...empresasIniciales])
  const calculoActivo = conCosto && costoEditable && !soloLectura && calculoInicial !== undefined
  const [calculo, setCalculo] = useState<CalculoFormulario>(calculoInicial ?? { modo: 'mano', descuento_compra_pct: '', gastos_adicionales: '', margen_pct: '' })
  const { empresas, isLoading: cargandoEmpresas, isError: errorEmpresas, refetch: recargarEmpresas } = useEmpresas()
  const [categoriaId, setCategoriaId] = useState<string>(categoriaInicial)
  const { categorias, isLoading: cargandoCategorias, isError: errorCategorias, refetch: recargarCategorias } = useCategorias()
  const [alicuotaId, setAlicuotaId] = useState<string>(alicuotaInicial)
  const { alicuotas, porId: alicuotaPorId, isLoading: cargandoAlicuotas, isError: errorAlicuotas, refetch: recargarAlicuotas } = useAlicuotas()
  const alicuotaCategoria = alicuotaPorId.get(categorias.find((categoria) => categoria.id === categoriaId)?.alicuota_iva_id ?? '') ?? null
  const erroresCalculo = validarCalculo(calculo)
  const costoLeido = formulario.costo.trim() !== '' && parsearImporte(formulario.costo) !== null
  const parametrosCalculo = calculoActivo && calculo.modo === 'calculado' && Object.keys(erroresCalculo).length === 0 && costoLeido
    ? aParametrosCalculo(calculo, { costo: formulario.costo, moneda: formulario.moneda, proveedorId: formulario.proveedor_id, categoriaId })
    : null
  const vistaPrecio = useVistaPreviaPrecio(productoId, parametrosCalculo)
  const precioDelServidor = vistaPrecio.vista?.calculable && parametrosCalculo ? String(vistaPrecio.vista.precio) : null
  useEffect(() => {
    if (precioDelServidor !== null) setFormulario((actual) => (actual.precio_lista === precioDelServidor ? actual : { ...actual, precio_lista: precioDelServidor }))
  }, [precioDelServidor])
  const [relacionados, setRelacionados] = useState<Relacionado[]>(() => [...relacionadosIniciales])
  const [variantes, setVariantes] = useState<FilaVariante[]>(() => [...variantesIniciales])
  const [erroresVariantes, setErroresVariantes] = useState<Record<string, ErrorVariante>>({})
  const netoEnPesos = formulario.moneda === 'ARS' ? parsearImporte(formulario.precio_lista) : null
  const sucio = hayCambios(formulario, inicial) || hayCambiosImagenes(imagenes) || empresasCambiaron(empresaIds, empresasIniciales) || categoriaId !== categoriaInicial || alicuotaId !== alicuotaInicial || relacionadosCambiaron(relacionados.map((r) => r.id), relacionadosIniciales.map((r) => r.id)) || variantesCambiaron(variantes, variantesIniciales)

  // «Sale» por cierre o recarga de la pestaña: el navegador pide confirmar.
  useEffect(() => {
    if (!sucio) {
      return undefined
    }
    const avisar = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [sucio])

  const cambiar = (campo: CampoProducto) => (event: ChangeEvent<HTMLInputElement>) => {
    setFormulario((actual) => ({ ...actual, [campo]: event.target.value }))
    if (campo === 'sku') {
      setErrorSku(null)
    }
    if (errores[campo]) {
      setErrores((actual) => ({ ...actual, [campo]: undefined }))
    }
  }

  const camposConError = (Object.keys(errores) as CampoProducto[]).filter((campo) => errores[campo])

  const enviar = async (event: FormEvent) => {
    event.preventDefault()
    if (enVuelo.current || optimizandoImagenes) {
      return
    }
    setErrorServidor(null)
    setErrorSku(null)
    setErrorCodigoBarras(null)
    setErroresVariantes({})
    setConflicto(false)
    const nuevos = validarProducto(formulario, { conCosto, costoInicial: inicial.costo })
    const calculado = calculoActivo && calculo.modo === 'calculado'
    if (calculado) {
      delete nuevos.precio_lista
      if (!costoLeido && !nuevos.costo) nuevos.costo = 'Ingresá el costo para calcular el precio.'
    }
    setErrores(nuevos)
    if (calculado && Object.keys(nuevos).length === 0 && (Object.keys(erroresCalculo).length > 0 || !vistaPrecio.vista?.calculable || vistaPrecio.cargando)) {
      setErrorServidor(Object.keys(erroresCalculo).length > 0 ? 'Revisá los datos del precio calculado.' : vistaPrecio.cargando ? 'Esperá a que termine el cálculo del precio.' : (vistaPrecio.vista?.motivo ?? 'No se puede calcular el precio.'))
      return
    }
    const primero = (Object.keys(nuevos) as CampoProducto[])[0]
    if (primero) {
      refs.current[primero]?.focus()
      return
    }
    enVuelo.current = true
    setGuardando(true)
    try {
      await onGuardar(formulario, imagenes, empresaIds, categoriaId === '' ? null : categoriaId, alicuotaId === SIN_ALICUOTA_PRODUCTO ? null : alicuotaId, relacionados.map((r) => r.id), variantes,
        calculoActivo ? aParametrosCalculo(calculo, { costo: formulario.costo, moneda: formulario.moneda, proveedorId: formulario.proveedor_id, categoriaId }) : null)
    } catch (error) {
      // «Volver» en el aviso de margen mínimo: no se guardó nada y no hay error que mostrar.
      if (error instanceof GuardadoCancelado) {
        return
      }
      if (error instanceof ErrorGuardarVariantes) {
        setErroresVariantes(erroresPorFila(error.origen, variantes))
        setErrorServidor(mensajeErrorVariantes(error.origen))
        setConflicto(esConflicto(error.origen))
        return
      }
      const mensaje = mensajeDeError(error, 'No pudimos guardar el producto.')
      const detalleUnicidad = error as { code?: string; message?: string } | null
      if (detalleUnicidad?.code === '23505' && /^El SKU ".*" ya lo usa una variante/.test(detalleUnicidad.message ?? '')) {
        setErrorSku(detalleUnicidad.message ?? mensaje)
        refs.current.sku?.focus()
      } else if (detalleUnicidad?.code === '23505' && /^El código de barras ".*" ya lo usa una variante/.test(detalleUnicidad.message ?? '')) {
        setErrorCodigoBarras(detalleUnicidad.message ?? mensaje)
        refs.current.codigo_barras?.focus()
      } else if (esSkuRepetido(error)) {
        setErrorSku(mensaje)
        refs.current.sku?.focus()
      } else if (esCodigoBarrasRepetido(error)) {
        setErrorCodigoBarras(mensaje)
        refs.current.codigo_barras?.focus()
      } else {
        setErrorServidor(mensaje)
      }
      setConflicto(esConflicto(error))
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  const elegirProveedor = (proveedor: ProveedorBasico | null) => {
    // Quitar el proveedor borra su código: un código sin proveedor se rechaza (US3-2).
    setFormulario((actual) => ({
      ...actual,
      proveedor_id: proveedor?.id ?? '',
      codigo_proveedor: proveedor ? actual.codigo_proveedor : '',
    }))
    setErrores((actual) => ({ ...actual, proveedor_id: undefined, codigo_proveedor: undefined }))
  }

  const etiquetaProveedor = (proveedor: ProveedorBasico) =>
    proveedor.activo ? proveedor.razon_social : `${proveedor.razon_social} (inactivo)`

  const cancelar = () => {
    if (sucio) {
      setConfirmandoDescarte(true)
    } else {
      salir()
    }
  }

  const campoTexto = (campo: CampoProducto, extra: Partial<ComponentProps<typeof TextField>> = {}) => (
    <TextField
      label={ETIQUETAS[campo]}
      value={formulario[campo]}
      onChange={cambiar(campo)}
      error={Boolean(errores[campo])}
      helperText={errores[campo] ?? extra.helperText}
      inputRef={(elemento: HTMLInputElement | null) => {
        refs.current[campo] = elemento
      }}
      autoComplete="off"
      fullWidth
      disabled={soloLectura}
      {...extra}
    />
  )

  return (
    <Box component="form" onSubmit={enviar} noValidate sx={{ maxWidth: 560 }}>
      <Stack spacing={2}>
        {camposConError.length > 0 ? (
          <Alert severity="warning">
            <strong>{AVISO_FALTAN_DATOS}</strong>
            {': '}
            {camposConError.map((campo) => ETIQUETAS[campo]).join(', ')}
          </Alert>
        ) : null}
        {errorServidor ? (
          <EstadoError
            titulo="No se guardó el producto."
            descripcion={conflicto && onRecargar ? `${errorServidor} Al recargar se descarta lo que escribiste.` : errorServidor}
            reintentar={conflicto && onRecargar ? onRecargar : undefined}
            etiquetaReintentar="Recargar producto"
          />
        ) : null}
        {campoTexto('nombre', { required: true })}
        {campoTexto('descripcion', { multiline: true, minRows: 3 })}
        {campoTexto('sku', { helperText: errorSku ?? AYUDA_SKU, error: Boolean(errorSku) })}
        {campoTexto('compatible_con', { helperText: 'Separá los valores con comas, por ejemplo: PS5, Xbox' })}
        <Autocomplete
          options={opcionesProveedor}
          value={proveedorElegido}
          onChange={(_evento, proveedor) => elegirProveedor(proveedor)}
          getOptionLabel={etiquetaProveedor}
          isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
          loading={cargandoProveedores}
          loadingText="Cargando proveedores…"
          noOptionsText="No hay proveedores activos"
          disabled={soloLectura}
          renderInput={(parametros) => (
            <TextField
              {...parametros}
              label={ETIQUETAS.proveedor_id}
              error={errorProveedores}
              helperText={errorProveedores ? 'No pudimos cargar los proveedores.' : 'Opcional. Solo se ofrecen proveedores activos.'}
            />
          )}
        />
        {errorProveedores ? (
          <Box><Button size="small" onClick={() => void recargarProveedores()}>Reintentar proveedores</Button></Box>
        ) : null}
        {campoTexto('codigo_proveedor', { disabled: soloLectura || formulario.proveedor_id === '', helperText: formulario.proveedor_id === '' ? 'Elegí un proveedor para cargar su código.' : 'Opcional. Como lo identifica el proveedor.' })}
        {campoTexto('codigo_barras', { helperText: errores.codigo_barras ?? errorCodigoBarras ?? 'Se puede escanear al armar un pedido o ingresar mercadería.', error: Boolean(errorCodigoBarras), slotProps: { htmlInput: { inputMode: 'numeric', placeholder: '13 dígitos, o escanealo' } } })}
        {campoTexto('codigo_web', { helperText: errores.codigo_web ?? 'Opcional. Con el que se conoce el producto en la web; distinto del SKU.' })}
        <PrecioCostoBloque
          moneda={formulario.moneda}
          precioLista={formulario.precio_lista}
          costo={formulario.costo}
          errorPrecio={errores.precio_lista}
          errorCosto={errores.costo}
          onMoneda={(moneda) => setFormulario((actual) => ({ ...actual, moneda }))}
          onPrecio={cambiar('precio_lista')}
          onCosto={cambiar('costo')}
          refPrecio={(elemento: HTMLInputElement | null) => {
            refs.current.precio_lista = elemento
          }}
          refCosto={(elemento: HTMLInputElement | null) => {
            refs.current.costo = elemento
          }}
          conCosto={conCosto}
          costoEditable={costoEditable}
          soloLectura={soloLectura}
          cotizacion={cotizacionEfectiva}
          dolarDelProveedor={usaDolarDelProveedor ? (proveedorElegido?.razon_social ?? 'su proveedor') : undefined}
          cargandoCotizacion={cotizacion.cargando || dolarProveedor.cargando}
          errorCotizacion={cotizacion.hayError}
          errorDolarProveedor={dolarProveedor.hayError}
          onReintentarDolarProveedor={dolarProveedor.reintentar}
          calculo={calculoActivo ? { valor: calculo, errores: erroresCalculo, vista: vistaPrecio.vista, cargando: vistaPrecio.cargando, error: vistaPrecio.error, onCambiar: (cambios) => setCalculo((actual) => ({ ...actual, ...cambios })) } : undefined}
          ayudaCosto={AYUDA_COSTO}
        />
        {productoId ? (
          <EscalasCantidad
            key={productoId}
            productoId={productoId}
            moneda={formulario.moneda}
            precioLista={formulario.precio_lista}
            costo={conCosto ? formulario.costo : null}
            descuentoMaximo={parsearDescuentoMaximo(formulario.descuento_maximo) ?? null}
            cotizacion={cotizacionEfectiva?.valor ?? null}
            soloLectura={soloLectura}
          />
        ) : null}
        <DescuentoMaximoProducto
          valor={formulario.descuento_maximo}
          error={errores.descuento_maximo}
          onCambiar={cambiar('descuento_maximo')}
          inputRef={(elemento: HTMLInputElement | null) => {
            refs.current.descuento_maximo = elemento
          }}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <MargenMinimoProducto
          valor={formulario.margen_minimo}
          error={errores.margen_minimo}
          onCambiar={cambiar('margen_minimo')}
          inputRef={(elemento: HTMLInputElement | null) => {
            refs.current.margen_minimo = elemento
          }}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <BloqueVariantes
          filas={variantes}
          onCambiar={(filas) => { setVariantes(filas); setErroresVariantes({}) }}
          skuProducto={formulario.sku}
          verStock={verStock}
          editarStock={editarStock}
          errores={erroresVariantes}
          hayError={errorVariantes}
          onReintentar={onRecargar}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <BloqueRelacionados
          productoId={productoId}
          seleccion={relacionados}
          onCambiar={setRelacionados}
          hayError={errorRelacionados}
          onReintentar={onRecargar}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <FormControl component="fieldset" disabled={soloLectura || guardando}>
          <FormLabel component="legend">{ETIQUETAS.disponibilidad_manual}</FormLabel>
          <RadioGroup
            value={formulario.disponibilidad_manual || disponibilidadActual || ''}
            onChange={(event) => setFormulario((actual) => ({ ...actual, disponibilidad_manual: event.target.value as DisponibilidadManual }))}
          >
            {DISPONIBILIDADES.map(({ valor, etiqueta, ayuda, manual }) => (
              <FormControlLabel
                key={valor}
                value={valor}
                // «Stock» y «Sin stock» las calcula la base según las existencias: se muestran, no se eligen.
                disabled={!manual || soloLectura || guardando}
                control={<Radio />}
                label={
                  <Box>
                    <Typography variant="b">{manual ? etiqueta : `${etiqueta} (calculado)`}</Typography>
                    <Typography variant="xs" display="block" color="text.secondary">{ayuda}</Typography>
                  </Box>
                }
              />
            ))}
          </RadioGroup>
          <FormHelperText>
            {formulario.disponibilidad_manual === ''
              ? 'Sin elección manual: se calcula según las existencias.'
              : 'Elegida a mano: manda sobre las existencias.'}
          </FormHelperText>
          {formulario.disponibilidad_manual !== '' && !soloLectura ? (
            <Box>
              <Button size="small" onClick={() => setFormulario((actual) => ({ ...actual, disponibilidad_manual: '' }))}>
                Quitar la elección manual
              </Button>
            </Box>
          ) : null}
        </FormControl>
        <SelectorCategoria
          categorias={categorias}
          valor={categoriaId}
          onCambiar={setCategoriaId}
          cargando={cargandoCategorias}
          hayError={errorCategorias}
          onReintentar={() => void recargarCategorias()}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <IvaProducto
          alicuotas={alicuotas}
          alicuotaCategoria={alicuotaCategoria}
          valor={alicuotaId}
          onCambiar={setAlicuotaId}
          neto={netoEnPesos}
          cargando={cargandoAlicuotas}
          hayError={errorAlicuotas}
          onReintentar={() => void recargarAlicuotas()}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <ImagenesProducto
          existentes={imagenesExistentes}
          cambios={imagenes}
          onCambiar={setImagenes}
          onOptimizando={setOptimizandoImagenes}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <EmpresasProducto
          empresas={empresas}
          seleccion={empresaIds}
          onCambiar={setEmpresaIds}
          cargando={cargandoEmpresas}
          hayError={errorEmpresas}
          onReintentar={() => void recargarEmpresas()}
          soloLectura={soloLectura}
          deshabilitado={guardando}
        />
        <Stack direction="row" spacing={1} justifyContent="flex-end">
          <Button onClick={cancelar} disabled={guardando}>{soloLectura ? 'Volver' : 'Cancelar'}</Button>
          {soloLectura ? null : (
            <Button type="submit" variant="contained" disabled={guardando || optimizandoImagenes}>
              {guardando ? 'Guardando…' : etiquetaGuardar}
            </Button>
          )}
        </Stack>
      </Stack>

      <Dialog open={confirmandoDescarte} onClose={() => setConfirmandoDescarte(false)} aria-labelledby="descartar-titulo">
        <TituloDialogo id="descartar-titulo" onCerrar={() => setConfirmandoDescarte(false)}>Descartar cambios</TituloDialogo>
        <DialogContent>
          <DialogContentText>Tenés datos sin guardar. Si salís ahora, se pierden.</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmandoDescarte(false)} autoFocus>Seguir editando</Button>
          <Button color="error" onClick={salir}>Descartar cambios</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
