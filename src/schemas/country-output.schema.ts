import { z } from "zod";

/**
 * Contrato de SALIDA: el objeto limpio que devuelve el sistema, sin importar
 * cómo venga la respuesta cruda de la API.
 */
export const CountryOutputSchema = z
  .object({
    name: z.string().min(1),
    capital: z.string().min(1),
    population: z.number(),
    region: z.string().min(1),
  })
  .refine((pais) => pais.population >= 0, {
    message: "La población no puede ser negativa.",
    path: ["population"],
  });

export type Country = z.infer<typeof CountryOutputSchema>;
