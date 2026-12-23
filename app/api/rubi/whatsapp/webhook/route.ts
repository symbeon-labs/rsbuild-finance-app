import { NextResponse } from "next/server";
import {
  parseWebhookPayload, verifyWebhookChallenge, verifyWebhookSignature, whatsappConfigFromEnv
} from "@/lib/rubi-whatsapp";
import { createWhatsAppPorts, processWhatsAppMessage } from "@/lib/rubi-whatsapp-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/** Verificação oficial Meta. Sem configuração: fail-closed, nenhum dado. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const challenge = verifyWebhookChallenge(
    {
      mode: url.searchParams.get("hub.mode"),
      token: url.searchParams.get("hub.verify_token"),
      challenge: url.searchParams.get("hub.challenge")
    },
    whatsappConfigFromEnv(process.env)
  );
  if (!challenge) return new NextResponse("forbidden", { status: 403, headers: noStore });
  return new NextResponse(challenge, { status: 200, headers: noStore });
}

export async function POST(request: Request) {
  const config = whatsappConfigFromEnv(process.env);
  if (!config) return NextResponse.json({ error: "whatsapp_not_configured" }, { status: 503, headers: noStore });
  const rawBody = await request.text();
  if (!verifyWebhookSignature(rawBody, request.headers.get("x-hub-signature-256"), config)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401, headers: noStore });
  }
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400, headers: noStore });
  }
  const ports = createWhatsAppPorts(config);
  if (!ports) return NextResponse.json({ error: "whatsapp_unavailable" }, { status: 503, headers: noStore });
  const outcomes = [];
  for (const message of parseWebhookPayload(payload)) {
    outcomes.push(await processWhatsAppMessage(ports, message));
  }
  return NextResponse.json({ ok: true, processed: outcomes.length, executes: false }, { status: 200, headers: noStore });
}
