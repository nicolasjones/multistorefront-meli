---
owner: producto
sources:
  - apps/web/src/components/navegacion/CampanitaNotificaciones.tsx
  - apps/web/src/components/navegacion/destinoNotificacion.ts
  - apps/web/src/components/navegacion/ListaNotificaciones.tsx
  - apps/web/src/components/navegacion/notificaciones.ts
  - apps/web/src/components/navegacion/useNotificaciones.ts
---

# La campanita de notificaciones

## Para qué sirve

La **campanita** de la barra superior te muestra los avisos que te llegan, sin que tengas que esperar a que te
lleguen por correo. Es la forma rápida de saber que hay algo nuevo: por ejemplo, una consulta nueva que llegó de
una tienda online.

## Dónde la encontrás

En la barra superior, entre el buscador y el menú con tu nombre, hay un botón de campana.

- Si **no tenés** avisos sin leer, la campana se ve normal, sin ningún punto rojo.
- Si **tenés** avisos sin leer, la campana tiene un **punto rojo**. Ese punto es la señal de que hay algo para ver.

## Ver tus avisos

1. Hacé clic en la campanita.
2. Se abre una lista con tus avisos, del más nuevo al más viejo. Cada aviso muestra:
   - el **nombre del aviso** (por ejemplo, «Consulta nueva»);
   - un **detalle corto** con lo importante del aviso;
   - **cuándo llegó** («hace 5 minutos», «ayer»).
3. Los avisos que todavía no leíste aparecen destacados, con el nombre en negrita.
4. Arriba de la lista está el total: «3 notificaciones».
5. Si tenés muchos avisos, se van mostrando de 20 en 20: al llegar al final se cargan los siguientes, o usá
   **Cargar más** con el teclado.

Si no tenés ningún aviso, la lista muestra «No tenés notificaciones».

## Qué avisos aparecen

Además de las consultas y los presupuestos de la tienda, en la campana ves **«Llegó tu pedido»** cuando otra persona recibe una orden de compra que pediste (tocarlo abre el detalle de esa orden) y ves **las alertas de «Qué hacer hoy»** que te corresponden (productos sin stock o con stock bajo, consultas sin atender, dólar sin cargar, margen negativo, cobros pendientes, faltantes) y los **resúmenes** semanal y de reposición cuando salen. Son los mismos que ves en Inicio: solo las de tu sección y tus empresas (el dólar, solo si podés editar la cotización). Cada alerta es **un solo aviso** que se mantiene al día: si sigue pendiente, cambia la cantidad en vez de repetirse; si se resuelve y todavía no lo leíste, desaparece (el que ya leíste queda en la lista), y si vuelve enseguida reaparece el mismo. La campana muestra los últimos 90 días. Estos avisos no se pueden apagar en «Avisos por correo» porque no llegan por correo.

## Ir al contenido del aviso

Al tocar un aviso (con clic o con Enter) **se abre lo que avisa**: una consulta nueva te lleva a esa consulta, un
presupuesto de la tienda te lleva a ese presupuesto, y los avisos más viejos te llevan a la pantalla de su tipo
(Consultas, Presupuestos…). La lista se cierra sola.

- Si el aviso es de **otra empresa** y la tenés, el panel **cambia a esa empresa** antes de abrir el contenido. Si estás
  viendo **Todas mis empresas**, no se cambia nada.
- Si no se pudo cambiar de empresa, el aviso no se abre y te lo dice; probá de nuevo.
- Un aviso que no lleva a ningún lado solo se marca como leído.
- Si dejaste de tener acceso a la sección, el aviso no aparece; si abrís el enlace a mano, la pantalla te dice que no
  tenés acceso. Tampoco aparecen los avisos de una empresa a la que ya no accedés.

## Marcar los avisos como leídos

- **Abrir un aviso** (con clic o con la tecla Enter) lo marca como leído: el punto rojo se apaga a medida que los vas
  marcando.
- **Marcar todas como leídas** los marca todos de una vez. El botón aparece arriba de la lista; si no tenés
  pendientes, está deshabilitado.

El estado queda guardado en el servidor: si recargás la página, o entrás desde otro dispositivo, los avisos que ya
marcaste siguen marcados.

## Qué avisos aparecen

- Son **los mismos avisos que recibís por correo**. Si en **Avisos por correo** apagaste un tipo de aviso, ese aviso
  tampoco te aparece en la campanita. Para volver a recibirlo, prendé el interruptor en
  [Avisos por correo y listas configurables](avisos-y-listas.md).
- Si dejás de tener acceso a una sección del sistema (por ejemplo, te sacan el acceso a Consultas), los avisos de esa
  sección dejan de aparecer en la campanita y dejan de contarse.
- **Los correos de seguridad** de tu cuenta (recuperar la contraseña, por ejemplo) no aparecen en la campanita: esos
  siempre se envían por correo y no se pueden apagar.

## La empresa activa

La lista de la campanita **no cambia con la empresa activa**: los avisos son personales y se filtran según las empresas
a las que tenés acceso. Lo que sí hace la empresa es el toque: abrir un aviso te lleva a la empresa del contenido (ver
«Ir al contenido del aviso»).

## Lo que todavía no hace

- **No tiene preferencias propias**: no hay una forma de apagar un aviso solo en el panel y seguir recibiéndolo por
  correo. El interruptor de **Avisos por correo** manda para los dos.
- **No avisa mientras la pestaña está escondida**: el punto se actualiza al volver a la pestaña.
- **No borra avisos**: solo los marca como leídos.
