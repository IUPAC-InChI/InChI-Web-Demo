/**
 * @jest-environment jsdom
 */

const { readFileSync } = require("node:fs");
const path = require("node:path");
const { escapeHtml, icon } = require("../pages/inchi-layers.js");

const fragments = new Map(
  ["report-mask.html", "report-feedback.html", "workbench.html"].map(
    (file) => [
      `components/${file}`,
      readFileSync(path.join(__dirname, "../pages/components", file), "utf8"),
    ]
  )
);

const availableInchiVersions = {
  "1.06": {
    url: "https://github.com/IUPAC-InChI/InChI/releases/tag/v1.06",
    default: true,
  },
  Dev: {
    url: "https://github.com/IUPAC-InChI/InChI/commit/abcdef",
  },
  "Dev PR 42": {
    url: "https://github.com/IUPAC-InChI/InChI/pull/42",
  },
  Local: {},
};

const { collectInchiOptions } = require("../pages/components/components.js");
const versionConfig = require("../pages/inchi_versions.json");
const optionConfig = require("../pages/inchi_options.json");
let versions;

function createComponent(markup) {
  const container = document.createElement("div");
  container.innerHTML = markup;
  return container.firstElementChild;
}

async function expectConnectedMarkupSnapshot(component) {
  await component.connectedCallback();
  expect(component.innerHTML).toMatchSnapshot();
}

beforeAll(async () => {
  global.fetch = jest.fn(async (url) => {
    if (url === "inchi_versions.json") return { ok: true, json: async () => versionConfig };
    if (url === "inchi_options.json") return { ok: true, json: async () => optionConfig };
    const fragment = url.startsWith("components/options/")
      ? readFileSync(path.join(__dirname, "../pages", url), "utf8")
      : fragments.get(url);
    if (fragment === undefined) {
      throw new Error(`Unexpected component fragment: ${url}`);
    }
    return { ok: true, text: async () => fragment };
  });
  require("../pages/inchi.js");
  versions = await window.inchiVersionsReady;
  global.addInchiOptionsForm = jest.fn();
  global.updateChangedOptionCount = jest.fn();
  global.INCHI_STACK_BREAKPOINT = 992;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  global.availableInchiVersions = availableInchiVersions;
  global.RINCHI_VERSION = "test-version";
  global.escapeHtml = escapeHtml;
  global.icon = icon;
  window.inchiVersionsReady = Promise.resolve();
});

async function renderOptions(options) {
  const component = document.createElement("inchi-options");
  await component.postCreate(jest.fn(), options);
  return component;
}

const enhancedVersion = "Dev with Enhanced Stereochemistry";

