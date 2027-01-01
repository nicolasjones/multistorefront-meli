---
owner: producto
sources:
  - apps/web/src/pages/empresas
  - apps/web/src/pages/organizacion
  - apps/web/src/components/empresas/CampoDominioEmpresa.tsx
---

# Tu organización y tus empresas

## Para qué sirve

La **organización** es el negocio completo; las **empresas** son sus tiendas (por ejemplo, San Javucho y Mundo JC). El catálogo, el stock y los clientes se comparten; cada empresa tiene sus propios precios y su tienda online. Esta página explica cómo editar los datos de la organización y de cada empresa, y cómo elegir con qué empresa trabajar.

## Quién puede hacerlo

- **Editar la organización y las empresas:** solo el **Administrador**. Los demás no ven **Mi organización** ni **Empresas** en el menú, y las pantallas de Empresas exigen además acceso a esa sección en el rol.
- **Elegir la empresa activa:** cualquier persona, entre las empresas a las que tiene acceso.

## Datos de la organización

Entrá a **Administración → Mi organización**.

| Campo | Qué se carga |
|---|---|
| **Nombre de la organización** | Obligatorio. |
| **Zona horaria** | La de tu negocio (por defecto, Buenos Aires). En la lista cada zona se lee con su ciudad, por ejemplo «Buenos Aires (América/Argentina)». |
| **Logo** | Imagen PNG, JPG o WebP de hasta 15 MB; se optimiza sola (WebP, lado largo de 1024 px) y el resultado no puede superar 1 MB. Botones **Subir logo** / **Cambiar logo** y **Quitar logo**. |

![Pantalla Mi organización con nombre, zona horaria, logo y la lista de empresas de la organización](img/organizacion-y-empresas/01-mi-organizacion.png)

*Mi organización: datos del negocio y acceso rápido a cada empresa.*

Hacé clic en **Guardar cambios**; vas a ver «Cambios guardados». Más abajo aparece la lista **Empresas de la organización**, con el estado de cada una (Activa o Pausada) y un enlace **Editar**.

## Resumen semanal por correo

Dentro de **Mi organización**, la sección **Resumen semanal por correo** controla el correo que reciben los administradores cada lunes a las 08:00 (hora de Buenos Aires) con las ventas, el margen, el stock en alerta y los faltantes de la semana anterior.

- El interruptor **activa o pausa** el resumen para **toda la organización**. Pausado, no lo recibe ningún administrador.
- Muestra el **próximo envío** (día y hora, y a cuántos administradores) y cómo terminó el **último resumen**: si se envió, si no se pudo enviar, si quedó a medio enviar, si no había administradores con correo, si estaba pausado o si no llegó a enviarse a tiempo. Si todavía no se envió ninguno, dice «Todavía no se envió ningún resumen».
- Cada cambio queda registrado en [Actividad](actividad.md).
- La baja personal, para dejar de recibirlo sin afectar a los demás, está en [Avisos por correo y listas configurables](avisos-y-listas.md).

Solo el Administrador ve esta sección. No cambia los datos de las empresas ni la empresa activa. Cómo se ve el correo y qué tableros lo acompañan: [Tableros analíticos y resumen semanal](tableros-analiticos.md).

<!-- TODO (dueño: documentación de producto): capturas de la sección «Resumen semanal por correo» de Mi organización (con el interruptor activo y pausado) en `docs/producto/img/organizacion-y-empresas/`. No se pudieron generar porque la herramienta de capturas del manual (`pnpm docs:capturas` y `pnpm demo:dataset`) no existe en este repo y el código de la épica todavía no está en `main`; ver la página técnica. -->

## Las empresas

Entrá a **Canales → Empresas**. El listado muestra, por empresa: **Empresa** (con su estado Activa o Pausada), **Tienda web**, **Mercado Libre**, **Precio**, **Moneda** y **Productos visibles**. Lo que todavía no se configuró dice «Sin configurar».

![Listado de Empresas con Mundo JC y San Javucho, su estado y las columnas Tienda web, Mercado Libre, Precio, Moneda y Productos visibles](img/organizacion-y-empresas/02-empresas.png)

*Canales → Empresas: una fila por empresa.*

En cada fila tenés **Editar** y **Tienda** (la gestión de la tienda online está en [Tiendas online](tiendas-online.md)).

