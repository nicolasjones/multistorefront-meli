import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, Stack, TextField, Typography,
} from '@mui/material'
import { SelectorEmpresas } from '../../../components/base/SelectorEmpresas'
import { TituloDialogo } from '../../../components/base/TituloDialogo'
import { GrupoPildoras } from '../../../components/pagina/GrupoPildoras'
import { renderOpcionProducto } from '../../../components/base/OpcionProducto'
import { useBuscadorCatalogo } from '../../../hooks/useBuscadorCatalogo'
import { useImagenesProductos } from '../../../hooks/useImagenesProductos'
import { useNivelSeccion } from '../../../hooks/useNivelSeccion'
import { guardarCodigoWeb } from '../../../lib/productos'
import { supabaseClient } from '../../../lib/supabase'
import { tokens } from '../../../tema/tokens'
import {
  ACCIONES_CONTROL, CODIGO_WEB_MAXIMO, CUENTA_MAXIMA, ESTADOS_CONTROL, REFERENCIA_MAXIMA, esConflictoControl, guardarPublicacionControl,
  leerCodigoWeb, mensajeDeErrorControl, parsearCantidad, sugerirCuentasControl, validarPublicacion,
  type AccionControl, type CuentaControl, type EstadoControl, type PublicacionControl,
} from '../../../lib/controlPublicaciones'

type EmpresaOpcion = { id: string; nombre: string }
type ProductoOpcion = { id: string; nombre: string; sku: string | null; codigo_web?: string | null }
// Código web del producto elegido: `original` es el guardado (null = no se pudo leer: nunca se escribe) y `texto` lo que se ve.
type CodigoWeb = { productoId: string; original: string | null; texto: string }

// Aviso de que el código web no se guardó: dice de qué producto es y conserva lo escrito.
function avisoCodigoSinGuardar(escrito: string, producto: string, publicacionGuardada: boolean, conflicto: boolean): string {
  const inicio = publicacionGuardada ? 'La publicación se guardó, pero no' : 'No'
  const codigo = escrito === '' ? 'la baja del código web' : `el código web «${escrito}»`
  const causa = conflicto ? 'Otra persona lo cambió mientras tanto y no se pisó: revisalo en Productos.' : 'Cargalo desde Productos.'
  return `${inicio} se guardó ${codigo} de «${producto}». ${causa}`
}

type Props = {
  // null = alta; con publicación = edición (fecha y responsable no se editan).
  publicacion: PublicacionControl | null
  empresas: ReadonlyArray<EmpresaOpcion>
  empresaInicialId: string | null
  onCerrar: () => void
  // `fallaCodigo`: la publicación se guardó pero el código web del producto no.
  onGuardado: (alta: boolean, huboCambios: boolean, fallaCodigo?: string) => void
  // El conflicto de edición (PT412) pide recargar la lista de fondo.
  onConflicto: () => void
}

// Valor de la píldora que abre el campo para una cuenta nueva (no puede ser el nombre de una: lleva un carácter de control).
const OTRA_CUENTA = '\u0000otra'

const etiquetaProducto = (p: ProductoOpcion) => (p.sku ? `${p.nombre} · ${p.sku}` : p.nombre)

