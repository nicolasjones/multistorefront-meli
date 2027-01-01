import { useCallback, useEffect, useRef, useState } from 'react'
import {
  contarHistorialControl, contarPublicacionesControl, listarHistorialControl, listarPersonasControl, listarPublicacionesControl, productividadControl,
  sugerirCuentasControl, TAMANO_TANDA_CONTROL,
  type CursorControl, type CursorHistorial, type CuentaControl, type EventoHistorial, type FiltrosControl, type FiltrosHistorial, type PersonaControl,
  type FiltrosProductividad, type ProductividadPersona, type PublicacionControl,
} from '../lib/controlPublicaciones'

// Lista con carga infinita por cursor y total (F-MLP-08 Registro, F-MLP-09 Historial). Cambiar cualquier filtro o la empresa reinicia
// la lista desde la primera tanda y descarta lo cargado (Principio VIII); «última petición gana». Con `activo` en falso no consulta
// nada (la pestaña que no se ve no pide datos) y conserva lo cargado.
function useListaControl<T, F, C>(
  filtros: F, activo: boolean, listar: (f: F, cursor: C | null) => Promise<T[]>, contar: (f: F) => Promise<number>, aCursor: (ultima: T) => C,
) {
  const [filas, setFilas] = useState<T[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [hayMas, setHayMas] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [cargandoMas, setCargandoMas] = useState(false)
  const [hayError, setHayError] = useState(false)
  const [errorTanda, setErrorTanda] = useState(false)
  const peticion = useRef(0)
  const ultima = useRef<T | null>(null)
  const claveCargada = useRef<string | null>(null)
  const clave = JSON.stringify(filtros)

  const recargar = useCallback(async () => {
    const f = JSON.parse(clave) as F
    const numero = ++peticion.current
    setCargando(true)
    setHayError(false)
    setErrorTanda(false)
    setCargandoMas(false)
    if (claveCargada.current !== clave) {
      claveCargada.current = clave
      setFilas([])
      setTotal(null)
      setHayMas(false)
      ultima.current = null
    }
    try {
      const [tanda, cantidad] = await Promise.all([listar(f, null), contar(f)])
      if (numero !== peticion.current) return
      setFilas(tanda)
      setTotal(cantidad)
      setHayMas(tanda.length === TAMANO_TANDA_CONTROL)
      ultima.current = tanda[tanda.length - 1] ?? null
    } catch {
      if (numero !== peticion.current) return
      setFilas([])
      setTotal(null)
      setHayMas(false)
      setHayError(true)
    } finally {
      if (numero === peticion.current) setCargando(false)
    }
  }, [clave, listar, contar])

  useEffect(() => {
    if (!activo) return undefined
    void recargar()
    const actual = peticion
    return () => { actual.current += 1 }
  }, [recargar, activo])

  const cargarMas = useCallback(async () => {
    const cursor = ultima.current
    if (!cursor || cargando || cargandoMas) return
    const numero = peticion.current
    setCargandoMas(true)
    setErrorTanda(false)
    try {
      const tanda = await listar(JSON.parse(clave) as F, aCursor(cursor))
      if (numero !== peticion.current) return
      setFilas((actuales) => [...actuales, ...tanda])
      setHayMas(tanda.length === TAMANO_TANDA_CONTROL)
      ultima.current = tanda[tanda.length - 1] ?? cursor
    } catch {
      if (numero !== peticion.current) return
      setErrorTanda(true)
    } finally {
      if (numero === peticion.current) setCargandoMas(false)
    }
  }, [clave, cargando, cargandoMas, listar, aCursor])

  return { filas, total, hayMas, cargando, cargandoMas, hayError, errorTanda, recargar, cargarMas }
}

const cursorRegistro = (p: PublicacionControl): CursorControl => ({ fecha: p.fecha, creado: p.creadoEn, id: p.id })
const cursorHistorial = (e: EventoHistorial): CursorHistorial => ({ creado: e.creadoEn, id: e.id })

// Registro: cursor (fecha desc, creado desc, id desc).
export const useRegistroControl = (filtros: FiltrosControl, activo = true) =>
  useListaControl(filtros, activo, listarPublicacionesControl, contarPublicacionesControl, cursorRegistro)

// Historial: cursor (creado desc, id desc).
export const useHistorialControl = (filtros: FiltrosHistorial, activo = true) =>
  useListaControl(filtros, activo, listarHistorialControl, contarHistorialControl, cursorHistorial)

// Productividad por persona (F-MLP-10): una sola consulta agregada (una fila por persona, sin carga por tandas). Cambiar un filtro o la
// empresa descarta lo mostrado y recalcula; «última petición gana». Con `activo` en falso no consulta nada.
export function useProductividadControl(filtros: FiltrosProductividad, activo = true) {
  const [filas, setFilas] = useState<ProductividadPersona[]>([])
  const [cargando, setCargando] = useState(true)
  const [hayError, setHayError] = useState(false)
  const peticion = useRef(0)
  const claveCargada = useRef<string | null>(null)
  const clave = JSON.stringify(filtros)

  const recargar = useCallback(async () => {
    const numero = ++peticion.current
    setCargando(true)
    setHayError(false)
    if (claveCargada.current !== clave) {
      claveCargada.current = clave
      setFilas([])
    }
    try {
      const resultado = await productividadControl(JSON.parse(clave) as FiltrosProductividad)
      if (numero !== peticion.current) return
      setFilas(resultado)
    } catch {
      if (numero !== peticion.current) return
      setFilas([])
      setHayError(true)
    } finally {
      if (numero === peticion.current) setCargando(false)
    }
  }, [clave])

  useEffect(() => {
    if (!activo) return undefined
    void recargar()
    const actual = peticion
    return () => { actual.current += 1 }
  }, [recargar, activo])

  return { filas, total: hayError || cargando ? null : filas.length, cargando, hayError, recargar }
}

// Opciones de los filtros Persona y Cuenta: salen de los datos reales de la empresa elegida (o de todas las accesibles). Al cambiar
// la empresa se vacían al instante para no ofrecer personas o cuentas de la anterior.
export function useOpcionesFiltroControl(empresaId: string | null, recarga: number, deHistorial = false) {
  const [personas, setPersonas] = useState<PersonaControl[]>([])
  const [cuentas, setCuentas] = useState<CuentaControl[]>([])
  const [claveCargada, setClaveCargada] = useState<string | null>(null)
  const clave = `${empresaId ?? ''}|${recarga}|${deHistorial}`

  useEffect(() => {
    let vigente = true
    Promise.all([listarPersonasControl(empresaId, deHistorial), sugerirCuentasControl(empresaId)])
      .then(([p, c]) => { if (vigente) { setPersonas(p); setCuentas(c); setClaveCargada(clave) } })
      .catch(() => { if (vigente) { setPersonas([]); setCuentas([]); setClaveCargada(clave) } })
    return () => { vigente = false }
  }, [empresaId, recarga, clave, deHistorial])

  const vigente = claveCargada === clave
  return { personas: vigente ? personas : [], cuentas: vigente ? cuentas : [] }
}
