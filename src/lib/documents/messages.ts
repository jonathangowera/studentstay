/** Friendly wording for document uploads, viewing and review. Pure and unit tested. */
import { MESSAGES } from "@/lib/errors";
import { ALLOWED_TEXT, NAME_MAX } from "./files";

export function documentMessage(code: string): string {
  switch (code) {
    case "FILE_MISSING":
      return "Choose a file to upload.";
    case "FILE_EMPTY":
      return "That file is empty. Choose another file.";
    case "FILE_TOO_LARGE":
    case "FILE_TYPE":
      return `Use a ${ALLOWED_TEXT}.`;
    case "FILE_NAME_TOO_LONG":
      return `Use a file name of ${NAME_MAX} characters or fewer.`;
    case "KIND_NOT_ALLOWED":
      return "You cannot upload that kind of document here.";
    case "NOT_ALLOWED":
    case "42501":
      return "You can only upload documents for your own applications or properties.";
    case "APPLICATION_CLOSED":
      return "This application is closed, so no more documents can be added.";
    case "UPLOAD_FAILED":
      return "The file could not be uploaded. Nothing was saved. Please try again.";
    case "SAVED_FILE_UNUSED":
      return "The file was uploaded but could not be recorded. It stays private and is not used. Please try again.";
    case "DOCUMENT_NOT_FOUND":
      return "We could not find that document.";
    case "VIEW_FAILED":
      return "We could not open the file just now. Please try again.";
    case "NOTE_REQUIRED":
      return "Give a note. The uploader sees it.";
    case "STATE_CHANGED":
      return "Someone else reviewed this document while you were looking. Refresh the page to see the latest decision.";
    case "REVIEW_NOT_ALLOWED":
      return "You can only review documents of your own institution's applications and properties.";
    case "BAD_INPUT":
      return "Something went wrong. Refresh the page and try again.";
    default:
      return MESSAGES[code] ?? "Something went wrong. Please try again.";
  }
}

/**
 * The code for a Supabase Storage error. Storage answers with a status code and a plain message, not "CODE: detail".
 * 413 or "Payload too large" is a file over the bucket limit; 415 or a MIME message is a refused type; 403 or a
 * row-level security message is a refused folder.
 */
export function storageErrorCode(err: unknown): string {
  const e = (err ?? {}) as { statusCode?: unknown; status?: unknown; message?: unknown };
  const status = String(e.statusCode ?? e.status ?? "");
  const message = typeof e.message === "string" ? e.message.toLowerCase() : "";
  if (status === "413" || message.includes("payload too large") || message.includes("exceeded the maximum allowed size")) return "FILE_TOO_LARGE";
  if (status === "415" || message.includes("mime type")) return "FILE_TYPE";
  if (status === "403" || message.includes("row-level security") || message.includes("unauthorized")) return "NOT_ALLOWED";
  return "UPLOAD_FAILED";
}
