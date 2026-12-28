import { ApiError, GoogleGenAI, type Content, type FunctionDeclaration } from "@google/genai";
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

const ESPERAS_MS = [2000, 5000, 10000];
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Crea la función que llama a Gemini. Reintenta unas pocas veces ante 429/503 (límite gratuito). */
export function crearGenerador(apiKey: string, model: string, tools: ToolInfo[]): GenerateFn {
  const ai = new GoogleGenAI({ apiKey });
  const functionDeclarations = aDeclaraciones(tools);

  return async (contents: Content[]) => {
    for (let intento = 0; ; intento++) {
      try {
        const respuesta = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: SYSTEM_PROMPT,
            tools: [{ functionDeclarations }],
            temperature: 0,
          },
        });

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
        const reintentable = error instanceof ApiError && (error.status === 429 || error.status === 503);
        if (!reintentable || intento >= ESPERAS_MS.length) throw error;
        console.log(`[host] Gemini respondió ${(error as ApiError).status}; reintento en ${ESPERAS_MS[intento]! / 1000}s`);
        await dormir(ESPERAS_MS[intento]!);
      }
    }
  };
}
