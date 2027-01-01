import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material'
import { useNivelSeccion } from '../../hooks/useNivelSeccion'
import { type FilaCalculo, aCalculoFormulario, aParametrosCalculo } from '../../lib/precioCalculado'
import { type Disponibilidad, type FormularioProducto as DatosFormulario, type Producto, aFormulario, aParametrosActualizar, guardarCodigoWeb } from '../../lib/productos'
import {
  type CambiosImagenes,
  type ImagenExistente,
  aplicarCambiosImagenes,
  firmarImagenes,
  hayCambiosImagenes,
} from '../../lib/productoImagenes'
import { definirEmpresasProducto, empresasCambiaron, leerEmpresasProducto } from '../../lib/productoEmpresas'
import { asignarCategoriaProducto } from '../../lib/categorias'
import { SIN_ALICUOTA_PRODUCTO, asignarAlicuotaProducto, mensajeErrorIva } from '../../lib/iva'
import { type Relacionado, guardarRelacionados, leerRelacionados, mensajeErrorRelacionados, relacionadosCambiaron } from '../../lib/productos-relacionados'
import { ErrorGuardarVariantes, type FilaVariante, guardarVariantes, leerVariantes, variantesCambiaron } from '../../lib/productos-variantes'
import { supabaseClient } from '../../lib/supabase'
import { GuardadoCancelado, aParametrosAviso, cambiaPrecioCostoOMinimo, previsualizarMargenMinimo } from '../../lib/margenMinimo'
import { useConfirmarBajoMinimo } from '../../hooks/useConfirmarBajoMinimo'
import { ConfirmacionBajoMinimo } from '../../components/margen/ConfirmacionBajoMinimo'
import { CambiarEstadoProducto } from '../../components/productos/CambiarEstadoProducto'
import { PrecioPropioEmpresas } from '../../components/precios/PrecioPropioEmpresas'
import { FormularioProducto } from '../../components/productos/FormularioProducto'
import { ProveedoresDelProducto } from '../../components/productos/ProveedoresDelProducto'
import { EstadoCargaPagina, EstadoError, EstadoExito } from '../../components/estados/EstadosPagina'
import { EncabezadoPagina } from '../../components/pagina/EncabezadoPagina'
import { ContenedorSeccion } from '../../components/pagina/ContenedorSeccion'
import { ContextoOrganizacionActiva } from '../../components/pagina/ContextoOrganizacionActiva'

const COLUMNAS = 'id, organizacion_id, nombre, descripcion, sku, compatible_con, moneda, precio_lista, activo, updated_at, proveedor_id, codigo_proveedor, codigo_barras, codigo_web, categoria_id, alicuota_iva_id, disponibilidad_manual, descuento_maximo, margen_minimo'

type Carga = { producto: Producto | null; costo: number | string | null; calculo: FilaCalculo | null; imagenes: ImagenExistente[]; empresaIds: string[]; categoriaId: string; alicuotaId: string; disponibilidad: Disponibilidad | null; relacionados: Relacionado[] | null; variantes: FilaVariante[] | null }

// Edición de producto (F-CAT-04, FR-009/FR-011). La autoridad es RLS dentro de
// public.actualizar_producto (security invoker, bloqueo optimista por updated_at):
// acá solo se evita ofrecer guardar a quien no puede y el costo a quien no lo ve.
// Con lectura en Productos la ficha se muestra sin acción de guardar.
type EdicionProductoProps = {
  id: string | undefined
  // Salir sin guardar, o cerrar una vez guardado: la página vuelve al listado y el popup se cierra.
  onCancelar: () => void
  // Avisa que se guardaron cambios (el listado se recarga).
  onGuardado?: () => void
  etiquetaSalir?: string
}

