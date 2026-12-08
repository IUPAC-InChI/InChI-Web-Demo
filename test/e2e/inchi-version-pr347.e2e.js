const { expect, test } = require("@playwright/test");

/* InChI PR #347 drops the error for charged non-Group-1/2 metal bonds; the
 * PR build keeps Ag(+)-F(-) connected, Dev still splits it. */
const AGF = [
  "", "  test", "",
  "  2  1  0  0  0  0  0  0  0  0999 V2000",
  "    0.0000    0.0000    0.0000 Ag  0  3  0  0  0  0  0  0  0  0  0  0",
  "    1.0000    0.0000    0.0000 F   0  5  0  0  0  0  0  0  0  0  0  0",
  "  1  2  1  0  0  0  0",
  "M  CHG  2   1   1   2  -1",
  "M  END",
].join("\n");
for (const [label, expected] of [
  ["Dev with charged metal bonds (#347)", "InChI=1BB/AgF/c1-2"],
  ["Dev", "InChI=1BB/Ag.FH/h;1H/q+1;/p-1"],
]) {
  test(`Ag(+)-F(-) in "${label}"`, async ({ page }) => {
    await page.goto("/");
    const select = page.locator("select[data-version]").first();
    await expect(select.locator("option", { hasText: "#347" })).toHaveCount(1);
    await select.selectOption({ label });
    await page.getByText("Paste a structure", { exact: true }).click();
    await page.locator("#workbench-paste").fill(AGF);
    await expect(page.locator("[data-status]")).toContainText("Converted");
    await expect(page.locator("#workbench-inchi")).toHaveText(expected);
  });
}
