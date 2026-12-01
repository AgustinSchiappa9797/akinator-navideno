# Akinator de Navidad 🎄

Una web estática para organizar un amigo invisible familiar. La interfaz se publica en **GitHub Pages** y los datos se guardan en una **hoja de Google Sheets privada**, mediante Google Apps Script.

## Cómo se juega

1. El organizador carga participantes, grupo familiar y características cotidianas.
2. Apps Script genera y guarda el sorteo **una sola vez**. Cada persona recibe un destinatario distinto; nadie se asigna a sí mismo ni a alguien de su mismo grupo familiar.
3. Se comparte **un único enlace genérico** con toda la familia.
4. El Akinator hace preguntas para reconocer a quien está jugando. La persona confirma la identidad y configura una palabra de seguridad en su primer ingreso.
5. El juego muestra pistas sobre el destinatario y la persona intenta adivinar quién le tocó. Puede revelar el resultado cuando quiera.
6. Para volver a consultar la asignación, se puede volver a jugar al Akinator o elegir **Consultar mi asignación** e ingresar el nombre y la palabra de seguridad ya registrada.

No hay cuentas, IDs visibles ni enlaces individuales.

## Arquitectura

- `index.html`, `styles.css`, `app.js`: frontend estático; no requiere compilación ni dependencias.
- `music.js` y `assets/all-i-want-for-christmas-is-you.ogg`: control y archivo de música de fondo. La reproducción comienza cuando cada visitante pulsa **Activar música**; el navegador no permite garantizar autoplay con sonido.
- `assets/akinator-navideno.webp`: ilustración navideña del genio, usada en la cabecera del juego.
- `snow.js`: nevada decorativa con pocos copos, movimiento lento y sin bloquear controles. Se desactiva cuando el dispositivo indica preferencia por movimiento reducido.
- `apps-script/Code.gs`: API, sorteo y validación de las palabras de seguridad.
- `apps-script/appsscript.json`: manifiesto opcional para el proyecto de Apps Script.
- `tests/sorteo.test.js`: pruebas del algoritmo y la identificación.

El frontend se comunica con Apps Script mediante un formulario POST dirigido a un iframe y una respuesta `postMessage`. Así no depende de una configuración CORS especial.

---

## 1. Crear la base de datos en Google Sheets

1. Creá una hoja de cálculo nueva en tu cuenta de Google. **No la compartas con la familia**.
2. Abrí **Extensiones → Apps Script**.
3. Reemplazá el contenido de `Code.gs` por el archivo `apps-script/Code.gs` de este repositorio.
4. Guardá el proyecto.
5. Ejecutá la función `setup()` desde el editor. Google va a pedir autorización para acceder a la hoja.
6. Abrí el registro de ejecución y copiá el valor `ADMIN_TOKEN`. Guardalo en un lugar privado: lo vas a necesitar para crear o reiniciar el sorteo.

`setup()` crea tres pestañas: `Personas`, `Seguridad` y `Configuracion`.

### Manifiesto opcional

Si querés usar el manifiesto incluido, habilitá **Mostrar el archivo de manifiesto "appsscript.json"** en la configuración del proyecto de Apps Script y copiá el contenido de `apps-script/appsscript.json`.

---

## 2. Publicar Apps Script como aplicación web

1. En Apps Script, elegí **Implementar → Nueva implementación**.
2. En el tipo de implementación seleccioná **Aplicación web**.
3. Configurá **Ejecutar como: yo (la cuenta propietaria)**. Es necesario para que el script acceda a la hoja privada sin pedirle autorización a cada familiar.
4. Configurá el acceso como **cualquiera, incluso usuarios anónimos**. Si la cuenta o el dominio no permiten acceso anónimo, la familia tendrá que iniciar sesión con Google o usar otra cuenta/proyecto que permita publicar la aplicación.
5. Implementá y copiá la URL terminada en `/exec`.

No uses la URL `/dev` para compartir: es una dirección de prueba para editores del script.

