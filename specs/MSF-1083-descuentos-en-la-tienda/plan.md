# Plan: Descuentos a la vista y pedido simple (MSF-1083)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Un solo lugar para el precio de una línea de la tienda**: `private.precio_tienda_linea` envuelve a `private.precio_referencia_pedido` (que **no cambia de firma**: la fijan tests) y le suma el tramo por total. Con total nulo o sin tramo devuelve exactamente lo mismo que hoy. El presupuesto sigue usando el motor de MSF-1078 (`precio_linea_venta_calculo`), al que solo se le pasa el total. Un **único total** (`private.total_referencia_tienda`) alimenta lista, consulta, cotización y alta.
- **Lo visible lo decide el servidor**: la lista devuelve las etiquetas, el tope y la barra ya armados; la pantalla no calcula descuentos (solo multiplica cantidad × precio en la ficha, de forma informativa).
- **Detrás de banderas que se apagan sin migrar**: `tienda_descuentos_a_la_vista` (F-TDA-29/30) y `tienda_cuenta_desde_pedido` (F-CLI-22), ambas apagadas al crearse y encendidas por SQL, entorno por entorno. El precio por monto lo controla `descuento_total` (MSF-1078).
- **Un PR por historia, en este orden**: F-TDA-29 (ficha y tarjeta) → F-TDA-31 (pedido simple, solo front) → F-TDA-30 (lista y barra; requiere CE-1) → F-CLI-22 (cuenta). Cada PR se mergea solo sin mostrar nada a medias, porque lo nuevo nace apagado.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `tienda_descuentos_vista`, `pedido_ofertas_cuenta` | `dominio` | Datos de negocio de la tienda |
| Columnas `origen` y `privacidad_aceptada_en` de `cuentas_cliente` | `public` | La tabla ya vive ahí (cuenta web, F-CLI-05); no se mueve |
| Filas `tienda_descuentos_a_la_vista` y `tienda_cuenta_desde_pedido` de `banderas_plataforma` | `public` | Tabla de plataforma existente |
| `publico.descuentos_ficha_por_dominio`, `publico.capacidades_pedido_por_dominio` | `publico` | Superficie de la tienda; `publico` sigue **sin tablas** |
| `public.listar_descuentos_vista_tienda`, `public.preparar_cuenta_desde_pedido`, `public.crear_cuenta_desde_pedido` | `public` | RPC de gestión (`authenticated`) o de servicio (`service_role`) |
| `precio_tienda_linea`, `total_referencia_tienda`, `resumen_descuento_monto`, `descuentos_vista`, `registrar_oferta_cuenta`, `limite_descuentos_por_minuto` | `private` | Cálculo interno sin `execute` para la API |

## Migraciones (aditivas; ventana `20270622…`: la máxima hoy en `origin/dokploy` es `20270620000100` y MSF-1078 reserva `20270621000000…300`; se renumeran al integrar con `verificar-migraciones --estricto`)

| Migración | Historia | Contenido |
|---|---|---|
| `20270622000000_tienda_descuentos_ficha.sql` | F-TDA-29 | Bandera `tienda_descuentos_a_la_vista` (`insert … on conflict do nothing`, `activa = false`); tabla `dominio.tienda_descuentos_vista` (RLS, `grant … to service_role`, filas de la exportación total); `private.descuentos_vista(empresa)`; `public.listar_descuentos_vista_tienda`; ciclo del borrador con la clave `descuentos`; `private.limite_descuentos_por_minuto()`; `publico.descuentos_ficha_por_dominio`; `private.precio_tienda_linea` en su versión **sin total** (la ficha solo necesita eso) |
| `20270622000100_tienda_descuentos_lista.sql` | F-TDA-30 | `private.total_referencia_tienda`, `private.resumen_descuento_monto`, `precio_tienda_linea` con `p_total_referencia`; recreación de `lista_pedido_por_dominio`, `crear_consulta_pedido`, `motor_presupuesto_tienda` y `crear_presupuesto_tienda` |
| `20270622000200_tienda_cuenta_desde_pedido.sql` | F-CLI-22 | Bandera `tienda_cuenta_desde_pedido`; tabla `dominio.pedido_ofertas_cuenta`; columnas de `cuentas_cliente`; `private.registrar_oferta_cuenta`; recreación de `enviar_lista_pedido`; `public.preparar_cuenta_desde_pedido` y `crear_cuenta_desde_pedido`; `publico.capacidades_pedido_por_dominio`; evento de Actividad `cuenta.creada_desde_pedido` |

