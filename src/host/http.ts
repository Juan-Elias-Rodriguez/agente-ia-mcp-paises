import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { Content } from "@google/genai";
import type { Agent } from "./agent.js";

const MAX_BODY_BYTES = 4096;
const MAX_MENSAJE = 500;
const MAX_SESIONES = 200;
const TTL_SESION_MS = 30 * 60 * 1000;
const LIMITE_POR_MINUTO = 10;

interface Sesion {
  historial: Content[];
  ultimoUso: number;
  ocupada: boolean;
}

const PAGINA = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agente de países (MCP + Gemini)</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem}
#log{white-space:pre-wrap;border:1px solid #ccc;border-radius:8px;padding:1rem;min-height:8rem}
form{display:flex;gap:.5rem;margin-top:1rem}input{flex:1;padding:.6rem}button{padding:.6rem 1rem}</style></head>
<body><h1>Agente de países</h1>
<p>Preguntame capital, población o región de un país. Ej: <em>¿Cuál de los países limítrofes de Brasil tiene mayor población?</em></p>
<div id="log"></div>
<form id="f"><input id="m" maxlength="${MAX_MENSAJE}" placeholder="Escribí tu pregunta" autocomplete="off" required><button>Enviar</button></form>
<script>
let sessionId=null;const log=document.getElementById('log');
document.getElementById('f').addEventListener('submit',async e=>{e.preventDefault();
const i=document.getElementById('m');const message=i.value;i.value='';
log.textContent+='Vos: '+message+'\\n';
try{const r=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message,sessionId})});
const d=await r.json();if(d.sessionId)sessionId=d.sessionId;
log.textContent+=(r.ok?'Agente: '+d.reply:'Error: '+(d.error||r.status))+'\\n\\n';}
catch(err){log.textContent+='Error de red\\n\\n';}});
</script></body></html>`;

export interface HttpDeps {
  agent: Agent;
  herramientas: () => string[];
  modelo: string;
}

function responder(res: ServerResponse, status: number, cuerpo: unknown): void {
  const json = JSON.stringify(cuerpo);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(json);
}

async function leerCuerpo(req: IncomingMessage): Promise<string> {
  let total = 0;
  const partes: Buffer[] = [];
  for await (const trozo of req) {
    total += (trozo as Buffer).length;
    if (total > MAX_BODY_BYTES) throw new Error("CUERPO_GRANDE");
    partes.push(trozo as Buffer);
  }
  return Buffer.concat(partes).toString("utf8");
}

export function crearServidorHttp({ agent, herramientas, modelo }: HttpDeps): Server {
  const sesiones = new Map<string, Sesion>();
  const golpes = new Map<string, number[]>();

  const limpiar = () => {
    const ahora = Date.now();
    for (const [id, s] of sesiones) if (ahora - s.ultimoUso > TTL_SESION_MS && !s.ocupada) sesiones.delete(id);
    for (const [ip, marcas] of golpes) {
      const vigentes = marcas.filter((t) => ahora - t < 60_000);
      if (vigentes.length === 0) golpes.delete(ip);
      else golpes.set(ip, vigentes);
    }
  };
  setInterval(limpiar, 60_000).unref();

  /** Límite simple por IP: protege la cuota gratuita de Gemini de un uso abusivo. */
  const excedeLimite = (ip: string): boolean => {
    const ahora = Date.now();
    const marcas = (golpes.get(ip) ?? []).filter((t) => ahora - t < 60_000);
    marcas.push(ahora);
    golpes.set(ip, marcas);
    return marcas.length > LIMITE_POR_MINUTO;
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && url.pathname === "/health") {
        return responder(res, 200, { status: "ok", modelo, herramientas: herramientas() });
      }

      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return void res.end(PAGINA);
      }

      if (req.method === "POST" && url.pathname === "/chat") {
        const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "desconocida")
          .split(",")[0]!
          .trim();
        if (excedeLimite(ip)) return responder(res, 429, { error: "Demasiadas consultas. Esperá un minuto." });

        let datos: unknown;
        try {
          datos = JSON.parse(await leerCuerpo(req));
        } catch (e) {
          const grande = e instanceof Error && e.message === "CUERPO_GRANDE";
          return responder(res, grande ? 413 : 400, { error: grande ? "Cuerpo demasiado grande." : "JSON inválido." });
        }

        const { message, sessionId } = (datos ?? {}) as { message?: unknown; sessionId?: unknown };
        if (typeof message !== "string" || message.trim() === "") {
          return responder(res, 400, { error: 'Falta "message" (texto no vacío).' });
        }
        if (message.length > MAX_MENSAJE) {
          return responder(res, 400, { error: `El mensaje supera los ${MAX_MENSAJE} caracteres.` });
        }

        let id = typeof sessionId === "string" && sesiones.has(sessionId) ? sessionId : undefined;
        if (!id) {
          if (sesiones.size >= MAX_SESIONES) return responder(res, 503, { error: "Servicio ocupado. Probá más tarde." });
          id = randomUUID();
          sesiones.set(id, { historial: [], ultimoUso: Date.now(), ocupada: false });
        }
        const sesion = sesiones.get(id)!;
        if (sesion.ocupada) return responder(res, 409, { error: "Esa conversación todavía está procesando un mensaje." });

        sesion.ocupada = true;
        try {
          const resultado = await agent.chat(sesion.historial, message.trim());
          console.log(
            `[host] chat sesion=${id.slice(0, 8)} iteraciones=${resultado.iteraciones} herramientas=${resultado.trace.length}`,
          );
          return responder(res, 200, {
            sessionId: id,
            reply: resultado.reply,
            iteraciones: resultado.iteraciones,
            topeAlcanzado: resultado.topeAlcanzado,
            herramientasUsadas: resultado.trace,
          });
        } finally {
          sesion.ocupada = false;
          sesion.ultimoUso = Date.now();
        }
      }

      return responder(res, 404, { error: "No encontrado." });
    } catch (error) {
      // Nunca se devuelve el detalle interno (podría incluir datos sensibles).
      console.error("[host] error:", error instanceof Error ? error.message : error);
      if (!res.headersSent) responder(res, 502, { error: "No se pudo procesar la consulta en este momento." });
      else res.end();
    }
  });
}
