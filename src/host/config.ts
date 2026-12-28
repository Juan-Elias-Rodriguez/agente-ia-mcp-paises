/**
 * Configuración del host (el agente). Se lee UNA vez al arrancar y falla rápido
 * si falta algo crítico, nombrando las variables que faltan (nunca sus valores).
 */

/** Modelo por defecto. Se puede cambiar con GEMINI_MODEL sin tocar el código. */
export const DEFAULT_MODEL = "gemini-3.6-flash";

export interface Config {
  geminiApiKey: string;
  restCountriesApiKey: string;
  model: string;
  maxIterations: number;
  port: number;
}

export class ConfigError extends Error {}

function entero(valor: string | undefined, porDefecto: number, nombre: string, min: number, max: number): number {
  if (valor === undefined || valor.trim() === "") return porDefecto;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ConfigError(`${nombre} debe ser un entero entre ${min} y ${max}.`);
  }
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const faltan = ["GEMINI_API_KEY", "RESTCOUNTRIES_API_KEY"].filter(
    (nombre) => !env[nombre] || env[nombre]!.trim() === "",
  );
  if (faltan.length > 0) {
    throw new ConfigError(
      `Faltan variables de entorno obligatorias: ${faltan.join(", ")}. Copiá .env.example como .env y completalas.`,
    );
  }

  return {
    geminiApiKey: env.GEMINI_API_KEY!.trim(),
    restCountriesApiKey: env.RESTCOUNTRIES_API_KEY!.trim(),
    model: env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
    maxIterations: entero(env.MAX_ITERATIONS, 5, "MAX_ITERATIONS", 1, 10),
    port: entero(env.PORT, 3000, "PORT", 1, 65535),
  };
}