F-TDA-31 **no tiene migración**. Todas las filas de exportación se declaran en su migración (`private.exportacion_total_columnas` para las columnas y `conjuntos_exportacion_total()` para las tablas: parte de la **última versión vigente en `origin/dokploy`** y conserva toda su lista; trampas T4 y T6).

**Reversión** (migración posterior, exportando antes los datos; nada se destruye en el PR que lo crea): apagar las banderas (`update public.banderas_plataforma set activa = false where clave in (…)`) revierte el comportamiento sin migrar; después restaurar los cuerpos de las funciones desde las migraciones de partida y `drop function` de las nuevas; `alter table public.cuentas_cliente drop column origen, drop column privacidad_aceptada_en` y `drop table dominio.tienda_descuentos_vista, dominio.pedido_ofertas_cuenta` solo tras exportarlas.

## Inventario de funciones (cada una parte de su última versión vigente en `origin/dokploy`, verificada con `grep` al implementar)

| Función | Cambio | Última versión vigente hoy |
|---|---|---|
| `private.precio_referencia_pedido(uuid, uuid, text, integer, uuid)` | **Sin cambios** (firma fijada por tests) | `20270619000410` |
| `private.precio_tienda_linea` | **Nueva**: base = `precio_referencia_pedido`; si hay total y tramo: % = `private.descuento_total_aplicable`, neto = `private.neto_escala`, con IVA visible (`precio_con_iva_visible`); gana si es estrictamente menor; devuelve precio, precio anterior, escala, origen, %, concepto, `tope_pct` (solo si frenó), `sin_descuento_por_tope`, `precio_sin_descuento`. El cuerpo **no debe mezclar `dominio.clientes` con `lista_precio_id`** (lo vigila `clientes_lista_precios.test.sql:285` por el prefijo `precio_`): usa `private.lista_precios_cliente` | — |
| `private.total_referencia_tienda(empresa, ítems)` | **Nueva**: misma primitiva por línea que `total_referencia_comprobante` (MSF-1078); si 1078 no la dejó separada, una tarea la separa sin cambiar su resultado | — |
| `private.resumen_descuento_monto(empresa, total)` | **Nueva**: tramo actual, próximo, faltante y marcas; vacío con la bandera `descuento_total` apagada, la tienda apagada o sin tramos | — |
| `publico.descuentos_ficha_por_dominio(text, uuid)` | **Nueva** (anónima, D22) | — |
| `publico.lista_pedido_por_dominio(text, jsonb)` | Claves de D9; precio por `precio_tienda_linea`; conserva cupo y sub-bloque con manejador | `20270507110000` |
| `private.crear_consulta_pedido(uuid, text, text, text, uuid, jsonb, text)` | `precio_referencia` con el descuento y el mismo total; devuelve lo mismo | `20270507110000` |
| `publico.enviar_lista_pedido(text, text, text, text, jsonb, uuid)` | F-CLI-22: registra la oferta; F-TDA-30: calcula el total; **respuesta sin cambios** | `20270507300300` |
| `private.motor_presupuesto_tienda(uuid, jsonb)` | Calcula el total y lo pasa al motor de 1078; gana `total_descuento_pct` y `precio_lista_unitario` al final de su `returns table` (`drop` + recreación + `revoke … from public, anon, authenticated, service_role`) | `20270619000420` |
| `publico.crear_presupuesto_tienda(text, jsonb, text, uuid)` | Guarda el snapshot de 1078 (líneas y encabezado); misma firma, mismos `grant` | `20270619000420` |
| `publico.cotizar_presupuesto_tienda(text, jsonb)` | **Sin cambios de código** (ya llama al motor); sin claves nuevas | `20270322100400` |
| `private.catalogo_vivo`, `private.validar_catalogo_tienda`, `private.detalle_cambios_tienda`, `public.guardar_borrador_tienda`, `public.publicar_tienda` | La clave `descuentos` del área `catalogo`: validarla (dos booleanos, sin claves ajenas), contarla en el resumen de cambios, leerla viva y escribirla al publicar; `obtener_borrador_tienda` la devuelve tal cual | `20270205110100` (las dos últimas y `detalle_cambios_tienda` por `20270311100000`); además `public.restaurar_version_tienda` (`20270205110200`: restaurar una versión también vuelve a poner los interruptores) y `private.instantanea_tienda` (ya incluye `catalogo_vivo`); se verifican con `grep` |
| `public.obtener_borrador_tienda`, `vista_previa_tienda` | Sin cambios: la vista previa no muestra descuentos (precios en vivo) | `20270205110100`, `20270306100000` |
| `public.preparar_cuenta_desde_pedido`, `crear_cuenta_desde_pedido` | **Nuevas**, solo `service_role` | — |
| `publico.capacidades_pedido_por_dominio(text)` | **Nueva**, patrón de `capacidades_reportar_error_por_dominio` (`20270618000100`) | — |

