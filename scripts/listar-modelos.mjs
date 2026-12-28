// Lista los modelos de Gemini disponibles para TU clave (los que sirven para generar texto).
// Uso: npm run modelos
try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch {}

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error("Falta GEMINI_API_KEY en el .env"); process.exit(1); }

const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
  headers: { "x-goog-api-key": key },
});
if (!r.ok) { console.error("Error", r.status, (await r.text()).slice(0, 200)); process.exit(1); }

const { models = [] } = await r.json();
const utiles = models
  .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
  .map((m) => m.name.replace("models/", ""))
  .filter((n) => /gemini/.test(n))
  .sort();
console.log(`Modelos con generateContent (${utiles.length}):`);
for (const n of utiles) console.log(" -", n);
