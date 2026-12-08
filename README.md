# Superficie quemada en España, 2020–2026

Dashboard web estático (HTML + CSS + JavaScript) para GitHub Pages. Muestra la superficie quemada mensual por comunidad autónoma y provincia, detectada por MODIS (MCD64A1, 500 m).

## Estructura del repositorio

```
/
├── index.html
├── css/
│   └── styles.css
├── js/
│   └── app.js
└── data/
    ├── superficie_quemada_provincias_espana_2020_2026_hasta_noviembre.csv
    ├── comunidades_autonomas_espana_simplificado.geojson
    └── provincias_espana_simplificado.geojson
```

Los tres archivos de datos van **dentro de la carpeta `data/`**, con estos nombres exactos. Todas las rutas son relativas, así que el sitio funciona igual en `https://usuario.github.io/repositorio/` que en un servidor local.

## Publicar en GitHub Pages

1. Crea un repositorio nuevo en GitHub (por ejemplo `incendios-espana`).
2. Sube todo el contenido de esta carpeta a la raíz del repositorio (`index.html` debe quedar en la raíz).
   - Con Git:
     ```bash
     git init
     git add .
     git commit -m "Dashboard de superficie quemada"
     git branch -M main
     git remote add origin https://github.com/USUARIO/incendios-espana.git
     git push -u origin main
     ```
   - O desde la web: **Add file → Upload files** y arrastra las carpetas.
3. Entra en **Settings → Pages**.
4. En **Build and deployment**, elige **Source: Deploy from a branch**, rama `main` y carpeta `/ (root)`. Guarda.
5. Espera uno o dos minutos. La dirección aparece arriba en esa misma página: `https://USUARIO.github.io/incendios-espana/`.

## Probarlo en tu computador

Abrir `index.html` con doble clic no funciona, porque el navegador bloquea la lectura de los archivos de `data/`. Usa un servidor local desde la carpeta del proyecto:

```bash
python -m http.server 8000
```

y abre <http://localhost:8000>.

## Cómo funciona

- **Unión de datos.** El CSV se une con los GeoJSON por `comunidad_autonoma` y, en provincias, por `comunidad_autonoma` + `provincia`. Los nombres se normalizan (sin tildes, minúsculas, espacios y signos simplificados) solo para la unión; en pantalla se muestran los nombres originales. El panel «Calidad de la unión de datos» indica cuántas unidades se vincularon y lista las que no tienen correspondencia. Con los archivos actuales se vinculan 17 de 17 comunidades y 50 de 50 provincias.
- **Comunidades.** Cada mes se suman las hectáreas quemadas de las provincias con dato. El porcentaje se calcula sobre el área total de la comunidad, que es la suma del área de cada provincia una sola vez. Si solo algunas provincias tienen dato, se muestra «Cobertura parcial» y cuántas provincias contribuyen. En ese caso el porcentaje sigue calculándose sobre el área de toda la comunidad.
- **Datos faltantes.** Los ceros se conservan como 0 ha. Los campos vacíos se muestran como «Sin dato» en el mapa (gris con borde discontinuo) y como interrupción, con trama rayada, en la gráfica. Octubre y noviembre de 2026 se pueden seleccionar y muestran «Sin dato».
- **Mes inicial.** Se calcula a partir de los datos: es el último mes con al menos un valor (septiembre de 2026 con el CSV actual).
- **Escala de color.** Clases fijas de hectáreas (0; >0–10; 10–100; 100–1.000; 1.000–10.000; >10.000) para poder comparar meses entre sí. Se editan en `CLASSES`, al inicio de `js/app.js`.
- **Geometrías.** Los GeoJSON traen `GeometryCollection` con polígonos y también puntos y líneas sueltas. El código conserva solo los polígonos.

## Uso

- **Nivel territorial:** alterna entre comunidades y provincias.
- **Clic en una comunidad:** abre sus provincias (las demás quedan atenuadas). El selector «Comunidad» y las migas de pan del panel permiten volver.
- **Año, mes, flechas y línea de tiempo:** cambian el mes mostrado. La gráfica también cambia de mes al hacer clic en ella.
- **España / Baleares / Canarias:** botones del mapa para acercarse a cada zona.
- **Mapa base:** satélite o terreno. Cada proveedor aparece en la atribución, abajo a la derecha del mapa.

## Créditos y atribuciones

- Satélite: Esri World Imagery (Esri, Maxar, Earthstar Geographics y la comunidad de usuarios de GIS).
- Terreno con relieve: OpenTopoMap (CC-BY-SA), con datos de OpenStreetMap y SRTM. Su servicio gratuito es adecuado para un dashboard de tráfico moderado; si esperas mucho uso, contrata un proveedor de teselas con clave.
- Librerías cargadas desde cdnjs: Leaflet 1.9.4 y Chart.js 4.4.1. Tipografía: Schibsted Grotesk (Google Fonts).
- Superficie quemada: MODIS MCD64A1 (NASA), 500 m.

## Actualizar los datos

Reemplaza el CSV por uno con las mismas columnas y el mismo nombre (o cambia la ruta en `DATA` dentro de `js/app.js`). Los años, los meses y el mes inicial se leen del propio archivo. Si cambia el último mes con datos, actualiza también la nota de `index.html`.
