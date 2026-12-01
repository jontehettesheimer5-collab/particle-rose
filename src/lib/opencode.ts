import { z } from "zod";
import { db } from "./db";
import { redact } from "./policy";
import type { Project, Model } from "./types";
const schema = z.array(
  z.object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string(),
    url: z.url(),
    directory: z.string().startsWith("/"),
    kind: z.enum(["gateway", "direct"]).default("direct"),
    username: z.string().optional(),
    password: z.string().optional(),
    previewUrl: z.url().optional(),
    termsVerified: z.boolean().default(false),
  }),
);
export function projects(): Project[] {
  if (process.env.OPENCODE_PROJECTS_JSON)
    return schema.parse(JSON.parse(process.env.OPENCODE_PROJECTS_JSON));
  if (!process.env.OPENCODE_SERVER_URL) return [];
  return schema.parse([
    {
      id: "workspace",
      name: process.env.PROJECT_NAME || "My workspace",
      url: process.env.OPENCODE_SERVER_URL,
      directory: process.env.OPENCODE_PROJECT_DIRECTORY || "/workspace",
      kind: process.env.OPENCODE_CONNECTION_KIND || "direct",
      username: process.env.OPENCODE_SERVER_USERNAME || "opencode",
      password: process.env.OPENCODE_SERVER_PASSWORD,
      previewUrl: process.env.PROJECT_PREVIEW_URL,
      termsVerified: process.env.OPENCODE_FREE_TERMS_VERIFIED === "true",
    },
  ]);
}
export function project(id: string) {
  const p = projects().find((p) => p.id === id);
  if (!p)
    throw new Error("Unknown project. Configure its isolated OpenCode worker.");
  return p;
}
export async function oc(
  p: Project,
  endpoint: string,
  init: RequestInit = {},
  stream = false,
) {
  const url = new URL(endpoint, p.url);
  url.searchParams.set("location[directory]", p.directory);
  const headers = new Headers(init.headers);
  if (p.password)
    headers.set(
      "Authorization",
      "Basic " +
        Buffer.from((p.username || "opencode") + ":" + p.password).toString(
          "base64",
        ),
    );
  if (
    init.body &&
    typeof init.body === "string" &&
    !headers.has("Content-Type")
  )
    headers.set("Content-Type", "application/json");
  const started = Date.now();
  const r = await fetch(url, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal || AbortSignal.timeout(stream ? 3600e3 : 45000),
  });
  if (!stream) {
    let payload: unknown;
    try {
      payload =
        init.body && typeof init.body === "string"
          ? JSON.parse(init.body)
          : undefined;
    } catch {
      payload = "binary upload";
    }
    db()
      .prepare(
        "INSERT INTO debug(owner,time,operation,latency,payload) VALUES(?,?,?,?,?)",
      )
      .run(
        "owner",
        started,
        (init.method || "GET") + " " + url.pathname,
        Date.now() - started,
        JSON.stringify(
          redact({ status: r.status, request: payload }, [p.password || ""]),
        ).slice(0, 12000),
      );
    db()
      .prepare(
        "DELETE FROM debug WHERE id NOT IN (SELECT id FROM debug ORDER BY id DESC LIMIT 200)",
      )
      .run();
  }
  if (!r.ok) {
    const retry = r.headers.get("retry-after");
    let body = await r.text();
    body = String(redact(body, [p.password || ""])).slice(0, 1500);
    throw new Error(
      r.status === 429
        ? "OpenCode rate limit reached. " +
            (retry
              ? "Retry after " + retry + " seconds."
              : "Wait before retrying.")
        : "OpenCode returned " + r.status + ". " + body,
    );
  }
  return r;
}
export async function ocJson<T = any>(
  p: Project,
  endpoint: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await oc(p, endpoint, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return r.status === 204 ? (null as T) : await r.json();
}
export async function catalog(p: Project): Promise<Model[]> {
  let result = await ocJson<{ data: Model[] }>(p, "/api/model");
  for (
    let i = 0;
    Array.isArray(result.data) && !result.data.length && i < 6;
    i++
  ) {
    await new Promise((r) => setTimeout(r, 500));
    result = await ocJson<{ data: Model[] }>(p, "/api/model");
  }
  if (!Array.isArray(result.data))
    throw new Error(
      "Unsupported OpenCode API. Cinder requires OpenCode 2.4.3.",
    );
  return result.data;
}
export function publicProject(p: Project) {
  return {
    id: p.id,
    name: p.name,
    previewUrl: p.previewUrl,
    termsVerified: p.termsVerified,
  };
}
