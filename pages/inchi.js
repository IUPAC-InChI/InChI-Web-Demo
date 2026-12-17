"use strict";

const INCHI_OPTION_FIELDS = new Set([
  "name",
  "description",
  "help",
  "checked",
  "inverted",
  "emit",
  "group",
  "radioGroup",
  "enabledBy",
  "disabledBy",
  "syncWith",
]);
const INCHI_OPTION_REFERENCES = ["enabledBy", "disabledBy", "syncWith"];

/*
 * Resolve a version's option keys against inchi_options.json. Configuration
 * mistakes fail here rather than leaving the options panel half-built.
 */
function resolveInchiOptions(version, keys, definitions) {
  const fail = (message) => {
    throw new Error(`InChI version "${version}": ${message}`);
  };

  const options = keys.map((key) => {
    if (!Object.hasOwn(definitions, key)) {
      fail(`unknown option "${key}"`);
    }
    const unknownFields = Object.keys(definitions[key]).filter(
      (field) => !INCHI_OPTION_FIELDS.has(field)
    );
    if (unknownFields.length) {
      fail(`option "${key}" has unknown field(s) ${unknownFields.join(", ")}`);
    }
    return { name: key, ...definitions[key] };
  });

  const names = new Set();
  for (const { name } of options) {
    if (names.has(name)) {
      fail(`option "${name}" is listed more than once; choose one variant`);
    }
    names.add(name);
  }

  for (const option of options) {
    for (const field of INCHI_OPTION_REFERENCES) {
      const target = option[field];
      if (target !== undefined && !names.has(target)) {
        fail(`option "${option.name}" has ${field} "${target}", which this version does not list`);
      }
    }
  }

  return options;
}

// Only run this in the browser, not in Node.js.
if (typeof window !== "undefined") {
  async function loadConfig(path) {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error(`${path}: ${response.status} ${response.statusText}`);
    }
    return response.json();
  }

  /*
   * `window.inchiVersionsReady` resolves once `availableInchiVersions` exists.
   * Consumers must await it instead of reading the global straight away: the
   * version list is fetched, so a component that connects first would otherwise
   * render an empty version selector on a cold cache or a slow connection.
   */
  window.inchiVersionsReady = (async () => {
    const [inchiVersions, definitions] = await Promise.all([
      loadConfig("inchi_versions.json"),
      loadConfig("inchi_options.json"),
    ]);

    const availableInchiVersions = Object.fromEntries(
      Object.entries(inchiVersions).map(([version, cfg]) => {
        let modulePromise;
        return [
          version,
          {
            ...cfg,
            options: resolveInchiOptions(version, cfg.options, definitions),
            /*
             * WASM module initialization, deferred to first use.
             *
             * Reading `.module` loads that version's Emscripten glue and calls
             * its factory, which returns a Promise resolving to the module
             * object; the promise is kept, so later reads reuse it. Only the
             * version in use is downloaded and compiled.
             * See https://github.com/emscripten-core/emscripten/blob/fa339b76424ca9fbe5cf15faea0295d2ac8d58cc/src/settings.js#L1183
             */
            get module() {
              if (!modulePromise) {
                modulePromise = loadScriptOnce(`inchi/${cfg.name}.js`).then(
                  () => window[cfg.module]()
                );
              }
              return modulePromise;
            },
          },
        ];
      })
    );
    window.availableInchiVersions = availableInchiVersions;
    return availableInchiVersions;
  })();
}

/*
 * Glue code to invoke the C functions in inchi_web.c
 *
 * Char pointers returned by inchi_from_molfile, inchikey_from_inchi,
 * molfile_from_inchi and molfile_from_auxinfo need to be freed here.
 * See https://github.com/emscripten-core/emscripten/issues/6484 (Emscripten does
 * not do this on its own when using "string" as return type.)
 */
async function inchiFromMolfile(molfile, options, inchiVersion) {
  const module = await availableInchiVersions[inchiVersion].module;
  const ptr = module.ccall(
    "inchi_from_molfile",
    "number",
    ["string", "string"],
    [molfile, options]
  );
  const result = module.UTF8ToString(ptr);
  module._free(ptr);

  return JSON.parse(result);
}

