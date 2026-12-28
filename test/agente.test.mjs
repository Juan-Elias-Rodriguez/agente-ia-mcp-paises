import test from "node:test";
import assert from "node:assert/strict";
import { Agent } from "../dist/host/agent.js";
import { aDeclaraciones } from "../dist/host/gemini.js";
import { ConfigError, loadConfig } from "../dist/host/config.js";

const HERRAMIENTAS = [
  {
    name: "get_country_info",
    description: "Datos de un país",
    inputSchema: {
      type: "object",
      properties: { countryName: { type: "string", minLength: 2 } },
      required: ["countryName"],
      additionalProperties: false,
    },
  },
];

/** Caja de herramientas falsa que registra las llamadas. */
function cajaFalsa() {
  const llamadas = [];
  return {
    llamadas,
    list: () => HERRAMIENTAS,
    call: async (name, args) => {
      llamadas.push({ name, args });
      return { ok: true, text: JSON.stringify({ name: args.countryName, population: 1 }) };
    },
  };
}

/** Modelo falso que va entregando respuestas ya escritas. */
function modeloGuionado(turnos) {
  let i = 0;
  const f = async () => turnos[Math.min(i++, turnos.length - 1)];
  f.llamadas = () => i;
  return f;
}

const llamar = (name, args, id) => ({
  content: { role: "model", parts: [{ functionCall: { name, args, id } }] },
  text: "",
  calls: [{ name, args, id }],
});
const responder = (text) => ({ content: { role: "model", parts: [{ text }] }, text, calls: [] });

test("varios pasos: encadena llamadas y responde con lo que devolvieron las herramientas", async () => {
  const caja = cajaFalsa();
  const modelo = modeloGuionado([
    llamar("get_country_info", { countryName: "Argentina" }, "1"),
    llamar("get_country_info", { countryName: " Chile " }, "2"),
    responder("Argentina tiene más población."),
  ]);
  const r = await new Agent(modelo, caja, 5).chat([], "¿Cuál tiene más población, Argentina o Chile?");
  assert.equal(r.reply, "Argentina tiene más población.");
  assert.equal(r.iteraciones, 3);
  assert.equal(r.topeAlcanzado, false);
  assert.deepEqual(
    caja.llamadas.map((c) => c.args.countryName),
    ["argentina", "chile"], // normalizado por Zod antes de ejecutar
  );
  assert.equal(r.trace.length, 2);
});

test("fuera de alcance: responde sin usar herramientas", async () => {
  const caja = cajaFalsa();
  const r = await new Agent(modeloGuionado([responder("Eso está fuera de mi alcance.")]), caja, 5).chat([], "¿Cómo hago una pizza?");
  assert.equal(caja.llamadas.length, 0);
  assert.equal(r.trace.length, 0);
  assert.equal(r.iteraciones, 1);
});

test("tope de iteraciones: corta y avisa con un mensaje claro", async () => {
  const caja = cajaFalsa();
  const modelo = modeloGuionado([llamar("get_country_info", { countryName: "peru" })]); // repite siempre
  const r = await new Agent(modelo, caja, 3).chat([], "dale");
  assert.equal(r.topeAlcanzado, true);
  assert.equal(modelo.llamadas(), 3);
  assert.match(r.reply, /máximo de 3 pasos/);
});

test("argumentos inválidos propuestos por el modelo no llegan a la herramienta", async () => {
  const caja = cajaFalsa();
  const modelo = modeloGuionado([llamar("get_country_info", { countryName: "a" }), responder("No pude.")]);
  const r = await new Agent(modelo, caja, 5).chat([], "x");
  assert.equal(caja.llamadas.length, 0);
  assert.equal(r.trace[0].ok, false);
  assert.match(r.trace[0].resultado, /Argumentos inválidos/);
});

test("herramienta inexistente: se rechaza sin ejecutar", async () => {
  const caja = cajaFalsa();
  const modelo = modeloGuionado([llamar("borrar_todo", {}), responder("Listo.")]);
  const r = await new Agent(modelo, caja, 5).chat([], "x");
  assert.equal(caja.llamadas.length, 0);
  assert.match(r.trace[0].resultado, /no existe/);
});

test("el historial se conserva entre mensajes y se restaura si falla el modelo", async () => {
  const caja = cajaFalsa();
  const historial = [];
  const agente = new Agent(modeloGuionado([responder("Hola"), responder("Chau")]), caja, 5);
  await agente.chat(historial, "uno");
  await agente.chat(historial, "dos");
  assert.equal(historial.length, 4);

  const roto = new Agent(async () => { throw new Error("boom"); }, caja, 5);
  await assert.rejects(() => roto.chat(historial, "tres"), /boom/);
  assert.equal(historial.length, 4);
});

test("las declaraciones de Gemini salen de las herramientas descubiertas (sin lista fija)", () => {
  const extra = { name: "otra_tool", description: "x", inputSchema: { type: "object", properties: {} } };
  const decl = aDeclaraciones([...HERRAMIENTAS, extra]);
  assert.deepEqual(decl.map((d) => d.name), ["get_country_info", "otra_tool"]);
  assert.equal("additionalProperties" in decl[0].parametersJsonSchema, false);
  assert.deepEqual(decl[0].parametersJsonSchema.required, ["countryName"]);
});

test("configuración: falla temprano nombrando variables faltantes, sin mostrar valores", () => {
  assert.throws(
    () => loadConfig({ GEMINI_API_KEY: "valor-secreto-123" }),
    (e) => e instanceof ConfigError && /RESTCOUNTRIES_API_KEY/.test(e.message) && !/valor-secreto-123/.test(e.message),
  );
  const ok = loadConfig({ GEMINI_API_KEY: "a", RESTCOUNTRIES_API_KEY: "b" });
  assert.equal(ok.maxIterations, 5);
  assert.equal(ok.port, 3000);
});
