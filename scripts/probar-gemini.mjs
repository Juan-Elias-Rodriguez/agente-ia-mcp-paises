// Prueba rápida de clave + modelo: pide una respuesta mínima. No imprime la clave.
// Uso: npm run probar-gemini   (usa GEMINI_MODEL del .env o el modelo por defecto)
try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch {}

const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";
if (!key) { console.error("Falta GEMINI_API_KEY en el .env"); process.exit(1); }

const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
  method: "POST",
  headers: { "x-goog-api-key": key, "content-type": "application/json" },
  body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Respondé solo con la palabra OK." }] }] }),
});
const cuerpo = await r.json().catch(() => ({}));
console.log("modelo:", model, "| estado HTTP:", r.status);
if (!r.ok) { console.log("error:", String(cuerpo?.error?.message ?? "").slice(0, 200)); process.exit(1); }
const texto = (cuerpo.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
console.log("respuesta:", texto);