async function inchikeyFromInchi(inchi, inchiVersion) {
  const module = await availableInchiVersions[inchiVersion].module;
  const ptr = module.ccall(
    "inchikey_from_inchi",
    "number",
    ["string"],
    [inchi]
  );
  const result = module.UTF8ToString(ptr);
  module._free(ptr);

  return JSON.parse(result);
}

async function molfileFromInchi(inchi, options, inchiVersion) {
  const module = await availableInchiVersions[inchiVersion].module;
  const ptr = module.ccall(
    "molfile_from_inchi",
    "number",
    ["string", "string"],
    [inchi, options]
  );
  const result = module.UTF8ToString(ptr);
  module._free(ptr);

  return JSON.parse(result);
}

async function molfileFromAuxinfo(
  auxinfo,
  bDoNotAddH,
  bDiffUnkUndfStereo,
  inchiVersion
) {
  const module = await availableInchiVersions[inchiVersion].module;
  const ptr = module.ccall(
    "molfile_from_auxinfo",
    "number",
    ["string", "number", "number"],
    [auxinfo, bDoNotAddH, bDiffUnkUndfStereo]
  );
  const result = module.UTF8ToString(ptr);
  module._free(ptr);

  return JSON.parse(result);
}

async function getAllFromMolfile(molfile, options, inchiVersion) {
  const inchiResult = await inchiFromMolfile(molfile, options, inchiVersion);
  const inchiKeyResult = await inchikeyFromInchi(
    inchiResult.inchi,
    inchiVersion
  );
  const inchi = inchiResult.inchi || "";
  const auxinfo = inchiResult.auxinfo || "";
  const key = inchiKeyResult.inchikey || "";
  return {
    inchi: inchi,
    auxinfo: auxinfo,
    inchikey: key,
  };
}

function parseCoordinates(layer) {
  // Returns an array of coordinate triplets (x, y, z) for each atom in the molfile.
  // The array is in the same order as the atoms are listed in the molfile's atom block.
  const coordinateTriplets = layer.split(";").filter(Boolean);
  const allCoordinates = [];

  for (const coordinateTriplet of coordinateTriplets) {
    const coordinates = coordinateTriplet
      .split(",")
      .map((coordinate) => coordinate.trim());

    if (coordinates.length !== 3) {
      return [];
    }

    const coordinateFloats = coordinates.map((coordinate) =>
      parseFloat(coordinate)
    );

    if (coordinateFloats.some((coordinate) => isNaN(coordinate))) {
      return [];
    }

    allCoordinates.push(coordinateFloats);
  }

  return allCoordinates;
}

const parseComponentMultiplier = (str) => {
  const m = str.match(/^([1-9]\d*)\*/);
  return m ? parseInt(m[1], 10) : 1;
};

function parseCanonicalAtomIndicesByComponents(auxinfo) {
  const layers = auxinfo.split("/");
  const layer = layers.find((layer) => layer.startsWith("N:"));

  if (!layer) return [];

  const components = layer.slice(2).split(";");
  const componentSizes = components.map(
    (component) => component.split(",").length
  );

  const canonicalAtomIndicesByComponents = [];
  let currentCanonicalIndex = 1;

  for (const componentSize of componentSizes) {
    const canonicalAtomIndicesCurrentComponent = [];
    for (let i = 0; i < componentSize; i++) {
      canonicalAtomIndicesCurrentComponent.push(currentCanonicalIndex++);
    }
    canonicalAtomIndicesByComponents.push(canonicalAtomIndicesCurrentComponent);
  }

  return canonicalAtomIndicesByComponents;
}

