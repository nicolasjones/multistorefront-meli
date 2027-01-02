import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Autocomplete, Box, Button, Stack, TextField, Typography } from '@mui/material'
import { formatearImporteHistorial } from '../../lib/formatoHistorial'
import {
  MENSAJE_ERROR_BUSQUEDA, MINIMO_CARACTERES_BUSQUEDA, PLACEHOLDER_BUSCADOR_MOSTRADOR, ROTULO_BUSCADOR_MOSTRADOR,
  buscarProductosMostrador, esBusquedaPorLector, mensajeSinCoincidencias, type SugerenciaProducto,
} from '../../lib/ventasMostrador'
import { SOLO_LECTORES } from '../base/solo-lectores'
import { MarcaStock } from './MarcaStock'

export type Props = {
  // Tienda de la venta: la búsqueda y el stock son de esa tienda. Al cambiarla se descarta todo lo pendiente.
  empresaId: string | null
  // Un texto de 13 dígitos (lector): escaneo exacto con su cola. Devuelve cuando terminó de procesar.
  onEscanear: (codigo: string) => Promise<void> | void
  // Una sugerencia elegida (o la primera con Enter/«Agregar»).
  onAgregar: (producto: SugerenciaProducto) => Promise<void> | void
  deshabilitado?: boolean
  error?: string | null
}

const RETARDO_MS = 250

