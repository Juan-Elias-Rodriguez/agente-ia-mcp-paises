import { z } from "zod";
import { CountryInputSchema } from "../schemas/country-input.schema.js";

/**
 * Contratos Zod de los argumentos de cada herramienta, reutilizando los esquemas
 * de la Preentrega 1. El host valida lo que PROPONE el modelo antes de ejecutar nada.
 * (El servidor MCP vuelve a validar: doble barrera a propósito.)
 */
const validadores: Record<string, z.ZodType<Record<string, unknown>>> = {
  get_country_info: z.object({ countryName: CountryInputSchema }),
};

export type Validacion =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; mensaje: string };

export function validarArgumentos(tool: string, args: unknown): Validacion {
  const esquema = validadores[tool];
  if (!esquema) {
    // Herramienta descubierta dinámicamente sin contrato local: exigimos al menos un objeto.
    // El servidor MCP valida con su propio esquema.
    const generico = z.record(z.unknown()).safeParse(args ?? {});
    return generico.success
      ? { ok: true, args: generico.data }
      : { ok: false, mensaje: "Los argumentos deben ser un objeto." };
  }
  const resultado = esquema.safeParse(args ?? {});
  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((i) => `${i.path.join(".") || "argumentos"}: ${i.message}`)
      .join("; ");
    return { ok: false, mensaje: `Argumentos inválidos. ${detalle}` };
  }
  return { ok: true, args: resultado.data };
}
