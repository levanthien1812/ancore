import { z } from "zod";
import { AIError } from "@/lib/ai-usage/errors";

class MobileHttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export function rejectMobileRequest(status: number, code: string): never {
  throw new MobileHttpError(status, code);
}

function headersFor(request: Request) {
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const origin = request.headers.get("origin");
  if (origin && origin === process.env.MOBILE_WEB_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key");
  }
  return headers;
}

export function mobilePreflight(request: Request) {
  return new Response(null, { status: 204, headers: headersFor(request) });
}

export async function mobileResponse(request: Request, run: () => Promise<unknown>) {
  const headers = headersFor(request);
  try {
    const body = await run();
    return body === undefined ? new Response(null, { status: 204, headers }) : Response.json(body, { headers });
  } catch (error) {
    if (error instanceof AIError) {
      return Response.json({ code: error.code, message: error.message, details: error.details }, { status: error.status, headers });
    }
    if (error instanceof MobileHttpError) {
      return Response.json({ code: error.code }, { status: error.status, headers });
    }
    console.error("Mobile API request failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ code: "AUTH_UNAVAILABLE" }, { status: 500, headers });
  }
}

export async function readMobileInput<S extends z.ZodType>(
  request: Request, schema: S, maximumBytes = 8192,
): Promise<z.infer<S>> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    rejectMobileRequest(415, "EXPECTED_JSON");
  }
  const reader = request.body?.getReader();
  if (!reader) rejectMobileRequest(400, "INVALID_JSON");
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maximumBytes) {
      await reader.cancel();
      rejectMobileRequest(413, "BODY_TOO_LARGE");
    }
    text += decoder.decode(value, { stream: true });
  }
  let body: unknown;
  try {
    body = JSON.parse(text + decoder.decode());
  } catch {
    rejectMobileRequest(400, "INVALID_JSON");
  }
  const input = schema.safeParse(body);
  if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
  return input.data;
}