// Edición de producto sin marco de página: la usan la ruta `/productos/:id/edit` y el popup «Editar» del listado.
export function EdicionProducto({ id, onCancelar, onGuardado, etiquetaSalir = 'Ir a productos' }: EdicionProductoProps) {
  const { nivel, isLoading: verificandoPermiso } = useNivelSeccion('productos')
  const { nivel: nivelRentabilidad, isLoading: cargandoRentabilidad } = useNivelSeccion('rentabilidad')
  const { nivel: nivelStock } = useNivelSeccion('stock')
  const veCosto = nivelRentabilidad === 'lectura' || nivelRentabilidad === 'edicion'
  const [carga, setCarga] = useState<Carga | null>(null)
  const [hayError, setHayError] = useState(false)
  const [guardado, setGuardado] = useState<string | null>(null)
  const [errorEstado, setErrorEstado] = useState<string | null>(null)
  const [pendientes, setPendientes] = useState<{ fallidas: File[]; noEliminadas: string[]; errores: string[] } | null>(null)
  const [reintentando, setReintentando] = useState(false)
  // Empresas elegidas que no se pudieron guardar (los datos del producto sí quedaron guardados).
  const [empresasPendientes, setEmpresasPendientes] = useState<string[] | null>(null)
  const [errorEmpresas, setErrorEmpresas] = useState<string | null>(null)
  // Categoría elegida que no se pudo guardar (los datos del producto sí quedaron guardados).
  const [categoriaPendiente, setCategoriaPendiente] = useState<string | null | undefined>(undefined)
  const [errorCategoria, setErrorCategoria] = useState<string | null>(null)
  const [errorCodigoWeb, setErrorCodigoWeb] = useState<string | null>(null)
  const [codigoWebPendiente, setCodigoWebPendiente] = useState<string | null>(null)
  // IVA propio elegido que no se pudo guardar (null en el valor = volver a heredar de la categoría).
  const [alicuotaPendiente, setAlicuotaPendiente] = useState<{ id: string | null } | null>(null)
  const [errorAlicuota, setErrorAlicuota] = useState<string | null>(null)
  const [relacionadosPendientes, setRelacionadosPendientes] = useState<string[] | null>(null)
  const [errorRelacionados, setErrorRelacionados] = useState<string | null>(null)
  const ultimaPeticion = useRef(0)
  // Aviso «Queda bajo el margen mínimo» (F-PRE-31): atado al producto; se cierra si cambia la empresa activa.
  const avisoBajoMinimo = useConfirmarBajoMinimo(id ?? '')

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setCarga(null)
    setHayError(false)
    setGuardado(null)
    setErrorEstado(null)
    setPendientes(null)
    setEmpresasPendientes(null)
    setErrorEmpresas(null)
    setCategoriaPendiente(undefined)
    setErrorCategoria(null)
    setAlicuotaPendiente(null)
    setErrorAlicuota(null)
    setRelacionadosPendientes(null)
    setErrorRelacionados(null)
    try {
      const { data, error } = await supabaseClient
        .schema('dominio')
        .from('productos')
        .select(COLUMNAS)
        .eq('id', id ?? '')
        .maybeSingle<Producto & { categoria_id: string | null; alicuota_iva_id: string | null }>()
      if (error) throw error
      let costo: number | string | null = null
      let calculo: FilaCalculo | null = null
      if (data && veCosto) {
        const { data: filaCalculo, error: errorCalculo } = await supabaseClient
          .schema('dominio')
          .from('producto_precio_calculo')
          .select('modo, descuento_compra_pct, gastos_adicionales, margen_pct')
          .eq('producto_id', data.id)
          .maybeSingle<FilaCalculo>()
        if (errorCalculo) throw errorCalculo
        calculo = filaCalculo

        const { data: fila, error: errorCosto } = await supabaseClient
          .schema('dominio')
          .from('producto_costos')
          .select('costo')
          .eq('producto_id', data.id)
          .maybeSingle<{ costo: number | string }>()
        if (errorCosto) throw errorCosto
        costo = fila?.costo ?? null
      }
      const empresaIds = data ? await leerEmpresasProducto(supabaseClient, data.id) : []
      // Disponibilidad vigente (F-CAT-17): la deriva la base; si no se puede leer, el formulario solo
      // omite el estado calculado (la elección manual sí se ve).
      let disponibilidad: Disponibilidad | null = null
      if (data) {
        try {
          const { data: fila, error: errorDisponibilidad } = await supabaseClient
            .from('v_productos_listado')
            .select('disponibilidad')
            .eq('id', data.id)
            .maybeSingle<{ disponibilidad: Disponibilidad }>()
          if (errorDisponibilidad) throw errorDisponibilidad
          disponibilidad = fila?.disponibilidad ?? null
        } catch (errorDisponibilidad) {
          console.error('No pudimos leer la disponibilidad del producto.', errorDisponibilidad)
        }
      }
      // Relacionados (F-CAT-18): si no se pueden leer, el bloque lo avisa y no se guardan (null).
      let relacionados: Relacionado[] | null = []
      if (data) {
        try {
          relacionados = await leerRelacionados(supabaseClient, data.id)
        } catch (errorRelacionadosLectura) {
          console.error('No pudimos leer los productos relacionados.', errorRelacionadosLectura)
          relacionados = null
        }
      }
      // Variantes (F-CAT-15): igual, si no se pueden leer el bloque lo avisa y no se guardan (null).
      let variantes: FilaVariante[] | null = []
      if (data) {
        try {
          variantes = await leerVariantes(supabaseClient, data.id)
        } catch (errorVariantesLectura) {
          console.error('No pudimos leer las variantes.', errorVariantesLectura)
          variantes = null
        }
      }
      let imagenes: ImagenExistente[] = []
      if (data) {
        const { data: filas, error: errorImagenes } = await supabaseClient
          .schema('dominio')
          .from('producto_imagenes')
          .select('id, posicion, ruta')
          .eq('producto_id', data.id)
          .order('posicion')
          .returns<Array<Omit<ImagenExistente, 'url'>>>()
        if (errorImagenes) throw errorImagenes
        imagenes = await firmarImagenes(supabaseClient, filas ?? [])
      }
      if (peticion === ultimaPeticion.current) setCarga({ producto: data, costo, calculo, imagenes, empresaIds, categoriaId: data?.categoria_id ?? '', alicuotaId: data?.alicuota_iva_id ?? SIN_ALICUOTA_PRODUCTO, disponibilidad, relacionados, variantes })
    } catch (error) {
      console.error('No pudimos cargar el producto.', error)
      if (peticion === ultimaPeticion.current) setHayError(true)
    }
  }, [id, veCosto])

  useEffect(() => {
    if (!verificandoPermiso && !cargandoRentabilidad && nivel !== null) {
      void cargar()
    }
  }, [cargar, verificandoPermiso, cargandoRentabilidad, nivel])

  const producto = carga?.producto ?? null
  const editaCosto = nivelRentabilidad === 'edicion'

  const aplicarImagenes = async (cambios: CambiosImagenes, existentes: readonly ImagenExistente[]) => {
    if (!producto || !hayCambiosImagenes(cambios)) return { fallidas: [], noEliminadas: [], errores: [] }
    try {
      return await aplicarCambiosImagenes(supabaseClient, {
        organizacionId: producto.organizacion_id,
        productoId: producto.id,
        existentes,
        cambios,
      })
    } catch (error) {
      // Los datos ya se guardaron: una excepción acá no debe verse como «no se guardó».
      console.error('No pudimos aplicar los cambios de imágenes.', error)
      return { fallidas: cambios.nuevas, noEliminadas: cambios.eliminadas, errores: ['No pudimos guardar los cambios de imágenes. Probá de nuevo.'] }
    }
  }

  const guardar = async (formulario: DatosFormulario, imagenes: CambiosImagenes, empresaIds: string[], categoriaId: string | null, alicuotaId: string | null, relacionadosIds: string[], variantes: FilaVariante[], calculo: Record<string, unknown> | null) => {
    if (!producto) return
    // Si solo cambian imágenes o empresas no se llama a la RPC: evita subir `updated_at`, un evento
    // «producto actualizado» sin cambio real y un conflicto de bloqueo optimista falso.
    const inicial = aFormulario(producto, carga?.costo ?? null)
    const hayCambios = (Object.keys(inicial) as Array<keyof DatosFormulario>).some((campo) => inicial[campo] !== formulario[campo])
    // Precio calculado (MSF-1074): parámetros distintos de los que se leyeron al abrir la ficha.
    const calculoInicial = aParametrosCalculo(aCalculoFormulario(carga?.calculo ?? null))
    const propios = (c: Record<string, unknown> | null) => (c ? [c.modo, c.descuento_compra_pct, c.gastos_adicionales, c.margen_pct] : [])
    const cambioCalculo = calculo !== null && JSON.stringify(propios(calculo)) !== JSON.stringify(propios(calculoInicial))
    // Con la tarjeta activa, cambiar el costo también se guarda por el cálculo: así el historial lo registra siempre.
    const cambioCosto = calculo !== null && inicial.costo !== formulario.costo
    const cambioEmpresas = empresasCambiaron(empresaIds, carga?.empresaIds ?? [])
    const cambioCategoria = (categoriaId ?? '') !== (carga?.categoriaId ?? '')
    const cambioAlicuota = (alicuotaId ?? SIN_ALICUOTA_PRODUCTO) !== (carga?.alicuotaId ?? SIN_ALICUOTA_PRODUCTO)
    const cambioRelacionados = carga?.relacionados != null && relacionadosCambiaron(relacionadosIds, carga.relacionados.map((r) => r.id))
    const cambioVariantes = carga?.variantes != null && variantesCambiaron(variantes, carga.variantes)
    // Aviso de margen mínimo (D18): solo con `rentabilidad` y solo si el guardado cambia precio, costo o mínimo. Antes de
    // guardar nada; «Volver» corta todo sin error. Nunca bloquea: ante cualquier fallo de la consulta se guarda igual.
    let confirmoBajoMinimo = false
    if (veCosto && cambiaPrecioCostoOMinimo(inicial, formulario)) {
      const parametrosAviso = aParametrosAviso(formulario, { productoId: producto.id, conCosto: editaCosto })
      if (parametrosAviso) {
        const resultado = await avisoBajoMinimo.confirmar(async () => {
          const avisos = await previsualizarMargenMinimo(supabaseClient, parametrosAviso)
          return avisos.length > 0 ? { tipo: 'productos', avisos } : null
        })
        if (!resultado.continuar) throw new GuardadoCancelado()
        confirmoBajoMinimo = resultado.confirmo
      }
    }
    // Variantes (F-CAT-15) primero: un código repetido se ve en su campo con el formulario intacto y sin dejar el
    // producto a medias; con el `updated_at` leído al abrir la ficha (bloqueo optimista). Reenviar es idempotente.
    if (cambioVariantes) {
      try {
        await guardarVariantes(supabaseClient, producto.id, producto.updated_at, variantes, nivelStock === 'edicion', carga?.variantes ?? undefined)
      } catch (errorVariantes) {
        throw new ErrorGuardarVariantes(errorVariantes)
      }
    }
    if (hayCambios || cambioCalculo || !(hayCambiosImagenes(imagenes) || cambioEmpresas || cambioCategoria || cambioAlicuota || cambioRelacionados || cambioVariantes)) {
      const parametros = aParametrosActualizar(formulario, { conCosto: editaCosto, id: producto.id, actualizadoEn: producto.updated_at, confirmoBajoMinimo, calculo: cambioCalculo || cambioCosto || calculo?.modo === 'calculado' ? calculo : null })
      const { error } = await supabaseClient.rpc('actualizar_producto', parametros)
      if (error) {
        throw error
      }
    }
    // El código web tiene su propia RPC (MSF-1106) y va después de actualizar_producto: ambas tocan `updated_at`.
    let codigoWebSinGuardar: string | null = null
    if (formulario.codigo_web.trim() !== inicial.codigo_web.trim()) {
      try {
        await guardarCodigoWeb(supabaseClient, producto.id, formulario.codigo_web)
      } catch (error) {
        console.error('No pudimos guardar el código web.', error)
        codigoWebSinGuardar = formulario.codigo_web
      }
    }
    setCodigoWebPendiente(codigoWebSinGuardar)
    setErrorCodigoWeb(null)
    // Los datos ya quedaron guardados: un fallo de empresas o de imágenes no los revierte, se ofrece reintentar.
    let sinGuardar: string[] | null = null
    if (cambioEmpresas) {
      try {
        await definirEmpresasProducto(supabaseClient, producto.id, empresaIds)
      } catch (error) {
        console.error('No pudimos guardar las empresas del producto.', error)
        sinGuardar = empresaIds
      }
    }
    setEmpresasPendientes(sinGuardar)
    setErrorEmpresas(null)
    let categoriaSinGuardar: string | null = null
    if (cambioCategoria) {
      try {
        await asignarCategoriaProducto(supabaseClient, producto.id, categoriaId)
      } catch (error) {
        console.error('No pudimos asignar la categoría del producto.', error)
        categoriaSinGuardar = categoriaId ?? ''
      }
    }
    setCategoriaPendiente(categoriaSinGuardar)
    setErrorCategoria(null)
    let alicuotaSinGuardar: { id: string | null } | null = null
    if (cambioAlicuota) {
      try {
        await asignarAlicuotaProducto(supabaseClient, producto.id, alicuotaId)
      } catch (error) {
        console.error('No pudimos asignar el IVA del producto.', error)
        alicuotaSinGuardar = { id: alicuotaId }
      }
    }
    setAlicuotaPendiente(alicuotaSinGuardar)
    setErrorAlicuota(null)
    let relacionadosSinGuardar: string[] | null = null
    if (cambioRelacionados) {
      try {
        await guardarRelacionados(supabaseClient, producto.id, relacionadosIds)
      } catch (error) {
        console.error('No pudimos guardar los productos relacionados.', error)
        relacionadosSinGuardar = relacionadosIds
      }
    }
    setRelacionadosPendientes(relacionadosSinGuardar)
    setErrorRelacionados(null)
    const resultado = await aplicarImagenes(imagenes, carga?.imagenes ?? [])
    setPendientes(resultado.errores.length > 0 ? resultado : null)
    setGuardado(formulario.nombre.trim())
    onGuardado?.()
  }

  const reintentarEmpresas = async () => {
    if (!producto || !empresasPendientes) return
    setReintentando(true)
    setErrorEmpresas(null)
    try {
      await definirEmpresasProducto(supabaseClient, producto.id, empresasPendientes)
      setEmpresasPendientes(null)
    } catch (error) {
      console.error('No pudimos reintentar guardar las empresas del producto.', error)
      setErrorEmpresas('No pudimos guardar las empresas. Probá de nuevo.')
    } finally {
      setReintentando(false)
    }
  }

  const reintentarRelacionados = async () => {
    if (!producto || !relacionadosPendientes) return
    setReintentando(true)
    setErrorRelacionados(null)
    try {
      await guardarRelacionados(supabaseClient, producto.id, relacionadosPendientes)
      setRelacionadosPendientes(null)
    } catch (error) {
      setErrorRelacionados(mensajeErrorRelacionados(error))
    } finally {
      setReintentando(false)
    }
  }

  const reintentarCodigoWeb = async () => {
    if (!producto || codigoWebPendiente === null) return
    setReintentando(true)
    setErrorCodigoWeb(null)
    try {
      await guardarCodigoWeb(supabaseClient, producto.id, codigoWebPendiente)
      setCodigoWebPendiente(null)
    } catch (error) {
      console.error('No pudimos reintentar guardar el código web.', error)
      setErrorCodigoWeb('No pudimos guardar el código web. Probá de nuevo.')
    } finally {
      setReintentando(false)
    }
  }

  const reintentarCategoria = async () => {
    if (!producto || categoriaPendiente === null || categoriaPendiente === undefined) return
    setReintentando(true)
    setErrorCategoria(null)
    try {
      await asignarCategoriaProducto(supabaseClient, producto.id, categoriaPendiente === '' ? null : categoriaPendiente)
      setCategoriaPendiente(null)
    } catch (error) {
      console.error('No pudimos reintentar asignar la categoría del producto.', error)
      setErrorCategoria('No pudimos asignar la categoría. Probá de nuevo.')
    } finally {
      setReintentando(false)
    }
  }

  const reintentarAlicuota = async () => {
    if (!producto || !alicuotaPendiente) return
    setReintentando(true)
    setErrorAlicuota(null)
    try {
      await asignarAlicuotaProducto(supabaseClient, producto.id, alicuotaPendiente.id)
      setAlicuotaPendiente(null)
    } catch (error) {
      console.error('No pudimos reintentar asignar el IVA del producto.', error)
      setErrorAlicuota(mensajeErrorIva(error, 'No pudimos asignar el IVA. Probá de nuevo.'))
    } finally {
      setReintentando(false)
    }
  }

  const reintentar = async () => {
    if (!pendientes) return
    setReintentando(true)
    try {
      // Tras los fallos parciales las posiciones cambiaron: se vuelven a leer antes de reintentar.
      const { data: filas, error } = await supabaseClient
        .schema('dominio')
        .from('producto_imagenes')
        .select('id, posicion, ruta')
        .eq('producto_id', producto?.id ?? '')
        .returns<Array<Omit<ImagenExistente, 'url'>>>()
      if (error) throw error
      const existentes = (filas ?? []).map((fila) => ({ ...fila, url: null }))
      setPendientes(await aplicarImagenes({ nuevas: pendientes.fallidas, eliminadas: pendientes.noEliminadas }, existentes))
    } catch (error) {
      console.error('No pudimos reintentar la subida de imágenes.', error)
      setPendientes({ ...pendientes, errores: [...pendientes.errores, 'No pudimos reintentar la subida. Probá de nuevo.'] })
    } finally {
      setReintentando(false)
    }
  }

  return (
    <>
        {verificandoPermiso || cargandoRentabilidad || nivel === null || (!carga && !hayError) ? (
          <EstadoCargaPagina />
        ) : hayError ? (
          <EstadoError descripcion="No pudimos cargar el producto." reintentar={() => void cargar()} />
        ) : guardado !== null ? (
          <Stack spacing={2}>
            <EstadoExito
              titulo="Producto guardado"
              descripcion={`Los cambios de ${guardado} quedaron guardados.`}
              accion={
                <Stack direction="row" spacing={1}>
                  <Button
                    color="inherit"
                    onClick={() => {
                      setGuardado(null)
                      void cargar()
                    }}
                  >
                    Seguir editando
                  </Button>
                  <Button color="inherit" onClick={onCancelar}>{etiquetaSalir}</Button>
                </Stack>
              }
            />
            {empresasPendientes ? (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={() => void reintentarEmpresas()} disabled={reintentando}>
                    {reintentando ? 'Reintentando…' : 'Reintentar empresas'}
                  </Button>
                }
              >
                <strong>Los datos se guardaron, pero no pudimos guardar las empresas que lo venden.</strong>
                {errorEmpresas ? <Box component="span" sx={{ display: 'block' }}>{errorEmpresas}</Box> : null}
              </Alert>
            ) : null}
            {relacionadosPendientes ? (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={() => void reintentarRelacionados()} disabled={reintentando}>
                    {reintentando ? 'Reintentando…' : 'Reintentar relacionados'}
                  </Button>
                }
              >
                <strong>Los datos se guardaron, pero no pudimos guardar los productos relacionados.</strong>
                {errorRelacionados ? <Box component="span" sx={{ display: 'block' }}>{errorRelacionados}</Box> : null}
              </Alert>
            ) : null}
            {codigoWebPendiente !== null ? (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={() => void reintentarCodigoWeb()} disabled={reintentando}>
                    {reintentando ? 'Reintentando…' : 'Reintentar código web'}
                  </Button>
                }
              >
                <strong>Los datos se guardaron, pero no pudimos guardar el código web.</strong>
                {errorCodigoWeb ? <Box component="span" sx={{ display: 'block' }}>{errorCodigoWeb}</Box> : null}
              </Alert>
            ) : null}
            {categoriaPendiente !== null && categoriaPendiente !== undefined ? (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={() => void reintentarCategoria()} disabled={reintentando}>
                    {reintentando ? 'Reintentando…' : 'Reintentar categoría'}
                  </Button>
                }
              >
                <strong>Los datos se guardaron, pero no pudimos guardar la categoría.</strong>
                {errorCategoria ? <Box component="span" sx={{ display: 'block' }}>{errorCategoria}</Box> : null}
              </Alert>
            ) : null}
            {alicuotaPendiente ? (
              <Alert
                severity="warning"
                action={
                  <Button color="inherit" size="small" onClick={() => void reintentarAlicuota()} disabled={reintentando}>
                    {reintentando ? 'Reintentando…' : 'Reintentar IVA'}
                  </Button>
                }
              >
                <strong>Los datos se guardaron, pero no pudimos guardar el IVA.</strong>
                {errorAlicuota ? <Box component="span" sx={{ display: 'block' }}>{errorAlicuota}</Box> : null}
              </Alert>
            ) : null}
            {pendientes ? (
              <Alert
                severity="warning"
                action={
                  pendientes.fallidas.length + pendientes.noEliminadas.length > 0 ? (
                    <Button color="inherit" size="small" onClick={() => void reintentar()} disabled={reintentando}>
                      {reintentando ? 'Reintentando…' : 'Reintentar'}
                    </Button>
                  ) : undefined
                }
              >
                <strong>Los datos se guardaron, pero hubo problemas con las imágenes:</strong>
                <Stack component="ul" sx={{ m: 0, pl: 2 }}>
                  {pendientes.errores.map((mensaje) => <li key={mensaje}>{mensaje}</li>)}
                </Stack>
              </Alert>
            ) : null}
          </Stack>
        ) : !producto ? (
          <EstadoError titulo="Producto no encontrado" descripcion="No existe o no pertenece a tu organización." />
        ) : (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <Chip size="small" color={producto.activo ? 'success' : 'default'} label={producto.activo ? 'Activo' : 'Inactivo'} />
              {nivel === 'edicion' ? (
                <CambiarEstadoProducto
                  id={producto.id}
                  nombre={producto.nombre}
                  activo={producto.activo}
                  onCambiado={() => void cargar()}
                  onError={setErrorEstado}
                />
              ) : null}
              {nivel === 'edicion' ? (
                <Typography variant="caption" color="text.secondary">
                  Guardá tus cambios antes de cambiar el estado: al cambiarlo se recarga la ficha.
                </Typography>
              ) : null}
            </Stack>
            {errorEstado ? <Alert severity="error">{errorEstado}</Alert> : null}
          <ConfirmacionBajoMinimo control={avisoBajoMinimo} />
          <FormularioProducto
            key={`${producto.id}:${producto.updated_at}`}
            inicial={aFormulario(producto, carga?.costo ?? null)}
            imagenesExistentes={carga?.imagenes ?? []}
            empresasIniciales={carga?.empresaIds ?? []}
            categoriaInicial={carga?.categoriaId ?? ''}
            alicuotaInicial={carga?.alicuotaId ?? SIN_ALICUOTA_PRODUCTO}
            disponibilidadActual={carga?.disponibilidad ?? null}
            productoId={producto.id}
            relacionadosIniciales={carga?.relacionados ?? []}
            errorRelacionados={carga?.relacionados === null}
            variantesIniciales={carga?.variantes ?? []}
            errorVariantes={carga?.variantes === null}
            verStock={nivelStock === 'lectura' || nivelStock === 'edicion'}
            editarStock={nivelStock === 'edicion'}
            conCosto={veCosto}
            costoEditable={editaCosto}
            calculoInicial={editaCosto ? aCalculoFormulario(carga?.calculo ?? null) : undefined}
            soloLectura={nivel !== 'edicion'}
            etiquetaGuardar="Guardar cambios"
            rutaCancelar="/productos"
            onCancelar={onCancelar}
            onGuardar={guardar}
            onRecargar={() => void cargar()}
          />
          <ProveedoresDelProducto
            key={producto.id}
            productoId={producto.id}
            moneda={producto.moneda}
            puedeEditar={nivel === 'edicion'}
            veCosto={veCosto}
            editaCosto={editaCosto}
            onCambiado={() => void cargar()}
          />
          <PrecioPropioEmpresas key={producto.id} productoId={producto.id} empresaIds={carga?.empresaIds ?? []} soloLectura={nivel !== 'edicion'} conAvisoBajoMinimo={veCosto} />
          </Stack>
        )}
    </>
  )
}

export function ProductoEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <Box>
      <EncabezadoPagina titulo="Editar producto" contexto={<ContextoOrganizacionActiva />} />
      <ContenedorSeccion>
        <EdicionProducto id={id} onCancelar={() => navigate('/productos')} />
      </ContenedorSeccion>
    </Box>
  )
}
