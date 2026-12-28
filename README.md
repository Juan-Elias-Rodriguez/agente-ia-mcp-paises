# Agente de IA con MCP y Gemini: países

Proyecto del curso **Construí tu propio agente de IA (con MCP y APIs)** de Coderhouse. Es un agente en Node.js + TypeScript que responde preguntas sobre países **usando solo herramientas**: un *host* se conecta por MCP a un servidor propio, descubre qué herramientas existen y se las ofrece a **Gemini**, que decide cuáles llamar y con qué argumentos.

El repositorio creció en tres entregas:

1. **Preentrega 1:** la capa de datos. `getCountryInfo` consulta la [REST Countries API](https://restcountries.com) (v5) y responde de forma previsible aunque la entrada o la API fallen.
2. **Preentrega 2:** un **servidor MCP** (`src/server.ts`) que expone esa capa como la herramienta `get_country_info`.
3. **Entrega final (esta versión):** el **host con Gemini** (`src/index.ts` y `src/host/`), con bucle de razonamiento, estado de conversación, servicio web y despliegue. Ver [DEPLOY.md](DEPLOY.md) para la evidencia del despliegue.

La lógica de negocio de las entregas anteriores **no se tocó**: el host se apoya en ella a través del protocolo.

**Curso completado** el 28 de diciembre de 2026. El certificado está en [`certificado/`](certificado/) y mis notas en [NOTAS.md](NOTAS.md). Notas obtenidas: Preentrega 1 94 %, Preentrega 2 96 %, Entrega final 91 %.

## Descripción del sistema

```
Usuario ──HTTP /chat──▶ Host (Node.js)                           Servidor MCP (proceso hijo, stdio)
                        ├─ Agent: bucle de razonamiento  ──────▶  tools/list  (al arrancar)
                        ├─ Gemini (motor de razonamiento)         tools/call  get_country_info
                        └─ Validación Zod de los argumentos  ◀──  REST Countries v5 (con clave)
```

- **Host** (`src/index.ts`, `src/host/`): arranca, valida la configuración, lanza el servidor MCP como proceso hijo, llama a `tools/list` y arma el agente. Expone un servicio web (`/health`, `/chat` y una página simple en `/`) o un chat por consola (`npm run chat`).
- **Servidor MCP** (`src/server.ts`): habla JSON-RPC por stdio y ejecuta la herramienta.
- **Gemini** razona: decide si necesita una herramienta, propone los argumentos y redacta la respuesta final con lo que devolvió.

## Herramientas expuestas

| Herramienta | Qué hace | Argumentos |
|---|---|---|
| `get_country_info` | Devuelve capital, población y región de un país a partir de su nombre común en inglés. | `countryName` (string, mínimo 2 caracteres) |

El agente **no** tiene esta lista escrita: la obtiene del servidor con `tools/list` en cada arranque y la convierte a declaraciones de funciones de Gemini (`src/host/gemini.ts`). Si el servidor suma otra herramienta, el agente la ve sin cambiar código.

## Cómo funciona el agente

1. **Arranque.** Si falta `GEMINI_API_KEY` o `RESTCOUNTRIES_API_KEY`, el proceso termina de inmediato nombrando la variable que falta (sin mostrar valores). Después conecta al servidor MCP y descubre las herramientas.
2. **Cada mensaje del usuario** entra a un bucle de razonamiento con **tope de 5 iteraciones** (configurable con `MAX_ITERATIONS`):
   - se envía el historial a Gemini con el *system prompt* y las herramientas;
   - si Gemini pide una o varias herramientas, el host **valida los argumentos con los esquemas Zod** antes de ejecutar (si son inválidos, no se llama a la herramienta y el modelo recibe el error), ejecuta la llamada por MCP y le devuelve el resultado;
   - si Gemini responde con texto, esa es la respuesta final;
   - si se agota el tope, el agente corta y avisa con un mensaje claro en lugar de seguir.
3. **Varios pasos.** Para preguntas como *"¿Cuál de los países limítrofes de Brasil tiene mayor población?"*, el modelo decide qué países consultar y encadena una llamada por país antes de comparar.
4. **Fuera de alcance.** El *system prompt* le exige responder solo con datos de las herramientas y admitir cuando una pregunta (por ejemplo, una receta) no corresponde a lo que sabe hacer.
5. **Estado.** Cada conversación (`sessionId`) conserva su historial entre mensajes; se limita su tamaño y se descartan las sesiones inactivas.

## Configuración y seguridad

- **Variables de entorno** (ver `.env.example`): `GEMINI_API_KEY` y `RESTCOUNTRIES_API_KEY` son obligatorias; `GEMINI_MODEL`, `MAX_ITERATIONS` y `PORT` son opcionales.
- **Nada de credenciales en el repositorio:** `.env` está en el `.gitignore`; en el hosting las claves se cargan en el panel. La clave de Gemini **no se le entrega** al proceso del servidor MCP (solo recibe la de REST Countries).
- **Servicio público:** límite de 10 consultas por minuto por IP, mensajes de hasta 500 caracteres, cuerpo máximo de 4 KB y errores genéricos hacia afuera (el detalle interno queda en los logs).
- **Modelo configurable.** La consigna original menciona `gemini-1.5-flash` y el paquete `@google/generative-ai`; ambos están retirados/deprecados por Google. Este proyecto usa el SDK vigente **`@google/genai`** y el modelo se elige con `GEMINI_MODEL` (por defecto `gemini-3.6-flash`). `npm run modelos` lista los disponibles para tu clave.

## Cómo correrlo en local

Requiere Node.js 22 o superior, una clave de [REST Countries](https://restcountries.com) y una clave gratuita de Gemini ([Google AI Studio](https://aistudio.google.com/api-keys), no pide tarjeta).

```bash
git clone https://github.com/Juan-Elias-Rodriguez/agente-ia-mcp-paises.git
cd agente-ia-mcp-paises
npm ci
cp .env.example .env     # completá las dos claves en .env
npm run build
npm start                # servicio web en http://localhost:3000
npm run chat             # alternativa: chat por consola
npm test                 # pruebas del agente (modelo simulado, sin red)
```

Probar el servicio:

```bash
curl -s localhost:3000/health
curl -s localhost:3000/chat -H 'content-type: application/json' \
  -d '{"message":"¿Cuál es la capital y la población de Argentina?"}'
```

Otros comandos: `npm run probar` (cliente de prueba del servidor MCP), `npm run inspect` (MCP Inspector), `npm run modelos`, `npm run probar-gemini`, `npm run demo` (capa de datos), `npm run typecheck`.

## Estructura

```
src/
├── index.ts                  # arranque del host: config, conexión MCP, agente, servicio web o consola
├── host/
│   ├── config.ts             # variables de entorno, con validación temprana
│   ├── mcp-client.ts         # cliente MCP (stdio): lanza el servidor y descubre las herramientas
│   ├── gemini.ts             # herramientas MCP -> declaraciones de Gemini; llamada al modelo con reintentos
│   ├── agent.ts              # bucle de razonamiento, tope de iteraciones, historial, system prompt
│   ├── validators.ts         # validación Zod de los argumentos que propone el modelo
│   └── http.ts               # servicio web: /health, /chat, página de prueba
├── server.ts                 # servidor MCP (Preentrega 2)
├── schemas/                  # contratos Zod de entrada y salida (Preentrega 1)
├── services/countries.service.ts   # capa de datos (Preentrega 1)
└── demo.ts
test/agente.test.mjs          # pruebas del bucle con un modelo simulado
scripts/                      # probar-servidor, modelos, probar-gemini
render.yaml                   # configuración de despliegue en Render
DEPLOY.md                     # evidencia del despliegue
```

---

# Entregas anteriores

## Qué hace el servidor MCP (Preentrega 2)

`src/server.ts` crea un servidor (`country-agent-server`, versión `1.0.0`) que habla JSON-RPC por **stdio** y declara la capacidad `tools`.

- **`tools/list`** anuncia `get_country_info`: obtiene capital, población y región de un país a partir de su nombre común en inglés. Su `inputSchema` exige `countryName` (string, mínimo 2 caracteres). La descripción dice qué hace y qué *no* hace, porque con ese texto el modelo decide cuándo usarla.
- **`tools/call`** valida los argumentos con el esquema de entrada de la Preentrega 1 **antes** de ejecutar nada; si fallan, nunca se llega a la API. Luego llama a `getCountryInfo` y devuelve el resultado como texto JSON.
- **Errores sin romper el protocolo:** argumentos inválidos, país inexistente o falla de la API vuelven como un resultado con `isError: true` y un mensaje legible. La conexión sigue viva.
- **Canal limpio:** en stdio la salida estándar es por donde viaja JSON-RPC, así que no hay ningún `console.log` en el flujo; todo el logging va a `stderr` con `console.error`.

## Capa de datos (Preentrega 1)

`getCountryInfo(input)` recibe el nombre de un país y devuelve **siempre** un objeto normalizado o un error descriptivo. No lanza excepciones y no deja pasar datos crudos de la API.

1. **Valida y normaliza la entrada** (texto de al menos 2 caracteres, sin espacios en los extremos, en minúsculas).
2. **Consulta la API** (búsqueda por nombre, con clave de acceso y tiempo límite de 8 segundos).
3. **Valida la respuesta cruda**, se queda con la coincidencia exacta del nombre y la convierte al contrato de salida.

## Contratos (Preentrega 1)

- **Entrada** (`CountryInputSchema`): string, `.transform()` que aplica `trim` y minúsculas, y luego mínimo 2 caracteres. Su descripción está escrita para que, más adelante, un modelo de lenguaje sepa cuándo y cómo completarla. El tipo se exporta con `z.infer`.
- **Salida** (`CountryOutputSchema`): `name` (string), `capital` (string), `population` (number) y `region` (string), con un `.refine()` que rechaza poblaciones negativas. El tipo `Country` se exporta con `z.infer`.

## Decisiones de diseño de las entregas 1 y 2

- **Zod en runtime, no solo TypeScript.** Los tipos desaparecen al compilar; Zod valida los datos reales.
- **Solo `.safeParse()`.** Ninguna validación de datos externos usa `.parse()`: un fallo vuelve como `{ ok: false, error }` con un código (`INVALID_INPUT`, `MISSING_API_KEY`, `NOT_FOUND`, `NETWORK_ERROR`, `UPSTREAM_ERROR`, `INVALID_RESPONSE`) y un mensaje, en lugar de tumbar el proceso.
- **Los esquemas validan; el servicio consulta.** No hay lógica de red dentro de los esquemas.
- **Sin datos crudos.** Del JSON de la API se toma solo lo necesario y se devuelve el objeto ya validado.
- **Tool, no Resource.** La consulta recibe un argumento variable y ejecuta una acción, así que es una herramienta; los Resources son para datos que se leen, no para acciones con parámetros.
- **Validar dos veces es a propósito.** El servidor valida los argumentos antes de ejecutar (para responder con un error de protocolo claro) y `getCountryInfo` vuelve a validar, porque la capa de datos no debe depender de quién la llame.


## Evidencia de la Preentrega 2

Salida real de `npm run probar`, copiada como texto. `->` es lo que envía el cliente y `<-` lo que responde el servidor. Se ven `tools/list` y tres llamadas a `tools/call`: una exitosa (id 3), una con país inexistente (id 4) y una con argumentos inválidos (id 5). Las dos últimas vuelven con `isError: true`. Las respuestas no llegan en orden de id porque el servidor responde en cuanto termina cada una: la inválida no consulta la API y contesta antes.

```text
> agente-ia-mcp-paises@0.2.0 probar
> node scripts/probar-servidor.mjs

-> {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"cliente-de-prueba","version":"1.0.0"}}}

-> {"jsonrpc":"2.0","method":"notifications/initialized"}

-> {"jsonrpc":"2.0","id":2,"method":"tools/list"}

-> {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_country_info","arguments":{"countryName":"  Argentina "}}}

-> {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_country_info","arguments":{"countryName":"Narnia"}}}

-> {"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"get_country_info","arguments":{"countryName":"a"}}}

<- {
  "result": {
    "protocolVersion": "2024-11-05",
    "capabilities": {
      "tools": {}
    },
    "serverInfo": {
      "name": "country-agent-server",
      "version": "1.0.0"
    }
  },
  "jsonrpc": "2.0",
  "id": 1
}

<- {
  "result": {
    "tools": [
      {
        "name": "get_country_info",
        "description": "Obtiene la capital, la población y la región de un país a partir de su nombre común en inglés (por ejemplo 'argentina' o 'japan'). Usala cuando el usuario pregunte datos básicos de un país. No sirve para ciudades, monedas ni idiomas.",
        "inputSchema": {
          "type": "object",
          "properties": {
            "countryName": {
              "type": "string",
              "description": "Nombre común del país, en inglés, de al menos 2 caracteres. Ejemplos: argentina, brazil, japan.",
              "minLength": 2
            }
          },
          "required": [
            "countryName"
          ],
          "additionalProperties": false
        }
      }
    ]
  },
  "jsonrpc": "2.0",
  "id": 2
}

<- {
  "result": {
    "content": [
      {
        "type": "text",
        "text": "Argumentos inválidos. countryName: El nombre del país debe tener al menos 2 caracteres."
      }
    ],
    "isError": true
  },
  "jsonrpc": "2.0",
  "id": 5
}

<- {
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\n  \"name\": \"Argentina\",\n  \"capital\": \"Buenos Aires\",\n  \"population\": 46466688,\n  \"region\": \"Americas\"\n}"
      }
    ]
  },
  "jsonrpc": "2.0",
  "id": 3
}

<- {
  "result": {
    "content": [
      {
        "type": "text",
        "text": "NOT_FOUND: No se encontró ningún país llamado \"narnia\"."
      }
    ],
    "isError": true
  },
  "jsonrpc": "2.0",
  "id": 4
}
```

Captura del MCP Inspector con la herramienta anunciada y una llamada ejecutada:

![MCP Inspector](docs/inspector.png)

## Evidencia de la Preentrega 1

Salida real de `npm run demo`, copiada como texto:

```text
> agente-ia-mcp-paises@0.1.0 demo
> tsx src/demo.ts


=== Escenario 1: país válido (con espacios y mayúsculas) ===
Entrada: "  Argentina "
Resultado:
{
  "ok": true,
  "data": {
    "name": "Argentina",
    "capital": "Buenos Aires",
    "population": 46466688,
    "region": "Americas"
  }
}

=== Escenario 2: país inexistente ===
Entrada: "Narnia"
Resultado:
{
  "ok": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "No se encontró ningún país llamado \"narnia\"."
  }
}

=== Escenario 3: entrada inválida (1 carácter) ===
Entrada: "a"
Resultado:
{
  "ok": false,
  "error": {
    "code": "INVALID_INPUT",
    "message": "El nombre del país debe tener al menos 2 caracteres."
  }
}
```

## Nota sobre el uso de IA

Armé estas entregas con ayuda de Claude (Anthropic). Corrí el código y copié la salida de mi propia computadora.
