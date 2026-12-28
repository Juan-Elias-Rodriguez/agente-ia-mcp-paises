import { createInterface } from "node:readline/promises";
import type { Content } from "@google/genai";
import { Agent } from "./host/agent.js";
import { ConfigError, loadConfig } from "./host/config.js";
import { crearGenerador } from "./host/gemini.js";
import { crearServidorHttp } from "./host/http.js";
import { connectMcp } from "./host/mcp-client.js";

// En local se leen las variables de .env; en el hosting vienen del panel. Si no hay archivo, sigue.
try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // sin .env
}

async function main() {
  // 1) Falla temprano si falta configuración crítica (solo nombra variables, nunca valores).
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`[host] ERROR de configuración: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
  console.log(
    `[host] configuración OK (modelo=${config.model}, tope de iteraciones=${config.maxIterations}, puerto=${config.port})`,
  );

  // 2) Conecta al servidor MCP y descubre las herramientas (tools/list).
  const mcp = await connectMcp(config.restCountriesApiKey);
  const herramientas = mcp.list();
  console.log(`[host] MCP conectado: ${mcp.serverName}`);
  console.log(`[host] herramientas descubiertas: ${herramientas.map((t) => t.name).join(", ") || "(ninguna)"}`);
  if (herramientas.length === 0) throw new Error("El servidor MCP no expone herramientas.");

  // 3) Arma el agente con Gemini como motor de razonamiento.
  const generar = crearGenerador(config.geminiApiKey, [config.model, ...config.fallbackModels], herramientas);
  const agente = new Agent(generar, mcp, config.maxIterations);

  const apagar = async () => {
    await mcp.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGTERM", apagar);
  process.on("SIGINT", apagar);

  // Modo consola: npm run chat
  if (process.argv.includes("--cli")) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const historial: Content[] = [];
    console.log("Escribí tu pregunta (vacío para salir).");
    for (;;) {
      const linea = (await rl.question("> ")).trim();
      if (!linea) break;
      try {
        const r = await agente.chat(historial, linea);
        for (const t of r.trace) {
          console.log(`  [herramienta] ${t.herramienta}(${JSON.stringify(t.argumentos)}) -> ${t.ok ? "ok" : "error"}`);
        }
        console.log(r.reply);
      } catch (error) {
        console.error("Error:", error instanceof Error ? error.message : error);
      }
    }
    rl.close();
    await mcp.close();
    return;
  }

  // Modo servicio web (el que se despliega).
  const servidor = crearServidorHttp({ agent: agente, herramientas: () => herramientas.map((t) => t.name), modelo: config.model });
  servidor.listen(config.port, "0.0.0.0", () => {
    console.log(`[host] escuchando en el puerto ${config.port}`);
  });
}

main().catch((error) => {
  console.error("[host] error fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});
