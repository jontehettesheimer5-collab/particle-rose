import { cookies } from "next/headers";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  createLogin,
  passwordMatches,
  requireAuth,
  sameOrigin,
} from "@/lib/auth";
import { db, limit, ownSession } from "@/lib/db";
import {
  catalog,
  oc,
  ocJson,
  project,
  projects,
  publicProject,
} from "@/lib/opencode";
import { freeModels, redact, rules, safeRelative } from "@/lib/policy";
import type { AgentEvent, Project } from "@/lib/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ route: string[] }> };
const pending = new Set<string>();
let streams = 0;
async function bounded(request: Request, max = 128 * 1024) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Error("Request is too large.");
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}
async function json(request: Request) {
  return JSON.parse(new TextDecoder().decode(await bounded(request)) || "{}");
}
function result(data: unknown, status = 200) {
  return Response.json(
    redact(
      data,
      projects().map((p) => p.password || ""),
    ),
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}
function key(id: string) {
  return encodeURIComponent(id);
}
async function selected(p: Project, id: string) {
  const models = freeModels(await catalog(p), p.termsVerified);
  const m = models.find((m) => m.id === id);
  if (!m)
    throw new Error(
      "This model is unavailable or not verified free. Refresh the model list. Paid fallback is disabled.",
    );
  return { id: m.id, providerID: m.providerID };
}
async function agent(p: Project, mode: "plan" | "build") {
  const a = await ocJson(p, "/api/agent");
  const item = a.data.find(
    (v: { id: string; name: string }) =>
      v.id === mode || v.name.toLowerCase() === mode,
  );
  if (!item)
    throw new Error(
      "The OpenCode server does not expose a " + mode + " agent.",
    );
  return item.id;
}
function filePath(request: Request) {
  const p = new URL(request.url).searchParams.get("path") || "";
  return p ? safeRelative(p) : "";
}
async function eventStream(request: Request, p: Project, id: string) {
  if (streams >= 4)
    throw new Error("Too many open event streams. Close another tab.");
  streams++;
  const abort = new AbortController(),
    encoder = new TextEncoder(),
    decoder = new TextDecoder();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
    cleaned = false;
  const cleanup = () => {
    if (!cleaned) {
      cleaned = true;
      streams--;
      abort.abort();
      void reader?.cancel().catch(() => {});
    }
  };
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      try {
        controller.enqueue(encoder.encode("event: ready\ndata: {}\n\n"));
        heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch {
            cleanup();
          }
        }, 15000);
        const upstream = await oc(
          p,
          "/api/event",
          { signal: AbortSignal.any([request.signal, abort.signal]) },
          true,
        );
        reader = upstream.body!.getReader();
        while (!request.signal.aborted && !abort.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer = (buffer + decoder.decode(value, { stream: true })).replace(
            /\r\n/g,
            "\n",
          );
          if (buffer.length > 2e6)
            throw new Error("Event exceeded the size limit.");
          let boundary;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const text = block
              .split("\n")
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trimStart())
              .join("\n");
            if (!text) continue;
            let event: AgentEvent;
            try {
              let parsed = JSON.parse(text);
              if (typeof parsed === "string") parsed = JSON.parse(parsed);
              event = parsed;
            } catch {
              continue;
            }
            if (event.data?.sessionID !== id) continue;
            controller.enqueue(
              encoder.encode(
                "data: " +
                  JSON.stringify(redact(event, [p.password || ""])) +
                  "\n\n",
              ),
            );
          }
        }
      } catch (e) {
        if (!request.signal.aborted && !abort.signal.aborted)
          try {
            controller.enqueue(
              encoder.encode(
                "event: stream-error\ndata: " +
                  JSON.stringify({
                    error:
                      e instanceof Error ? e.message : "Stream interrupted",
                  }) +
                  "\n\n",
              ),
            );
          } catch {}
      } finally {
        if (heartbeat) clearInterval(heartbeat);
        cleanup();
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
async function handle(request: Request, context: Context) {
  const parts = (await context.params).route;
  const route = parts.join("/");
  const method = request.method;
  try {
    if (route === "auth" && method === "POST") {
      sameOrigin(request);
      limit("login", 10, 60000);
      const input = z
        .object({ password: z.string().max(512) })
        .parse(await json(request));
      if (!passwordMatches(input.password))
        return result({ error: "Incorrect password." }, 401);
      (await cookies()).set("cinder_auth", createLogin(), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 43200,
      });
      return result({ ok: true });
    }
    await requireAuth();
    if (method !== "GET") {
      sameOrigin(request);
      limit("mutations", 60, 60000);
    }
    if (route === "auth" && method === "GET")
      return result({ authenticated: true });
    if (route === "auth" && method === "DELETE") {
      (await cookies()).delete("cinder_auth");
      return result({ ok: true });
    }
    if (route === "projects" && method === "GET")
      return result({ projects: projects().map(publicProject) });
    if (route === "debug" && method === "GET")
      return result({
        entries: db()
          .prepare(
            "SELECT time,operation,latency,payload FROM debug WHERE owner=? ORDER BY id DESC LIMIT 80",
          )
          .all("owner"),
      });
    if (route === "models" && method === "GET") {
      const p = project(new URL(request.url).searchParams.get("project") || "");
      const models = freeModels(await catalog(p), p.termsVerified);
      return result({
        models,
        checkedAt: Date.now(),
        limitation: !p.termsVerified
          ? "Free model usage through this deployment has not been verified. Review the current OpenCode terms and configure OPENCODE_FREE_TERMS_VERIFIED."
          : models.length
            ? ""
            : "No enabled, zero-cost OpenCode coding model is available. Refresh later. No paid fallback will be used.",
      });
    }
    if (route === "connection" && method === "GET") {
      const p = project(new URL(request.url).searchParams.get("project") || "");
      const info = await ocJson(p, "/api/info");
      return result({
        connected: true,
        api: "OpenCode v2 HttpApi",
        info: { ready: info.ready ?? true },
      });
    }
    if (route === "sessions" && method === "GET")
      return result({
        sessions: db()
          .prepare(
            "SELECT id,project_id,title,mode,created FROM sessions WHERE owner=? ORDER BY created DESC LIMIT 200",
          )
          .all("owner"),
      });
    if (route === "sessions" && method === "POST") {
      const input = z
        .object({
          project: z.string(),
          title: z.string().min(1).max(100),
          model: z.string().min(1),
          mode: z.enum(["plan", "build"]),
        })
        .parse(await json(request));
      const p = project(input.project);
      const model = await selected(p, input.model);
      const created = await ocJson(p, "/api/session", "POST", {
        title: input.title,
        model,
        agent: await agent(p, input.mode),
        location: { directory: p.directory },
        permissions: rules(input.mode),
      });
      const id = created.data?.id;
      if (typeof id !== "string")
        throw new Error("OpenCode returned an invalid session.");
      db()
        .prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)")
        .run(id, p.id, "owner", input.title, input.mode, Date.now());
      return result({ session: ownSession(id) }, 201);
    }
    if (parts[0] === "sessions" && parts[1]) {
      const s = ownSession(parts[1]);
      const p = project(s.project_id);
      const base = "/api/session/" + key(s.id);
      const action = parts[2] || "";
      if (!action && method === "GET") {
        const [messages, permissions, info] = await Promise.all([
          ocJson(p, base + "/message?limit=100"),
          ocJson(p, base + "/permission"),
          ocJson(p, base),
        ]);
        return result({
          session: s,
          messages: messages.data.toReversed(),
          cursor: messages.cursor,
          permissions: permissions.data,
          info: info.data,
        });
      }
      if (!action && method === "DELETE") {
        await ocJson(p, base, "DELETE");
        db()
          .prepare("DELETE FROM sessions WHERE id=? AND owner=?")
          .run(s.id, "owner");
        return result({ ok: true });
      }
      if (action === "events" && method === "GET")
        return eventStream(request, p, s.id);
      if (action === "changes" && method === "GET")
        return result(await ocJson(p, base + "/diff"));
      if (action === "command" && method === "POST") {
        if (s.mode !== "build")
          throw new Error("Switch to Build Mode to run commands.");
        if (p.kind !== "gateway")
          throw new Error("Commands require the isolated Cinder worker.");
        limit("commands", 8, 60000);
        const input = z
          .object({ command: z.string().min(1).max(4000) })
          .parse(await json(request));
        await ocJson(p, base + "/shell", "POST", input);
        return result({ ok: true });
      }
      if (action === "stop" && method === "POST") {
        await ocJson(p, base + "/interrupt", "POST");
        return result({ ok: true });
      }
      if (action === "mode" && method === "POST") {
        const input = z
          .object({ mode: z.enum(["plan", "build"]) })
          .parse(await json(request));
        await ocJson(p, base + "/interrupt", "POST");
        await ocJson(p, base, "PATCH", { permissions: rules(input.mode) });
        await ocJson(p, base + "/agent", "POST", {
          agent: await agent(p, input.mode),
        });
        db()
          .prepare("UPDATE sessions SET mode=? WHERE id=? AND owner=?")
          .run(input.mode, s.id, "owner");
        return result({ ok: true });
      }
      if (action === "prompt" && method === "POST") {
        limit("prompts", 12, 60000);
        const input = z
          .object({
            text: z.string().min(1).max(30000),
            model: z.string().min(1),
            attachments: z.array(z.string().max(250)).max(8).default([]),
          })
          .parse(await json(request));
        if (pending.has(p.id))
          throw new Error(
            "Another request is being submitted in this project.",
          );
        pending.add(p.id);
        try {
          const model = await selected(p, input.model);
          await ocJson(p, base, "PATCH", { permissions: rules(s.mode) });
          await ocJson(p, base + "/model", "POST", { model });
          const files = input.attachments.map((path) => ({
            uri: "file://" + p.directory + "/" + safeRelative(path),
          }));
          const r = await ocJson(p, base + "/prompt", "POST", {
            text: input.text,
            files,
          });
          return result({ accepted: true, data: r.data });
        } finally {
          pending.delete(p.id);
        }
      }
      if (action === "permission" && method === "POST") {
        const input = z
          .object({
            id: z.string().max(200),
            decision: z.enum(["once", "reject"]),
          })
          .parse(await json(request));
        const asks = await ocJson(p, base + "/permission");
        const ask = asks.data.find((a: { id: string }) => a.id === input.id);
        if (!ask)
          throw new Error("This permission request is no longer pending.");
        if (s.mode === "plan" && input.decision !== "reject")
          throw new Error("Switch to Build Mode before approving actions.");
        await ocJson(
          p,
          base + "/permission/" + key(input.id) + "/reply",
          "POST",
          { decision: input.decision },
        );
        return result({ ok: true });
      }
      if (action === "files") {
        const path = filePath(request);
        if (p.kind !== "gateway")
          throw new Error(
            "File editing requires the isolated Cinder worker. Existing OpenCode servers support sessions and streaming; attach a Cinder worker for file controls.",
          );
        const endpoint = "/_cinder/files?path=" + encodeURIComponent(path);
        if (method === "GET") {
          const list = new URL(request.url).searchParams.get("list") === "1";
          const r = await oc(p, endpoint + (list ? "&list=1" : ""));
          return list
            ? result(await r.json())
            : new Response(await r.text(), {
                headers: {
                  "Content-Type": "text/plain; charset=utf-8",
                  "Cache-Control": "no-store",
                },
              });
        }
        if (s.mode !== "build")
          throw new Error("Switch to Build Mode to modify project files.");
        if (!path) throw new Error("Choose a project file.");
        if (method === "PUT") {
          const content = await bounded(request, 2 * 1024 * 1024);
          await oc(p, endpoint, {
            method: "PUT",
            body: content,
            headers: { "Content-Type": "application/octet-stream" },
          });
          return result({ ok: true });
        }
        if (method === "DELETE") {
          await oc(p, endpoint, { method: "DELETE" });
          return result({ ok: true });
        }
      }
      if (action === "upload" && method === "POST") {
        if (s.mode !== "build")
          throw new Error("Switch to Build Mode to upload files.");
        if (p.kind !== "gateway")
          throw new Error("Attachments require the isolated Cinder worker.");
        const bytes = await bounded(request, 4 * 1024 * 1024);
        const form = await new Response(bytes, {
          headers: {
            "Content-Type": request.headers.get("Content-Type") || "",
          },
        }).formData();
        const file = form.get("file");
        if (!(file instanceof File) || file.size > 2 * 1024 * 1024)
          throw new Error("Choose a file up to 2 MB.");
        const name = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
        const path = safeRelative("attachments/" + randomUUID() + "/" + name);
        await oc(p, "/_cinder/files?path=" + encodeURIComponent(path), {
          method: "PUT",
          body: new Uint8Array(await file.arrayBuffer()),
          headers: { "Content-Type": "application/octet-stream" },
        });
        return result({ path, name });
      }
    }
    return result({ error: "Not found." }, 404);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected server error.";
    return result(
      { error: message },
      message === "AUTH_REQUIRED"
        ? 401
        : /Rate limit/i.test(message)
          ? 429
          : /not found/i.test(message)
            ? 404
            : 400,
    );
  }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const PUT = handle;
