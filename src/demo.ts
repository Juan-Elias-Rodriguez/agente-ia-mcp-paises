import { getCountryInfo } from "./services/countries.service.js";

// Carga las variables del archivo .env (si existe). El .env real no se sube al repositorio.
try {
  process.loadEnvFile();
} catch {
  // Sin .env: el servicio responde con un error controlado (MISSING_API_KEY).
}

async function escenario(titulo: string, entrada: unknown): Promise<void> {
  console.log(`\n=== ${titulo} ===`);
  console.log(`Entrada: ${JSON.stringify(entrada)}`);
  const resultado = await getCountryInfo(entrada);
  console.log("Resultado:");
  console.log(JSON.stringify(resultado, null, 2));
}

await escenario("Escenario 1: país válido (con espacios y mayúsculas)", "  Argentina ");
await escenario("Escenario 2: país inexistente", "Narnia");
await escenario("Escenario 3: entrada inválida (1 carácter)", "a");
