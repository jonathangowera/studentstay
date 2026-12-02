import { beforeEach, describe, expect, it, vi } from "vitest";
import { USER_ID, fakeSupabase, redirectTarget, type Call } from "@/test/fake-supabase";
import type { Role } from "@/lib/auth/roles";
import { documentMessage } from "@/lib/documents/messages";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const current: { client: unknown } = { client: null };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));

import { reviewDocumentAction, uploadDocumentAction, viewDocumentAction } from "./documents";

const APP = "11111111-1111-4111-8111-111111111111";
const LISTING = "77777777-7777-4777-8777-777777777777";
const BIZ = "88888888-8888-4888-8888-888888888888";
const DOC = "33333333-3333-4333-8333-333333333333";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Setup = { app?: { status: string } | null; listings?: string[]; uploadError?: unknown; insertError?: unknown };

function signIn(role: Role | null, s: Setup = {}) {
  const fake = fakeSupabase(role, (c: Call) => {
    if (c.table === "applications") return { data: s.app === null ? null : { id: APP, status: s.app?.status ?? "submitted" } };
    if (c.table === "partners") return { data: [{ id: BIZ, business_name: "Demo" }] };
    if (c.table === "listings") return { data: (s.listings ?? [LISTING]).map((id) => ({ id })) };
    if (c.storage && c.op === "upload") return s.uploadError ? { error: s.uploadError } : { data: { path: "x" } };
    if (c.table === "documents" && c.op === "insert") return s.insertError ? { error: s.insertError } : { data: null };
    if (c.table === "documents") return { data: { id: DOC, storage_path: `${USER_ID}/x-id.pdf`, original_name: "id.pdf" } };
    if (c.storage && c.op === "createSignedUrl") return { data: { signedUrl: "https://example.test/signed" } };
    return undefined;
  });
  current.client = fake.client;
  return fake;
}

function form(fields: Record<string, string>, file?: { name: string; type: string; bytes?: Uint8Array; size?: number } | null) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (file) {
    const body = file.size !== undefined ? new Uint8Array(file.size) : (file.bytes ?? PDF);
    if (file.size !== undefined && file.bytes) body.set(file.bytes);
    fd.set("file", new File([body as Uint8Array<ArrayBuffer>], file.name, { type: file.type }));
  }
  return fd;
}

const idle = { status: "idle" as const };
const studentUpload = (fields: Record<string, string> = {}, file: Parameters<typeof form>[1] = { name: "My ID.pdf", type: "application/pdf" }) =>
  uploadDocumentAction(idle, form({ kind: "national_id", application_id: APP, ...fields }, file)).catch((e: unknown) => e);
const ownerUpload = (fields: Record<string, string> = {}, file: Parameters<typeof form>[1] = { name: "Title deed.pdf", type: "application/pdf" }) =>
  uploadDocumentAction(idle, form({ kind: "ownership_proof", listing_id: LISTING, ...fields }, file)).catch((e: unknown) => e);

