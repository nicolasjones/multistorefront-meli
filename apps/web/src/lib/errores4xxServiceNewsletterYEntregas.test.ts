import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabaseClient: { rpc: vi.fn(), from: vi.fn() } }))

import { mensajeDeAvisar, mensajeDeAvisarWhatsapp, mensajeDeCargarAvisos } from './reparacionAvisos'
import { mensajeDeErrorEnlace } from './enlaceConsulta'
import { mensajeDeErrorItem, MENSAJE_SOLO_LECTURA } from './reparacionItems'
import { mensajeDeErrorAdjunto } from './reparacionAdjuntos'
import { mensajeDeErrorComisiones } from './comisiones'

// Decimosexta ola (MSF-599): el servidor contesta `PT404` (404) donde antes contestaba `P0002` y `PT409` (409) donde antes contestaba
// `55000`. Migración y despliegue de la web no son simultáneos: el cliente muestra lo mismo con los dos códigos.
const NO_EXISTE = ['P0002', 'PT404']
const ESTADO = ['55000', 'PT409']

describe('decimosexta ola: el código viejo y el nuevo se tratan igual', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it.each(ESTADO)('aviso al cliente (%s): la reparación está anulada', (code) => {
    expect(mensajeDeAvisar({ code, message: 'texto crudo' })).toBe('La reparación está anulada: no se puede avisar al cliente.')
    expect(mensajeDeAvisarWhatsapp({ code, message: 'texto crudo' })).toBe('La reparación está anulada: no se puede avisar al cliente.')
  })

  it.each(NO_EXISTE)('avisos de una reparación (%s): la reparación ya no existe', (code) => {
    expect(mensajeDeCargarAvisos({ code })).toBe('Esa reparación no existe o no pertenece a tu organización.')
  })

  it.each(NO_EXISTE)('enlace de seguimiento (%s): la reparación ya no existe', (code) => {
    expect(mensajeDeErrorEnlace({ code, message: 'texto crudo' }, 'No pudimos.')).toBe(
      'Esa reparación ya no existe o no tenés acceso a su tienda. Volvé al listado.',
    )
  })

  it.each(NO_EXISTE)('ítems de reparaciones (%s): ya no existe', (code) => {
    expect(mensajeDeErrorItem({ code, message: 'texto crudo' }, 'No pudimos.')).toBe('La reparación o el ítem ya no existe. Recargá la página.')
  })

  it.each(ESTADO)('ítems de reparaciones (%s): la reparación es de solo lectura', (code) => {
    expect(mensajeDeErrorItem({ code, message: 'texto crudo' }, 'No pudimos.')).toBe(MENSAJE_SOLO_LECTURA)
  })

  it.each(NO_EXISTE)('adjuntos de reparaciones (%s): ya no existe', (code) => {
    expect(mensajeDeErrorAdjunto({ code, message: 'texto crudo' }, 'No pudimos.')).toBe('Esa reparación o esa foto ya no existe. Recargá la página.')
  })

  it.each(ESTADO)('adjuntos de reparaciones (%s): la reparación está anulada', (code) => {
    expect(mensajeDeErrorAdjunto({ code, message: 'texto crudo' }, 'No pudimos.')).toBe('La reparación está anulada: las fotos son de solo lectura.')
  })

  it.each(ESTADO)('reparto de comisión (%s): la reparación está anulada', (code) => {
    expect(mensajeDeErrorComisiones({ code, message: 'texto crudo' }, 'No pudimos.')).toBe('La reparación está anulada: no se puede cambiar el reparto.')
  })
})
