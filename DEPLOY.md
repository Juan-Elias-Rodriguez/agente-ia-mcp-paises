# Despliegue en Render

Agente de países (cliente MCP + Gemini + servicio HTTP) desplegado como Web Service gratuito en Render.

**URL pública:** https://agente-ia-mcp-paises.onrender.com

- `GET /health` → estado, modelo y herramientas descubiertas
- `GET /` → página de chat mínima
- `POST /chat` con `{"message": "...", "sessionId": "..."}` → respuesta del agente

> Plan gratuito: la instancia se duerme tras un rato sin tráfico y la primera consulta puede tardar 50 s o más.

## 1. Configuración como código

El servicio se define en [`render.yaml`](render.yaml) (Blueprint): build `npm ci --include=dev && npm run build`, start `npm start`, health check en `/health`, Node 22. Las claves (`GEMINI_API_KEY`, `RESTCOUNTRIES_API_KEY`) están declaradas con `sync: false`: **no están en el repositorio**, se cargaron a mano en el panel de Render.

Variables no secretas: `GEMINI_MODEL=gemini-3.6-flash`, `MAX_ITERATIONS=5`. Respaldo de modelos opcional con `GEMINI_FALLBACK_MODELS`.

## 2. Panel de Render

![Panel del servicio en Render](docs/render-panel.png)

El servicio `agente-ia-mcp-paises` figura como **Live**, con la URL pública, la rama `main` y el último commit.

## 3. Logs de arranque (Render)

```
==> Running 'npm start'
> agente-ia-mcp-paises@1.0.0 start
> node dist/index.js
[host] configuración OK (modelo=gemini-3.6-flash, tope de iteraciones=5, puerto=10000)
[country-agent-server] servidor listo en stdio
[host] MCP conectado: country-agent-server
[host] herramientas descubiertas: get_country_info
[host] escuchando en el puerto 10000
==> Your service is live 🎉
==> Available at your primary URL https://agente-ia-mcp-paises.onrender.com
```

Se ve que el host valida la configuración, arranca el servidor MCP como proceso hijo por stdio y descubre las herramientas con `tools/list` (no hay lista escrita a mano).

## 4. Conversaciones con el agente desplegado

Ambas se hicieron contra la URL pública con `POST /chat` (21 y 28 s en esta corrida, con la instancia gratuita y Gemini con alta demanda).

### 4.1 Consulta de varios pasos

**Usuario:** ¿Cuál de los países limítrofes de Brasil tiene mayor población?

**Herramientas invocadas** (`herramientasUsadas`, iteración 1: el modelo pide una llamada por país):

| # | Herramienta | Argumentos | ok |
|---|---|---|---|
| 1 | `get_country_info` | `{"countryName":"argentina"}` | sí |
| 2 | `get_country_info` | `{"countryName":"bolivia"}` | sí |
| 3 | `get_country_info` | `{"countryName":"colombia"}` | sí |
| 4 | `get_country_info` | `{"countryName":"guyana"}` | sí |
| 5 | `get_country_info` | `{"countryName":"paraguay"}` | sí |
| 6 | `get_country_info` | `{"countryName":"peru"}` | sí |
| 7 | `get_country_info` | `{"countryName":"suriname"}` | sí |
| 8 | `get_country_info` | `{"countryName":"uruguay"}` | sí |
| 9 | `get_country_info` | `{"countryName":"venezuela"}` | sí |

**Agente (iteración 2, sin más herramientas):**

> Entre los países limítrofes de Brasil, **Colombia** es el que tiene mayor población, con 53.399.171 habitantes.

Metadatos de la respuesta: `iteraciones: 2`, `topeAlcanzado: false`.

En una corrida anterior del mismo servicio, el agente listó además la población de cada vecino: Colombia 53.399.171, Argentina 46.466.688, Perú 34.157.732, Venezuela 28.633.711, Bolivia 11.365.333, Paraguay 6.109.644, Uruguay 3.480.601, Guyana 956.044 y Surinam 616.500.

Cada argumento propuesto por el modelo se valida con Zod **antes** de llamar a la herramienta; el servidor MCP no se modificó para este caso: el modelo aporta los nombres de los vecinos y la herramienta se llama una vez por país.

### 4.2 Pregunta fuera de alcance

**Usuario:** ¿Cómo hago una pizza?

**Herramientas invocadas:** ninguna (`herramientasUsadas: []`).

**Agente:**

> Hacer una pizza está fuera de mi alcance. Yo solo puedo proporcionar datos básicos sobre países, como su capital, población y región usando mis herramientas. Si querés saber información sobre algún país, ¡consultámelo!

Metadatos: `iteraciones: 1`, `topeAlcanzado: false`.

## 5. Robustez ante un modelo saturado

Durante el despliegue, los modelos gratuitos de Gemini 3 devolvieron 503/504 en horas pico. El host lo maneja así (ver `src/host/gemini.ts`):

- Corta cada llamada a los 20 s (`timeout`), en lugar de dejar la consulta colgada.
- Ante 404/429/500/503/504 o un corte por tiempo, prueba el siguiente modelo de `GEMINI_FALLBACK_MODELS`; si ninguno responde, espera 2 s y 5 s y repite la ronda.
- Pide poco razonamiento interno (`thinkingLevel: LOW`) en los modelos Gemini 3 para bajar la latencia.
- Si aun así falla, el servicio responde 502 con un mensaje genérico y deja el detalle solo en los logs.

## 6. Seguridad

- Ninguna clave está en el repositorio ni en su historial (`.env` está en `.gitignore`; `.env.example` solo trae marcadores).
- Las claves viven únicamente como variables de entorno en Render.
- Límites del servicio: 10 consultas por minuto por IP, mensajes de hasta 500 caracteres, cuerpo de hasta 4 KB.