test.each(Object.keys(versionConfig))("%s renders the expected options and flags", async (version) => {
  const component = await renderOptions(versions[version].options);
  const enhanced = version === enhancedVersion;
  const mode = enhanced ? "EnhancedStereochemistry" : "SAbs";
  const npzz = enhanced || version === "1.06" || version === "1.07.5";
  for (const name of ["KET", "15T"]) {
    const fieldset = component.inputs.get(name).closest("fieldset");
    expect(fieldset?.querySelector("legend").textContent).toBe(
      version === "1.06" ? undefined : "Tautomer options"
    );
  }
  const defaults = enhanced ? "-EnhancedStereochemistry" : "";
  expect(collectInchiOptions(component)).toBe(defaults);
  expect(Array.from(component.querySelectorAll('input[type=checkbox]'), (i) => i.id)).toEqual([
    "FixedH", "DoNotAddH", "RecMet", "Polymers", "NoEdits", "FoldCRU", "NoFrameShift",
    ...(npzz ? ["NPZz"] : []), "KET", "15T",
    ...(version === "1.06" ? [] : ["PT_06_00", "PT_13_00", "PT_16_00", "PT_18_00", "PT_22_00", "PT_39_00"]),
    ...(npzz ? [] : ["LegacyMetalHandling"]), "SUU", "SLUUD", "NEWPSOFF",
  ]);

  const noStereo = component.querySelector("#SNon");
  const group = noStereo.closest("fieldset");
  expect(group.querySelector(":scope > legend.option-group-legend").textContent).toBe("Stereo options");
  const inputs = Array.from(group.querySelectorAll(":scope > .form-check.option-indent > input"));
  expect(group.querySelector("legend").nextElementSibling).toBe(inputs[0].parentElement);
  expect(inputs.map((input) => input.id)).toEqual([
    ...(enhanced ? [mode] : []), "SNon",
    "SAbs", "SRel", "SRac", "SUCF", "SUU", "SLUUD", "NEWPSOFF",
  ]);
  for (const input of inputs) {
    const expected = input.id === mode;
    expect(input.checked).toBe(expected);
    expect(input.defaultChecked).toBe(expected);
  }

  document.body.append(component);
  try {
    const modifiers = inputs.filter((input) => input.type === "checkbox");
    for (const input of modifiers) input.click();
    noStereo.click();
    expect(group.querySelectorAll("input[type=radio]:checked")).toHaveLength(1);
    expect(noStereo.checked).toBe(true);
    expect(noStereo.dataset.inchiOptionOn).toBe("SNon");
    expect(modifiers.every((input) => input.disabled)).toBe(true);
    expect(modifiers.every((input) => !input.checked)).toBe(true);
    expect(collectInchiOptions(component)).toBe("-SNon");

    component.querySelector("#SRel").click();
    expect(noStereo.checked).toBe(false);
    expect(modifiers.every((input) => !input.disabled)).toBe(true);
    expect(modifiers.every((input) => !input.checked)).toBe(true);
    expect(collectInchiOptions(component)).toBe("-SRel");
    component.querySelector("#SUU").click();
    expect(collectInchiOptions(component)).toBe("-SRel -SUU");

    const polymers = component.querySelector("#Polymers");
    const child = component.querySelector("#NoEdits");
    expect(child.disabled).toBe(true);
    polymers.click();
    expect(child.disabled).toBe(false);
    const edits = ["FoldCRU", "NoFrameShift"].map((id) => component.querySelector(`#${id}`));
    edits.forEach((input) => input.click());
    expect(edits.every((input) => input.checked)).toBe(true);
    child.click();
    expect(edits.every((input) => input.disabled && !input.checked)).toBe(true);
    if (npzz) {
      expect(component.querySelector("#NPZz").checked).toBe(true);
      component.querySelector("#NPZz").click();
    }
    component.querySelector("#FixedH").click();
    expect(collectInchiOptions(component)).toBe("-Polymers -NoEdits -SRel -SUU -FixedH");
    child.click();
    expect(edits.every((input) => !input.disabled && !input.checked)).toBe(true);
    child.click();
    polymers.click();
    expect(edits.every((input) => input.disabled)).toBe(true);
    expect(child.disabled).toBe(true);
    expect(child.checked).toBe(false);
    expect(collectInchiOptions(component)).toBe("-SRel -SUU -FixedH");
    polymers.click();
    expect(child.disabled).toBe(false);
    expect(child.checked).toBe(false);
    child.click();
    component.querySelector("[data-reset-inchi-options]").click();
    expect(collectInchiOptions(component)).toBe(defaults);
    expect(child.disabled).toBe(true);
    expect(child.checked).toBe(false);
  } finally {
    component.remove();
  }
});

test("version changes keep shared choices but use the new radio default", async () => {
  const old = await renderOptions(versions.Dev.options);
  old.querySelector("#LegacyMetalHandling").checked = true;
  old.querySelector("#Polymers").checked = true;
  const next = await renderOptions(versions[enhancedVersion].options);
  next.restoreSelections(old);
  expect(collectInchiOptions(next)).toBe("-Polymers -EnhancedStereochemistry");
  expect(next.querySelector("#FoldCRU").disabled).toBe(false);
  old.querySelector("#SNon").checked = true;
  next.restoreSelections(old);
  expect(collectInchiOptions(next)).toBe("-Polymers -SNon");
  expect(next.querySelector("#SUU").disabled).toBe(true);
});

