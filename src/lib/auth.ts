import {
  createHmac,
  randomBytes,
  timingSafeEqual,
  scryptSync,
} from "node:crypto";
import { cookies } from "next/headers";
function secret() {
  const s = process.env.APP_AUTH_SECRET;
  if (!s || s.length < 32)
    throw new Error("Configure APP_AUTH_SECRET with at least 32 characters.");
  return s;
}
export function createLogin() {
  const payload = Buffer.from(
    JSON.stringify({
      user: "owner",
      exp: Date.now() + 12 * 3600e3,
      nonce: randomBytes(16).toString("hex"),
    }),
  ).toString("base64url");
  return (
    payload +
    "." +
    createHmac("sha256", secret()).update(payload).digest("base64url")
  );
}
export function verifyLogin(token: string) {
  try {
    const [payload, mac] = token.split(".");
    const expected = createHmac("sha256", secret()).update(payload).digest();
    const actual = Buffer.from(mac || "", "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      return false;
    const p = JSON.parse(Buffer.from(payload, "base64url").toString());
    return p.user === "owner" && p.exp > Date.now();
  } catch {
    return false;
  }
}
export async function requireAuth() {
  const jar = await cookies();
  if (!verifyLogin(jar.get("cinder_auth")?.value || ""))
    throw new Error("AUTH_REQUIRED");
}
export function passwordMatches(input: string) {
  const password = process.env.APP_LOGIN_PASSWORD;
  if (!password || password.length < 12)
    throw new Error(
      "Configure APP_LOGIN_PASSWORD with at least 12 characters.",
    );
  return timingSafeEqual(
    scryptSync(input, secret(), 32),
    scryptSync(password, secret(), 32),
  );
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const expected = process.env.APP_ORIGIN || new URL(request.url).origin;
  if (origin !== expected) throw new Error("Request origin rejected.");
  if (process.env.NODE_ENV === "production" && !process.env.APP_ORIGIN)
    throw new Error("Configure APP_ORIGIN before deployment.");
}
