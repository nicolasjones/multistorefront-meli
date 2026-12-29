# Pedidos del cliente listos para especificar (29-dic-2026)

Guía de arranque para quien escriba las specs. Los requisitos y criterios de aceptación están en los
tickets; las pantallas, en `design/pantallas/`.

## Qué se especifica (solo esto)

| Orden | Épica | Historias | Pantallas | Estado del diseño |
|---|---|---|---|---|
| 1 | MSF-1070 Cotización por proveedor | MSF-1071 a 1073 | `CotizacionProveedor`, `Cotizacion` | aprobado |
| 1 | MSF-1106 Stock y listado de productos | MSF-1107 a 1110 | `ProductosPorCategoria`, `Productos`, `Stock`, `IngresoMercaderia` | vista por categoría aprobada; el filtro de categorías de Stock y la ampliación de «Compra a nombre de» (opciones nuevas) sin maqueta |
| 1 | MSF-1127 Control de publicaciones | MSF-1128 a 1131 | `MLControlPublicaciones` | dibujado, sin aprobación expresa |
| 2 | MSF-1074 Precio calculado | MSF-1075 a 1077 | `ProductoEditar` (tarjeta «Precio y costo»), `PreciosCalculados` | ficha aprobada; `PreciosCalculados` sin revisar |

MSF-1074 depende de MSF-1070 (tipos de dólar por proveedor). Las demás arrancan en paralelo, máximo 3.

Las otras épicas con «[Cliente]» en el título **no se especifican todavía**: falta trabajarlas.

## Decisiones ya tomadas

- Las vistas nuevas son adicionales. Cambios en pantallas actuales, solo estos: el selector en Productos y Cotización, la tarjeta «Precio y costo» de la ficha (reemplaza «Precio de lista» y «Costo»), el botón «Control de publicaciones» en Mercado Libre (`MLPublicaciones`), y la columna y el filtro de tipo de dólar en el historial de cargas.
- La moneda y el dólar de cada proveedor se configuran en la ventana de `CotizacionProveedor`; la ficha del proveedor no cambia.
- El historial de cargas es el actual: conserva todas sus columnas y suma el tipo de dólar y su filtro.
- El dólar asignado a un proveedor se usa en todos los lugares donde corresponda (costo y venta).
- Los tipos de dólar se crean desde la pantalla; las cargas se guardan en el historial existente.
- El precio de un producto se calcula en su ficha, con margen sobre el costo. `PreciosCalculados` es solo para lo masivo (márgenes por categoría, simulación, importación e historial).
- La integración con Mercado Libre se hace después: el control de publicaciones funciona con carga manual.

## Preguntas abiertas

No inventar la respuesta: usar el supuesto, y dejarlo escrito en el spec para confirmarlo.

| Pregunta | Supuesto |
|---|---|
| ¿Tipos de dólar compartidos entre empresas? | compartidos |
| ¿Un producto puede tener varios proveedores? | uno, como hoy |
| ¿Margen sobre costo o sobre venta? | sobre costo |
| ¿Cómo se relacionan las escalas x5, x10 y x50 con el precio calculado? La maqueta deja los números actuales de ejemplo | siguen cargándose a mano |
| ¿El porcentaje de las escalas x1 a x50 es sobre costo? | los números de la maqueta son de ejemplo y usan la fórmula actual; definirlo en la spec de MSF-1074 |
| ¿Qué es el «código web»? | sin definir: no crear el campo sin respuesta |
| ¿Los pedidos de la tienda toman stock? | no, como hoy |
| ¿«Suma stock» modifica el stock? | no, es una marca |
| ¿Hace falta un estado «Publicada»? | sin definir; sin él no se mide lo publicado |
| ¿Cuántas cuentas de Mercado Libre? | las ya conectadas en el sistema |
| ¿Manda la moneda del producto o la del proveedor? | la del producto, como hoy; la del proveedor es el valor inicial. El dólar del proveedor aplica a sus productos en dólares |
| ¿El alta de producto (`ProductoAlta`, sin cambiar) lleva la misma tarjeta? | sí |
| ¿Qué es «Stock bajo» en la vista por categoría? | el mínimo de cada producto, como en Stock (la maqueta usa 3 de ejemplo) |
| ¿Quién ve costos, márgenes y precios calculados? | solo Administrador |
| ¿Quién carga publicaciones? | quien hoy tiene acceso a Mercado Libre |
| ¿Cómo se comporta cada pantalla con la empresa activa? | tipos de dólar y catálogo compartidos; el dólar General sigue siendo por empresa; definirlo en la matriz de cada spec |

## Cuidado al armar la matriz pantalla↔criterios

El inventario no recoge lo que las maquetas generan por código. Sumar a mano:

- `PreciosCalculados`: pestañas Márgenes, Simular aumento, Importar lista e Historial.
- `MLControlPublicaciones`: pestañas Registro, Historial y Productividad; filtros Persona, Cuenta, Período, Desde–hasta y Estado.
- `CotizacionProveedor`: Desactivar, Reactivar y Eliminar un tipo; filtro del historial.

En los listados con productos aplica la miniatura con zoom (`MiniaturaProducto`), aunque la maqueta no la dibuje.

## Cómo trabajar

- Reglas del repo: `CLAUDE.md`, `docs/prototipos.md` (matriz pantalla↔criterios y fila «Empresa activa») y `docs/flujo-sdlc.md`.
- Rama base `dokploy`. Una épica = una spec = una rama `epic/MSF-N-<slug>`.
- **No mover los tickets a `Ready For Spec` ni a `Spec Approved`** si se trabaja a mano con otra herramienta: el SDLC automático los toma y habría dos trabajando sobre lo mismo.
