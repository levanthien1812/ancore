import { compare } from "bcrypt-ts-edge";
import { prisma } from "@/db/prisma";

// Give missing accounts the same password-check work as existing accounts.
const dummyHash = "$2b$10$K7L1OJ45/4Y2nV8oaODvXuqsiNmoYYxRYZvq5R7bGDoV.oVq95V5a";

export async function findUserByEmail(email: string) {
  const exact = await prisma.user.findUnique({ where: { email } });
  if (exact) return exact;
  const matches = await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    take: 2,
  });
  return matches.length === 1 ? matches[0] : null;
}

export async function checkCredentials(email: string, password: string) {
  const user = await findUserByEmail(email);
  const matches = await compare(password, user?.password ?? dummyHash);
  if (!user?.password || !matches) {
    return { status: "invalid", exists: Boolean(user) } as const;
  }
  if (!user.emailVerified) return { status: "unverified" } as const;
  return { status: "verified", user } as const;
}
