import { Prisma } from "@prisma/client";
import { prisma } from "@/db/prisma";

export type TranscriptMessage = {
  role: string;
  content: string;
  refinement?: string | null;
  explanation?: string | null;
  evaluation?: string | null;
  speakingSuggestions?: string[];
};

const messageOrder = [{ createdAt: "asc" }, { id: "asc" }] satisfies Prisma.TalkMessageOrderByWithRelationInput[];

export function getTalkSessionsForUser(userId: string, id?: string) {
  return prisma.talkSession.findMany({
    where: { userId, id },
    include: { messages: { orderBy: messageOrder } },
    orderBy: { createdAt: "desc" },
  });
}

export async function listTalkSessions(userId: string, before?: { id: string; createdAt: Date }) {
  const pageSize = 20;
  const sessions = await prisma.talkSession.findMany({
    where: {
      userId,
      ...(before && { OR: [
        { createdAt: { lt: before.createdAt } },
        { createdAt: before.createdAt, id: { lt: before.id } },
      ] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    select: { id: true, title: true, createdAt: true, _count: { select: { messages: true } } },
  });
  const items = sessions.slice(0, pageSize);
  const last = items.at(-1);
  return {
    sessions: items.map(({ _count, ...session }) => ({ ...session, messageCount: _count.messages })),
    next: last && sessions.length > pageSize ? { id: last.id, createdAt: last.createdAt } : null,
  };
}

function messageData(message: TranscriptMessage) {
  return {
    role: message.role,
    content: message.content,
    refinement: message.refinement ?? null,
    explanation: message.explanation ?? null,
    evaluation: message.evaluation ?? null,
    speakingSuggestions: message.speakingSuggestions ?? [],
  };
}

function newSession(userId: string, messages: TranscriptMessage[], id?: string) {
  return {
    id, userId, title: `Talk Session - ${new Date().toLocaleString()}`,
    messages: { create: messages.map(messageData) },
  };
}

export async function saveWebTalkSession(userId: string, messages: TranscriptMessage[], id?: string) {
  if (id) {
    await prisma.talkSession.update({
      where: { id, userId },
      data: { messages: { deleteMany: {}, create: messages.map(messageData) } },
    });
  } else {
    await prisma.talkSession.create({ data: newSession(userId, messages) });
  }
  return { success: true };
}

function sameMessage(left: TranscriptMessage, right: TranscriptMessage) {
  return JSON.stringify(messageData(left)) === JSON.stringify(messageData(right));
}

// The revision is the ID of the last stored message. The unchanged prefix keeps its original activity dates.
export async function saveMobileTalkSession(
  userId: string, id: string, revision: string | null, messages: TranscriptMessage[],
) {
  try {
    return await prisma.$transaction(async (db) => {
      const session = await db.talkSession.findUnique({
        where: { id }, include: { messages: { orderBy: messageOrder } },
      });
      if (!session) {
        if (revision) return { status: "missing" as const };
        const created = await db.talkSession.create({
          data: newSession(userId, messages, id), include: { messages: { orderBy: messageOrder } },
        });
        return { status: "saved" as const, session: created };
      }
      if (session.userId !== userId) return { status: "missing" as const };

      const stored = session.messages;
      let prefix = 0;
      while (prefix < Math.min(stored.length, messages.length) && sameMessage(stored[prefix], messages[prefix])) {
        prefix++;
      }
      if (prefix === stored.length && prefix === messages.length) return { status: "saved" as const, session };
      if ((stored.at(-1)?.id ?? null) !== revision || revision === null) return { status: "conflict" as const };

      const updated = await db.talkSession.update({
        where: { id, userId },
        data: { messages: {
          deleteMany: { id: { in: stored.slice(prefix).map((message) => message.id) } },
          create: messages.slice(prefix).map(messageData),
        } },
        include: { messages: { orderBy: messageOrder } },
      });
      return { status: "saved" as const, session: updated };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return { status: "conflict" as const };
    }
    throw error;
  }
}
