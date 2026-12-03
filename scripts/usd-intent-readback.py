"""Read an authored USD box using OpenUSD. No modelling, receipt writes or network."""
import argparse
import json
import math
import sys


def read_box(filename):
    from pxr import Usd, UsdGeom

    stage = Usd.Stage.Open(filename, load=Usd.Stage.LoadNone)
    if not stage:
        raise ValueError("OpenUSD could not open the stage")
    root = stage.GetDefaultPrim()
    prims = list(stage.Traverse())
    cubes = [prim for prim in prims if prim.IsA(UsdGeom.Cube)]
    if not root or root.GetTypeName() != "Xform" or len(prims) != 2 or len(cubes) != 1:
        raise ValueError("Expected one root Xform and exactly one Cube")
    cube = cubes[0]
    allowed_layers = {stage.GetRootLayer().identifier, stage.GetSessionLayer().identifier}
    if cube.GetParent() != root or any(layer.identifier not in allowed_layers for layer in stage.GetUsedLayers()):
        raise ValueError("External layers or unexpected cube hierarchy refused")
    if any(prim.HasAuthoredReferences() or prim.HasAuthoredPayloads() for prim in prims):
        raise ValueError("Referenced or payload geometry is outside the box contract")
    if any(attr.GetNumTimeSamples() for prim in prims for attr in prim.GetAttributes()):
        raise ValueError("Animated attributes are outside the box contract")
    size = float(UsdGeom.Cube(cube).GetSizeAttr().Get())
    if not math.isfinite(size) or size <= 0:
        raise ValueError("Invalid native cube size")
    matrix = UsdGeom.Xformable(cube).ComputeLocalToWorldTransform(Usd.TimeCode.Default())
    transform = [[float(matrix[i][j]) for j in range(4)] for i in range(4)]
    if not all(math.isfinite(v) for row in transform for v in row):
        raise ValueError("Non-finite transform")
    if any(transform[i][j] != 0 for i in range(3) for j in range(3) if i != j):
        raise ValueError("Rotation or shear is outside the box contract")
    if any(transform[i][i] <= 0 for i in range(3)):
        raise ValueError("Non-positive scale")
    if any(abs(transform[i][3]) > 1e-12 for i in range(3)) or abs(transform[3][3] - 1) > 1e-12:
        raise ValueError("Non-affine transform")
    # Ignore authored extent/cache hints: compute from the native Cube size and
    # its native world transform, rather than trusting a potentially stale extent.
    dimensions = [size * transform[i][i] for i in range(3)]
    center = transform[3][:3]
    minimum = [center[i] - dimensions[i] / 2 for i in range(3)]
    maximum = [center[i] + dimensions[i] / 2 for i in range(3)]
    bounds = UsdGeom.BBoxCache(Usd.TimeCode.Default(), [UsdGeom.Tokens.default_], useExtentsHint=False).ComputeWorldBound(cube).ComputeAlignedRange()
    bbox_min = [float(v) for v in bounds.GetMin()]
    bbox_max = [float(v) for v in bounds.GetMax()]
    for index, (expected, observed) in enumerate(zip(minimum + maximum, bbox_min + bbox_max)):
        axis_index = index % 3
        tolerance = 32 * sys.float_info.epsilon * (abs(center[axis_index]) + dimensions[axis_index])
        if not math.isfinite(observed) or abs(expected - observed) > tolerance:
            raise ValueError("Native Cube geometry and BBoxCache disagree")
    meters = float(UsdGeom.GetStageMetersPerUnit(stage))
    axis = str(UsdGeom.GetStageUpAxis(stage))
    if not stage.HasAuthoredMetadata("metersPerUnit") or not stage.HasAuthoredMetadata("upAxis"):
        raise ValueError("Stage units and axis must be authored")
    if not math.isfinite(meters) or meters <= 0 or axis not in ("Y", "Z"):
        raise ValueError("Invalid stage units/axis")
    return {
        "reader": "OpenUSD pxr", "usd_version": list(Usd.GetVersion()),
        "prim_path": str(cube.GetPath()), "prim_type": cube.GetTypeName(),
        "root_path": str(root.GetPath()), "meters_per_unit": meters, "up_axis": axis,
        "cube_size": size, "world_transform": transform,
        "bounds": {"min": minimum, "max": maximum}, "bbox_cache": {"min": bbox_min, "max": bbox_max},
        "dimensions": dimensions, "center": center,
        "provenance": "generated", "physical_validation": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage")
    args = parser.parse_args()
    try:
        print(json.dumps(read_box(args.stage), allow_nan=False, sort_keys=True))
    except Exception as error:
        print(f"USD readback refused: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