// Campo de búsqueda de la venta de mostrador (F-VTA-40). Un texto de 13 dígitos + Enter va por el escaneo exacto
// (el lector USB no espera la lista); cualquier otro texto busca por nombre, código web, SKU o código de barras y
// sugiere hasta 8 productos con su stock y precio. Enter o «Agregar» agregan la primera. Combobox accesible (MUI).
export function BuscadorMostrador({ empresaId, onEscanear, onAgregar, deshabilitado = false, error = null }: Props) {
  const [texto, setTexto] = useState('')
  const [sugerencias, setSugerencias] = useState<SugerenciaProducto[]>([])
  // Texto y tienda a los que corresponden las sugerencias: evita mostrar o agregar resultados de otro texto.
  const [resuelto, setResuelto] = useState<{ texto: string; empresa: string } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  // Cada búsqueda lleva un número: una respuesta vieja (otro texto u otra tienda) se ignora.
  const vigente = useRef(0)
  const temporizador = useRef<number | undefined>(undefined)

  const limpiar = useCallback(() => {
    vigente.current += 1
    setTexto('')
    setSugerencias([])
    setResuelto(null)
    setAbierto(false)
    setErrorBusqueda(null)
  }, [])

  // Cambiar de tienda cierra y limpia las sugerencias y descarta las respuestas en vuelo (Principio VIII).
  useEffect(() => {
    limpiar()
  }, [empresaId, limpiar])

  useEffect(() => {
    if (!deshabilitado) entrada.current?.focus()
  }, [deshabilitado])

  const consultar = useCallback(async (consulta: string): Promise<SugerenciaProducto[] | null> => {
    if (!empresaId) return null
    const numero = ++vigente.current
    const empresa = empresaId
    try {
      const lista = await buscarProductosMostrador(empresa, consulta)
      if (numero !== vigente.current) return null
      setSugerencias(lista)
      setResuelto({ texto: consulta, empresa })
      setErrorBusqueda(null)
      return lista
    } catch (falla) {
      if (numero !== vigente.current) return null
      console.error('No se pudo buscar en el mostrador', falla instanceof Error ? falla.message : falla)
      setSugerencias([])
      setResuelto(null)
      setErrorBusqueda(MENSAJE_ERROR_BUSQUEDA)
      return null
    }
  }, [empresaId])

  // Búsqueda con retardo mientras se escribe (no para los 13 dígitos del lector).
  useEffect(() => {
    const consulta = texto.trim()
    if (consulta.length < MINIMO_CARACTERES_BUSQUEDA || esBusquedaPorLector(consulta)) {
      vigente.current += 1
      setSugerencias([])
      setResuelto(null)
      return
    }
    temporizador.current = window.setTimeout(() => { void consultar(consulta) }, RETARDO_MS)
    return () => window.clearTimeout(temporizador.current)
  }, [texto, consultar])

  async function agregar(producto: SugerenciaProducto) {
    limpiar()
    try {
      await onAgregar(producto)
    } finally {
      entrada.current?.focus()
    }
  }

  // Enter / «Agregar»: 13 dígitos → escaneo exacto; si no, la primera sugerencia (se busca ahora si la lista no es de este texto).
  async function enviar() {
    const consulta = texto.trim()
    if (consulta === '') return
    if (esBusquedaPorLector(consulta)) {
      limpiar()
      try {
        await onEscanear(consulta)
      } finally {
        entrada.current?.focus()
      }
      return
    }
    if (consulta.length < MINIMO_CARACTERES_BUSQUEDA) return
    // La búsqueda con retardo todavía pendiente se cancela: esta consulta la reemplaza y no debe invalidarla otra.
    window.clearTimeout(temporizador.current)
    const lista = resuelto?.texto === consulta && resuelto.empresa === empresaId ? sugerencias : await consultar(consulta)
    if (lista && lista.length > 0) await agregar(lista[0])
    else setAbierto(true)
  }

  function alEnviar(evento: FormEvent) {
    evento.preventDefault()
    void enviar()
  }

  const consulta = texto.trim()
  // Solo se muestran sugerencias del texto actual: mientras se escribe, la lista vieja no queda elegible.
  const actual = resuelto !== null && resuelto.texto === consulta
  const opciones = actual ? sugerencias : []
  const sinCoincidencias = actual && sugerencias.length === 0
  const mostrarLista = abierto && (opciones.length > 0 || sinCoincidencias)
  const ayuda = errorBusqueda ?? error
  // Anuncio para lectores de pantalla (RF-VTA-40-6): cuántas sugerencias hay o que no hay coincidencias.
  const anuncio = resuelto === null || resuelto.texto !== consulta
    ? ''
    : sugerencias.length > 0
      ? `${sugerencias.length} ${sugerencias.length === 1 ? 'producto sugerido' : 'productos sugeridos'}`
      : mensajeSinCoincidencias(consulta)

  return (
    <Stack component="form" direction={{ xs: 'column', sm: 'row' }} spacing={1} onSubmit={alEnviar} noValidate>
      <Autocomplete<SugerenciaProducto, false, false, false>
        fullWidth
        clearOnBlur={false}
        clearOnEscape={false}
        disabled={deshabilitado}
        options={opciones}
        filterOptions={(opciones) => opciones}
        getOptionLabel={(opcion) => opcion.nombre}
        isOptionEqualToValue={(opcion, valor) => opcion.producto_id === valor.producto_id}
        inputValue={texto}
        value={null}
        open={mostrarLista}
        onOpen={() => setAbierto(true)}
        onClose={() => setAbierto(false)}
        onInputChange={(_evento, valor, motivo) => {
          if (motivo === 'input') {
            // Lo que se escribe invalida cualquier búsqueda en vuelo (también la de Enter): no se agrega un producto de un texto viejo.
            vigente.current += 1
            setTexto(valor)
            setAbierto(true)
          } else if (motivo === 'clear') {
            limpiar()
          }
        }}
        onChange={(_evento, valor, motivo) => {
          if (motivo === 'selectOption' && valor) void agregar(valor)
        }}
        noOptionsText={mensajeSinCoincidencias(consulta)}
        onKeyDown={(evento: KeyboardEvent<HTMLDivElement> & { defaultMuiPrevented?: boolean }) => {
          // El lector USB termina con Enter: con 13 dígitos se escanea sin elegir de la lista (D11).
          if (evento.key === 'Enter' && esBusquedaPorLector(texto)) evento.defaultMuiPrevented = true
        }}
        renderOption={(propiedades, opcion) => {
          const { key, ...resto } = propiedades as typeof propiedades & { key: string }
          return (
            <Box component="li" key={key} {...resto} sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography component="span" sx={{ fontWeight: 600 }} display="block">{opcion.nombre}</Typography>
                <Typography component="span" variant="caption" color="text.secondary">
                  {opcion.codigo_web ? `Código web ${opcion.codigo_web}` : 'Sin código web'}{opcion.codigo_barras ? ` · ${opcion.codigo_barras}` : ''}
                </Typography>
              </Box>
              <MarcaStock estado={opcion.estado_stock} disponible={opcion.disponible} />
              <Typography component="span" sx={{ width: 96, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {opcion.precio_con_iva === null ? '—' : formatearImporteHistorial(opcion.precio_con_iva)}
              </Typography>
            </Box>
          )
        }}
        renderInput={(parametros) => (
          <TextField
            {...parametros}
            inputRef={entrada}
            label={ROTULO_BUSCADOR_MOSTRADOR}
            placeholder={PLACEHOLDER_BUSCADOR_MOSTRADOR}
            error={ayuda !== null}
            helperText={ayuda ?? ' '}
            autoFocus
            autoComplete="off"
          />
        )}
      />
      <Box role="status" aria-live="polite" sx={SOLO_LECTORES}>
        {anuncio}
      </Box>
      <Button type="submit" variant="contained" disabled={deshabilitado || texto.trim() === ''} sx={{ alignSelf: { sm: 'flex-start' }, minHeight: 56 }}>
        Agregar
      </Button>
    </Stack>
  )
}
