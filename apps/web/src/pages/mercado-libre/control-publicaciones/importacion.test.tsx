import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Importar y exportar (F-MLP-11): los hooks y el diálogo corren REALES; solo se simulan las RPC, la lectura del .xlsx, la descarga, las
// empresas accesibles y el permiso.
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), useEmpresasAccesibles: vi.fn(), useNivelSeccion: vi.fn(), readSheet: vi.fn(), descargar: vi.fn(),
}))
vi.mock('../../../lib/supabase', () => ({ supabaseClient: { rpc: mocks.rpc } }))
vi.mock('../../../hooks/useEmpresasAccesibles', () => ({ useEmpresasAccesibles: mocks.useEmpresasAccesibles }))
vi.mock('../../../hooks/useNivelSeccion', () => ({ useNivelSeccion: mocks.useNivelSeccion }))
vi.mock('../../../hooks/useImagenesProductos', () => ({ useImagenesProductos: () => new Map() }))
vi.mock('../../../hooks/useBuscadorCatalogo', () => ({
  useBuscadorCatalogo: () => ({ opciones: [], truncado: false, error: false, cargando: false, buscar: vi.fn() }),
}))
vi.mock('../../../components/pagina/ContextoOrganizacionActiva', () => ({ ContextoOrganizacionActiva: () => <span>Organización: Uno</span> }))
vi.mock('read-excel-file/browser', () => ({ readSheet: mocks.readSheet }))
vi.mock('write-excel-file/browser', () => ({ default: () => ({ toBlob: async () => new Blob(['x']) }) }))
vi.mock('../../../lib/exportarClientes', async (original) => ({ ...(await original<object>()), descargarArchivo: mocks.descargar }))

import { ControlPublicaciones } from './index'

const EMPRESAS = [
  { id: 'e1', nombre: 'Tienda Uno', esActiva: true },
  { id: 'e2', nombre: 'Tienda Dos', esActiva: false },
]
const ENCABEZADO = ['Fecha', 'Producto', 'SKU', 'Acción', 'Cuenta', 'Cantidad', 'Suma stock', 'Estado', 'N.º o enlace', 'Cargó']
const HOJA = [
  ENCABEZADO,
  ['2026-12-01', 'Zapato', 'P-1', 'Subida', 'M1', 2, 'No', 'Revisar', 'MLA123', ''],
  ['2026-12-02', 'Inexistente', 'NOPE', 'Subida', 'M1', 1, 'No', 'Revisar', '', ''],
]
const VISTA = {
  filas: [{ indice: 1, resultado: 'valida', motivo: null }, { indice: 2, resultado: 'error', motivo: 'Producto no encontrado' }],
  validas: 1, existen: 0, errores: 1, cuentas_nuevas: 1,
}

const activar = (empresaActivaId: string) => {
  mocks.useEmpresasAccesibles.mockReturnValue({
    empresas: EMPRESAS.map((e) => ({ ...e, esActiva: e.id === empresaActivaId })), empresaActivaId, isLoading: false, isError: false,
  })
}
const vista = () => (
  <MemoryRouter>
    <ControlPublicaciones />
  </MemoryRouter>
)
const llamadasA = (nombre: string) => mocks.rpc.mock.calls.filter(([n]) => n === nombre).map(([, a]) => a as Record<string, unknown>)
const subir = async () => {
  const entrada = await screen.findByLabelText('Archivo .xlsx a importar')
  fireEvent.change(entrada, { target: { files: [new File([new Uint8Array(10)], 'planilla.xlsx')] } })
}

const FILA_EXPORTADA = {
  id: 'x', empresa_id: 'e1', empresa_nombre: 'Tienda Uno', fecha: '2026-12-30', producto_id: 'p', producto_nombre: 'Zapato', producto_sku: 'P-1',
  cuenta_id: 'c1', cuenta_nombre: 'M1', accion: 'Subida', cantidad: 1, suma_stock: false, estado: 'Publicar', referencia: null,
  cargado_por: 'u1', cargado_por_nombre: 'Ana Admin', created_at: '2026-12-30T09:00:00Z', updated_at: '2026-12-30T10:00:00Z',
}

