import { ApiError, GoogleGenAI, ThinkingLevel, type Content, type FunctionDeclaration } from "@google/genai";
import { SYSTEM_PROMPT, type GenerateFn, type ModelCall, type ToolInfo } from "./agent.js";

/**
 * Convierte las herramientas DESCUBIERTAS por MCP (tools/list) en declaraciones de
 * funciones de Gemini. No hay ninguna lista escrita a mano: si el servidor suma
 * una herramienta, el agente la ve en el próximo arranque.
 */
export function aDeclaraciones(tools: ToolInfo[]): FunctionDeclaration[] {
  return tools.map((t) => {
    const { $schema: _ignorado, additionalProperties: _ignorado2, ...esquema } = t.inputSchema as Record<string, unknown>;
    return {
      name: t.name,
      description: t.description ?? "",
      parametersJsonSchema: esquema,
    };
  });
}

const ESPERAS_MS = [2000, 5000];
/** Si un modelo no responde en este tiempo, se corta la llamada y se prueba el siguiente. */
const TIMEOUT_GEMINI_MS = 20_000;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 404 (modelo no disponible), 429/500/503/504 del servicio, o un corte por tiempo: conviene probar otro modelo o reintentar. */
function esTransitorio(error: unknown): boolean {
  if (error instanceof ApiError) return [404, 429, 500, 503, 504].includes(error.status ?? 0);
  const texto = error instanceof Error ? `${error.name} ${error.message}`.toLowerCase() : "";
  return texto.includes("timeout") || texto.includes("timed out") || texto.includes("abort");
}

/**
 * Crea la función que llama a Gemini. `models` es la lista en orden de preferencia:
 * si el primero está saturado (503/429) o no responde a tiempo, se prueba el siguiente
 * antes de reintentar. Así un pico de demanda de un modelo no deja colgado al agente.
 */
export function crearGenerador(apiKey: string, models: string[], tools: ToolInfo[]): GenerateFn {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: TIMEOUT_GEMINI_MS } });
  const functionDeclarations = aDeclaraciones(tools);

  return async (contents: Content[]) => {
    let ultimoError: unknown;
    for (let ronda = 0; ronda <= ESPERAS_MS.length; ronda++) {
      for (const model of models) {
        try {
          const inicio = Date.now();
          console.log(`[host] llamando a Gemini (${model}, ${contents.length} mensajes en el historial)`);
          const respuesta = await ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction: SYSTEM_PROMPT,
              tools: [{ functionDeclarations }],
              temperature: 0,
              // Menos "razonamiento interno" = respuestas más rápidas (el agente solo elige herramientas y resume).
              ...(model.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          });

          console.log(`[host] Gemini (${model}) respondió en ${Date.now() - inicio} ms`);
          const content = respuesta.candidates?.[0]?.content;
          if (!content) throw new Error("El modelo no devolvió contenido (posible bloqueo de seguridad).");

          const calls: ModelCall[] = (respuesta.functionCalls ?? []).map((c) => ({
            id: c.id,
            name: c.name ?? "",
            args: (c.args ?? {}) as Record<string, unknown>,
          }));
          const text = (content.parts ?? [])
            .filter((p) => typeof p.text === "string" && !p.thought)
            .map((p) => p.text)
            .join("")
            .trim();

          return { content, text, calls };
        } catch (error) {
          ultimoError = error;
          console.error(`[host] error con ${model}: ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`);
          if (!esTransitorio(error)) throw error;
        }
      }
      if (ronda < ESPERAS_MS.length) {
        console.log(`[host] ningún modelo disponible; reintento en ${ESPERAS_MS[ronda]! / 1000}s`);
        await dormir(ESPERAS_MS[ronda]!);
      }
    }
    throw ultimoError;
  };
}
