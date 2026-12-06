import { describe, expect, it } from 'vitest'
import { urlPublicaDeStorage } from './urlStorage'

describe('urlPublicaDeStorage', () => {
  it('arma la URL pública de un archivo y codifica cada tramo de la ruta', () => {
    expect(urlPublicaDeStorage('tienda-identidad', 'e1/logo 1.png')).toMatch(/\/storage\/v1\/object\/public\/tienda-identidad\/e1\/logo%201\.png$/)
  })
})
