const { expect, test } = require("@playwright/test");
const { WATER_MOLFILE } = require("./molecule-outputs");

test("keeps the current InChI and key together after each Ketcher edit", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.locator("#workbench-ketcher");
  await expect
    .poll(() => editor.evaluate((frame) => Boolean(frame.contentWindow.ketcher)))
    .toBe(true);
  const setAtom = (atom) =>
    editor.evaluate(
      (frame, molfile) => frame.contentWindow.ketcher.setMolecule(molfile),
      WATER_MOLFILE.replace(" O ", ` ${atom} `)
    );

  const waterKey = "XLYOFNOQVPJJNP-UHFFFAOYSA-N";
  const key = page.locator("#workbench-inchikey");
  await setAtom("O");
  await expect(key).toHaveText(waterKey);
  await page.locator("[data-pin]").click();

  const comparison = page.locator("[data-comparison]");
  const value = (label) =>
    comparison.locator(`.layer-key:text-is("${label}") + .layer-value`);
  for (const [atom, expectedKey] of [
    ["N", "QGZKDVFQNNGYKY-UHFFFAOYSA-N"],
    ["C", "VNWKTOKETHGBQD-UHFFFAOYSA-N"],
  ]) {
    await setAtom(atom);
    await expect(key).toHaveText(expectedKey);
    await expect(value("Current InChI")).toHaveText(
      await page.locator("#workbench-inchi").textContent()
    );
    await expect(value("Current key")).toHaveText(expectedKey);
    await expect(value("Pinned key")).toHaveText(waterKey);
  }
});
