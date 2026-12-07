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

require("../pages/components/components.js");

function createComponent(markup) {
  const container = document.createElement("div");
  container.innerHTML = markup;
  return container.firstElementChild;
}

async function expectConnectedMarkupSnapshot(component) {
  await component.connectedCallback();
  expect(component.innerHTML).toMatchSnapshot();
}

beforeAll(() => {
  global.fetch = jest.fn(async (url) => {
    const fragment = url.startsWith("components/options/")
      ? readFileSync(path.join(__dirname, "../pages", url), "utf8")
      : fragments.get(url);
    if (fragment === undefined) {
      throw new Error(`Unexpected component fragment: ${url}`);
    }
    return { ok: true, text: async () => fragment };
  });
  global.addInchiOptionsForm = jest.fn();
  global.availableInchiVersions = availableInchiVersions;
  global.RINCHI_VERSION = "test-version";
  global.escapeHtml = escapeHtml;
  global.icon = icon;
  window.inchiVersionsReady = Promise.resolve();
});

test.each([
  ["inchi-options-106", "SAbs"],
  ["inchi-options-1075", "SAbs"],
  ["inchi-options-dev", "SAbs"],
  ["inchi-options-dev-enhanced-stereo", "EnhancedStereochemistry"],
])("%s renders the expected stereo controls and defaults", async (tag, mode) => {
  global.INCHI_STACK_BREAKPOINT = 992;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  const component = document.createElement(tag);
  await component.postCreate(jest.fn());

  const noStereo = component.querySelector("#SNon");
  const group = noStereo.closest("fieldset");
  expect(group.querySelector(":scope > legend.option-group-legend").textContent).toBe("Stereo options");
  const inputs = Array.from(group.querySelectorAll(":scope > .form-check.option-indent > input"));
  expect(group.querySelector("legend").nextElementSibling).toBe(inputs[0].parentElement);
  const enhanced = mode === "EnhancedStereochemistry";
  expect(inputs.map((input) => input.id)).toEqual([
    ...(enhanced ? [mode] : []), "SNon",
    "SAbs", "SRel", "SRac", "SUCF", "SUU", "SLUUD", "NEWPSOFF",
  ]);
  for (const input of inputs) {
    const expected = input.id === mode;
    expect(input.checked).toBe(expected);
    expect(input.hasAttribute("data-default-checked")).toBe(expected);
  }

  document.body.append(component);
  try {
    const modifiers = inputs.filter((input) => input.type === "checkbox");
    component.querySelector("#SUU").click();
    noStereo.click();
    expect(group.querySelectorAll("input[type=radio]:checked")).toHaveLength(1);
    expect(noStereo.checked).toBe(true);
    expect(noStereo.dataset.inchiOptionOn).toBe("SNon");
    expect(modifiers.every((input) => input.disabled)).toBe(true);

    component.querySelector("#SRel").click();
    expect(noStereo.checked).toBe(false);
    expect(modifiers.every((input) => !input.disabled)).toBe(true);
    expect(component.querySelector("#SUU").checked).toBe(true);
  } finally {
    component.remove();
  }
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