test("a new flag only needs a name and description", async () => {
  const component = await renderOptions([{ name: "NewOption", description: "New flag" }]);
  expect(component.querySelector("label").title).toBe("New flag");
  expect(collectInchiOptions(component)).toBe("");
  component.querySelector("#NewOption").click();
  expect(collectInchiOptions(component)).toBe("-NewOption");
});

test("version changes give untouched checkbox variants the new default", async () => {
  const old = await renderOptions([{ name: "X", description: "" }]);
  const next = await renderOptions([{ name: "X", description: "", checked: true }]);
  next.restoreSelections(old);
  expect(next.inputs.get("X").checked).toBe(true);
  old.inputs.get("X").checked = true;
  next.inputs.get("X").checked = false;
  next.restoreSelections(old);
  expect(next.inputs.get("X").checked).toBe(true);

  const touched = await renderOptions([{ name: "X", description: "", checked: true }]);
  touched.inputs.get("X").checked = false;
  const other = await renderOptions([{ name: "X", description: "" }]);
  other.inputs.get("X").checked = true;
  other.restoreSelections(touched);
  expect(other.inputs.get("X").checked).toBe(false);
});

test.each([
  ['unknown option "Missing"', ["Missing"], {}],
  ['option "A" has unknown field(s) require', ["A"], { A: { description: "", require: "B" } }],
  ['option "A" is listed more than once', ["A", "AVariant"],
    { A: { description: "" }, AVariant: { name: "A", description: "" } }],
  ['option "A" has enabledBy "B"', ["A"], { A: { description: "", enabledBy: "B" } }],
  ['option "A" has disabledBy "B"', ["A"], { A: { description: "", disabledBy: "B" } }],
  ['option "A" has syncWith "B"', ["A"], { A: { description: "", syncWith: "B" } }],
])("option configuration is rejected: %s", (message, keys, definitions) => {
  const { resolveInchiOptions } = require("../pages/inchi.js");
  expect(() => resolveInchiOptions("V", keys, definitions)).toThrow(`InChI version "V": ${message}`);
});

test("option references resolve by name, not by key", () => {
  const { resolveInchiOptions } = require("../pages/inchi.js");
  const definitions = {
    AVariant: { name: "A", description: "" },
    B: { description: "", enabledBy: "A" },
  };
  expect(resolveInchiOptions("V", ["AVariant", "B"], definitions).map((o) => o.name)).toEqual(["A", "B"]);
});

test("InChIWorkbenchElement markup matches the snapshot", async () => {
  const workbench = document.createElement("inchi-workbench");
  await workbench.connectedCallback();

  expect({
    markup: workbench.innerHTML,
    rinchiVersion: Array.from(
      workbench.querySelectorAll(".rinchi-version"),
      (element) => element.textContent
    ),
  }).toMatchSnapshot();
});

test.each([
  ["ReportMaskElement markup matches the snapshot", "<report-mask></report-mask>"],
  [
    "FeedbackDialogElement markup matches the snapshot",
    "<feedback-dialog></feedback-dialog>",
  ],
  [
    "InChIVersionSelectionElement markup matches the snapshot",
    '<inchi-version-selection onVersionChange="window.onVersionChange()"></inchi-version-selection>',
  ],
  [
    "InChIResultFieldElement markup matches the snapshot",
    '<inchi-result-field id="workbench-inchikey" title="InChIKey" notation="inchikey" live></inchi-result-field>',
  ],
  [
    "NGLViewerElement markup matches the snapshot",
    "<inchi-ngl-viewer></inchi-ngl-viewer>",
  ],
])("%s", async (_testName, markup) => {
  const component = createComponent(markup);
  await expectConnectedMarkupSnapshot(component);
});
