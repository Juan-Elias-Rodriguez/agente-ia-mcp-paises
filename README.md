# Agente de IA con MCP: servidor de países (Preentrega 2)

Proyecto del curso **Construí tu propio agente de IA (con MCP y APIs)** de Coderhouse. Este repositorio crece en tres entregas:

1. **Preentrega 1:** la capa de datos. `getCountryInfo` consulta la [REST Countries API](https://restcountries.com) (versión v5) y responde de forma previsible aunque la entrada o la API fallen.
2. **Preentrega 2 (esta):** un **servidor MCP** que expone esa capa como la herramienta `get_country_info`, para que un modelo de lenguaje pueda descubrirla y usarla.
3. **Proyecto Final:** el host con Gemini que usa la herramienta, más estado y despliegue (pendiente).

La regla de esta entrega: **la lógica de negocio no se tocó.** El servidor es solo una capa de transporte por encima de la Preentrega 1.

## Qué hace el servidor MCP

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

## Estructura

```
src/
├── schemas/
│   ├── country-input.schema.ts    # contrato de entrada (trim + minúsculas + mínimo 2 caracteres)
│   └── country-output.schema.ts   # contrato de salida: name, capital, population, region
├── services/
│   └── countries.service.ts       # getCountryInfo: validar entrada, consultar, validar salida
├── server.ts                      # Preentrega 2: servidor MCP (stdio) con la herramienta get_country_info
└── demo.ts                        # Preentrega 1: tres escenarios de la capa de datos
scripts/
└── probar-servidor.mjs            # cliente de prueba: manda JSON-RPC al servidor y muestra el intercambio
docs/
└── inspector.png                  # captura del MCP Inspector
```

`server.ts` importa los esquemas y el servicio; no contiene ninguna consulta a la API.

## Contratos

- **Entrada** (`CountryInputSchema`): string, `.transform()` que aplica `trim` y minúsculas, y luego mínimo 2 caracteres. Su descripción está escrita para que, más adelante, un modelo de lenguaje sepa cuándo y cómo completarla. El tipo se exporta con `z.infer`.
- **Salida** (`CountryOutputSchema`): `name` (string), `capital` (string), `population` (number) y `region` (string), con un `.refine()` que rechaza poblaciones negativas. El tipo `Country` se exporta con `z.infer`.

## Decisiones de diseño

- **Zod en runtime, no solo TypeScript.** Los tipos desaparecen al compilar; Zod valida los datos reales.
- **Solo `.safeParse()`.** Ninguna validación de datos externos usa `.parse()`: un fallo vuelve como `{ ok: false, error }` con un código (`INVALID_INPUT`, `MISSING_API_KEY`, `NOT_FOUND`, `NETWORK_ERROR`, `UPSTREAM_ERROR`, `INVALID_RESPONSE`) y un mensaje, en lugar de tumbar el proceso.
- **Los esquemas validan; el servicio consulta.** No hay lógica de red dentro de los esquemas.
- **Sin datos crudos.** Del JSON de la API se toma solo lo necesario y se devuelve el objeto ya validado.
- **Tool, no Resource.** La consulta recibe un argumento variable y ejecuta una acción, así que es una herramienta; los Resources son para datos que se leen, no para acciones con parámetros.
- **Validar dos veces es a propósito.** El servidor valida los argumentos antes de ejecutar (para responder con un error de protocolo claro) y `getCountryInfo` vuelve a validar, porque la capa de datos no debe depender de quién la llame.

## Cómo correrlo

Requiere Node.js 20.6 o superior y una clave gratuita de [REST Countries](https://restcountries.com) (la versión anterior de la API, v3.1, fue deprecada y la v5 exige clave).

```bash
npm install
cp .env.example .env   # completá RESTCOUNTRIES_API_KEY en el archivo .env
npm run build          # compila a dist/
npm start              # arranca el servidor MCP por stdio (queda esperando mensajes)
npm run probar         # cliente de prueba: manda tools/list y 3 tools/call y muestra el intercambio
npm run inspect        # abre el MCP Inspector contra dist/server.js
npm run demo           # demo de la capa de datos (Preentrega 1)
npm run typecheck
```

Ejemplo de mensaje JSON-RPC para llamar a la herramienta:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_country_info","arguments":{"countryName":"Argentina"}}}
```

Para usarlo desde un cliente MCP, el comando de arranque es `node dist/server.js` (con la variable `RESTCOUNTRIES_API_KEY` disponible o un `.env` en la raíz).

El `.env` real está en el `.gitignore` y nunca se sube; `.env.example` solo trae los nombres de las variables (`RESTCOUNTRIES_API_KEY` para estas entregas y `GEMINI_API_KEY`, que se usará en el Proyecto Final).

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
