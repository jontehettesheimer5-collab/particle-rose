// Dedicated single-project container gateway. The unprivileged agent never
// receives the gateway token, frontend login secret, database, or other volumes.
import http from "node:http";
import { spawn } from "node:child_process";
import { timingSafeEqual, randomBytes } from "node:crypto";
import { mkdir, writeFile, chown, lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = process.env.WORKSPACE_ROOT || "/workspace";
const state = process.env.AGENT_STATE_ROOT || "/agent-state";
const token = process.env.CINDER_WORKER_TOKEN;
if (!token || token.length < 32)
  throw new Error("Set CINDER_WORKER_TOKEN to at least 32 characters.");
await mkdir(root, { recursive: true });
await mkdir(state, { recursive: true });
const production = process.env.NODE_ENV === "production";
const agentUid = Number(process.env.CINDER_AGENT_UID || 1001);
if (!Number.isInteger(agentUid) || agentUid < 1000 || agentUid > 65534) throw new Error("Invalid agent UID");
if (production && process.getuid?.() !== 0)
  throw new Error(
    "The gateway must start as root so its agent child can use a separate uid.",
  );
if (production) {
  await chown(root, agentUid, agentUid);
  await chown(state, agentUid, agentUid);
}
const config = {
  update: "disable",
  share: "disabled",
  automations: false,
  policies: [
    { action: "provider.use", resource: "*", effect: "deny" },
    { action: "provider.use", resource: "opencode", effect: "allow" },
    { action: "integration.connect", resource: "*", effect: "deny" },
    { action: "plugin.use", resource: "*", effect: "deny" },
    { action: "mcp.use", resource: "*", effect: "deny" },
  ],
  agents: {
    build: { steps: 40 },
    plan: {
      steps: 20,
      mode: "primary",
      description: "Read-only analysis and implementation planning.",
      system:
        "Analyze the request and existing project, explain the proposed changes, and produce an implementation plan. Do not write, edit, delete files or run shell commands. Ask the user to switch to Build mode to implement.",
      permissions: [
        { action: "*", resource: "*", effect: "deny" },
        ...["read", "glob", "grep", "list"].map((action) => ({
          action,
          resource: "*",
          effect: "allow",
        })),
        { action: "external_directory", resource: "*", effect: "deny" },
      ],
    },
  },
  permissions: [
    { action: "external_directory", resource: "*", effect: "deny" },
  ],
};
// Root-owned global config is outside the agent's writable state.
const configPath =
  process.env.CINDER_AGENT_CONFIG || "/etc/opencode/opencode.json";
await mkdir(path.dirname(configPath), { recursive: true });
await writeFile(configPath, JSON.stringify(config), { mode: 0o644 });
const env = {
  PATH: process.env.PATH,
  HOME: state,
  XDG_CONFIG_HOME: state + "/config",
  XDG_DATA_HOME: state + "/data",
  XDG_CACHE_HOME: state + "/cache",
  OPENCODE_CONFIG: configPath,
  TERM: "xterm-256color",
};
// OpenCode snapshots/diffs require a Git-backed location. Preserve existing repos.
try {
  await lstat(path.join(root, ".git"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  await new Promise((resolve, reject) => {
    const git = spawn("git", ["init", "--initial-branch=main", "."], {
      cwd: root,
      env,
      stdio: ["ignore", "ignore", "ignore"],
      ...(production ? { uid: agentUid, gid: agentUid } : {}),
    });
    git.on("error", reject);
    git.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error("Could not initialize project Git snapshots.")),
    );
  });
}
const child = spawn(
  process.env.OPENCODE_BINARY || "/app/node_modules/.bin/opencode",
  ["serve", "--hostname", "127.0.0.1", "--port", "4096"],
  {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    ...(production ? { uid: agentUid, gid: agentUid } : {}),
  },
);
let password = "",
  ready = false,
  output = "";
child.stdout.on("data", (chunk) => {
  output = (output + chunk.toString()).slice(-8192);
  const match = output.match(/server password\s+(\S+)/);
  if (match) password = match[1];
  if (output.includes("server listening")) ready = true;
});
child.stderr.on("data", () => {});
child.on("exit", (code) => {
  ready = false;
  console.error("OpenCode worker exited with code", code);
  process.exit(code || 1);
});
process.on("SIGTERM", () => {
  child.kill("SIGTERM");
  process.exit();
});
async function files(method, relative, list, bytes) {
  const proc = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("./files.mjs", import.meta.url)),
      method,
      relative,
      list ? "1" : "",
    ],
    {
      env: { WORKSPACE_ROOT: root },
      stdio: ["pipe", "pipe", "pipe"],
      ...(production ? { uid: agentUid, gid: agentUid } : {}),
    },
  );
  let output = [],
    errors = "",
    size = 0;
  proc.stdout.on("data", (c) => {
    size += c.length;
    if (size > 3 * 1024 * 1024) proc.kill();
    else output.push(c);
  });
  proc.stderr.on("data", (c) => (errors = (errors + c).slice(-2000)));
  proc.stdin.on("error", () => {});
  proc.stdin.end(bytes);
  return await new Promise((resolve, reject) => {
    proc.on("error", reject);
    proc.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(output))
        : reject(new Error(errors || "File operation failed.")),
    );
  });
}
function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
async function body(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Request too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function authorized(req) {
  const header = req.headers.authorization || "";
  const expected =
    "Basic " + Buffer.from("opencode:" + token).toString("base64");
  const a = Buffer.from(header),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
const id = "[A-Za-z0-9_-]+";
const allowed = [
  /^\/api\/(info|model|agent|provider|event)$/,
  new RegExp("^/api/session$"),
  new RegExp(
    "^/api/session/" +
      id +
      "(?:/(?:message|permission|diff|agent|model|prompt|interrupt|shell))?$",
  ),
  new RegExp("^/api/session/" + id + "/permission/" + id + "/reply$"),
];
let active = 0;
const server = http.createServer(async (req, res) => {
  try {
    if (!authorized(req)) return send(res, 401, { error: "Unauthorized" });
    if (active > 60)
      return send(res, 429, { error: "Worker capacity reached." });
    const url = new URL(req.url, "http://worker");
    if (url.pathname === "/_cinder/health")
      return send(res, ready ? 200 : 503, { ready });
    if (url.pathname === "/_cinder/files") {
      const relative = url.searchParams.get("path") || "";
      const list = url.searchParams.get("list") === "1";
      const data = await files(
        req.method,
        relative,
        list,
        req.method === "PUT" ? await body(req) : undefined,
      );
      res.writeHead(200, {
        "Content-Type":
          req.method === "GET" && !list
            ? "text/plain; charset=utf-8"
            : "application/json",
        "Cache-Control": "no-store",
      });
      return res.end(data);
    }
    if (!allowed.some((re) => re.test(url.pathname)))
      return send(res, 404, { error: "Endpoint not exposed." });
    // Locations are server-owned. A client cannot select a sibling directory.
    url.searchParams.set("location[directory]", root);
    let bytes;
    if (!["GET", "HEAD"].includes(req.method)) {
      bytes = await body(req, 128 * 1024);
      if (bytes.length) {
        const value = JSON.parse(bytes.toString());
        if (value.location) value.location = { directory: root };
        bytes = Buffer.from(JSON.stringify(value));
      }
    }
    active++;
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    try {
      const response = await fetch(
        "http://127.0.0.1:4096" + url.pathname + url.search,
        {
          method: req.method,
          headers: {
            Authorization:
              "Basic " + Buffer.from("opencode:" + password).toString("base64"),
            "Content-Type": "application/json",
          },
          body: bytes,
          signal: abort.signal,
          duplex: "half",
        },
      );
      res.writeHead(response.status, {
        "Content-Type":
          response.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      });
      const reader = response.body?.getReader();
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!res.write(value))
            await new Promise((resolve) => res.once("drain", resolve));
        }
      res.end();
    } finally {
      active--;
    }
  } catch (e) {
    if (!res.headersSent) send(res, 400, { error: e.message });
    else res.end();
  }
});
server.requestTimeout = 60000;
server.listen(Number(process.env.PORT || 4097), "::", () =>
  console.log("Cinder isolated project gateway listening"),
);
// A configured volume limit remains necessary. This additionally stops runaway
// generated projects, including ignored node_modules, once the quota is exceeded.
setInterval(async () => {
  try {
    const check = spawn("du", ["-sk", root]);
    let data = "";
    check.stdout.on("data", (c) => (data += c));
    check.on("close", () => {
      const kib = Number(data.split(/\s/)[0]);
      if (kib > Number(process.env.PROJECT_MAX_MB || 1024) * 1024) {
        console.error("Project disk quota exceeded. Worker stopped.");
        child.kill("SIGTERM");
        process.exit(1);
      }
    });
  } catch {}
}, 30000).unref();
