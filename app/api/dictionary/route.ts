import { fetchDictionaryEntry } from "../../../lib/words/dictionary-provider";

export async function GET(request: Request) {
  const word = new URL(request.url).searchParams.get("w")?.trim().toLowerCase();
  if (!word) return Response.json({ error: "No word provided" }, { status: 400 });

  try {
    return Response.json(await fetchDictionaryEntry(word, request.signal));
  } catch {
    return Response.json({ error: "Dictionary unavailable" }, { status: 502 });
  }
}
