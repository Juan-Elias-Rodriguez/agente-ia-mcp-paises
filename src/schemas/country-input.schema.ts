import { z } from "zod";

/**
 * Contrato de ENTRADA: el argumento que más adelante va a enviar el modelo.
 *
 * - Acepta solo texto.
 * - Normaliza con .transform(): quita espacios de los extremos y pasa a minúsculas.
 * - Exige al menos 2 caracteres DESPUÉS de normalizar (así "  a  " no pasa).
 *
 * La descripción está pensada para que un modelo de lenguaje entienda cuándo y
 * cómo completar el campo.
 */
export const CountryInputSchema = z
  .string()
  .describe(
    "Nombre del país a consultar, en inglés (por ejemplo: argentina, brazil, japan). Mínimo 2 caracteres.",
  )
  .transform((valor) => valor.trim().toLowerCase())
  .pipe(
    z.string().min(2, "El nombre del país debe tener al menos 2 caracteres."),
  );

/** Lo que el esquema devuelve ya normalizado (string en minúsculas, sin espacios). */
export type CountryInput = z.infer<typeof CountryInputSchema>;

/** Lo que acepta antes de normalizar. */
export type CountryInputRaw = z.input<typeof CountryInputSchema>;
