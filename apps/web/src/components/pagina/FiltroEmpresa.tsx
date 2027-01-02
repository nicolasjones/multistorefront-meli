import { useMemo, type ReactNode } from 'react'
import { Autocomplete, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { ListaEnChip } from './ListaEnChip'

export type EmpresaFiltro = { id: string; nombre: string }

type Props = {
  empresas: ReadonlyArray<EmpresaFiltro>
  valor: string | null
  onCambiar: (empresaId: string | null) => void
  etiqueta?: string
  textoAyuda?: ReactNode
  cargando?: boolean
  hayError?: boolean
  ariaLabel?: string
  // «pildoras» (por defecto), «desplegable» (lista con buscador para cuando hay muchas tiendas, pantallas de stock) o
  // «chip» (botón que abre la lista con buscador, con búsqueda en el servidor: «Ver compras de» del ingreso de mercadería).
  variante?: 'pildoras' | 'desplegable' | 'chip'
  // Variante «chip»: nombre de la primera opción, búsqueda y nombre de lo elegido cuando no está en la lista visible.
  etiquetaTodas?: string
  onBuscar?: (texto: string) => void
  nombreElegido?: string
}

const TODAS = 'todas'

// Filtro de empresa/tienda de una pantalla (F-CLI-11, F-CAT-07 y siguientes). Es una única pieza para
// que todas las pantallas usen las mismas píldoras que Cuentas de cobro: «Todas las tiendas» o una
// empresa, con el valor controlado por la pantalla. No cambia la empresa activa de la barra superior.
export function FiltroEmpresa({
  empresas,
  valor,
  onCambiar,
  etiqueta = 'Tienda',
  textoAyuda,
  cargando = false,
  hayError = false,
  ariaLabel = 'Filtrar por tienda',
  variante = 'pildoras',
  etiquetaTodas = 'Todas las tiendas',
  onBuscar,
  nombreElegido,
}: Props) {
  const opciones = useMemo<EmpresaFiltro[]>(() => [{ id: TODAS, nombre: etiquetaTodas }, ...empresas], [empresas, etiquetaTodas])
  const elegida = useMemo(() => opciones.find((o) => o.id === (valor ?? TODAS)) ?? opciones[0], [opciones, valor])
  if (variante === 'chip') {
    // No se oculta al cargar ni sin resultados: la persona puede estar buscando.
    return (
      <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
        <Typography component="span" variant="s">{etiqueta}</Typography>
        <ListaEnChip
          etiqueta={ariaLabel}
          texto={valor === null ? etiquetaTodas : nombreElegido ?? elegida.nombre}
          valorId={valor ?? TODAS}
          opciones={opciones}
          placeholderBusqueda="Buscar"
          onBuscar={onBuscar ?? (() => undefined)}
          onElegir={(o) => onCambiar(o.id === TODAS ? null : o.id)}
          mensajeError={hayError ? 'No pudimos cargar las opciones. Probá de nuevo.' : undefined}
          cargando={cargando}
          ancho={260}
        />
        {textoAyuda ? <Typography component="span" variant="xs">{textoAyuda}</Typography> : null}
      </Stack>
    )
  }
  if (cargando) return null
  if (hayError) {
    return <Typography variant="xs" color="text.secondary">No pudimos cargar las tiendas para filtrar.</Typography>
  }
  if (empresas.length === 0) return null

  if (variante === 'desplegable') {
    return (
      <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
        <Typography component="span" variant="s" sx={{ fontWeight: 600 }}>{etiqueta}</Typography>
        <Autocomplete
          size="small"
          disableClearable
          options={opciones}
          value={elegida}
          getOptionLabel={(o) => o.nombre}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_, nuevo) => onCambiar(nuevo.id === TODAS ? null : nuevo.id)}
          sx={{ minWidth: 240 }}
          renderInput={(params) => <TextField {...params} inputProps={{ ...params.inputProps, 'aria-label': ariaLabel }} />}
        />
        {textoAyuda ? <Typography component="span" variant="s">{textoAyuda}</Typography> : null}
      </Stack>
    )
  }

  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1.25} alignItems="center" useFlexGap flexWrap="wrap">
        <Typography component="span" variant="s" sx={{ fontWeight: 600 }}>{etiqueta}</Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label={ariaLabel}
          value={valor ?? TODAS}
          onChange={(_, nuevo: string | null) => {
            if (nuevo === null) {
              // Volver a tocar «Todas las tiendas» no cambia nada, pero deja el filtro limpio.
              if (valor === null) onCambiar(null)
              return
            }
            onCambiar(nuevo === TODAS ? null : nuevo)
          }}
          sx={{ flexWrap: 'wrap' }}
        >
          <ToggleButton value={TODAS}>Todas las tiendas</ToggleButton>
          {empresas.map((empresa) => (
            <ToggleButton key={empresa.id} value={empresa.id}>{empresa.nombre}</ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>
      {textoAyuda ? <Typography variant="xs">{textoAyuda}</Typography> : null}
    </Stack>
  )
}