> La aplicación web debe ejecutarse como la cuenta que la implementa y tener acceso público al endpoint. Los datos siguen en la hoja privada; el endpoint expone solo las operaciones previstas por el código.

---

## 3. Publicar el frontend en GitHub Pages

1. Creá un repositorio público en GitHub, por ejemplo `akinator-navideno`.
2. Subí el contenido de la carpeta del proyecto a la raíz del repositorio. `index.html` debe quedar en la raíz.
3. En el repositorio abrí **Settings → Pages**.
4. En **Build and deployment**, elegí **Deploy from a branch**.
5. Seleccioná la rama `main` y la carpeta `/ (root)`, y guardá.
6. Esperá a que GitHub muestre la URL pública del sitio.

No hay que ejecutar `npm install`, compilar ni configurar variables de entorno para publicar la web.

### Música de fondo

El juego incluye el archivo de audio que se proporcionó para este proyecto. En la web aparece el botón **Activar música / Pausar música** en el encabezado. La reproducción no arranca sola: cada visitante debe activarla con un toque o clic, porque los navegadores suelen bloquear la reproducción automática con sonido. El volumen inicial está configurado al 32%.

**Derechos de uso:** el audio es una grabación comercial de una canción protegida por derechos de autor y fue aportado por quien encargó el proyecto. Incluirlo en el repositorio no concede derechos de distribución ni una licencia. Antes de publicar el repositorio o el sitio con este archivo, verificá que tengas autorización para hacerlo. Si no contás con esos derechos, quitá el archivo de `assets/` y reemplazalo por música propia o con una licencia que permita su publicación.

---

## 4. Crear el sorteo y obtener el enlace familiar

1. Abrí la URL base de GitHub Pages, sin parámetros. Vas a ver el panel del organizador.
2. Pegá la URL `/exec` de Apps Script y el `ADMIN_TOKEN`.
3. Pegá también la URL pública de GitHub Pages.
4. Cargá a los 10 participantes (se pueden agregar o quitar lugares), el grupo familiar de cada uno y entre **3 y 12 características** por persona.
5. Las características deben ser frases breves y comparables, por ejemplo: `usa anteojos, tiene perro, le gusta el mate`. Separalas con comas o punto y coma. Se admiten de 3 a 12; para que el Akinator pueda distinguir a los diez participantes, conviene cargar 6 a 8 rasgos útiles por persona.
6. Presioná **Sortear y guardar**.
7. Compartí el enlace que aparece. Es el mismo para todos y no contiene la clave de administración ni asignaciones.

### Reglas del sorteo (familias)

- Cada participante regala a una sola persona y recibe de una sola persona.
- Nadie puede regalarse a sí mismo.
- Nadie puede regalar a alguien de su mismo **grupo familiar**. Usá exactamente el mismo nombre de grupo para todos los integrantes de esa familia (la comparación ignora mayúsculas y acentos).
- Cada destinatario aparece una sola vez: no puede haber dos personas regalándole a la misma persona.
- Para que el sorteo sea matemáticamente posible, ningún grupo puede tener más de la mitad de los participantes. Con 10 personas, el grupo más grande puede tener como máximo 5. El sistema valida esto antes de sortear.
- Si existen otras prohibiciones entre personas de grupos distintos (por ejemplo, dos personas que tampoco pueden tocarse por una regla particular), todavía no están modeladas en este frontend. No las cargues como grupos artificiales sin revisar el efecto sobre toda la familia.

### Reglas del Akinator