describe('control de publicaciones: importar y exportar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'edicion', isLoading: false })
    mocks.readSheet.mockResolvedValue(HOJA)
    mocks.rpc.mockImplementation(async (nombre: string) => {
      if (nombre === 'validar_importacion_control') return { data: VISTA, error: null }
      if (nombre === 'importar_publicaciones_control') return { data: { cargadas: 1, ya_existian: 0, con_error: 1, errores: [{ indice: 2, motivo: 'Producto no encontrado' }] }, error: null }
      if (nombre === 'exportar_publicaciones_control') return { data: [FILA_EXPORTADA], error: null }
      if (nombre === 'listar_publicaciones_control') return { data: [], error: null }
      if (nombre === 'contar_publicaciones_control') return { data: 0, error: null }
      if (nombre === 'personas_control_publicaciones') return { data: [], error: null }
      if (nombre === 'sugerir_cuentas_control') return { data: [], error: null }
      return { data: null, error: null }
    })
  })

  it('muestra la vista previa (válidas, errores con su motivo, cuentas nuevas) y NO carga nada hasta confirmar', async () => {
    activar('e1')
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    expect(await within(dialogo).findByText(/1 fila válida · 0 ya existen · 1 con error/)).toBeInTheDocument()
    expect(within(dialogo).getByText('Se crearán 1 cuenta nueva.')).toBeInTheDocument()
    const errores = within(dialogo).getByRole('table', { name: 'Filas con error' })
    expect(within(errores).getByText('Producto no encontrado')).toBeInTheDocument()
    expect(within(errores).getByText('3')).toBeInTheDocument() // la fila de la hoja, no la posición
    expect(llamadasA('validar_importacion_control')[0]).toMatchObject({ p_empresa: 'e1' })
    expect(llamadasA('importar_publicaciones_control')).toHaveLength(0)
  })

  it('importa también bajo StrictMode (el doble montaje no deja la carga cancelada)', async () => {
    activar('e1')
    render(<StrictMode>{vista()}</StrictMode>)
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    fireEvent.click(await within(dialogo).findByRole('button', { name: 'Importar 1 fila' }))
    expect(await within(dialogo).findByText(/Se cargaron 1 publicación\./)).toBeInTheDocument()
    expect(llamadasA('importar_publicaciones_control')).toHaveLength(1)
  })

  it('al confirmar carga lo válido, muestra el resumen y recarga la lista', async () => {
    activar('e1')
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    const antes = llamadasA('listar_publicaciones_control').length
    fireEvent.click(await within(dialogo).findByRole('button', { name: 'Importar 1 fila' }))
    expect(await within(dialogo).findByText(/Se cargaron 1 publicación\. 0 ya existían y 1 fila tuvo error\./)).toBeInTheDocument()
    expect(llamadasA('importar_publicaciones_control')[0]).toMatchObject({ p_empresa: 'e1' })
    expect(llamadasA('importar_publicaciones_control')[0].p_filas).toHaveLength(2)
    await waitFor(() => expect(llamadasA('listar_publicaciones_control').length).toBeGreaterThan(antes))
  })

  it('con «Todas las tiendas» exige elegir UNA tienda antes de subir el archivo', async () => {
    activar('e1')
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Todas las tiendas' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    expect(within(dialogo).getByText('Elegí la tienda para poder subir el archivo.')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Elegir archivo .xlsx' }).closest('label')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Tienda Dos' }))
    await subir()
    await within(dialogo).findByText(/1 fila válida/)
    expect(llamadasA('validar_importacion_control')[0]).toMatchObject({ p_empresa: 'e2' })
    // Cambiar de tienda invalida la vista previa: hay que volver a revisar antes de cargar.
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Tienda Uno' }))
    expect(within(dialogo).queryByText(/1 fila válida/)).not.toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Importar' })).toBeDisabled()
  })

  it('un archivo que no es .xlsx se rechaza sin llamar a la base', async () => {
    activar('e1')
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    fireEvent.change(await screen.findByLabelText('Archivo .xlsx a importar'), { target: { files: [new File(['a,b'], 'datos.csv')] } })
    expect(await screen.findByText('El archivo debe ser un .xlsx.')).toBeInTheDocument()
    expect(llamadasA('validar_importacion_control')).toHaveLength(0)
  })

  it('el límite por persona se muestra con su texto', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => (n === 'importar_publicaciones_control' ? { data: null, error: { code: '54000' } } : base(n, a)))
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    fireEvent.click(await within(dialogo).findByRole('button', { name: 'Importar 1 fila' }))
    expect(await within(dialogo).findByText('Superaste el límite de importación; reintentá en unos minutos')).toBeInTheDocument()
  })

  it('al cambiar la empresa activa el diálogo se cierra con aviso y no carga nada', async () => {
    activar('e1')
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    await screen.findByText(/1 fila válida/)

    activar('e2')
    rerender(vista())

    expect(screen.queryByRole('dialog', { name: 'Importar Excel' })).not.toBeInTheDocument()
    expect(await screen.findByText('Cambiaste de empresa: cerramos el diálogo sin guardar nada.')).toBeInTheDocument()
    expect(llamadasA('importar_publicaciones_control')).toHaveLength(0)
  })

  it('si cambia la empresa activa mientras se exporta, el archivo no se descarga', async () => {
    activar('e1')
    let soltar: (v: unknown) => void = () => {}
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation((n: string, a: Record<string, unknown>) => (
      n === 'exportar_publicaciones_control' ? new Promise((resolver) => { soltar = resolver }) : base(n, a)))
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar' }))
    await waitFor(() => expect(llamadasA('exportar_publicaciones_control')).toHaveLength(1))
    activar('e2')
    rerender(vista())
    soltar({ data: [], error: null })
    await new Promise((r) => setTimeout(r, 30))
    expect(mocks.descargar).not.toHaveBeenCalled()
    expect(screen.queryByText('Exportación lista: se descargó el archivo.')).not.toBeInTheDocument()
  })

  it('si cambia la empresa activa mientras se importa, no se cargan más tandas ni se avisa en la empresa nueva', async () => {
    activar('e1')
    mocks.readSheet.mockResolvedValue([ENCABEZADO, ...Array.from({ length: 450 }, () => ['2026-12-01', '', 'P-1', 'Subida', 'M1', 1, 'No', 'Revisar', '', ''])])
    const base = mocks.rpc.getMockImplementation()!
    let soltar: (v: unknown) => void = () => {}
    mocks.rpc.mockImplementation((n: string, a: Record<string, unknown>) => {
      if (n === 'validar_importacion_control') return Promise.resolve({ data: { ...VISTA, validas: 450 }, error: null })
      if (n === 'importar_publicaciones_control') return new Promise((resolver) => { soltar = resolver })
      return base(n, a)
    })
    const { rerender } = render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 450 filas' }))
    await waitFor(() => expect(llamadasA('importar_publicaciones_control')).toHaveLength(1))
    activar('e2')
    rerender(vista())
    soltar({ data: { cargadas: 200, ya_existian: 0, con_error: 0, errores: [] }, error: null })
    await new Promise((r) => setTimeout(r, 30))
    expect(llamadasA('importar_publicaciones_control')).toHaveLength(1)
    expect(screen.queryByText(/Importación terminada/)).not.toBeInTheDocument()
  })

  it('si una tanda posterior falla, se muestra lo ya cargado y se recarga la lista', async () => {
    activar('e1')
    mocks.readSheet.mockResolvedValue([ENCABEZADO, ...Array.from({ length: 300 }, () => ['2026-12-01', '', 'P-1', 'Subida', 'M1', 1, 'No', 'Revisar', '', ''])])
    const base = mocks.rpc.getMockImplementation()!
    let llamadas = 0
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => {
      if (n === 'validar_importacion_control') return { data: { ...VISTA, validas: 300 }, error: null }
      if (n === 'importar_publicaciones_control') {
        llamadas += 1
        return llamadas === 1 ? { data: { cargadas: 200, ya_existian: 0, con_error: 0, errores: [] }, error: null } : { data: null, error: { code: '54000' } }
      }
      return base(n, a)
    })
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Importar Excel' }))
    await subir()
    const dialogo = await screen.findByRole('dialog', { name: 'Importar Excel' })
    const antes = llamadasA('listar_publicaciones_control').length
    fireEvent.click(await within(dialogo).findByRole('button', { name: 'Importar 300 filas' }))
    expect(await within(dialogo).findByText(/Se cargaron 200 publicaciones/)).toBeInTheDocument()
    expect(within(dialogo).getByText(/Superaste el límite de importación/)).toBeInTheDocument()
    await waitFor(() => expect(llamadasA('listar_publicaciones_control').length).toBeGreaterThan(antes))
  })

  it('Exportar baja todo el filtro del Registro (estado incluido) y avisa', async () => {
    activar('e1')
    render(vista())
        fireEvent.click(within(await screen.findByRole('group', { name: 'Estado' })).getByRole('button', { name: 'Publicar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
    expect(await screen.findByText('Exportación lista: se descargó el archivo.')).toBeInTheDocument()
    expect(llamadasA('exportar_publicaciones_control')[0]).toMatchObject({ p_empresa: 'e1', p_estado: 'Publicar', p_limite: 1000 })
    expect(mocks.descargar).toHaveBeenCalledTimes(1)
    expect(mocks.descargar.mock.calls[0][1]).toMatch(/^control-publicaciones-\d{4}-\d{2}-\d{2}\.xlsx$/)
  })

  it('un error al exportar se muestra y no descarga nada', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => (n === 'exportar_publicaciones_control' ? { data: null, error: { code: 'XX000' } } : base(n, a)))
    render(vista())
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar' }))
    expect(await screen.findByText('No pudimos exportar las publicaciones. Intentá de nuevo.')).toBeInTheDocument()
    expect(mocks.descargar).not.toHaveBeenCalled()
  })

  it('con solo lectura se puede exportar pero no importar ni registrar', async () => {
    mocks.useNivelSeccion.mockReturnValue({ nivel: 'lectura', isLoading: false })
    activar('e1')
    render(vista())
    expect(await screen.findByRole('button', { name: 'Exportar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Importar Excel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Registrar publicación' })).not.toBeInTheDocument()
  })

  it('si el Registro no tiene filas con esos filtros, no descarga y lo avisa', async () => {
    activar('e1')
    const base = mocks.rpc.getMockImplementation()!
    mocks.rpc.mockImplementation(async (n: string, a: Record<string, unknown>) => (n === 'exportar_publicaciones_control' ? { data: [], error: null } : base(n, a)))
    render(vista())
    fireEvent.click(await screen.findByRole('tab', { name: 'Historial' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
    expect(await screen.findByText('No se descargó nada: el Registro no tiene publicaciones con esos filtros.')).toBeInTheDocument()
    expect(mocks.descargar).not.toHaveBeenCalled()
  })

  it('desde el Historial, «Exportar» baja el Registro con los filtros que se ven, sin Estado ni búsqueda', async () => {
    activar('e1')
    render(vista())
    fireEvent.click(within(await screen.findByRole('group', { name: 'Estado' })).getByRole('button', { name: 'Publicar' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Historial' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }))
    expect(await screen.findByText('Exportación lista: se descargó el archivo.')).toBeInTheDocument()
    const llamada = mocks.rpc.mock.calls.find(([n]) => n === 'exportar_publicaciones_control')?.[1]
    expect(llamada).toMatchObject({ p_empresa: 'e1', p_estado: null, p_texto: null })
  })
})
