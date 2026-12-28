# Agente de IA con MCP: contrato de datos (Preentrega 1)

Primera de las tres entregas del Proyecto Final del curso **Construí tu propio agente de IA (con MCP y APIs)** de Coderhouse. Todavía no hay servidor MCP ni agente: esta entrega es la **capa de datos** de la que dependen las siguientes, un servicio que consulta la [REST Countries API](https://restcountries.com) (versión v5) y responde de forma previsible aunque la entrada o la API fallen.

## Qué hace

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
└── demo.ts                        # tres escenarios: país válido, país inexistente, entrada inválida
```

## Contratos

- **Entrada** (`CountryInputSchema`): string, `.transform()` que aplica `trim` y minúsculas, y luego mínimo 2 caracteres. Su descripción está escrita para que, más adelante, un modelo de lenguaje sepa cuándo y cómo completarla. El tipo se exporta con `z.infer`.
- **Salida** (`CountryOutputSchema`): `name` (string), `capital` (string), `population` (number) y `region` (string), con un `.refine()` que rechaza poblaciones negativas. El tipo `Country` se exporta con `z.infer`.

## Decisiones de diseño

- **Zod en runtime, no solo TypeScript.** Los tipos desaparecen al compilar; Zod valida los datos reales.
- **Solo `.safeParse()`.** Ninguna validación de datos externos usa `.parse()`: un fallo vuelve como `{ ok: false, error }` con un código (`INVALID_INPUT`, `MISSING_API_KEY`, `NOT_FOUND`, `NETWORK_ERROR`, `UPSTREAM_ERROR`, `INVALID_RESPONSE`) y un mensaje, en lugar de tumbar el proceso.
- **Los esquemas validan; el servicio consulta.** No hay lógica de red dentro de los esquemas.
- **Sin datos crudos.** Del JSON de la API se toma solo lo necesario y se devuelve el objeto ya validado.

## Cómo correrlo

Requiere Node.js 20.6 o superior y una clave gratuita de [REST Countries](https://restcountries.com) (la versión anterior de la API, v3.1, fue deprecada y la v5 exige clave).

```bash
npm install
cp .env.example .env   # completá RESTCOUNTRIES_API_KEY en el archivo .env
npm run demo
npm run typecheck
```

El `.env` real está en el `.gitignore` y nunca se sube; `.env.example` solo trae los nombres de las variables (`RESTCOUNTRIES_API_KEY` para esta entrega y `GEMINI_API_KEY`, que se usará en el Proyecto Final).

## Evidencia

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

Armé esta entrega con ayuda de Claude (Anthropic). Corrí el código y copié la salida de mi propia computadora.
