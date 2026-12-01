export async function GET() {
  return Response.json(
    { status: "ok", service: "cinder-code" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