**Algoritmo del precio de línea** (con total informado): `mejor = precio base` (ya incluye normal, escala y la promoción que le gane); si `pct_tramo > 0` y `neto_tramo >= 0,01` y `neto_tramo < mejor` el tramo rige (origen `monto`, se limpian escala y precio anterior); un máximo de 0 % marca `sin_descuento_por_tope` y deja el precio base. La etiqueta `cantidad` sale de comparar `precio_final_publico_cantidad` con el precio de una unidad. Los redondeos son los de `neto_escala` (D9 de MSF-1078).

## Contratos

- **Ficha** `descuentos_ficha_por_dominio(host, producto) → jsonb`: `{estado:'ok', mostrar, hay_monto, escalas:[{concepto, unidades, descuento_pct, precio_unitario}]}` o `{estado:'error'}`; hasta 12 escalas, ordenadas por unidades; `precio_unitario` sale de `precio_tienda_linea` con las unidades de cada escala; `hay_monto` = tramos activos (sin montos).
- **Lista** `lista_pedido_por_dominio`: por línea, además de las claves de hoy, `descuento_origen`, `descuento_pct`, `descuento_concepto`, `tope_pct`, `sin_descuento_por_tope`, `precio_sin_descuento`; arriba `descuentos: null | {subtotal, ahorro, total, tramo:{desde,pct}|null, proximo:{desde,pct,falta}|null, marcas:[{desde,pct}]|null, mostrar_barra, iva_incluido}`. **Ninguna clave contiene las cadenas `lista_precio` ni `ajuste`** (lo vigila `tienda_lista_pedido_lista_precios.test.sql:211-212`).
- **Edge Function** `crear-cuenta-tienda` (anónima): entrada `{host, clave_envio, acepta_privacidad: true}` (`host` acotado por la misma expresión que `recuperar-clave-cliente`, `clave_envio` uuid, tamaño del cuerpo acotado); orden: validar → `preparar_cuenta_desde_pedido` → si hay cliente existente con cuenta activa, correo de recuperación; si existe sin cuenta o el correo está en Auth, nada; si no, `auth.admin.createUser({email, email_confirm:false})` → `crear_cuenta_desde_pedido` (si falla, `deleteUser` del usuario creado) → correo de Auth con redirección a `https://<dominio>/definir-contrasena`; la consulta y el envío corren en segundo plano para que el tiempo de respuesta no delate nada; `service_role` solo dentro de la función; errores de base con `registrarErrorDeBase` (solo código, sin texto ni datos personales). Responde siempre `{ok: true}`.

## Piezas de `apps/web`

- **F-TDA-29**: `pages/tienda-publica/ficha/CuadroDescuentos.tsx` (cuadro), `lib/tiendaDescuentos.ts` (lectura de la RPC, caché por host y producto), `lista/BotonAgregarALista.tsx` → selector de cantidad y «Agregar al pedido · $ …» (`useListaPedido.agregar(productoId, cantidad)`), `ficha/PreciosCliente.tsx` (no se dibuja con el cuadro), `rutas/producto.tsx`; panel: `pages/empresas/tienda/pestanas/catalogo.tsx` + `lib/tiendaBorrador.ts` (clave `descuentos` del área `catalogo`) y `TarjetaDescuentosVista.tsx`; `useCatalogoTienda`.
- **F-TDA-31**: `lista/FormularioPedido.tsx` (un botón y las dos notas), `lista/PantallaLista.tsx` (quita `pedirPresupuesto`, abre el diálogo para ambos casos), `lista/DialogoPresupuesto.tsx` (título «¿Enviamos tu pedido?», «Volver a mi lista», «Sí, enviar», «Enviar como consulta» ante `limite_cuenta`), `lista/ConfirmacionPedido.tsx`.
- **F-TDA-30**: `lib/tiendaPedido.ts` (mapeo de las claves nuevas), `lista/LineaLista.tsx` (bruto/neto, etiqueta, notas), `lista/BarraDescuento.tsx`, `lista/ResumenLista.tsx` y `PantallaLista.tsx` (Subtotal/Descuentos/Total).
- **F-CLI-22**: `lista/OfertaCuenta.tsx` dentro de `ConfirmacionPedido`, `lib/tiendaCuentaPedido.ts` (llamada a la función y capacidades), `supabase/functions/crear-cuenta-tienda/{handler.ts,index.ts,handler.test.ts}`.
- **Transversal**: ayuda y manual (`ayuda/contenidos/ventas.ts` o la entrada de Tiendas online que corresponda, `ayuda/manualPorDestino.ts`), capturas (`pnpm docs:capturas`), `docs/tienda-compra-y-cuentas.md`, `docs/tiendas-online.md`, `docs/precios.md`, `docs/seguridad-tienda-compra-y-cuentas.md`, `docs/deployment.md` (banderas), `docs/tecnico/acceso.md` (registro propio acotado), `docs/tecnico/api.md`, `docs/funciones-edge-endurecimiento.md`, `docs/roadmap-template.md`, `package.json` (`test:edge:crear-cuenta-tienda` y la cadena de `test:web`), `docs/producto/*` de la tienda.