- Para cada persona, cargá entre 3 y 12 características simples y comprobables, tanto afirmativas como negativas. Recomendación: 6 a 8 por persona.
- Escribilas como hechos de sí/no: `tiene perro`, `usa anteojos`, `le gusta el mate`, `practica natación`. El juego pregunta «¿Esto te describe?».
- Una respuesta **Sí** conserva a quienes tienen ese rasgo; **No** conserva a quienes tienen el dato explícitamente como falso. Una característica que no se cargó es **desconocida** y no descarta a nadie. Los rasgos negativos se preguntan en positivo: `no tiene hijos` se convierte en «¿Tenés hijos?».
- El sistema elige la pregunta que mejor divide a los candidatos restantes, intentando acercarse a mitad y mitad. No repite una pregunta ya contestada.
- Si las respuestas no alcanzan para distinguir a todos, el Akinator va probando nombres: respondé **No** cuando no seas esa persona y seguirá con otra posibilidad.
- Si ninguna persona coincide con las respuestas, hay que reiniciar el juego y revisar que los rasgos estén bien cargados.
- Usá rasgos cotidianos y no sensibles. Evitá datos médicos, religiosos, políticos, financieros, íntimos o cualquier dato que la persona no quiera compartir. Los rasgos también se usan como pistas para adivinar al destinatario, así que no cargues secretos.

El sorteo no se puede volver a generar mientras esté activo. Si necesitás empezar de cero, usá **Reiniciar sorteo**; esto borra asignaciones y palabras de seguridad.

### Consejos para las características

- Usá rasgos cotidianos, simples y no sensibles.
- Evitá información médica, financiera, íntima o que alguien no quiera compartir.
- Combiná características compartidas por varios familiares con algunas más distintivas. Las preguntas más útiles son las que dividen a los candidatos restantes en grupos parecidos. Si varios participantes tienen exactamente el mismo perfil, el Akinator tendrá que probar más de un nombre.
- Los rasgos que cargues pueden aparecer como pistas para quien esté jugando; no incluyas nada que deba mantenerse secreto.

---

## 5. Recuperar una palabra de seguridad olvidada

La palabra de seguridad se guarda en la pestaña `Seguridad` como un hash SHA-256 con sal aleatoria; no se guarda en texto legible.

Si alguien olvida su palabra:

1. El organizador abre el proyecto de Apps Script.
2. En el editor ejecuta `resetRecoveryWord("Nombre exacto")`, usando el nombre tal como figura en el sorteo.
3. La persona vuelve a abrir el enlace familiar, juega una vez al Akinator y crea una nueva palabra de seguridad.

Si alguien solo olvidó a quién le tocó y ya tiene palabra configurada, no hace falta repetir el Akinator: pulsa **Ya sé quién soy · Consultar mi asignación**, ingresa su nombre y su palabra de seguridad, y ve directamente el resultado.

---

## Seguridad y límites conocidos

- La hoja de cálculo debe permanecer privada; nunca publiques ni compartas el archivo de Google Sheets.
- `ADMIN_TOKEN` solo se usa en el panel del organizador. No está incluido en el frontend público ni en el enlace familiar.
- Las asignaciones no se incluyen en la URL ni se devuelven durante las preguntas de identidad. Para consultar una asignación se necesita pasar por el Akinator y validar la palabra de seguridad, o usar el acceso directo con el nombre del participante y su palabra de seguridad correspondiente.
- **El Akinator es una forma lúdica de identificación, no una autenticación fuerte.** Alguien que conozca suficientemente las características de un familiar podría intentar hacerse pasar por él antes de que esa persona registre su palabra de seguridad. Para un sorteo de una familia de confianza suele ser un compromiso razonable; no lo uses para información de alto riesgo.
- La palabra de seguridad protege las consultas posteriores, pero conviene elegir una palabra poco obvia y distinta de contraseñas personales.
- El proyecto no tiene analítica ni servicios externos de tracking. La tipografía puede cargarse desde Google Fonts; si preferís no hacer esa solicitud, quitá el `@import` inicial de `styles.css`.

## Ejecutar las pruebas

Requiere Node.js 18 o superior.

```bash
npm test
```

Las pruebas validan la regla de grupos, la ausencia de autoasignaciones, la unicidad de los destinatarios, la detección de sorteos imposibles y la selección de preguntas del Akinator.

