import { prisma } from "@/db/prisma";
import { generateResetPasswordToken, hashToken } from "@/lib/utils/generate-token";

const refreshLifetime = 30 * 24 * 60 * 60 * 1000;
const accessLifetime = 15 * 60 * 1000;

const userFields = { id: true, email: true, name: true, password: true, emailVerified: true } as const;
type SessionUser = { id: string; email: string; name: string | null; password: string | null; emailVerified: boolean };

const publicUser = ({ id, email, name }: SessionUser) => ({ id, email, name });
const credentialVersion = (user: SessionUser) => hashToken(JSON.stringify([user.email, user.password]));

function issueTokens(user: SessionUser) {
  const access = generateResetPasswordToken();
  const refresh = generateResetPasswordToken();
  const accessExpiresAt = new Date(Date.now() + accessLifetime);
  return {
    data: { accessHash: access.hash, refreshHash: refresh.hash, accessExpiresAt },
    response: {
      accessToken: access.token,
      refreshToken: refresh.token,
      accessTokenExpiresAt: accessExpiresAt.toISOString(),
      user: publicUser(user),
    },
  };
}

export async function createMobileSession(user: SessionUser) {
  const tokens = issueTokens(user);
  await prisma.mobileSession.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
  await prisma.mobileSession.create({
    data: {
      ...tokens.data,
      userId: user.id,
      credentialVersion: credentialVersion(user),
      expiresAt: new Date(Date.now() + refreshLifetime),
    },
  });
  return tokens.response;
}

export async function refreshMobileSession(token: string) {
  const refreshHash = hashToken(token);
  const session = await prisma.mobileSession.findUnique({
    where: { refreshHash, expiresAt: { gt: new Date() } },
    include: { user: { select: userFields } },
  });
  if (!session?.user.emailVerified || credentialVersion(session.user) !== session.credentialVersion) return null;

  const tokens = issueTokens(session.user);
  const updated = await prisma.mobileSession.updateMany({
    where: { id: session.id, refreshHash, expiresAt: { gt: new Date() } },
    data: tokens.data,
  });
  return updated.count ? tokens.response : null;
}

export async function revokeMobileSession(refreshToken: string) {
  await prisma.mobileSession.deleteMany({ where: { refreshHash: hashToken(refreshToken) } });
}

export async function getMobileUser(request: Request) {
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const now = new Date();
  const session = await prisma.mobileSession.findUnique({
    where: { accessHash: hashToken(token), accessExpiresAt: { gt: now }, expiresAt: { gt: now } },
    include: { user: { select: userFields } },
  });
  return session?.user.emailVerified && credentialVersion(session.user) === session.credentialVersion
    ? publicUser(session.user)
    : null;
}