## RLS, permisos y grants

- `tienda_descuentos_vista`: `select` para `authenticated` con `organizacion_id = private.organizacion_id()` y acceso a la tienda (`private.empresas_accesibles()`) y sección `empresas` ≥ lectura; **sin políticas ni privilegios de escritura** (solo `publicar_tienda`); `anon` sin privilegios; `grant … to service_role`.
- `pedido_ofertas_cuenta`: RLS activa **sin política alguna** para `authenticated`; `revoke all` a `public`, `anon` y `authenticated`; `grant select, insert, update, delete … to service_role` (trampa T1); la escribe `private.registrar_oferta_cuenta` (security definer) y la lee `preparar_cuenta_desde_pedido`.
- RPC públicas nuevas (`descuentos_ficha_por_dominio`, `capacidades_pedido_por_dominio`): `security definer`, `search_path = ''`, `revoke … from public, anon` y `grant execute … to anon, authenticated` **con justificación** (ficha pública), y alta en **las dos listas cerradas de `anon`**. `preparar_cuenta_desde_pedido` y `crear_cuenta_desde_pedido`: `revoke … from public, anon, authenticated` y `grant execute … to service_role`. `listar_descuentos_vista_tienda`: `revoke … from public, anon` + `grant … to authenticated`.
- Funciones `private` nuevas y recreadas: `security definer`, `search_path = ''`, filtro explícito por organización y `revoke execute … from public, anon, authenticated, service_role` **por cada firma** (`motor_presupuesto_tienda` se recrea: reaplicar el `revoke`); un test de catálogo falla si alguna es ejecutable por un rol de la API o si `p_total_referencia` aparece en una función que no sea `private`.
- Actividad: `cuenta.creada_desde_pedido` declarado (no sensible) en el seed de `registro_inalterable.test.sql`, sin correo ni nombre (solo número de cliente y tienda).

## Tests existentes que esta épica toca (búsqueda exhaustiva hecha sobre `dokploy` el día de la spec; se **re-verifica** con `grep` al implementar)