### Crear una empresa nueva

1. Hacé clic en **Nueva empresa**.
2. Escribí el **Nombre** (no puede repetirse).
3. El selector **Copiar configuración de** todavía no copia nada: la empresa nueva siempre se crea sin configurar, así que podés dejar **Sin copiar**.
4. Hacé clic en **Crear empresa**. Vas a ver «Empresa creada. Todavía está sin configurar.»

### Editar los datos de una empresa

En **Empresas**, hacé clic en **Editar** en la fila. Podés cargar:

| Campo | Para qué se usa |
|---|---|
| **Nombre comercial** | Obligatorio. |
| **WhatsApp**, **Correo**, **Instagram**, **Dirección (opcional)** | Datos de contacto de la tienda. |
| **Horarios de atención** | Se muestran en la página de Contacto de la tienda. |
| **Razón social** y **CUIT** | Se imprimen en la factura y el remito. El CUIT se valida: tiene que tener 11 dígitos y un dígito verificador correcto («El CUIT debe tener 11 dígitos.» / «El CUIT no es válido: revisá el dígito verificador.»). |

**Dominio**, **Idioma** (Español, Argentina) y **Moneda** (pesos) se muestran solo para lectura. **Dominio** muestra el dominio vigente de la tienda (o «Sin configurar» si no hay ninguno, y «… (pendiente de verificar)» si todavía falta verificarlo) y enlaza a **Dominio y publicación**, que es donde se administra. En esta ficha la barra superior no suma el selector de empresa activa: la empresa es la que estás editando. Guardá con **Guardar cambios**.

![Pantalla de edición de una empresa con Nombre comercial, Estado de la tienda, Dominio, Idioma, Moneda y datos de contacto](img/organizacion-y-empresas/03-editar-empresa.png)

*Editar una empresa: las pestañas General y Precios y moneda están arriba.*

### Pausar o reactivar una tienda

En la misma pantalla, la sección **Estado de la tienda** muestra si está **Activa** o **Pausada**. El botón **Pausar tienda** (o **Reactivar tienda**) actúa de inmediato, sin necesidad de guardar. Con la tienda pausada, quien entra al sitio ve un aviso de «Volvemos pronto».

## La empresa activa

Arriba, en la barra superior, el botón **Empresa activa** indica con qué tienda trabajás. Al abrirlo ves las empresas a las que tenés acceso y, si tenés más de una, la opción **Todas mis empresas**.

1. Hacé clic en el botón de empresa activa.

![Selector de empresa activa abierto sobre el listado de Comprobantes, con Todas mis empresas tildada](img/organizacion-y-empresas/04-selector-abierto.png)

*Con Todas mis empresas, el listado mezcla los comprobantes de las dos tiendas.*

2. Elegí la empresa (o **Todas mis empresas**).

![Listado de Comprobantes filtrado con una sola empresa elegida: solo muestra comprobantes de Mundo JC](img/organizacion-y-empresas/05-una-empresa.png)

*Con una empresa elegida, el mismo listado muestra solo sus comprobantes.*

Qué cambia:

- Pantallas como Ventas, Consultas, Stock o Actividad muestran los datos de la empresa elegida, o de todas tus empresas juntas.
- Tu rol es el que tenés en esa empresa: puede cambiar lo que podés editar (ver [Usuarios y roles](usuarios-y-roles.md)).
- Tu elección se guarda: la próxima vez que entres, incluso desde otro equipo, seguís con la misma.
- Si tenés una sola empresa, el selector es solo una etiqueta.
- Si estabas editando algo sin guardar, el sistema pregunta «¿Cambiar de empresa?» con **Seguir acá** o **Cambiar igual**.

Algunas secciones son compartidas por todas las tiendas, como Productos, Stock, Clientes y Proveedores.

## Alta de organizaciones nuevas

Crear una organización nueva no se hace desde el sistema del cliente: lo hace el equipo de la plataforma, que invita al responsable por correo. Esa persona queda como Administrador y desde ahí crea sus empresas y usuarios.

> Nota (MSF-1089): en «Precios y moneda» de cada empresa, solo el Administrador carga el «Margen mínimo» (% de ganancia sobre el costo; vacío = sin mínimo). Ver [Protección de margen](../proteccion-margen.md).