function parseCanonicalAtomIndices(layer) {
  // Returns a map of molfile atom indices (i.e., 1-based line numbers from start of atom block)
  // to InChI's 1-based canonical atom indices.
  let originalToCanonicalAtomIndices = new Map();

  const originalAtomIndices = layer
    .split(/[,;]/) // parse indices from all components (separated by ";")
    .map((originalAtomIndex) => parseInt(originalAtomIndex.trim()));

  if (originalAtomIndices.some((atomIndex) => isNaN(atomIndex))) {
    return originalToCanonicalAtomIndices;
  }

  originalToCanonicalAtomIndices = originalAtomIndices.reduce(
    (map, original, canonical) => (map.set(original, canonical + 1), map),
    originalToCanonicalAtomIndices
  );

  return originalToCanonicalAtomIndices;
}

function parseAtomEquivalenceClasses(layer, canonicalAtomIndicesByComponents) {
  // Returns a map of InChI's 1-based canonical atom indices to non-stereo equivalence classes.
  const canonicalAtomIndicesToEquivalentClasses = new Map();

  const components = layer.split(";");
  if (!components) return canonicalAtomIndicesToEquivalentClasses;

  let componentIndex = -1;

  components.forEach((component) => {
    const multiplier = parseComponentMultiplier(component);

    for (let i = 0; i < multiplier; i++) {
      componentIndex++;

      const equivalenceClasses = component.match(/\([^)]+\)/g);
      if (!equivalenceClasses) continue;

      equivalenceClasses.forEach((equivalenceClass) => {
        const equivalenceClassMembers = equivalenceClass
          .slice(1, -1)
          .split(",");
        const equivalenceClassId =
          canonicalAtomIndicesByComponents[componentIndex][
            parseInt(equivalenceClassMembers[0].trim()) - 1
          ];

        for (const member of equivalenceClassMembers) {
          canonicalAtomIndicesToEquivalentClasses.set(
            parseInt(
              canonicalAtomIndicesByComponents[componentIndex][
                parseInt(member.trim()) - 1
              ]
            ),
            equivalenceClassId
          );
        }
      });
    }
  });

  return canonicalAtomIndicesToEquivalentClasses;
}

function parseMobileHydrogenGroups(layer, canonicalAtomIndicesByComponents) {
  // Returns a map of InChI's 1-based canonical atom indices to mobile hydrogen groups.
  const canonicalAtomIndicesToMobileHydrogenGroups = new Map();

  const components = layer.split(";");
  if (!components) return canonicalAtomIndicesToMobileHydrogenGroups;

  let componentIndex = -1;

  components.forEach((component) => {
    const multiplier = parseComponentMultiplier(component);

    for (let i = 0; i < multiplier; i++) {
      componentIndex++;

      const mobileHydrogenGroups = component.match(/\([^)]+\)/g);
      if (!mobileHydrogenGroups) continue;

      mobileHydrogenGroups.forEach((mobileHydrogenGroup, index) => {
        const atomIndices = mobileHydrogenGroup
          .slice(1, -1)
          .split(",")
          .slice(1);
        const groupId = index + 1;
        atomIndices.forEach((atomIndex) => {
          const canonicalAtomIndex =
            canonicalAtomIndicesByComponents[componentIndex][
              parseInt(atomIndex) - 1
            ];
          canonicalAtomIndicesToMobileHydrogenGroups.set(
            parseInt(canonicalAtomIndex),
            groupId
          );
        });
      });
    }
  });

  return canonicalAtomIndicesToMobileHydrogenGroups;
}

