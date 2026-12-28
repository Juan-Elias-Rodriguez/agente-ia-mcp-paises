// Cliente de prueba mínimo: arranca el servidor MCP por stdio, le manda mensajes JSON-RPC
// y muestra el intercambio completo (-> lo que se envía, <- lo que responde el servidor).
// Uso: npm run build && npm run probar
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const server = spawn("node", ["dist/server.js"], {
  stdio: ["pipe", "pipe", "inherit"], // el stderr del servidor (logs) se ve directo en la consola
});

const mensajes = [
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "cliente-de-prueba", version: "1.0.0" },
    },
  },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" },
  {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "get_country_info", arguments: { countryName: "  Argentina " } },
  },
  {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "get_country_info", arguments: { countryName: "Narnia" } },
  },
  {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "get_country_info", arguments: { countryName: "a" } },
  },
];

const esperadas = mensajes.filter((m) => m.id !== undefined).length;
let recibidas = 0;

createInterface({ input: server.stdout }).on("line", (linea) => {
  console.log("<- " + JSON.stringify(JSON.parse(linea), null, 2) + "\n");
  recibidas += 1;
  if (recibidas === esperadas) server.stdin.end();
});

for (const m of mensajes) {
  console.log("-> " + JSON.stringify(m) + "\n");
  server.stdin.write(JSON.stringify(m) + "\n");
}

server.on("close", () => process.exit(0));
