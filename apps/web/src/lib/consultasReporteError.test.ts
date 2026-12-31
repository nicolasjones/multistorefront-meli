import { describe, expect, it } from 'vitest'
import { ETIQUETA_ORIGEN_CONSULTA } from './consultas'
import { repartirContacto } from './contactos'
import { enlaceRespuesta } from './responderConsulta'
import { resolverVariables } from './respuestasRapidas'
import { armarTextoInicial } from './textoInicialConsulta'

// MSF-1092 (CA-203): un reporte de error puede venir sin nombre ni contacto; nada del panel que lee esos campos puede romperse.
const reporte = { nombre: null, contacto: null, empresa_nombre: 'San Javucho', producto_nombre: null, origen: 'error' as const }

describe('consultas con origen error y sin nombre ni contacto', () => {
  it('el origen se rotula «Error reportado»', () => {
    expect(ETIQUETA_ORIGEN_CONSULTA.error).toBe('Error reportado')
  })

  it('no ofrece «Responder por»: sin contacto no hay enlace', () => {
    expect(enlaceRespuesta(reporte)).toBeNull()
    expect(enlaceRespuesta({ ...reporte, contacto: '   ' })).toBeNull()
  })

  it('con contacto sí ofrece enlace aunque falte el nombre', () => {
    expect(enlaceRespuesta({ ...reporte, contacto: 'ana@ejemplo.com' })?.via).toBe('correo')
  })

  it('el texto inicial y las variables toleran el nombre nulo', () => {
    expect(armarTextoInicial(reporte).cuerpo.startsWith('Hola,')).toBe(true)
    expect(resolverVariables('Hola {nombre}, gracias', reporte)).not.toContain('null')
  })

  it('repartirContacto tolera nulo', () => {
    expect(repartirContacto(null)).toEqual({ correo: '', telefono: '' })
  })
})
