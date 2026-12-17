import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

for (const [docs, how, guides, inventory] of [
  ["/docs", "/como-funciona", "/docs/guias", /inventario/i],
  ["/en/docs", "/en/how-it-works", "/en/docs/guides", /inventory/i],
] as const) {
  test(`${docs}: execute the three published steps`, async ({ page, baseURL }, info) => {
    await page.goto(docs);
    const commands = page.locator("article ol li pre code");
    await expect(commands).toHaveCount(3);
    const steps = await commands.allTextContents();
    expect(steps[2]).toContain("examples/verify/verify.py");
    const tmp = info.outputPath("downloads");
    mkdirSync(tmp, { recursive: true });
    const out = execFileSync("bash", ["-ec", steps.join("\n")], {
      cwd: resolve(".."), encoding: "utf8", timeout: 20_000,
      env: { ...process.env, TMPDIR: tmp, VS_LOCAL_URL: baseURL },
    });
    expect(out).toMatch(/^200$/m);
  });

  test(`${guides}: cover all five tasks`, async ({ page }) => {
    await page.goto(guides);
    const article = page.locator("article");
    for (const token of ["since", "next", "has_more", "30", "--expected-thumbprint", "--max-age", "--state"]) {
      await expect(article).toContainText(token);
    }
    await expect(article.getByRole("heading", { name: inventory })).toBeVisible();
  });

  for (const id of ["usar-el-feed", "firma"]) {
    test(`${how}: follow the link to ${id}`, async ({ page }) => {
      await page.goto(how);
      await page.locator(`article a[href="${guides}#${id}"]`).click({ timeout: 5000 });
      await expect(page).toHaveURL((url) => url.pathname === guides && url.hash === `#${id}`);
      await expect(page.locator(`article section#${id} h2`).first()).toBeInViewport();
    });
  }
}
