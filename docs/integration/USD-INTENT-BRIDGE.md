# USD intent bridge: development handoff

This extends the existing Timmy USD compiler. It is a small integration worker,
not a new application, scheduler, universal intent language or receipt chain.
Claude owns host integration; the Model Studio owner owns viewport/import work.
The approved UI remains Card Lab's silver, black and blue Rive/tldraw family.

## Executable boundary

Requires Node 22 with TypeScript stripping, the existing CUE CLI, and an isolated
Python with `usd-core==26.11`. No root package dependency changes are required.
From the repository root:

```sh
node --experimental-strip-types scripts/usd-intent.mts \
  --input /absolute/path/box.intent \
  --out /absolute/path/new-result-directory \
  --usd-python /absolute/path/usd-environment/bin/python \
  --operation-id host-supplied-operation-id
```

The `.intent` suffix currently contains the existing `usd/0.1` JSON contract:

```json
{
  "schema_version": "usd/0.1",
  "name": "box",
  "meters_per_unit": 0.001,
  "up_axis": "Z",
  "root": "World",
  "prims": [
    {"id": "cube_1", "kind": "cube", "size": [4, 4, 4], "translate": [10, 1, 10]}
  ]
}
```

Coordinates are the cube's center in stage units. This request means a 4 mm
cube centered at (10, 1, 10) mm; expected bounds are (8, -1, 8) to (12, 3, 12).
Only one axis-aligned cube is accepted. Unsupported booleans, materials,
rotations and additional properties are refused. The existing compiler still
validates with `schemas/usd.cue`. The wrapper narrows its supported capability.

The worker preserves request bytes and an analytical prediction before building.
It produces the existing compiler's USDA and OpenSCAD source, reopens USDA with
OpenUSD, checks native primitive geometry/transforms/units against the prediction,
and retains readback, metrics, subprocess logs and a file hash/length manifest.
An existing output directory is refused. Failure artifacts remain available.
The result is **unsigned**, with `canonical_receipt: false`; the host must perform
its own admission checks before an authorized canonical receipt append.

Focused development tests:

```sh
node --test --experimental-strip-types tests/usd-intent.test.mts
```

This is development coverage, not the approved physical workflow benchmark or
release qualification. The retained benchmark draft requires its own approval;
this worker establishes no measured physical dimensions or corpus admission.

## One language, several entry points

Chat, CLI, tldraw sketches and parameter forms should produce the same versioned
intent document. Do not execute arbitrary model-generated shell instructions.
The host validates the document, resolves capabilities and produces a durable
execution plan; native workers receive bounded arguments and artifact references.
The plan records units, frame, object/feature IDs, source revision, budgets and
the intended outputs. Protobuf/Buf can govern cross-language messages and CUE
can constrain authoring inputs. Installing Buf does not mean generated bindings
or a universal `.intent` contract already exist.

Proposed host syntax such as `timmy build cube --size 4,4,4 --at 10,1,10 --unit mm`
is not registered by this patch. The script above is the actual command today.
Route operations by capability: CAD construction, mesh editing, terrain,
rendering, simulation and compositing remain distinct adapters. A request should
call the needed tools, not every installed application.

## Where data belongs

| Data | Authoritative home | User-facing access |
| --- | --- | --- |
| Scene hierarchy, transforms, units, asset references, variants | USD stage and versioned layers | 3D viewport, scene tree, display variants |
| Editable CAD intent/history and native solids | Intent/feature records plus native CAD artifacts | Parameters, feature history, native export |
| Metric summaries | Existing host metadata index keyed by scene hash, prim/feature ID, revision, frame, evaluator version | Inspector, search/filter, before/after comparison |
| Large voxel/point/image/time-series arrays | Hashed sidecar files; chunk/page larger datasets, index their bounds and channels | Requested slices, regions, overlays and charts |
| Predictions and tolerances | Immutable pre-execution records distinct from observations | Prediction beside result, difference and applicability |
| Progress, provider events, stdout/stderr and errors | Existing job/event store plus retained raw logs | Activity panel, cancel/recovery status, expandable logs |
| Verified artifact manifest and outcome | Existing authorized receipt writer after admission | Runs & receipts; links to exact bytes and checks |

USD is the scene core, not a replacement for the CAD feature graph, a query
database, an event bus or a physics solver. Keep large arrays out of custom USD
attributes. Store compact typed references to the relevant hashed data.

Every metric needs a name, value or explicit unknown, units, object/region,
source hash/revision, coordinate frame, method/evaluator version, provenance,
evidence state and applicability limits. Change geometry and the old metric
becomes historical/stale; never silently attach it to the new revision.
Generated predictions, deterministic digital calculations, sensor observations
and physical validation remain different claims. Unknown space stays unknown.

## Communication and viewer integration

Use existing durable operation IDs and revision fences throughout:

`intent -> validated plan -> queued native worker -> artifacts + observations -> admission -> receipt`

The host owns job identity, recovery, cancellation and progress delivery to CLI,
HTTP/WebSocket clients and Rive state. Synchronous native applications remain
synchronous behind their worker boundary. Rive expresses state; tldraw connects
objects, actions and results; Model Studio renders the selected 3D derivative.
Raw secrets are excluded from event exports and model-visible evidence.

Model Studio already has solid/wireframe, perspective/orthographic views,
selection, bounds, axes, clipping and distance tools. It currently imports
GLB/STL/OBJ/BLEND, not arbitrary USD scenes or this metric manifest. Integration
must add USD ingestion or a checked preview derivative, with a prim-to-mesh
identity map and explicit unit/axis transform. Current mesh index/name IDs are
not stable CAD face or feature identities. USD layer/variant switching, metric
overlays and synchronized prediction panels are follow-on owner work.

VoxVision currently has a bounded spatial-volume manifest/cells inspection
contract with hash checks and explicit unknown cells. It does not yet render a
general 3D voxel overlay. Reuse that ingestion contract for supported volume
data; do not reinterpret opacity, geometry, occupancy probability or density as
each other. Existing whole-model mesh metrics are not a million implemented
spatial analyses. Unsupported measurements must remain visibly unavailable.

## OpenHands predictions and simulation episodes

OpenHands should run a bounded episode using a frozen input revision and tool
allowlist. Persist its prediction before execution, native outputs and failures
after execution, and independent evaluation separately. Worker-authored tests
cannot be the sole judge. Keep verifier answers and held-out geometry outside
the episode. Record dependency versions, seeds, prompts, tool calls, costs,
artifacts and cancellation outcomes; redact secrets while retaining originals
in authorized private storage.

The existing durable attempt store is useful infrastructure, not proof of full
replay or complete effect capture. Current Cloudroom collection of a final
message/workspace revision is insufficient for CAD artifact collection, and
shared sessions are not isolated VMs. Bulk simulation and training require an
artifact collector and independent admission checks first. A CAD generation
episode is not a physics simulation without an identified solver and model.

Timmy can compute and verify dimensions of generated CAD. Converting that CAD
cannot establish the dimensions or density of a physical object.
