import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, FormControlLabel, MenuItem, Stack, Switch, TextField,
  ToggleButton, ToggleButtonGroup,
} from '@mui/material'
import { SelectorEmpresas } from '../../../components/base/SelectorEmpresas'
import { TituloDialogo } from '../../../components/base/TituloDialogo'
import { renderOpcionProducto } from '../../../components/base/OpcionProducto'
import { useBuscadorCatalogo } from '../../../hooks/useBuscadorCatalogo'
import { useImagenesProductos } from '../../../hooks/useImagenesProductos'
import {
  ACCIONES_CONTROL, CUENTA_MAXIMA, ESTADOS_CONTROL, REFERENCIA_MAXIMA, esConflictoControl, guardarPublicacionControl,
  mensajeDeErrorControl, parsearCantidad, sugerirCuentasControl, validarPublicacion,
  type AccionControl, type CuentaControl, type EstadoControl, type PublicacionControl,
} from '../../../lib/controlPublicaciones'

type EmpresaOpcion = { id: string; nombre: string }
type ProductoOpcion = { id: string; nombre: string; sku: string | null }

type Props = {
  // null = alta; con publicación = edición (fecha y responsable no se editan).
  publicacion: PublicacionControl | null
  empresas: ReadonlyArray<EmpresaOpcion>
  empresaInicialId: string | null
  onCerrar: () => void
  onGuardado: (alta: boolean, huboCambios: boolean) => void
  // El conflicto de edición (PT412) pide recargar la lista de fondo.
  onConflicto: () => void
}

const etiquetaProducto = (p: ProductoOpcion) => (p.sku ? `${p.nombre} · ${p.sku}` : p.nombre)

// Diálogo «Registrar publicación» / «Editar publicación» (prototipo MLControlPublicaciones, sin «Código web»). El dueño lo MONTA al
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
  const [sugerencias, setSugerencias] = useState<CuentaControl[]>([])
  const enCurso = useRef(false)
  const empresaId = empresaIds[0] ?? null

  const buscador = useBuscadorCatalogo<ProductoOpcion>({
    tabla: 'productos', columnas: 'id, nombre, sku', columnasBusqueda: 'nombre, sku', orden: 'nombre', habilitado: desplegableAbierto,
  })
  const imagenes = useImagenesProductos(desplegableAbierto ? buscador.opciones.map((o) => o.id) : [])

  // Las cuentas se sugieren de la tienda elegida; al cambiar de tienda se descartan las de la anterior.
  useEffect(() => {
    if (!empresaId) return undefined
    let vigente = true
    sugerirCuentasControl(empresaId).then((c) => { if (vigente) setSugerencias(c) }).catch(() => { if (vigente) setSugerencias([]) })
    return () => { vigente = false }
  }, [empresaId])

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
      onGuardado(publicacion === null, resultado.huboCambios)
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
    <Dialog open onClose={guardando ? undefined : onCerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-publicacion">
      <form onSubmit={(evento) => void enviar(evento)} noValidate>
        <TituloDialogo id="titulo-publicacion" onCerrar={guardando ? undefined : onCerrar}>
          {publicacion ? 'Editar publicación' : 'Registrar publicación'}
        </TituloDialogo>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
            {empresas.length > 1 ? (
              <SelectorEmpresas
                unica
                etiqueta="Tienda"
                empresas={empresas}
                seleccion={empresaIds}
                onCambiar={(ids) => { setEmpresaIds(ids); setCuenta('') }}
                deshabilitado={publicacion !== null}
                error={intento ? errores.empresa : undefined}
              />
            ) : null}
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
              noOptionsText={buscador.error ? 'No pudimos buscar productos.' : 'No hay productos con ese nombre o SKU.'}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Producto"
                  placeholder="Nombre o SKU"
                  required
                  autoFocus
                  error={intento && Boolean(errores.producto)}
                  helperText={intento && errores.producto ? errores.producto : undefined}
                />
              )}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Cantidad"
                value={cantidadTexto}
                onChange={(evento) => setCantidadTexto(evento.target.value.replace(/\D/g, ''))}
                error={intento && Boolean(errores.cantidad)}
                helperText={intento && errores.cantidad ? errores.cantidad : undefined}
                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6, autoComplete: 'off' } }}
                required
                sx={{ flex: 1 }}
              />
              <TextField
                label="N.º o enlace de la publicación (opcional)"
                value={referencia}
                onChange={(evento) => setReferencia(evento.target.value)}
                error={Boolean(errores.referencia)}
                helperText={errores.referencia}
                placeholder="MLA…"
                slotProps={{ htmlInput: { maxLength: REFERENCIA_MAXIMA + 50, autoComplete: 'off' } }}
                sx={{ flex: 2 }}
              />
            </Stack>
            <ToggleButtonGroup
              exclusive
              size="small"
              aria-label="Acción"
              value={accion}
              onChange={(_, siguiente: AccionControl | null) => { if (siguiente) setAccion(siguiente) }}
            >
              {ACCIONES_CONTROL.map((a) => <ToggleButton key={a} value={a}>{a}</ToggleButton>)}
            </ToggleButtonGroup>
            <Autocomplete
              freeSolo
              options={sugerencias.filter((c) => c.empresaId === empresaId).map((c) => c.nombre)}
              inputValue={cuenta}
              onInputChange={(_, texto) => setCuenta(texto)}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Cuenta"
                  required
                  error={intento && Boolean(errores.cuenta)}
                  helperText={(intento && errores.cuenta) || 'Elegí una existente o escribí una nueva.'}
                  slotProps={{ htmlInput: { ...params.inputProps, maxLength: CUENTA_MAXIMA + 20 } }}
                />
              )}
            />
            <FormControlLabel
              control={<Switch checked={sumaStock} onChange={(evento) => setSumaStock(evento.target.checked)} />}
              label="Suma stock (solo una marca: no modifica el stock)"
            />
            <TextField select label="Estado" value={estado} onChange={(evento) => setEstado(evento.target.value as EstadoControl)}>
              {ESTADOS_CONTROL.map((e) => <MenuItem key={e} value={e}>{e}</MenuItem>)}
            </TextField>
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
