import { toast } from "sonner";
import { findCambridgeWord, parseCambridgeDocument } from "./cambridge-document";

export { extractCambridgeExamples } from "./cambridge-document";

export const parseWordFromCambridge = (html: string, silent = false) => {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (!silent && !findCambridgeWord(doc)) {
    toast.error(
      "No recognizable word found in the pasted content. Please make sure to copy from Cambridge Dictionary and include the word itself in the selection.",
      { duration: 7000 },
    );
    return null;
  }
  return parseCambridgeDocument(doc, silent);
};