// Diálogo «Registrar publicación» / «Editar publicación» (prototipo MLControlPublicaciones). El dueño lo MONTA al
// abrir y lo desmonta al cerrar o al cambiar la empresa activa: nunca guarda con datos de la empresa anterior (Principio VIII).
export function DialogoPublicacion({ publicacion, empresas, empresaInicialId, onCerrar, onGuardado, onConflicto }: Props) {
  const [empresaIds, setEmpresaIds] = useState<string[]>(
    publicacion ? [publicacion.empresaId] : empresaInicialId && empresas.some((e) => e.id === empresaInicialId) ? [empresaInicialId]
      : empresas.length === 1 ? [empresas[0].id] : [],
  )
  const [producto, setProducto] = useState<ProductoOpcion | null>(
    publicacion ? { id: publicacion.productoId, nombre: publicacion.productoNombre, sku: publicacion.productoSku } : null,
  )
  const [cantidadTexto, setCantidadTexto] = useState(publicacion ? String(publicacion.cantidad) : '1')
  const [referencia, setReferencia] = useState(publicacion?.referencia ?? '')
  const [accion, setAccion] = useState<AccionControl>(publicacion?.accion ?? 'Subida')
  const [cuenta, setCuenta] = useState(publicacion?.cuentaNombre ?? '')
  const [sumaStock, setSumaStock] = useState(publicacion?.sumaStock ?? false)
  const [estado, setEstado] = useState<EstadoControl>(publicacion?.estado ?? 'Revisar')
  const [intento, setIntento] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [desplegableAbierto, setDesplegableAbierto] = useState(false)
  const [sugerencias, setSugerencias] = useState<{ empresaId: string; cuentas: CuentaControl[] } | null>(null)
  const [cuentaNueva, setCuentaNueva] = useState(false)
  const [codigo, setCodigo] = useState<CodigoWeb | null>(null)
  const puedeEditarProducto = useNivelSeccion('productos').nivel === 'edicion'
  const enCurso = useRef(false)
  const empresaId = empresaIds[0] ?? null

  const buscador = useBuscadorCatalogo<ProductoOpcion>({
    tabla: 'productos', columnas: 'id, nombre, sku, codigo_web', columnasBusqueda: 'nombre, sku, codigo_web', orden: 'nombre', habilitado: desplegableAbierto,
  })
  const imagenes = useImagenesProductos(desplegableAbierto ? buscador.opciones.map((o) => o.id) : [])

  // Las cuentas se sugieren de la tienda elegida; al cambiar de tienda se descartan las de la anterior.
  useEffect(() => {
    if (!empresaId) return undefined
    let vigente = true
    sugerirCuentasControl(empresaId)
      .then((c) => { if (vigente) setSugerencias({ empresaId, cuentas: c.filter((x) => x.empresaId === empresaId) }) })
      .catch(() => { if (vigente) setSugerencias({ empresaId, cuentas: [] }) })
    return () => { vigente = false }
  }, [empresaId])

  // El código web se lee del producto elegido (no de la lista): así se ve el vigente.
  // Sin permiso de Productos la fila no se ve: como respaldo, el código que ya trae la publicación (solo lectura).
  const productoId = producto?.id ?? null
  const respaldo = publicacion && publicacion.productoId === productoId ? publicacion.productoCodigoWeb ?? '' : null
  useEffect(() => {
    if (!productoId) return undefined
    let vigente = true
    const sinLectura = () => { if (vigente) setCodigo({ productoId, original: null, texto: respaldo ?? '' }) }
    leerCodigoWeb(productoId)
      .then((c) => {
        if (c === null) sinLectura()
        else if (vigente) setCodigo({ productoId, original: c, texto: c })
      })
      .catch(sinLectura)
    return () => { vigente = false }
  }, [productoId, respaldo])
  const codigoVigente = codigo && codigo.productoId === productoId ? codigo : null
  const codigoIlegible = codigoVigente !== null && codigoVigente.original === null

  // Las cuentas de la tienda elegida, como píldoras. Con una sola, el alta la marca; escribir una nueva queda en «Otra cuenta».
  const cuentasTienda = sugerencias && sugerencias.empresaId === empresaId ? sugerencias.cuentas.map((c) => c.nombre) : null
  const opcionesCuenta = cuentasTienda === null ? [] : publicacion && !cuentasTienda.includes(publicacion.cuentaNombre)
    ? [publicacion.cuentaNombre, ...cuentasTienda] : cuentasTienda
  if (publicacion === null && !cuentaNueva && cuenta === '' && opcionesCuenta.length === 1) setCuenta(opcionesCuenta[0])
  const escribirCuenta = cuentaNueva || (cuentasTienda !== null && opcionesCuenta.length === 0)

  const errores = validarPublicacion({ empresaIds, productoId: producto?.id ?? '', cantidadTexto, referencia, accion, cuenta, sumaStock, estado })
  const hayErrores = Object.keys(errores).length > 0

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault()
    setIntento(true)
    const cantidad = parsearCantidad(cantidadTexto)
    if (hayErrores || cantidad === null || !producto || !empresaId || enCurso.current) return
    enCurso.current = true
    setGuardando(true)
    setError(null)
    try {
      const resultado = await guardarPublicacionControl({
        id: publicacion?.id ?? null, empresaId, productoId: producto.id, cuentaNombre: cuenta, accion, cantidad, sumaStock, estado,
        referencia, actualizadoEn: publicacion?.actualizadoEn ?? null,
      })
      // El código web es del producto: se guarda aparte, solo si se cambió, con permiso de Productos y si se pudo leer.
      // Antes de escribir se relee: si otra persona lo cambió, no se pisa.
      const publicacionGuardada = publicacion === null || resultado.huboCambios
      const original = codigoVigente?.original ?? null
      const nuevoCodigo = codigoVigente?.texto.trim() ?? ''
      let codigoGuardado = false
      let fallaCodigo: string | undefined
      if (puedeEditarProducto && original !== null && nuevoCodigo !== original) {
        try {
          const actual = await leerCodigoWeb(producto.id)
          if (actual === null) throw new Error('No se pudo releer el código web')
          if (actual !== original && actual !== nuevoCodigo) {
            fallaCodigo = avisoCodigoSinGuardar(nuevoCodigo, producto.nombre, publicacionGuardada, true)
          } else {
            await guardarCodigoWeb(supabaseClient, producto.id, nuevoCodigo, original)
            codigoGuardado = true
          }
        } catch (errorCodigo) {
          const conflicto = (errorCodigo as { code?: string }).code === 'PT412'
          fallaCodigo = avisoCodigoSinGuardar(nuevoCodigo, producto.nombre, publicacionGuardada, conflicto)
        }
      }
      onGuardado(publicacion === null, resultado.huboCambios || codigoGuardado, fallaCodigo)
    } catch (fallo) {
      const f = fallo as { code?: string; message?: string }
      setError(mensajeDeErrorControl(f))
      if (esConflictoControl(f)) onConflicto()
    } finally {
      enCurso.current = false
      setGuardando(false)
    }
  }

  const opcionesProducto = producto && !buscador.opciones.some((o) => o.id === producto.id) ? [producto, ...buscador.opciones] : buscador.opciones

  return (
    <Dialog open onClose={guardando ? undefined : onCerrar} fullWidth maxWidth="md" slotProps={{ paper: { sx: { maxWidth: 720 } } }} aria-labelledby="titulo-publicacion">
      <form onSubmit={(evento) => void enviar(evento)} noValidate>
        <TituloDialogo id="titulo-publicacion" onCerrar={guardando ? undefined : onCerrar}>
          {publicacion ? 'Editar publicación' : 'Registrar publicación'}
        </TituloDialogo>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
            {empresas.length > 1 ? (
              <SelectorEmpresas
                unica
                etiqueta="Tienda"
                empresas={empresas}
                seleccion={empresaIds}
                onCambiar={(ids) => { setEmpresaIds(ids); setCuenta(''); setCuentaNueva(false) }}
                deshabilitado={publicacion !== null}
                error={intento ? errores.empresa : undefined}
              />
            ) : null}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, alignItems: 'start' }}>
            <Autocomplete
              options={opcionesProducto}
              value={producto}
              onChange={(_, valor) => setProducto(valor)}
              onInputChange={(_, texto, motivo) => { if (motivo === 'input') buscador.buscar(texto) }}
              onOpen={() => setDesplegableAbierto(true)}
              onClose={() => setDesplegableAbierto(false)}
              filterOptions={(opciones) => opciones}
              getOptionLabel={etiquetaProducto}
              isOptionEqualToValue={(opcion, valor) => opcion.id === valor.id}
              renderOption={renderOpcionProducto<ProductoOpcion>(imagenes, etiquetaProducto)}
              loading={buscador.cargando}
              loadingText="Buscando…"
              noOptionsText={buscador.error ? 'No pudimos buscar productos.' : 'No hay productos con ese nombre, SKU o código web.'}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Producto"
                  placeholder="Nombre, SKU o código web"
                  required
                  autoFocus
                  error={intento && Boolean(errores.producto)}
                  helperText={intento && errores.producto ? errores.producto : undefined}
                />
              )}
            />
              <TextField
                label="Código web"
                value={codigoVigente?.texto ?? ''}
                onChange={(evento) => { if (codigoVigente) setCodigo({ ...codigoVigente, texto: evento.target.value }) }}
                disabled={codigoVigente === null || (codigoIlegible && respaldo === null)}
                helperText={
                  !producto ? 'Elegí primero el producto.'
                    : !puedeEditarProducto ? (codigoIlegible && respaldo === null ? 'Tu rol no puede ver el código web de este producto.' : 'Se cambia con permiso de Productos.')
                      : codigoIlegible ? 'No pudimos leer el código web del producto.' : 'Es del producto: vale para todas sus publicaciones.'
                }
                slotProps={{ htmlInput: { maxLength: CODIGO_WEB_MAXIMO, autoComplete: 'off', readOnly: !puedeEditarProducto || codigoIlegible } }}
              />
              <TextField
                label="Cantidad"
                value={cantidadTexto}
                onChange={(evento) => setCantidadTexto(evento.target.value.replace(/\D/g, ''))}
                error={intento && Boolean(errores.cantidad)}
                helperText={intento && errores.cantidad ? errores.cantidad : undefined}
                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6, autoComplete: 'off' } }}
                required
              />
              <TextField
                label="N.º o enlace de la publicación (opcional)"
                value={referencia}
                onChange={(evento) => setReferencia(evento.target.value)}
                error={Boolean(errores.referencia)}
                helperText={errores.referencia}
                placeholder="MLA…"
                slotProps={{ htmlInput: { maxLength: REFERENCIA_MAXIMA + 50, autoComplete: 'off' } }}
              />
            </Box>
            <GrupoPildoras<AccionControl>
              etiqueta="Acción"
              valor={accion}
              onCambiar={setAccion}
              opciones={ACCIONES_CONTROL.map((a) => ({ valor: a, etiqueta: a }))}
            />
            <Stack spacing={1}>
              {cuentasTienda === null ? (
                <Box>
                  <Typography variant="s" component="p" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>Cuenta</Typography>
                  <Typography variant="xs" color="text.secondary">{empresaId ? 'Cargando las cuentas…' : 'Elegí la tienda para ver sus cuentas.'}</Typography>
                </Box>
              ) : opcionesCuenta.length > 0 ? (
                <GrupoPildoras
                  etiqueta="Cuenta"
                  valor={cuentaNueva ? OTRA_CUENTA : opcionesCuenta.find((c) => c.toLowerCase() === cuenta.trim().toLowerCase()) ?? null}
                  onCambiar={(c) => {
                    if (c === OTRA_CUENTA) { if (!cuentaNueva) { setCuentaNueva(true); setCuenta('') } return }
                    setCuentaNueva(false)
                    setCuenta(c)
                  }}
                  opciones={[...opcionesCuenta.map((c) => ({ valor: c, etiqueta: c })), { valor: OTRA_CUENTA, etiqueta: 'Otra cuenta' }]}
                />
              ) : null}
              {escribirCuenta ? (
                <TextField
                  label="Nombre de la cuenta"
                  value={cuenta}
                  onChange={(evento) => setCuenta(evento.target.value)}
                  required
                  error={intento && Boolean(errores.cuenta)}
                  helperText={(intento && errores.cuenta) || 'Si ya existe con ese nombre, se usa esa.'}
                  slotProps={{ htmlInput: { maxLength: CUENTA_MAXIMA + 20, autoComplete: 'off' } }}
                />
              ) : intento && errores.cuenta ? <Typography variant="xs" color="error">{errores.cuenta}</Typography> : null}
            </Stack>
            <GrupoPildoras<'si' | 'no'>
              etiqueta="¿Suma stock?"
              valor={sumaStock ? 'si' : 'no'}
              onCambiar={(v) => setSumaStock(v === 'si')}
              opciones={[{ valor: 'si', etiqueta: 'Sí' }, { valor: 'no', etiqueta: 'No' }]}
            />
            <GrupoPildoras<EstadoControl>
              etiqueta="Estado"
              valor={estado}
              onCambiar={setEstado}
              opciones={ESTADOS_CONTROL.map((e) => ({ valor: e, etiqueta: e }))}
            />
            <Typography variant="xs" color="text.secondary">La fecha y quién carga se guardan solos.</Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