const uploaded = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.storage && c.op === "upload");
const inserted = (fake: ReturnType<typeof signIn>) => fake.calls.find((c) => c.table === "documents" && c.op === "insert");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("uploadDocumentAction refuses other roles", () => {
  it.each<Role>(["university_admin", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await studentUpload())).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in before any data is read", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await studentUpload())).toMatch(/^\/sign-in\?next=/);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("student upload", () => {
  it("checks the application, uploads under the student's own folder, then inserts the row", async () => {
    const fake = signIn("student");
    const out = await studentUpload();
    expect(out).toEqual({ status: "success", message: "Uploaded. It waits for review by the accommodation office." });
    const order = fake.dataCalls().map((c) => c.table ?? `storage:${c.op}`);
    expect(order).toEqual(["applications", "storage:upload", "documents"]);
    const up = uploaded(fake)?.payload as { path: string; options: { contentType: string; upsert: boolean } };
    expect(up.path.startsWith(`${USER_ID}/`)).toBe(true);
    expect(up.path).toMatch(new RegExp(`^${USER_ID}/[0-9a-f-]{36}-My-ID\\.pdf$`));
    expect(up.options).toEqual({ contentType: "application/pdf", upsert: false });
    expect(fake.calls.find((c) => c.table === "applications")?.filters).toContain(`eq:"student_id","${USER_ID}"`);
    expect(inserted(fake)?.payload).toEqual({
      uploader_id: USER_ID,
      application_id: APP,
      listing_id: null,
      kind: "national_id",
      storage_path: up.path,
      original_name: "My ID.pdf",
      mime_type: "application/pdf",
      size_bytes: PDF.length,
    });
    // Never a public URL, never the review columns.
    expect(fake.calls.some((c) => c.op === "getPublicUrl")).toBe(false);
    expect(inserted(fake)?.payload).not.toHaveProperty("review_decision");
  });

  it("refuses another student's application before uploading", async () => {
    const fake = signIn("student", { app: null });
    expect(((await studentUpload()) as { code?: string }).code).toBe("NOT_ALLOWED");
    expect(uploaded(fake)).toBeUndefined();
    expect(inserted(fake)).toBeUndefined();
  });

  it("refuses a closed application", async () => {
    const fake = signIn("student", { app: { status: "withdrawn" } });
    expect(((await studentUpload()) as { code?: string }).code).toBe("APPLICATION_CLOSED");
    expect(uploaded(fake)).toBeUndefined();
  });

  it("refuses a kind students may not upload, before reading anything", async () => {
    const fake = signIn("student");
    const out = (await studentUpload({ kind: "ownership_proof" })) as { code?: string; fieldErrors?: Record<string, string> };
    expect(out.code).toBe("KIND_NOT_ALLOWED");
    expect(out.fieldErrors?.kind).toBe(documentMessage("KIND_NOT_ALLOWED"));
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses a listing upload from a student", async () => {
    const fake = signIn("student");
    expect(((await studentUpload({ listing_id: LISTING })) as { code?: string }).code).toBe("BAD_INPUT");
    expect(fake.dataCalls()).toEqual([]);
  });

  it.each([
    ["a Word file", { name: "id.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, "FILE_TYPE"],
    ["a PDF name with PNG contents", { name: "id.pdf", type: "application/pdf", bytes: PNG }, "FILE_TYPE"],
    ["a file over 4 MB", { name: "id.pdf", type: "application/pdf", bytes: PDF, size: 4 * 1024 * 1024 + 1 }, "FILE_TOO_LARGE"],
    ["a file over 5 MB", { name: "id.pdf", type: "application/pdf", bytes: PDF, size: 5 * 1024 * 1024 + 1 }, "FILE_TOO_LARGE"],
    ["no file", null, "FILE_MISSING"],
  ] as const)("refuses %s before reading or uploading anything", async (_label, file, code) => {
    const fake = signIn("student");
    const out = (await studentUpload({}, file as never)) as { code?: string; fieldErrors?: Record<string, string> };
    expect(out.code).toBe(code);
    expect(out.fieldErrors?.file).toBe(documentMessage(code));
    expect(fake.dataCalls()).toEqual([]);
  });

  it("maps a storage refusal and does not insert", async () => {
    const fake = signIn("student", { uploadError: { statusCode: "413", message: "Payload too large" } });
    const out = (await studentUpload()) as { code?: string; errorRef?: string };
    expect(out.code).toBe("FILE_TOO_LARGE");
    expect(out.errorRef).toMatch(/^REF-/);
    expect(inserted(fake)).toBeUndefined();
  });

  it("says the file stays private and unused when the row cannot be saved", async () => {
    signIn("student", { insertError: { code: "42501", message: "new row violates row-level security policy" } });
    const out = (await studentUpload()) as { code?: string; message?: string; errorRef?: string };
    expect(out.code).toBe("SAVED_FILE_UNUSED");
    expect(out.message).toMatch(/stays private and is not used/);
    expect(out.errorRef).toMatch(/^REF-/);
  });
});

describe("owner upload", () => {
  it("uploads an ownership proof for the owner's own listing", async () => {
    const fake = signIn("owner");
    expect(((await ownerUpload()) as { status: string }).status).toBe("success");
    const row = inserted(fake)?.payload as Record<string, unknown>;
    expect(row).toMatchObject({ uploader_id: USER_ID, application_id: null, listing_id: LISTING, kind: "ownership_proof" });
    expect(String(row.storage_path).startsWith(`${USER_ID}/`)).toBe(true);
  });

  it("allows a national ID for owners, but not proof of enrolment", async () => {
    expect(((await ownerUpload({ kind: "national_id" })) as { status: string }).status).toBe("success");
    const fake = signIn("owner");
    expect(((await ownerUpload({ kind: "proof_of_enrolment" })) as { code?: string }).code).toBe("KIND_NOT_ALLOWED");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("refuses another owner's listing before uploading", async () => {
    const fake = signIn("owner", { listings: ["76767676-7676-4767-8767-767676767676"] });
    expect(((await ownerUpload()) as { code?: string }).code).toBe("NOT_ALLOWED");
    expect(uploaded(fake)).toBeUndefined();
  });

  it("refuses an application upload from an owner", async () => {
    const fake = signIn("owner");
    expect(((await ownerUpload({ application_id: APP })) as { code?: string }).code).toBe("BAD_INPUT");
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("viewDocumentAction", () => {
  it.each<Role>(["technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await viewDocumentAction(DOC).catch((e) => e))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await viewDocumentAction(DOC).catch((e) => e))).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("reads a student's own row first, then makes a 60-second link", async () => {
    const fake = signIn("student");
    expect(await viewDocumentAction(DOC)).toEqual({ ok: true, url: "https://example.test/signed" });
    const read = fake.calls.find((c) => c.table === "documents");
    expect(read?.filters).toEqual([`eq:"id","${DOC}"`, `eq:"uploader_id","${USER_ID}"`, "maybeSingle:"]);
    const order = fake.dataCalls().map((c) => c.table ?? `storage:${c.op}`);
    expect(order).toEqual(["documents", "storage:createSignedUrl"]);
    expect(fake.calls.at(-1)?.payload).toMatchObject({ expiresIn: 60 });
  });

  it("lets an administrator view what doc_read allows, without the uploader filter", async () => {
    const fake = signIn("university_admin");
    expect((await viewDocumentAction(DOC)).ok).toBe(true);
    expect(fake.calls.find((c) => c.table === "documents")?.filters).toEqual([`eq:"id","${DOC}"`, "maybeSingle:"]);
  });

  it("makes no link when the row cannot be read", async () => {
    const fake = fakeSupabase("student", (c) => (c.table === "documents" ? { data: null } : undefined));
    current.client = fake.client;
    expect(await viewDocumentAction(DOC)).toEqual({ ok: false, message: documentMessage("DOCUMENT_NOT_FOUND") });
    expect(fake.calls.some((c) => c.storage)).toBe(false);
  });

  it("refuses a bad id without reading", async () => {
    const fake = signIn("student");
    expect((await viewDocumentAction("nope")).ok).toBe(false);
    expect(fake.dataCalls()).toEqual([]);
  });
});

describe("reviewDocumentAction", () => {
  const INST = "44444444-4444-4444-8444-444444444444";
  const HOSTEL = "75757575-7575-4757-8757-757575757575";
  type Review = { decision?: string; doc?: Record<string, unknown> | null; updated?: boolean; updateError?: unknown; institution?: string | null };

  function admin(r: Review = {}) {
    const fake = fakeSupabase(
      "university_admin",
      (c: Call) => {
        if (c.table === "documents" && c.op === "update") return r.updateError ? { error: r.updateError } : { data: r.updated === false ? [] : [{ id: DOC }] };
        if (c.table === "documents")
          return {
            data:
              r.doc === null
                ? null
                : { id: DOC, kind: "national_id", review_decision: r.decision ?? "pending", listing_id: null, applications: { institution_id: INST }, ...(r.doc ?? {}) },
          };
        if (c.table === "listing_distances") return { data: [] };
        if (c.table === "listings") return { data: [{ id: HOSTEL, name: "Mumuni Hostel" }] };
        return undefined;
      },
      { institution_id: r.institution === undefined ? INST : r.institution },
    );
    current.client = fake.client;
    return fake;
  }
  const review = (fields: Record<string, string>) =>
    reviewDocumentAction(idle, form({ document_id: DOC, ...fields })).catch((e: unknown) => e) as Promise<{ status: string; code?: string; message?: string; fieldErrors?: Record<string, string> }>;
  const update = (fake: ReturnType<typeof admin>) => fake.calls.find((c) => c.table === "documents" && c.op === "update");

  it.each<Role>(["student", "owner", "technician", "system_admin"])("refuses a %s before any data is read", async (role) => {
    const fake = signIn(role);
    expect(redirectTarget(await review({ decision: "verified" }))).toBe("/no-access");
    expect(fake.dataCalls()).toEqual([]);
  });

  it("sends a signed-out visitor to sign in", async () => {
    const fake = signIn(null);
    expect(redirectTarget(await review({ decision: "verified" }))).toMatch(/^\/sign-in/);
    expect(fake.dataCalls()).toEqual([]);
  });

  it("updates only the decision and note, guarded on the decision read", async () => {
    const fake = admin();
    expect(await review({ decision: "verified", note: "" })).toEqual({ status: "success", message: "Saved: Verified." });
    const u = update(fake);
    expect(u?.payload).toEqual({ review_decision: "verified", reviewer_note: null });
    expect(u?.filters).toEqual([`eq:"id","${DOC}"`, `eq:"review_decision","pending"`]);
  });

  it.each(["resubmission_required", "requires_review"])("needs a note for %s, before reading anything", async (decision) => {
    const fake = admin();
    const out = await review({ decision });
    expect(out.fieldErrors?.note).toBe(documentMessage("NOTE_REQUIRED"));
    expect(fake.dataCalls()).toEqual([]);
  });

  it("saves the note with Ask to upload again", async () => {
    const fake = admin({ decision: "verified" });
    await review({ decision: "resubmission_required", note: "The photo is blurred." });
    expect(update(fake)?.payload).toEqual({ review_decision: "resubmission_required", reviewer_note: "The photo is blurred." });
    expect(update(fake)?.filters).toContain(`eq:"review_decision","verified"`);
  });

  it("reports a review made in the meantime", async () => {
    admin({ updated: false });
    expect((await review({ decision: "verified" })).code).toBe("STATE_CHANGED");
  });

  it("refuses another institution's document", async () => {
    const fake = admin({ doc: { applications: { institution_id: "elsewhere" } } });
    expect((await review({ decision: "verified" })).code).toBe("REVIEW_NOT_ALLOWED");
    expect(update(fake)).toBeUndefined();
  });

  it("allows an ownership proof on a hostel or partnered listing, and refuses one elsewhere", async () => {
    let fake = admin({ doc: { kind: "ownership_proof", listing_id: HOSTEL, applications: null } });
    expect((await review({ decision: "verified" })).status).toBe("success");
    expect(update(fake)).toBeDefined();
    fake = admin({ doc: { kind: "ownership_proof", listing_id: "74747474-7474-4747-8747-747474747474", applications: null } });
    expect((await review({ decision: "verified" })).code).toBe("REVIEW_NOT_ALLOWED");
    expect(update(fake)).toBeUndefined();
  });

  it("refuses an administrator with no institution, and an unknown document", async () => {
    let fake = admin({ institution: null });
    expect((await review({ decision: "verified" })).code).toBe("REVIEW_NOT_ALLOWED");
    expect(fake.dataCalls()).toEqual([]);
    fake = admin({ doc: null });
    expect((await review({ decision: "verified" })).code).toBe("DOCUMENT_NOT_FOUND");
    expect(update(fake)).toBeUndefined();
  });

  it("refuses an unknown decision", async () => {
    const fake = admin();
    expect((await review({ decision: "approved" })).code).toBe("BAD_INPUT");
    expect(fake.dataCalls()).toEqual([]);
  });
});
