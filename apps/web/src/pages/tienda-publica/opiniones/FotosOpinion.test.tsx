import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANCHOS_TIENDA, fijarAncho } from '../../../test/ancho'
import { violacionesAxe } from '../../../test/axe'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), schema: vi.fn(), subir: vi.fn(), borrar: vi.fn(), firmar: vi.fn() }))
vi.mock('../../../lib/supabaseTienda', () => ({ supabaseClient: { schema: mocks.schema } }))
vi.mock('../../../lib/tiendaOpinionesFotos', async (original) => ({
  ...(await original<typeof import('../../../lib/tiendaOpinionesFotos')>()),
  jwtDeSesion: async () => 'jwt-de-prueba',
  subirFotoOpinion: mocks.subir,
  borrarFotoOpinion: mocks.borrar,
  firmarFotoOpinion: mocks.firmar,
}))

import { FormularioOpinion, TEXTO_FOTOS_REVISION } from './FormularioOpinion'
import { MisOpiniones } from './MisOpiniones'

const HOST = 'mundojc.localhost'
const P = 'a1000000-0000-4000-8000-000000000001'
const O = '0c000000-0000-4000-8000-000000000001'
const F1 = 'f0000000-0000-4000-8000-000000000001'
const F2 = 'f0000000-0000-4000-8000-000000000002'
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
const foto = (nombre: string, bytes: Uint8Array<ArrayBuffer> = JPG) => new File([bytes], nombre, { type: 'image/jpeg' })
const GUARDADA = { id: O, estado: 'pendiente' as const, puntuacion: 4, comentario: 'Muy buen producto, lo recomiendo' }

const URL_ORIGINAL = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
afterEach(() => { Object.assign(URL, URL_ORIGINAL) })