function parseMobileHydrogenGroupClasses(layer) {
  // Returns a map of mobile hydrogen groups to mobile hydrogen group classes.
  // Such a class gives 1-based IDs to sets of equivalent mobile hydrogen groups.
  const mobileHydrogenGroupsToMobileHydrogenGroupClasses = new Map();

  const components = layer.split(";");
  if (!components) return mobileHydrogenGroupsToMobileHydrogenGroupClasses;

  // We can ignore component-multipliers ("<int>*" prepended to component),
  // since the hydrogen group classes aren't unique to a component.
  // That is, an AuxInfo can contain multiple components that have hydrogen groups
  // which all map to the same hydrogen group class;
  // e.g., in "/gE:(1,2,3,4);2*(1,2)" all three components' hydrogen groups map to class 1.
  components.forEach((component) => {
    const mobileHydrogenGroupClasses = component.match(/\([^)]+\)/g);
    if (!mobileHydrogenGroupClasses) return;

    mobileHydrogenGroupClasses.forEach((mobileHydrogenGroupClass, index) => {
      const mobileHydrogenGroups = mobileHydrogenGroupClass
        .slice(1, -1)
        .split(",");
      const mobileHydrogenGroupClassId = index + 1;
      mobileHydrogenGroups.forEach((mobileHydrogenGroup) => {
        mobileHydrogenGroupsToMobileHydrogenGroupClasses.set(
          parseInt(mobileHydrogenGroup),
          mobileHydrogenGroupClassId
        );
      });
    });
  });

  return mobileHydrogenGroupsToMobileHydrogenGroupClasses;
}

function mapCanonicalAtomIndicesToMobileHydrogenGroupClasses(
  canonicalAtomIndicesToMobileHydrogenGroups,
  mobileHydrogenGroupsToMobileHydrogenGroupClasses
) {
  const canonicalAtomIndicesToMobileHydrogenGroupClasses = new Map();
  if (
    !canonicalAtomIndicesToMobileHydrogenGroups.size ||
    !mobileHydrogenGroupsToMobileHydrogenGroupClasses.size
  ) {
    return canonicalAtomIndicesToMobileHydrogenGroupClasses;
  }
  for (const [
    canonicalAtomIndex,
    mobileHydrogenGroup,
  ] of canonicalAtomIndicesToMobileHydrogenGroups.entries()) {
    const mobileHydrogenGroupClass =
      mobileHydrogenGroupsToMobileHydrogenGroupClasses.get(mobileHydrogenGroup);
    if (mobileHydrogenGroupClass !== undefined) {
      canonicalAtomIndicesToMobileHydrogenGroupClasses.set(
        canonicalAtomIndex,
        mobileHydrogenGroupClass
      );
    }
  }
  return canonicalAtomIndicesToMobileHydrogenGroupClasses;
}

function parseInchi(inchi, canonicalAtomIndicesByComponents) {
  const parsers = { h: parseMobileHydrogenGroups };
  const layerResults = new Map(
    Object.keys(parsers).map((key) => [key, new Map()])
  );
  const layers = inchi.split("/");

  for (const [layerName, layerParser] of Object.entries(parsers)) {
    const layer = layers.find((layer) => layer.startsWith(layerName));
    if (layer) {
      layerResults.set(
        layerName,
        layerParser(
          layer.slice(layerName.length),
          canonicalAtomIndicesByComponents
        )
      );
    }
  }

  return layerResults;
}

function parseAuxinfo(auxinfo, canonicalAtomIndicesByComponents) {
  const parsers = {
    N: parseCanonicalAtomIndices,
    E: parseAtomEquivalenceClasses,
    gE: parseMobileHydrogenGroupClasses,
    rC: parseCoordinates,
  };
  const layerResults = new Map(
    Object.keys(parsers).map((key) => [key, new Map()])
  );
  const layers = auxinfo.split("/");

  for (const [layerName, layerParser] of Object.entries(parsers)) {
    const layer = layers.find((layer) => layer.startsWith(layerName + ":"));
    if (layer) {
      layerResults.set(
        layerName,
        layerParser(
          layer.slice(layerName.length + 1),
          canonicalAtomIndicesByComponents
        )
      );
    }
  }

  return layerResults;
}

if (typeof module === "object" && module.exports) {
  // Only export functions in Node. See https://github.com/umdjs/umd.
  // Prevents "Uncaught ReferenceError: module is not defined" in browser.
  module.exports = {
    inchiFromMolfile,
    inchikeyFromInchi,
    molfileFromInchi,
    molfileFromAuxinfo,
    getAllFromMolfile,
    parseInchi,
    parseAuxinfo,
    mapCanonicalAtomIndicesToMobileHydrogenGroupClasses,
    parseCanonicalAtomIndicesByComponents,
    resolveInchiOptions,
  };
}
