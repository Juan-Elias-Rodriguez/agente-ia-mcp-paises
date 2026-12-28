# Notas del curso: Construí tu propio agente de IA (con MCP y APIs)

Workshop de Coderhouse, completado el 28 de diciembre de 2026.
El certificado está en `certificado/`.

## Entregas y notas

| Entrega | Qué construí | Nota |
|---|---|---|
| Preentrega 1 | Capa de datos y contratos con Zod para consultar la API REST Countries | 94 % |
| Preentrega 2 | Servidor MCP por stdio con la herramienta `get_country_info` | 96 % |
| Entrega final | Agente completo: cliente MCP, Gemini, bucle con tope, historial, servicio web en Render | 91 % |

## Qué aprendí

- **MCP**: un servidor expone herramientas y el host las descubre con `tools/list`. Nada de listas escritas a mano en el agente.
- **Bucle de agente**: el modelo propone una llamada, el host valida los argumentos con Zod, ejecuta la herramienta y le devuelve el resultado al modelo. Un tope de iteraciones evita que el bucle quede girando.
- **Seguridad**: las claves van en variables de entorno, `.env` está en `.gitignore` y el historial de git no tiene ningún secreto.
- **Despliegue**: Render con `render.yaml`, comprobación de salud en `/health`, límite de pedidos por IP y tope de tamaño del cuerpo.
- **Disponibilidad del modelo**: el plan gratuito de Gemini se saturó durante las pruebas. Agregué un tiempo máximo por llamada, reintentos y una cadena de modelos de respaldo.

## Decisiones

- Usé el SDK `@google/genai` con un modelo Gemini 3 en lugar de `@google/generative-ai` con `gemini-1.5-flash`, porque ese modelo ya no está disponible. Está explicado en el README.
- La cadena de respaldo se puede cambiar con la variable `GEMINI_FALLBACK_MODELS`, sin tocar el código.

## Uso de IA

Armé las entregas con ayuda de Claude (Anthropic). Ejecuté el código y copié las salidas de mi propia computadora.
