import type { Model } from "./types";
// Price metadata is authoritative. Missing, negative, nonfinite or tiered paid
// prices are rejected, even if a model calls itself "free".
export function freeModels(models: Model[], termsVerified: boolean): Model[] {
  if (!termsVerified) return [];
  return models
    .filter(
      (m) =>
        m.providerID === "opencode" &&
        m.enabled &&
        m.status !== "deprecated" &&
        m.capabilities?.tools &&
        Array.isArray(m.cost) &&
        m.cost.length > 0 &&
        m.cost.every((c) =>
          [c.input, c.output, c.cache?.read, c.cache?.write].every(
            (n) => typeof n === "number" && Number.isFinite(n) && n === 0,
          ),
        ),
    )
    .sort(
      (a, b) =>
        Number(/deepseek.*v4[.-]1.*flash/i.test(b.name + " " + b.id)) -
          Number(/deepseek.*v4[.-]1.*flash/i.test(a.name + " " + a.id)) ||
        a.name.localeCompare(b.name),
    );
}
export function rules(mode: "plan" | "build") {
  return [
    { action: "*", resource: "*", effect: mode === "plan" ? "deny" : "ask" },
    ...["read", "glob", "grep", "list"].map((action) => ({
      action,
      resource: "*",
      effect: "allow",
    })),
    { action: "external_directory", resource: "*", effect: "deny" },
    ...["task", "subagent", "question", "skill", "websearch"].map((action) => ({
      action,
      resource: "*",
      effect: "deny",
    })),
    ...["edit", "write", "apply_patch", "shell", "bash", "codemode"].map(
      (action) => ({
        action,
        resource: "*",
        effect: mode === "plan" ? "deny" : "ask",
      }),
    ),
  ];
}
export function safeRelative(path: string) {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((s) => s === ".." || s === "." || !s) ||
    /[\x00-\x1f]/.test(path)
  )
    throw new Error("Invalid project path.");
  if (
    path
      .split("/")
      .some((p) => [".git", ".opencode", "node_modules"].includes(p)) ||
    /(^|\/)opencode\.jsonc?$/.test(path) ||
    /(^|\/)\.env($|\.)/.test(path)
  )
    throw new Error("This path is protected.");
  return path;
}
export function redact(value: unknown, secrets: string[] = []): unknown {
  if (typeof value === "string") {
    let text = value
      .replace(/(?:sk-|gsk_|ghp_|github_pat_)[A-Za-z0-9_-]{12,}/g, "[REDACTED]")
      .replace(
        /(authorization|password|api[_-]?key|token|secret)\s*[:=]\s*[^\s,;}]+/gi,
        "$1=[REDACTED]",
      );
    for (const secret of secrets.filter((s) => s.length > 3))
      text = text.split(secret).join("[REDACTED]");
    return text;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, secrets));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        /password|secret|authorization|cookie|api.?key|access.?token/i.test(k)
          ? "[REDACTED]"
          : redact(v, secrets),
      ]),
    );
  return value;
}