beforeEach(() => {
  vi.clearAllMocks()
  fijarAncho(1440)
  mocks.schema.mockReturnValue({ rpc: mocks.rpc })
  mocks.rpc.mockImplementation(async (funcion: string) => ({ data: funcion === 'guardar_opinion_por_dominio' ? { estado: 'ok', opinion: GUARDADA } : null, error: null }))
  mocks.firmar.mockResolvedValue('https://almacen.example/firmada')
  mocks.subir.mockResolvedValue({ estado: 'ok', fotoId: F1, orden: 1 })
  mocks.borrar.mockResolvedValue({ estado: 'ok' })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

const montarFormulario = (extra: Partial<React.ComponentProps<typeof FormularioOpinion>> = {}) => {
  const alGuardar = vi.fn()
  const alSinAcceso = vi.fn()
  const vista = render(<FormularioOpinion host={HOST} productoId={P} inicial={{ puntuacion: 4, comentario: 'Muy buen producto, lo recomiendo' }} alGuardar={alGuardar} alSinAcceso={alSinAcceso} {...extra} />)
  return { ...vista, alGuardar, alSinAcceso }
}
const elegir = async (...archivos: File[]) => {
  const entrada = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(entrada, { target: { files: archivos } })
}
const enviar = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar opinión' }))

describe('FormularioOpinion · fotos', () => {
  it('el campo acepta solo JPG, PNG y WebP y permite varias', () => {
    montarFormulario()
    const entrada = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(entrada.accept).toBe('image/jpeg,image/png,image/webp')
    expect(entrada.multiple).toBe(true)
  })

  it('muestra la vista previa y permite quitar antes de enviar', async () => {
    montarFormulario()
    await elegir(foto('mate.jpg'))
    const lista = await screen.findByRole('list', { name: 'Fotos de tu opinión' })
    expect(within(lista).getByText('mate.jpg')).toBeInTheDocument()
    expect(within(lista).getByText('Se sube al enviar')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar mate.jpg' }))
    expect(screen.queryByRole('list', { name: 'Fotos de tu opinión' })).not.toBeInTheDocument()
  })

  it('rechaza por contenido un SVG con extensión jpg y avisa por campo', async () => {
    montarFormulario()
    await elegir(foto('logo.jpg', SVG))
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('logo.jpg: Solo se aceptan fotos JPG, PNG o WebP.')
    expect(screen.queryByRole('list', { name: 'Fotos de tu opinión' })).not.toBeInTheDocument()
  })

  it('con 3 fotos deshabilita agregar y rechaza la cuarta', async () => {
    montarFormulario()
    await elegir(foto('a.jpg'), foto('b.jpg'), foto('c.jpg'), foto('d.jpg'))
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(3))
    expect(screen.getByRole('alert')).toHaveTextContent('d.jpg: Podés adjuntar hasta 3 fotos.')
    expect(screen.getByRole('button', { name: 'Agregar fotos' })).toBeDisabled()
  })

  it('guarda la opinión y sube las fotos con el JWT; termina cuando todas están subidas', async () => {
    const { alGuardar } = montarFormulario()
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    enviar()
    await waitFor(() => expect(alGuardar).toHaveBeenCalledWith(GUARDADA))
    expect(mocks.subir).toHaveBeenCalledWith(HOST, O, expect.any(File), 'jwt-de-prueba')
  })

  it('sin fotos no llama a la función de subida', async () => {
    const { alGuardar } = montarFormulario()
    enviar()
    await waitFor(() => expect(alGuardar).toHaveBeenCalled())
    expect(mocks.subir).not.toHaveBeenCalled()
  })

  it('si una foto falla la opinión queda guardada, se ve el estado de la foto y se puede reintentar', async () => {
    mocks.subir.mockResolvedValueOnce({ estado: 'error' })
    const { alGuardar } = montarFormulario()
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    enviar()
    expect(await screen.findByText('No pudimos subir esta foto. Probá de nuevo.')).toBeInTheDocument()
    expect(alGuardar).not.toHaveBeenCalled()
    expect(screen.getByText(/Tu opinión quedó guardada/)).toBeInTheDocument()
    expect(mocks.rpc.mock.calls.filter(([f]) => f === 'guardar_opinion_por_dominio')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar mate.jpg' }))
    await waitFor(() => expect(alGuardar).toHaveBeenCalledWith(GUARDADA))
    expect(mocks.rpc.mock.calls.filter(([f]) => f === 'guardar_opinion_por_dominio')).toHaveLength(1)
  })

  it('«Seguir sin esas fotos» cierra el formulario con la opinión guardada', async () => {
    mocks.subir.mockResolvedValue({ estado: 'tope' })
    const { alGuardar } = montarFormulario()
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    enviar()
    expect(await screen.findByText('Esta opinión ya tiene 3 fotos.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Seguir sin esas fotos' }))
    expect(alGuardar).toHaveBeenCalledWith(GUARDADA)
  })

  it('una subida sin acceso avisa al contenedor', async () => {
    mocks.subir.mockResolvedValue({ estado: 'sin_acceso' })
    const { alSinAcceso } = montarFormulario()
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    enviar()
    await waitFor(() => expect(alSinAcceso).toHaveBeenCalled())
  })

  it('quitar una foto ya subida de una opinión aceptada la borra y avisa que se revisa de nuevo', async () => {
    montarFormulario({ fotosIniciales: [{ fotoId: F1, orden: 1 }, { fotoId: F2, orden: 2 }], estadoInicial: 'aceptada' })
    expect(screen.queryByText(TEXTO_FOTOS_REVISION)).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    await waitFor(() => expect(mocks.borrar).toHaveBeenCalledWith(HOST, F1, 'jwt-de-prueba'))
    expect(await screen.findByText(TEXTO_FOTOS_REVISION)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar la foto 1' })).not.toBeInTheDocument()
  })

  it('quitar una nueva suelta su vista previa (object URL)', async () => {
    const crear = vi.fn(() => 'blob:vista-1')
    const revocar = vi.fn()
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar })
    // Se restauran en el afterEach de este archivo.
    montarFormulario()
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    fireEvent.click(screen.getByRole('button', { name: 'Quitar mate.jpg' }))
    expect(revocar).toHaveBeenCalledWith('blob:vista-1')
  })

  it('cancelar avisa si se quitaron fotos ya guardadas', async () => {
    const alCancelar = vi.fn()
    montarFormulario({ fotosIniciales: [{ fotoId: F1, orden: 1 }], estadoInicial: 'aceptada', alCancelar })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(alCancelar).toHaveBeenLastCalledWith(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    await waitFor(() => expect(mocks.borrar).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(alCancelar).toHaveBeenLastCalledWith(true)
  })

  it('en una opinión pendiente no muestra el aviso de revisión', async () => {
    montarFormulario({ fotosIniciales: [{ fotoId: F1, orden: 1 }], estadoInicial: 'pendiente' })
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    await waitFor(() => expect(mocks.borrar).toHaveBeenCalled())
    expect(screen.queryByText(TEXTO_FOTOS_REVISION)).not.toBeInTheDocument()
  })

  it('si no se pudo quitar la foto, sigue en la lista y avisa', async () => {
    mocks.borrar.mockResolvedValue({ estado: 'error' })
    montarFormulario({ fotosIniciales: [{ fotoId: F1, orden: 1 }], estadoInicial: 'aceptada' })
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos quitar la foto')
    expect(screen.getByRole('button', { name: 'Quitar la foto 1' })).toBeInTheDocument()
  })

  it.each(ANCHOS_TIENDA)('no tiene violaciones de accesibilidad con fotos a %ipx', async (ancho) => {
    fijarAncho(ancho)
    const { container } = montarFormulario({ fotosIniciales: [{ fotoId: F1, orden: 1 }], estadoInicial: 'aceptada' })
    await elegir(foto('mate.jpg'))
    await screen.findByText('mate.jpg')
    expect(await violacionesAxe(container)).toEqual([])
  })
})

describe('MisOpiniones · fotos', () => {
  const fila = { id: O, producto_id: P, producto_nombre: 'Joystick', puntuacion: 4, comentario: 'Comentario', estado: 'pendiente', motivo_rechazo: null, creada_en: '2027-03-10T10:00:00+00:00', actualizada_en: '2027-03-10T10:00:00+00:00' }
  const montar = () => render(<MemoryRouter><MisOpiniones host={HOST} alSinAcceso={vi.fn()} /></MemoryRouter>)

  it('muestra las fotos propias, también las de una opinión pendiente, pidiendo la URL firmada con la sesión', async () => {
    mocks.rpc.mockResolvedValue({ data: { estado: 'ok', total: 1, siguiente: null, filas: [{ ...fila, fotos: [{ foto_id: F1, orden: 1 }, { foto_id: F2, orden: 2 }] }] }, error: null })
    montar()
    const fotos = await screen.findByRole('list', { name: 'Fotos de mi opinión sobre Joystick' })
    expect(await within(fotos).findAllByRole('img')).toHaveLength(2)
    expect(within(fotos).getByAltText('Foto 2 de la opinión')).toBeInTheDocument()
    expect(mocks.firmar).toHaveBeenCalledWith(HOST, F1, 'jwt-de-prueba')
    expect(mocks.firmar).toHaveBeenCalledWith(HOST, F2, 'jwt-de-prueba')
  })

  it('si el servidor no firma (404) no dibuja la miniatura rota', async () => {
    mocks.firmar.mockResolvedValue(null)
    mocks.rpc.mockResolvedValue({ data: { estado: 'ok', total: 1, siguiente: null, filas: [{ ...fila, fotos: [{ foto_id: F1, orden: 1 }] }] }, error: null })
    montar()
    await screen.findByText('Joystick')
    await waitFor(() => expect(mocks.firmar).toHaveBeenCalled())
    expect(screen.queryByAltText('Foto 1 de la opinión')).not.toBeInTheDocument()
  })

  it('al editar, el formulario recibe las fotos y el estado de la opinión', async () => {
    mocks.rpc.mockResolvedValue({ data: { estado: 'ok', total: 1, siguiente: null, filas: [{ ...fila, estado: 'aceptada', fotos: [{ foto_id: F1, orden: 1 }] }] }, error: null })
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar mi opinión sobre Joystick' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    expect(await screen.findByText(TEXTO_FOTOS_REVISION)).toBeInTheDocument()
  })

  it('quitar una foto y cancelar la edición recarga la lista (no queda «Publicada» con la foto borrada)', async () => {
    const aceptada = { ...fila, estado: 'aceptada', fotos: [{ foto_id: F1, orden: 1 }] }
    const pendiente = { ...fila, estado: 'pendiente', fotos: [] }
    let llamadas = 0
    mocks.rpc.mockImplementation(async () => {
      llamadas += 1
      return { data: { estado: 'ok', total: 1, siguiente: null, filas: [llamadas === 1 ? aceptada : pendiente] }, error: null }
    })
    montar()
    expect(await screen.findByText('Publicada')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Editar mi opinión sobre Joystick' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la foto 1' }))
    await waitFor(() => expect(mocks.borrar).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByText('Pendiente de revisión')).toBeInTheDocument()
    expect(screen.queryByText('Publicada')).not.toBeInTheDocument()
  })

  it.each(ANCHOS_TIENDA)('no tiene violaciones de accesibilidad con fotos a %ipx', async (ancho) => {
    fijarAncho(ancho)
    mocks.rpc.mockResolvedValue({ data: { estado: 'ok', total: 1, siguiente: null, filas: [{ ...fila, fotos: [{ foto_id: F1, orden: 1 }] }] }, error: null })
    const { container } = montar()
    await screen.findByRole('list', { name: 'Fotos de mi opinión sobre Joystick' })
    await screen.findByAltText('Foto 1 de la opinión')
    expect(await violacionesAxe(container)).toEqual([])
  })
})

describe('FotoFirmadaOpinion · cambio de foto', () => {
  it('una respuesta tardía de la foto anterior no pisa la nueva', async () => {
    const { FotoFirmadaOpinion } = await import('./FotoFirmadaOpinion')
    let soltarPrimera: (v: string) => void = () => undefined
    mocks.firmar.mockImplementationOnce(() => new Promise<string>((r) => { soltarPrimera = r }))
    mocks.firmar.mockImplementationOnce(async () => 'https://almacen.example/segunda')
    const { rerender } = render(<FotoFirmadaOpinion host={HOST} fotoId={F1} alt="foto" />)
    rerender(<FotoFirmadaOpinion host={HOST} fotoId={F2} alt="foto" />)
    expect((await screen.findByAltText('foto')).getAttribute('src')).toBe('https://almacen.example/segunda')
    soltarPrimera('https://almacen.example/primera')
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.getByAltText('foto').getAttribute('src')).toBe('https://almacen.example/segunda')
  })
})
