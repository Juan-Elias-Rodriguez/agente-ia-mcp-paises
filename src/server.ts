import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CountryInputSchema } from "./schemas/country-input.schema.js";
import { getCountryInfo } from "./services/countries.service.js";

// Carga el .env de la raíz del proyecto (src/ y dist/ están un nivel abajo).
// Si no existe, sigue: el servicio ya responde MISSING_API_KEY de forma controlada.
try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // sin .env: no pasa nada
}

/**
 * IMPORTANTE: en el transporte stdio, la salida estándar (stdout) es el canal por el
 * que viaja JSON-RPC. Cualquier console.log corrompe el protocolo.
 * Todo el logging de este archivo va a stderr con console.error.
 */
const log = (...args: unknown[]) => console.error("[country-agent-server]", ...args);

const TOOL_NAME = "get_country_info";

/** Contrato de los argumentos de la herramienta; reutiliza el esquema de entrada de la Preentrega 1. */
const ToolArgsSchema = z.object({ countryName: CountryInputSchema });

const server = new Server(
  { name: "country-agent-server", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

// tools/list: anuncia la herramienta, qué hace y qué argumentos acepta.
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: TOOL_NAME,
      description:
        "Obtiene la capital, la población y la región de un país a partir de su nombre común en inglés (por ejemplo 'argentina' o 'japan'). " +
        "Usala cuando el usuario pregunte datos básicos de un país. No sirve para ciudades, monedas ni idiomas.",
      inputSchema: {
        type: "object",
        properties: {
          countryName: {
            type: "string",
            description:
              "Nombre común del país, en inglés, de al menos 2 caracteres. Ejemplos: argentina, brazil, japan.",
            minLength: 2,
          },
        },
        required: ["countryName"],
        additionalProperties: false,
      },
    },
  ],
}));

/** Resultado de error legible para el cliente: no corta la sesión. */
function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

// tools/call: valida los argumentos, ejecuta la lógica de negocio y devuelve el resultado.
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  log("tools/call", name);

  if (name !== TOOL_NAME) {
    return errorResult(`Herramienta desconocida: "${name}".`);
  }

  // 1) Validar ANTES de ejecutar. Si falla, nunca se llega al fetch.
  const parsed = ToolArgsSchema.safeParse(args);
  if (!parsed.success) {
    const detalle = parsed.error.issues
      .map((i) => `${i.path.join(".") || "argumentos"}: ${i.message}`)
      .join("; ");
    return errorResult(`Argumentos inválidos. ${detalle}`);
  }

  // 2) La lógica de negocio vive en el servicio de la Preentrega 1 (no se toca).
  const resultado = await getCountryInfo(parsed.data.countryName);

  if (!resultado.ok) {
    return errorResult(`${resultado.error.code}: ${resultado.error.message}`);
  }

  return {
    content: [{ type: "text" as const, text: JSON.stringify(resultado.data, null, 2) }],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log("servidor listo en stdio");
}

main().catch((error) => {
  log("error fatal:", error);
  process.exit(1);
});
