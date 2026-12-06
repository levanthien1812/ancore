import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/db/prisma";
import { readAIUsageReport, setAIAllowance } from "@/lib/ai-usage/admin";
import { mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";

const userId = z.string().min(1).max(100);

async function requireAdmin() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) rejectMobileRequest(401, "INVALID_SESSION");
  const actor = await prisma.user.findUnique({ where: { id }, select: { role: true } });
  if (actor?.role !== "admin") rejectMobileRequest(403, "FORBIDDEN");
}

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const query = z.object({
      days: z.coerce.number().int().min(1).max(90).default(30), userId: userId.optional(),
    }).safeParse(Object.fromEntries(params));
    if (!query.success) rejectMobileRequest(422, "INVALID_INPUT");
    return readAIUsageReport(query.data.days, query.data.userId);
  });
}

export function PATCH(request: Request) {
  return mobileResponse(request, async () => {
    await requireAdmin();
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) rejectMobileRequest(403, "FORBIDDEN");
    const input = await readMobileInput(request, z.object({ userId, allowance: z.number().int().min(0).max(100_000).nullable() }));
    if (!await setAIAllowance(input.userId, input.allowance)) rejectMobileRequest(404, "ACCOUNT_NOT_FOUND");
  });
}