- **Listas de `anon`** (alta de `descuentos_ficha_por_dominio` y `capacidades_pedido_por_dominio`): `supabase/tests/database/lote42_superficie_global_seguridad.test.sql:20-30`, `seguridad_global_higiene_base.test.sql:26-36`.
- **Claves exactas de `lista_pedido_por_dominio`** (F-TDA-30): `tienda_lista_pedido.test.sql:375-380` y `tienda_lista_pedido_lista_precios.test.sql:206-210` (y no romper `:211-212`).
- **`motor_presupuesto_tienda` con columnas nuevas** (F-TDA-30): el motor de reemplazo que falla en `tienda_presupuesto_cliente.test.sql:1026-1030` declara las columnas a mano; además `:208-214`, `:233-236` (privilegios por firma) y `tienda_capacidades.test.sql:160-172`; `clientes_lista_precios.test.sql:283-287` (patrón `^(precio|motor)_`, ver arriba).
- **Funciones que se recrean sin cambiar firma** (privilegios y «sin SQL dinámico» por nombre): `tienda_lista_pedido.test.sql:12,162,592`, `tienda_lista_pedido_lista_precios.test.sql:308-320`, `lote121_cierre_serie_errcodes_4xx.test.sql:72`, `tienda_menores_revision.test.sql:139-263`, `tienda_cierre_hallazgos.test.sql:105-321`, `tienda_presupuesto_cliente.test.sql:197-1039`, `precio_lista_tienda_paridad.test.sql:128-276`: se corren completos; los que fijan `{"estado":"ok"}` (`tienda_lista_pedido.test.sql:568,603,748,761,762,780,830,926,939`) **no cambian** porque la respuesta de `enviar_lista_pedido` no cambia.
- **Capacidades**: `tienda_capacidades.test.sql:75` fija las claves de `capacidades_tienda_por_dominio`; **no se toca** (la función nueva es aparte).
- **Vitest de la tienda que cambian por texto o estructura** (F-TDA-29 y F-TDA-31): `BotonAgregarALista.test.tsx:46-152` y `FichaProducto.test.tsx:400,407` («Agregar a la lista»), `ficha/ficha-precios-cliente.test.tsx:67-153` («Tus precios por cantidad»), `rutas/lista.test.tsx` (`:105-114,:168,:228-392,:434-522,:532-669`: «Enviar pedido», «Pedir presupuesto», «Total de referencia», «Confirmar presupuesto», «Tu presupuesto»), `lista/DialogoPresupuesto.test.tsx:54-286`, `lista/ConfirmacionPedido.test.tsx:14-46`, `MiCuentaPantallas.test.tsx:392` (favoritos: verificar que «Agregar a la lista» de Favoritos **no** cambia).
- **E2E**: `e2e/tienda-lista-pedido.e2e.ts:88-216` («Agregar a la lista», «Enviar pedido», «Total de referencia»), `e2e/tienda-presupuesto.e2e.ts:199-307` («Pedir presupuesto», «Confirmar presupuesto», «Tu presupuesto», «Pedimos tu presupuesto»), `e2e/tienda-ficha.e2e.ts` (revisar).
- **Test de MSF-1078** que afirma que ninguna RPC de la tienda devuelve datos del descuento por total (CA-DT-1 de esa spec): se reemplaza por la lista permitida de D9 (CE-2).

## Pruebas previstas (por riesgo)

- **pgTAP** (cada uno fija las banderas en ambos sentidos): `tienda_descuentos_vista` (RLS, escritura solo por publicar, exportación, aislamiento, borrador/descartar/publicar), `tienda_descuentos_ficha` (contrato, filas, bandera y producto oculto con respuesta idéntica, cupo, cuenta con lista, sin claves ajenas), `tienda_precio_linea` (paridad con `precio_referencia_pedido` con total nulo; matriz cantidad × monto × tope × promoción; empate; máximo 0 %), `tienda_lista_descuentos` (claves siempre presentes, barra, marcas, IVA incluido o no, 50 líneas y 9.999 unidades), `tienda_consulta_descuento` y `tienda_presupuesto_descuento` (mismo precio que la lista, snapshot de 1078), `tienda_cuenta_desde_pedido` (oferta, un solo uso, vencimiento, clave ajena, cliente existente, límite de 24 h, consentimiento, Actividad sin datos personales, permisos por rol de `service_role`) y el catálogo de privilegios.
- **Vitest**: ficha (cuadro, celular, cantidad, cambio de tienda), tarjeta (interruptores, borrador, cambio de empresa con aviso), lista (etiquetas, notas, barra, resumen, interruptores), pedido simple (botón único, diálogo, error, `limite_cuenta`), oferta (condiciones, éxito, error, «No, gracias»), axe a 320/768/1440 px, cobertura de ayuda y `manual.test`; `handler.test.ts` de la Edge Function (respuesta uniforme, sin enumeración, ignora campos extra, límite, falla de la base).
- **E2E** (un archivo por historia, bandera con `fijarBandera` y restauración): `tienda-descuentos-ficha`, `tienda-pedido-simple`, `tienda-descuentos-lista`, `tienda-cuenta-desde-pedido`.
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `prototipo:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- **Precio de consulta distinto del de hoy al encender `descuento_total`**: es lo pedido; nace apagado y `docs/deployment.md` documenta el orden (1078 → esta épica).
- **Correo no verificado antes de crear el cliente** (D17): acotado por la oferta de un solo uso, el límite de 24 h y el tope de envíos; si el dueño prefiere crear al definir la contraseña, cambia el orden interno sin tocar la pantalla (se anota como alternativa en `decisiones.md` si la revisión lo pide).
- **Fuga de nombres de escala o del tope**: el nombre del concepto y el «máximo» son datos que el Administrador publica a propósito; la ayuda lo avisa.
- **Dos ramas que redefinen las mismas funciones** (MSF-1078 sobre el motor; MSF-1096 sobre la lista): rebasar sobre la vigente antes de cada merge.