## Documentación oficial

- [Implementar aplicaciones web de Google Apps Script](https://developers.google.com/apps-script/guides/web)
- [Crear un sitio con GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

## Licencia

MIT. Ver `LICENSE`.

## Actualización visual: Navidad clásica

La interfaz utiliza una paleta navideña de alto contraste: rojo arándano, verde abeto, dorado y marfil. Se renovaron el encabezado, títulos, tarjetas, botones, formulario de participantes, panel del Akinator, tarjetas de pistas y revelación final. El panel del juego incorpora una ilustración original del genio con indumentaria navideña. Una nevada sutil cae por la pantalla con 12 a 22 copos según el ancho de ventana; usa `pointer-events: none` para no interferir con los controles y respeta `prefers-reduced-motion`. La adaptación móvil se mantiene. Esta actualización es visual: no modifica el algoritmo del sorteo ni el contrato de la API de Apps Script.


## Corrección de retorno de Apps Script

El frontend valida la respuesta de `doPost()` mediante un canal y un nonce aleatorio. No compara `event.source` con el iframe del formulario porque HtmlService puede ejecutar el contenido devuelto dentro de un iframe sandbox interno. Si la respuesta inicial se pierde después de que Google Sheets ya guardó el sorteo, la interfaz consulta `adminSummary` y recupera el enlace existente en lugar de iniciar un segundo sorteo. Si actualizás el frontend, no hace falta cambiar ni volver a implementar Apps Script cuando el `Code.gs` no cambió.


## Acceso directo a la asignación

La vista familiar incluye **Ya sé quién soy · Consultar mi asignación**. Este flujo no ejecuta las preguntas del Akinator: envía el nombre escrito y la palabra de seguridad al endpoint `recoverAssignment`. Apps Script compara el nombre sin distinguir mayúsculas ni acentos, valida el hash salado de la palabra y devuelve exclusivamente el destinatario de esa persona. Si todavía no se configuró una palabra de seguridad, el participante debe identificarse una primera vez con el Akinator para crearla.

## Corrección de identificación (diciembre 2026)

La versión actualizada del Akinator:

- Formula preguntas positivas y naturales (por ejemplo, `¿Tenés hijos?` en lugar de `¿Esto te describe: no tiene hijos?`).
- Unifica `es hombre` / `es mujer` en la pregunta `¿Sos hombre?`.
- Trata los rasgos ausentes como **desconocidos**, nunca como una respuesta `No`.
- No equipara `hace asados` con `le gusta cocinar`; son rasgos diferentes.
- Si quedan varias personas posibles, continúa con preguntas o prueba candidatos de a uno, sin declarar que no quedan sospechas únicamente porque falten datos.

### Aplicar el padrón confirmado sin volver a sortear

En Apps Script, después de reemplazar `Code.gs`, guardá y ejecutá manualmente `actualizarPerfilesConfirmados()` una sola vez. Esta función actualiza únicamente las columnas `Nombre` y `Características` de la pestaña `Personas`; **no modifica los IDs, los grupos familiares ni la columna `Recibe ID`**. No ejecutar `setup()` ni reiniciar el sorteo.

Los 10 perfiles del padrón actualizado tienen exactamente 12 características cada uno. Las respuestas negativas se almacenan con el prefijo `no` y se convierten en preguntas positivas (por ejemplo, `no tiene auto propio` se pregunta como «¿Tenés auto propio?»). Un dato que no esté cargado sigue siendo desconocido y nunca se interpreta automáticamente como «No». Para elegir preguntas más útiles, el motor también reconoce equivalencias seguras: tener perro o gatos implica tener mascotas; tomar vino implica tomar alcohol. Una negación específica como `no tiene gatos` no implica que la persona no tenga otras mascotas.

Después de actualizar Apps Script, implementá una nueva versión de la aplicación web manteniendo la URL `/exec`. En GitHub Pages, reemplazá `app.js`.
