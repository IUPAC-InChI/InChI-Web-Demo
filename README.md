# InChI Web App

## Local development

We recommend setting up our [development container](./.devcontainer.json) as a pre-configured local development environment.
For details on how to get started with the container see <https://containers.dev> and <https://code.visualstudio.com/docs/devcontainers/containers>.
When you're not using the development container, make sure that your environment supports the Emscripten toolchain (<https://github.com/emscripten-core/emsdk>).

### Build

The web-demo is served from the `pages` directory.
Set up all required resources under pages by running

```shell
./pages/build_wasm_modules.sh $(pwd)
./pages/download_packages.sh $(pwd)
source ./pages/utils.sh
build_ketcher $(pwd)
```

from the root of the repository (the argument to the scripts must be the absolute path to the root of the project).

Once `pages` contains all resources, serve the web-demo locally on `localhost:8000` with

```shell
cd pages && python3 -m http.server
```

### Test

You find a test suite for the WASM modules under `test`.

Note that we're not aiming to comprehensively exercise the functionality of the modules under test. We leave that up to the underlying packages themselves (e.g., we rely on InChI's downstream test coverage). Rather, `inchi.test.js` and `rinchi.test.js` are smoke tests that aim to ensure successful compilation of the WASM modules. `inchi-layers.test.js` covers the InChI layer grammar and the version diff, and `input-format.test.js` covers the format detection behind the paste field.

The following commands are assumed to be run from within the `test` directory.
Install the test dependencies by running

```shell
yarn install
```

You can then run the entire suite with

```shell
yarn test
```

or a subset with

```shell
yarn run jest <path_to_test_file>
```

#### Playwright end-to-end test

The Playwright tests start a local server automatically

```shell
yarn test:e2e
```

You can run the test interactively while observing the UI actions with

```shell
yarn test:e2e:ui
```

You can observe the Playwright UI in your local browser at `localhost:8080`.

When you make changes to the UI that break the end-to-end tests, you can update those test by running the `generate-end-to-end-tests` skill (by typing "/generate-end-to-end-tests" in the CoPilot chat).

#### UI snapshot tests

We're testing for unexpected UI changes with Jest snapshot tests (<https://jestjs.io/docs/snapshot-testing>). The snapshot tests run as part of the suite, you don't have to run them explicitly. When a snapshot fails after you've made an intentional change to the UI, regenerate the snapshot with

```shell
yarn run jest --updateSnapshot
```

The subsequent snapshots tests run against the updated reference.

## Deployment

You can deploy the web-demo via GitHub actions.
Navigate to the "Deploy GitHub Pages" workflow in the "Actions" tab of the GitHub repository.
The workflow has a manual trigger,
i.e., you can deploy the web-demo with the [push of a button](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/manually-running-a-workflow).
For details regarding the deployment, have a look at the [workflow configuration](.github/workflows/ci.yml).

## Update an InChI version

The web-demo allows for the selection of different InChI versions.
Those versions are configured in [inchi_versions.json](./pages/inchi_versions.json).
Each version is pinned to a specific commit.
You can change the commit that's associated with a version by editing the version's `commit` entry.
A [daily workflow](.github/workflows/check-inchi-versions.yml) checks whether each pinned `commit` is still the latest commit behind the version's `url`, and opens an issue if a newer commit is available.
Once you've changed the commit, you can re-compile the web-assembly module of the version:

```shell
source ./pages/utils.sh
build_inchi_wasm <version> pages/inchi_versions.json $(pwd)
```

where `<version>` can be any of the top-level keys in `inchi_versions.json`.
It's a good idea to subsequently [test the update locally](#test).
Once you're satisfied with the test results, you can [deploy the update](#deployment).

### Configure InChI options

Define an option once in [inchi_options.json](./pages/inchi_options.json):

```json
{
  "RecMet": { "description": "Include bonds to metal" }
}
```

Add its key to the `options` array of each relevant version in [inchi_versions.json](./pages/inchi_versions.json).
The options array's order determines the order in the UI.
The key is what's being shown in the UI and passed to the InChI executable (without the leading dash).
`description` is the tooltip.
By default the control is an unchecked checkbox that emits the option when checked.

Optional fields:

| Field | Effect |
| --- | --- |
| `name` | Needs to be a valid InChI option. Specify this field when you have a key that's not a valid InChI option. Choose only one variant per version. |
| `help` | HTML for the help popover. |
| `checked: true` | Select this option initially and on reset. |
| `inverted: true` | Emit this option when unchecked (e.g. `FixedH`). |
| `emit: false` | Never emit this option (e.g. `SAbs`). |
| `group` | Group options with the same group under a heading that's named after the group. |
| `radioGroup` | Mark mutually exclusive options as part of the same radio group. Set `checked` on one default per group. |
| `enabledBy` | Enable this option when another option is checked. Otherwise, uncheck and disable it. |
| `disabledBy` | Uncheck and disable this option when another option is checked. |
| `syncWith` | Sync this options state with another option. Independent changes are still possible. |

`enabledBy`, `disabledBy` and `syncWith` refer to another option's `name` in the same version.
The page reports an error instead of loading the versions if a version lists an unknown key, lists two options with the same `name`, or refers to an option it does not list, or if an option has an unknown field.
