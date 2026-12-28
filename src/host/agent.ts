import type { Content, Part } from "@google/genai";
import { validarArgumentos } from "./validators.js";

/** Lo mínimo que el agente necesita saber de una herramienta descubierta por MCP. */
export interface ToolInfo {
  name: string;
  description?: string | undefined;
  inputSchema: Record<string, unknown>;
}

export interface ToolOutcome {
  ok: boolean;
  text: string;
}

/** La "caja de herramientas": lo que el host MCP le ofrece al agente. */
export interface ToolBox {
  list(): ToolInfo[];
  call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>;
}

export interface ModelCall {
  id?: string | undefined;
  name: string;
  args: Record<string, unknown>;
}

export interface ModelTurn {
  /** El contenido tal cual lo devolvió el modelo (se conserva íntegro en el historial). */
  content: Content;
  text: string;
  calls: ModelCall[];
}

/** Función que llama al modelo con el historial actual. Se inyecta (así se puede probar sin red). */
export type GenerateFn = (contents: Content[]) => Promise<ModelTurn>;

export interface TraceEntry {
  iteracion: number;
  herramienta: string;
  argumentos: Record<string, unknown>;
  ok: boolean;
  resultado: string;
}

export interface ChatResult {
  reply: string;
  trace: TraceEntry[];
  iteraciones: number;
  topeAlcanzado: boolean;
}

export const SYSTEM_PROMPT = [
  "Sos un asistente que responde preguntas sobre países usando EXCLUSIVAMENTE las herramientas disponibles.",
  "Las herramientas te dan la capital, la población y la región de un país a partir de su nombre común en inglés.",
  "Reglas:",
  "1. Todo dato que des sobre un país (capital, población, región) tiene que salir de una herramienta. Nunca lo completes de memoria.",
  "2. Para comparar o combinar varios países, llamá a la herramienta una vez por cada país y recién después respondé.",
  "   Si la pregunta menciona 'limítrofes' o 'vecinos', primero decidí qué países son (eso podés saberlo) y consultá cada uno con la herramienta.",
  "3. Si la pregunta no es sobre datos de países que tus herramientas cubran (por ejemplo recetas, programación, clima, monedas o idiomas), decí con claridad que está fuera de tu alcance y qué sí podés hacer. No uses herramientas para eso.",
  "4. Si una herramienta devuelve un error, explicalo en una frase y, si corresponde, sugerí cómo reformular la consulta.",
  "5. Respondé en el idioma del usuario, de forma breve.",
].join("\n");

const MAX_CONTENIDOS_HISTORIAL = 40;

/** Texto de un resultado de herramienta, recortado para la traza. */
function recortar(texto: string, max = 300): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  return limpio.length > max ? `${limpio.slice(0, max)}…` : limpio;
}

/**
 * Mantiene el historial acotado sin romper pares llamada/respuesta de herramientas:
 * siempre empieza en un mensaje de usuario con texto.
 */
export function recortarHistorial(historial: Content[], max = MAX_CONTENIDOS_HISTORIAL): void {
  if (historial.length <= max) return;
  historial.splice(0, historial.length - max);
  while (historial.length > 0) {
    const primero = historial[0]!;
    const esUsuarioConTexto =
      primero.role === "user" && (primero.parts ?? []).some((p) => typeof p.text === "string");
    if (esUsuarioConTexto) break;
    historial.shift();
  }
}

export class Agent {
  constructor(
    private readonly generate: GenerateFn,
    private readonly tools: ToolBox,
    private readonly maxIterations: number,
  ) {}

  /**
   * Un turno de conversación. `historial` guarda el estado entre mensajes y se
   * actualiza aquí. Si algo falla a mitad de camino, se restaura para no dejarlo inconsistente.
   */
  async chat(historial: Content[], mensaje: string): Promise<ChatResult> {
    const largoInicial = historial.length;
    const disponibles = new Set(this.tools.list().map((t) => t.name));
    const trace: TraceEntry[] = [];

    historial.push({ role: "user", parts: [{ text: mensaje }] });

    try {
      for (let iteracion = 1; iteracion <= this.maxIterations; iteracion++) {
        const turno = await this.generate(historial);
        historial.push(turno.content);

        // Sin llamadas a herramientas: es la respuesta final.
        if (turno.calls.length === 0) {
          recortarHistorial(historial);
          return {
            reply: turno.text || "No pude generar una respuesta.",
            trace,
            iteraciones: iteracion,
            topeAlcanzado: false,
          };
        }

        // Ejecuta cada llamada propuesta y devuelve todas las respuestas juntas.
        const respuestas: Part[] = [];
        for (const llamada of turno.calls) {
          const entrada = await this.ejecutar(llamada, disponibles);
          trace.push({ iteracion, herramienta: llamada.name, argumentos: llamada.args, ...entrada.traza });
          respuestas.push({
            functionResponse: {
              ...(llamada.id ? { id: llamada.id } : {}),
              name: llamada.name,
              response: entrada.ok ? { output: entrada.texto } : { error: entrada.texto },
            },
          });
        }
        historial.push({ role: "user", parts: respuestas });
      }

      // Se agotó el tope de iteraciones: no seguimos llamando al modelo.
      recortarHistorial(historial);
      return {
        reply:
          `Llegué al máximo de ${this.maxIterations} pasos de razonamiento sin poder completar la respuesta. ` +
          "Probá con una pregunta más acotada.",
        trace,
        iteraciones: this.maxIterations,
        topeAlcanzado: true,
      };
    } catch (error) {
      historial.length = largoInicial;
      throw error;
    }
  }

  private async ejecutar(
    llamada: ModelCall,
    disponibles: Set<string>,
  ): Promise<{ ok: boolean; texto: string; traza: { ok: boolean; resultado: string } }> {
    const rechazar = (texto: string) => ({ ok: false, texto, traza: { ok: false, resultado: recortar(texto) } });

    if (!disponibles.has(llamada.name)) {
      return rechazar(`La herramienta "${llamada.name}" no existe.`);
    }

    // Validación con Zod de lo que propuso el modelo, ANTES de ejecutar.
    const validacion = validarArgumentos(llamada.name, llamada.args);
    if (!validacion.ok) return rechazar(validacion.mensaje);

    try {
      const salida = await this.tools.call(llamada.name, validacion.args);
      return { ok: salida.ok, texto: salida.text, traza: { ok: salida.ok, resultado: recortar(salida.text) } };
    } catch (error) {
      return rechazar(`Falló la ejecución de la herramienta: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
