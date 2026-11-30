import { expect, test, type APIRequestContext } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Organizações QA onde a conta de homologação tem role admin
const QA_ORG_A = "550e8400-e29b-41d4-a716-446655440001";
const QA_ORG_B = "550e8400-e29b-41d4-a716-446655440002";
const ORG_WITHOUT_MEMBERSHIP = "11111111-2222-4333-8444-555555555555";

const PDF_BYTES = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
);

async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email!);
  await page.locator('input[name="password"]').fill(password!);
  await page.locator("button.login-submit").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
}

let cachedToken: string | null = null;
async function getAccessToken(request: APIRequestContext): Promise<string> {
  if (cachedToken) return cachedToken;
  const res = await request.fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey!, "Content-Type": "application/json" },
    data: { email, password }
  });
  expect(res.ok(), `auth token: ${res.status()}`).toBeTruthy();
  cachedToken = (await res.json()).access_token;
  return cachedToken!;
}

test.describe("PR #159 — Data Intake V1 (homologação QA)", () => {
  test.skip(!email || !password, "E2E_EMAIL/E2E_PASSWORD não configurados");
  test.skip(!supabaseUrl || !anonKey, "NEXT_PUBLIC_SUPABASE_* não configurados");

  let request: APIRequestContext;

  test.beforeEach(async ({ page, context }) => {
    await login(page);
    request = context.request;
  });

  test("lista documentos da organização QA", async () => {
    const res = await request.get(`/api/data-intake?organizationId=${QA_ORG_A}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.documents)).toBeTruthy();
  });

  test("rejeita organização sem membership", async () => {
    const res = await request.get(`/api/data-intake?organizationId=${ORG_WITHOUT_MEMBERSHIP}`);
    expect([401, 403]).toContain(res.status());
  });

  test("fluxo completo: intent → upload → complete → duplicata", async ({ page }) => {
    const fileName = `e2e-homologacao-${Date.now()}.pdf`;
    const documentType = "financial_support";

    // 1. upload-intent
    const intentRes = await request.post("/api/data-intake/upload-intent", {
      data: { organizationId: QA_ORG_A, fileName, fileSize: PDF_BYTES.length, documentType }
    });
    expect(intentRes.status()).toBe(201);
    const intent = await intentRes.json();
    expect(intent.path).toContain(QA_ORG_A);
    expect(intent.token).toBeTruthy();

    // 2. upload do binário no Storage (URL assinada + JWT do usuário, como o supabase-js faz)
    const token = await getAccessToken(request);
    const uploadRes = await request.fetch(
      `${supabaseUrl}/storage/v1/object/upload/sign/rsbuild-data-intake/${intent.path}?token=${intent.token}`,
      {
        method: "POST",
        data: PDF_BYTES,
        headers: {
          "Content-Type": intent.mediaType,
          apikey: anonKey!,
          Authorization: `Bearer ${token}`
        }
      }
    );
    expect(uploadRes.ok(), `storage upload: ${uploadRes.status()} ${await uploadRes.text()}`).toBeTruthy();

    // 3. complete
    const completeRes = await request.post("/api/data-intake/complete", {
      data: { organizationId: QA_ORG_A, fileName, path: intent.path, documentType }
    });
    expect(completeRes.status(), await completeRes.text()).toBe(201);
    const { document } = await completeRes.json();
    expect(document.file_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(document.status).toBe("received");

    // 4. duplicata: mesmo conteúdo em novo intent deve falhar no complete
    const intent2Res = await request.post("/api/data-intake/upload-intent", {
      data: { organizationId: QA_ORG_A, fileName: `copia-${fileName}`, fileSize: PDF_BYTES.length, documentType }
    });
    expect(intent2Res.status()).toBe(201);
    const intent2 = await intent2Res.json();
    const upload2 = await request.fetch(
      `${supabaseUrl}/storage/v1/object/upload/sign/rsbuild-data-intake/${intent2.path}?token=${intent2.token}`,
      {
        method: "POST",
        data: PDF_BYTES,
        headers: {
          "Content-Type": intent2.mediaType,
          apikey: anonKey!,
          Authorization: `Bearer ${token}`
        }
      }
    );
    expect(upload2.ok()).toBeTruthy();
    const dupRes = await request.post("/api/data-intake/complete", {
      data: { organizationId: QA_ORG_A, fileName: `copia-${fileName}`, path: intent2.path, documentType }
    });
    expect(dupRes.status()).toBe(409);
    expect((await dupRes.json()).error).toBe("duplicate_document");

    // 5. download gera URL assinada
    const dlRes = await request.get(
      `/api/data-intake/${document.id}/download?organizationId=${QA_ORG_A}`
    );
    expect(dlRes.status(), await dlRes.text()).toBe(200);
  });

  test("isolamento: documentos não vazam entre organizações QA", async () => {
    const [a, b] = await Promise.all([
      request.get(`/api/data-intake?organizationId=${QA_ORG_A}`).then((r) => r.json()),
      request.get(`/api/data-intake?organizationId=${QA_ORG_B}`).then((r) => r.json())
    ]);
    const idsA = new Set(a.documents.map((d: { id: string }) => d.id));
    const leaked = b.documents.filter((d: { id: string }) => idsA.has(d.id));
    expect(leaked).toHaveLength(0);
  });
});
