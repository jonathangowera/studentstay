import { describe, expect, it } from "vitest";
import { APP_MAX_BYTES, checkFile, extensionOf, formatBytes, safeFileName, sniffMime, storagePath } from "./files";
import { DECISION_CHOICE, KIND_LABEL, REVIEW_DECISIONS, decisionBadge, kindsFor } from "./labels";
import { documentMessage, storageErrorCode } from "./messages";

const USER = "99999999-9999-4999-8999-999999999999";
const FILE_ID = "12345678-1234-4234-8234-123456789012";

describe("labels", () => {
  it("names every kind", () => {
    expect(KIND_LABEL.national_id).toBe("National ID or passport");
    expect(KIND_LABEL.ownership_proof).toBe("Proof of ownership");
  });

  it("allows each role only its own kinds", () => {
    expect(kindsFor("student")).toEqual(["national_id", "proof_of_enrolment"]);
    expect(kindsFor("owner")).toEqual(["national_id", "ownership_proof"]);
    for (const r of ["university_admin", "technician", "system_admin"] as const) expect(kindsFor(r)).toEqual([]);
  });

  it("gives every decision an icon, a text and a tone, and avoids forbidden words", () => {
    for (const d of REVIEW_DECISIONS) {
      const b = decisionBadge(d);
      expect(b.label && b.icon && b.tone).toBeTruthy();
      expect(`${b.label} ${DECISION_CHOICE[d].label} ${DECISION_CHOICE[d].hint}`).not.toMatch(/\b(safe|secure|legal|guaranteed|genuine)\b/i);
    }
    expect(decisionBadge("pending").label).toBe("Verification pending");
    expect(decisionBadge("nonsense").label).toBe("Verification pending");
    expect(DECISION_CHOICE.resubmission_required.note).toBe("required");
    expect(DECISION_CHOICE.requires_review.note).toBe("required");
    expect(DECISION_CHOICE.verified.note).toBe("optional");
  });
});

describe("checkFile", () => {
  const ok = (name: string, type: string, size = 1000) => checkFile({ name, type, size });

  it("accepts PDF, JPEG and PNG when the extension and type agree", () => {
    expect(ok("id.pdf", "application/pdf")).toEqual({ ok: true, mime: "application/pdf" });
    expect(ok("id.JPG", "image/jpeg")).toEqual({ ok: true, mime: "image/jpeg" });
    expect(ok("id.jpeg", "image/jpeg")).toEqual({ ok: true, mime: "image/jpeg" });
    expect(ok("id.png", "image/png")).toEqual({ ok: true, mime: "image/png" });
  });

  it("refuses other types and mismatches", () => {
    for (const [name, type] of [
      ["id.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["id.pdf", "image/png"],
      ["id.png", "application/pdf"],
      ["id", "application/pdf"],
      ["id.exe.pdf", "application/x-msdownload"],
      ["id.gif", "image/gif"],
    ]) {
      expect(ok(name, type)).toEqual({ ok: false, code: "FILE_TYPE" });
    }
  });

  it("refuses files over 4 MB, empty files, long names and no file", () => {
    expect(ok("id.pdf", "application/pdf", APP_MAX_BYTES)).toEqual({ ok: true, mime: "application/pdf" });
    expect(ok("id.pdf", "application/pdf", APP_MAX_BYTES + 1)).toEqual({ ok: false, code: "FILE_TOO_LARGE" });
    expect(ok("id.pdf", "application/pdf", 5 * 1024 * 1024)).toEqual({ ok: false, code: "FILE_TOO_LARGE" });
    expect(ok("id.pdf", "application/pdf", 0)).toEqual({ ok: false, code: "FILE_EMPTY" });
    expect(ok(`${"x".repeat(197)}.pdf`, "application/pdf")).toEqual({ ok: false, code: "FILE_NAME_TOO_LONG" });
    expect(checkFile(null)).toEqual({ ok: false, code: "FILE_MISSING" });
  });
});

describe("sniffMime", () => {
  it("recognises the first bytes of PDF, PNG and JPEG only", () => {
    expect(sniffMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe("image/png");
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    expect(sniffMime(new Uint8Array([]))).toBeNull();
  });
});

describe("safeFileName and storagePath", () => {
  it("keeps letters, numbers, dots, dashes and underscores", () => {
    expect(safeFileName("Mwalé ID (scan).PDF")).toBe("Mwale-ID-scan.pdf");
    expect(safeFileName("../../etc/passwd.png")).toBe("etc-passwd.png");
    expect(safeFileName("  .pdf")).toBe("document.pdf");
    expect(safeFileName(`${"a".repeat(120)}.jpeg`)).toHaveLength(80);
    expect(extensionOf("x.tar.PNG")).toBe("png");
  });

  it("always starts with the uploader's id, then a uuid and the safe name", () => {
    expect(storagePath(USER, FILE_ID, "My ID.pdf")).toBe(`${USER}/${FILE_ID}-My-ID.pdf`);
    expect(storagePath(USER, FILE_ID, "../../other-user/id.pdf").startsWith(`${USER}/`)).toBe(true);
    expect(storagePath(USER, FILE_ID, "../../other-user/id.pdf").split("/")).toHaveLength(2);
    expect(() => storagePath("not-a-uuid", FILE_ID, "a.pdf")).toThrow();
  });

  it("formats sizes", () => {
    expect(formatBytes(350 * 1024)).toBe("350 KB");
    expect(formatBytes(1.25 * 1024 * 1024)).toBe("1.3 MB");
  });
});

describe("messages", () => {
  it("explains the limits and the unused file", () => {
    expect(documentMessage("FILE_TOO_LARGE")).toBe("Use a PDF, JPEG or PNG, up to 4 MB.");
    expect(documentMessage("SAVED_FILE_UNUSED")).toMatch(/stays private and is not used/);
    expect(documentMessage("UNKNOWN_THING")).toBe("Something went wrong. Please try again.");
  });

  it("maps storage errors", () => {
    expect(storageErrorCode({ statusCode: "413", message: "Payload too large" })).toBe("FILE_TOO_LARGE");
    expect(storageErrorCode({ statusCode: "415", message: "mime type text/plain is not supported" })).toBe("FILE_TYPE");
    expect(storageErrorCode({ statusCode: "403", message: "new row violates row-level security policy" })).toBe("NOT_ALLOWED");
    expect(storageErrorCode({ message: "network" })).toBe("UPLOAD_FAILED");
    expect(storageErrorCode(null)).toBe("UPLOAD_FAILED");
  });
});
