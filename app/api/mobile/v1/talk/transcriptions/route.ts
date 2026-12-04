import { mobilePreflight, mobileResponse, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { transcribeTalkAudio } from "@/lib/talk/tutor";

export const OPTIONS = mobilePreflight;
const maxBytes = 2 * 1024 * 1024;

async function readRecording(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(type)) rejectMobileRequest(415, "TALK_INVALID_AUDIO");
  if (Number(request.headers.get("content-length")) > maxBytes) rejectMobileRequest(413, "TALK_AUDIO_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) rejectMobileRequest(400, "TALK_INVALID_AUDIO");

  const chunks: ArrayBuffer[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      rejectMobileRequest(413, "TALK_AUDIO_TOO_LARGE");
    }
    chunks.push(Uint8Array.from(value).buffer);
  }
  const form = await new Response(new Blob(chunks), {
    headers: { "Content-Type": type },
  }).formData().catch(() => rejectMobileRequest(400, "TALK_INVALID_AUDIO"));
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || !/^(audio\/(mp4|m4a|x-m4a|webm|ogg)|video\/(webm|mp4))(?:;|$)/i.test(file.type)) {
    rejectMobileRequest(422, "TALK_INVALID_AUDIO");
  }
  return file;
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const result = await transcribeTalkAudio(user.id, await readRecording(request));
    if (!result.success) {
      if (result.reason === "quota") rejectMobileRequest(429, "TALK_QUOTA_REACHED");
      rejectMobileRequest(502, "TALK_TRANSCRIPTION_FAILED");
    }
    const text = result.text.trim();
    if (!text) rejectMobileRequest(422, "TALK_NO_SPEECH");
    return { text };
  });
}
