# Perfiles familiares confirmados

Cada participante tiene 12 características. Los rasgos negativos se guardan explícitamente con `no`; el Akinator formula siempre la pregunta en positivo. Los datos ausentes se consideran desconocidos.

| Participante | Características |
|---|---|
| Agus | es hombre; hace actividad física; tiene gatos; no tiene hijos; hace asados; come picante; toma vino; siempre repite plato; duerme poco; le gusta leer libros; tiene tatuajes; suele usar reloj |
| Nathi | es mujer; hace actividad física; tiene gatos; no tiene hijos; tiene plantas y le gusta cuidarlas; le gusta leer libros; tiene tatuajes; suele usar reloj; no tiene auto propio; le gusta la playa; no sale de joda; no le gusta sacar fotos |
| Debi | es mujer; tiene auto propio; viaja mucho; es rubia; le gusta sacar fotos; duerme poco; tiene hijos; no tiene mascotas; no hace actividad física; no toma mate todos los días; le gusta cocinar; no le gusta la playa |
| Pilu | es mujer; hace actividad física; sale de joda; enseña; no tiene hijos; toma vino; le gusta sacar fotos; le gusta leer libros; tiene tatuajes; suele usar reloj; no tiene auto propio; no tiene mascotas |
| Lina | es mujer; le gusta cocinar; es rubia; le gusta jugar al burako; tiene más de 80 años; toma mate todos los días; toma vino; duerme poco; suele organizar los encuentros familiares; tiene plantas y le gusta cuidarlas; tiene hijos; no tiene mascotas |
| Guille | es hombre; tiene auto propio; le gusta cocinar; es morocho; le gusta jugar al burako; hace asados; come picante; toma vino; siempre repite plato; suele organizar los encuentros familiares; le gusta leer libros; suele usar reloj |
| Martin | es hombre; tiene hijos; hace actividad física; tiene perra; tiene auto propio; le gusta la playa; es morocho; hace asados; come picante; toma vino; siempre repite plato; le gusta andar en bicicleta |
| Caro | es mujer; hace actividad física; tiene perra; le gusta la playa; enseña; es morocha; le gusta andar en bicicleta; tiene hijos; no tiene auto propio; no tiene gatos; le gusta tomar sol; no toma alcohol |
| Tizi | es mujer; hace actividad física; tiene perra; le gusta la playa; sale de joda; enseña; no tiene hijos; no tiene auto propio; no tiene gatos; le gusta sacar fotos; estudia una carrera; tiene tatuajes |
| Juani | es mujer; hace actividad física; tiene perra; le gusta la playa; sale de joda; no tiene hijos; le gusta jugar al burako; no tiene auto propio; no tiene gatos; le gusta sacar fotos; es menor de edad; no usa anteojos |

## Aplicación en Apps Script

1. Reemplazar `Code.gs` por el archivo `apps-script/Code.gs` de esta versión.
2. Guardar.
3. Ejecutar una sola vez `actualizarPerfilesConfirmados()` desde el editor.
4. Revisar el registro de ejecución: deben aparecer los 10 perfiles con 12 datos.
5. Crear una nueva versión de la implementación web manteniendo la misma URL `/exec`.

La actualización modifica solo `Nombre` y `Características` en `Personas`. No cambia el ID, el grupo familiar, `Recibe ID`, el sorteo ni las palabras de seguridad. No ejecutar `setup()` ni reiniciar el sorteo.
