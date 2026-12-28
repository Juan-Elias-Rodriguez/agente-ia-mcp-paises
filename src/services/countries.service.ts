import { z } from "zod";
import { CountryInputSchema } from "../schemas/country-input.schema.js";
import {
  CountryOutputSchema,
  type Country,
} from "../schemas/country-output.schema.js";

// REST Countries v5 (la v3.1 fue deprecada y ya no devuelve datos).
const REST_COUNTRIES_URL = "https://api.restcountries.com/countries/v5/name";
const TIMEOUT_MS = 8000;

/** Envoltorio de la respuesta: { data: { objects: [...] } }. Los países se validan de a uno. */
const RawListSchema = z.object({
  data: z.object({ objects: z.array(z.unknown()) }),
});

/** Solo el nombre, para encontrar la coincidencia exacta entre los resultados. */
const RawNameOnlySchema = z.object({
  names: z.object({ common: z.string() }),
});

/** Forma CRUDA que usamos de cada país: solo lo necesario, validado en runtime. */
const RawCountrySchema = z.object({
  names: z.object({ common: z.string() }),
  capitals: z
    .array(
      z.object({
        name: z.string(),
        attributes: z.object({ primary: z.boolean().nullish() }).nullish(),
      }),
    )
    .min(1),
  population: z.number(),
  region: z.string(),
});

export type CountryErrorCode =
  | "INVALID_INPUT"
  | "MISSING_API_KEY"
  | "NOT_FOUND"
  | "NETWORK_ERROR"
  | "UPSTREAM_ERROR"
  | "INVALID_RESPONSE";

export type CountryResult =
  | { ok: true; data: Country }
  | { ok: false; error: { code: CountryErrorCode; message: string } };

function fail(code: CountryErrorCode, message: string): CountryResult {
  return { ok: false, error: { code, message } };
}

function resumenIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}

/**
 * Devuelve SIEMPRE el objeto normalizado (nunca la respuesta cruda de la API) y
 * nunca lanza: los fallos vuelven como { ok: false, error }.
 */
export async function getCountryInfo(input: unknown): Promise<CountryResult> {
  // 1) Validar y normalizar la ENTRADA.
  const entrada = CountryInputSchema.safeParse(input);
  if (!entrada.success) {
    return fail("INVALID_INPUT", resumenIssues(entrada.error));
  }

  const apiKey = process.env.RESTCOUNTRIES_API_KEY?.trim();
  if (!apiKey) {
    return fail(
      "MISSING_API_KEY",
      "Falta RESTCOUNTRIES_API_KEY. Copiá .env.example como .env y completá tu clave.",
    );
  }

  // 2) Consultar la API (búsqueda por nombre, con tiempo límite).
  const url = `${REST_COUNTRIES_URL}?q=${encodeURIComponent(entrada.data)}&limit=100`;
  let respuesta: Response;
  try {
    respuesta = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail(
      "NETWORK_ERROR",
      "No se pudo conectar con REST Countries (sin red o tiempo agotado).",
    );
  }

  if (respuesta.status === 401 || respuesta.status === 403) {
    return fail("UPSTREAM_ERROR", "REST Countries rechazó la clave (revisá RESTCOUNTRIES_API_KEY).");
  }
  if (respuesta.status === 404) {
    return fail("NOT_FOUND", `No se encontró ningún país llamado "${entrada.data}".`);
  }
  if (!respuesta.ok) {
    return fail("UPSTREAM_ERROR", `REST Countries respondió con estado ${respuesta.status}.`);
  }

  let cuerpo: unknown;
  try {
    cuerpo = await respuesta.json();
  } catch {
    return fail("INVALID_RESPONSE", "La respuesta de la API no es un JSON válido.");
  }

  // 3) Validar la respuesta cruda y normalizarla al contrato de SALIDA.
  const lista = RawListSchema.safeParse(cuerpo);
  if (!lista.success) {
    return fail("INVALID_RESPONSE", `Respuesta inesperada de la API: ${resumenIssues(lista.error)}`);
  }

  // La búsqueda por nombre es parcial: nos quedamos con la coincidencia exacta.
  const exacto = lista.data.data.objects.find((item) => {
    const nombre = RawNameOnlySchema.safeParse(item);
    return nombre.success && nombre.data.names.common.toLowerCase() === entrada.data;
  });
  if (exacto === undefined) {
    return fail("NOT_FOUND", `No se encontró ningún país llamado "${entrada.data}".`);
  }

  const cruda = RawCountrySchema.safeParse(exacto);
  if (!cruda.success) {
    return fail("INVALID_RESPONSE", `Datos del país con forma inesperada: ${resumenIssues(cruda.error)}`);
  }

  const capital =
    cruda.data.capitals.find((c) => c.attributes?.primary === true) ?? cruda.data.capitals[0]!;
  const salida = CountryOutputSchema.safeParse({
    name: cruda.data.names.common,
    capital: capital.name,
    population: cruda.data.population,
    region: cruda.data.region,
  });
  if (!salida.success) {
    return fail("INVALID_RESPONSE", `Los datos no cumplen el contrato: ${resumenIssues(salida.error)}`);
  }

  return { ok: true, data: salida.data };
}
