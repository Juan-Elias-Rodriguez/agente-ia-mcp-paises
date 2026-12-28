import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import type { ToolBox, ToolInfo, ToolOutcome } from "./agent.js";

export interface McpConnection extends ToolBox {
  serverName: string;
  close(): Promise<void>;
}

/**
 * Lanza el servidor MCP de la Preentrega 2 como proceso hijo (stdio), hace el
 * handshake y descubre las herramientas con tools/list.
 *
 * Al hijo solo le pasamos lo mínimo (entorno seguro por defecto + la clave de
 * REST Countries). La clave de Gemini NO se le entrega.
 */
export async function connectMcp(restCountriesApiKey: string): Promise<McpConnection> {
  const serverPath = fileURLToPath(new URL("../server.js", import.meta.url));

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { ...getDefaultEnvironment(), RESTCOUNTRIES_API_KEY: restCountriesApiKey },
    stderr: "inherit",
  });

  const client = new Client({ name: "country-agent-host", version: "1.0.0" }, { capabilities: {} });
  await client.connect(transport);

  // Descubrimiento dinámico: nada de listas escritas a mano.
  const listado = await client.listTools();
  const tools: ToolInfo[] = listado.tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema as Record<string, unknown>,
  }));

  return {
    serverName: client.getServerVersion()?.name ?? "desconocido",
    list: () => tools,
    async call(name, args): Promise<ToolOutcome> {
      const respuesta = await client.callTool({ name, arguments: args }, undefined, { timeout: 20_000 });
      const contenido = Array.isArray(respuesta.content) ? respuesta.content : [];
      const texto = contenido
        .map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : ""))
        .filter(Boolean)
        .join("\n");
      return { ok: respuesta.isError !== true, text: texto || "(sin contenido)" };
    },
    close: () => client.close(),
  };
}
