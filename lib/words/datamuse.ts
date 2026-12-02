export async function suggestWords(word: string) {
  const query = new URLSearchParams({ s: word.trim() });
  const res = await fetch(`https://api.datamuse.com/sug?${query}`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error("Word suggestions unavailable");
  const data: { word: string }[] = await res.json();
  return data.map((item) => item.word);
}
