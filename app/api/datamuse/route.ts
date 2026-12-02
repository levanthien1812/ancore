import { NextResponse } from "next/server";
import { suggestWords } from "@/lib/words/datamuse";

export interface DatamuseSuggestedWord {
  word: string;
  score: number;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const word = searchParams.get("w");

  if (!word || word.trim().length === 0) {
    return new Response("No word provided", { status: 400 });
  }
  return NextResponse.json(await suggestWords(word), { status: 200 });
}
