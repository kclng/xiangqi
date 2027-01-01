"""Makes the networks of the speed test page: `python -m xiangqi.speed_test`.

How fast a network is does not depend on its weights. So these files hold only what it computes,
and the page makes up the weights. They are always the same, so that the page can also check that
it gets the same answers as here.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime
from numpy.typing import NDArray

from .encoding import encode
from .export import to_onnx, without_weights
from .game import Game
from .model import Network, Shape, macs

FOLDER = Path(__file__).resolve().parents[2] / "web" / "src" / "speed" / "networks"
SHAPES = (Shape(4, 48), Shape(6, 64), Shape(8, 96), Shape(10, 128))
# Enough to notice a mistake: all of the value, and some of the policy.
POLICY_SAMPLE = slice(0, 8100, 900)


def made_up_weights(count: int) -> NDArray[np.float32]:
    """Evenly spread from -0.05 to 0.05. `web/src/speed/weights.ts` makes the same ones."""
    # The same generator as in the random games: state = state * a + c, in 32 bits.
    powers = np.cumprod(np.full(count, 1664525, np.uint32), dtype=np.uint32)
    sums = np.cumsum(np.concatenate([[1], powers[:-1]]).astype(np.uint32), dtype=np.uint32)
    states = powers + sums * np.uint32(1013904223)
    return ((states / 2**32 - 0.5) / 10).astype(np.float32)


def answers(model: onnx.ModelProto, weights: NDArray[np.float32]) -> dict[str, list[float]]:
    """What the network says about the initial position."""
    options = onnxruntime.SessionOptions()
    data = weights.tobytes()
    options.add_external_initializers_from_files_in_memory(["weights"], [data], [len(data)])
    session = onnxruntime.InferenceSession(model.SerializeToString(), options)
    policy, value = session.run(None, {"planes": encode(Game())[None]})
    return {
        "policy": [round(float(x), 5) for x in policy[0][POLICY_SAMPLE]],
        "value": [round(float(x), 5) for x in value[0]],
    }


def main() -> None:
    FOLDER.mkdir(parents=True, exist_ok=True)
    networks: list[dict[str, Any]] = []
    for shape in SHAPES:
        network = Network(shape)
        model, count = without_weights(to_onnx(network))
        (FOLDER / f"{shape}.onnx").write_bytes(model.SerializeToString())
        networks.append(
            {
                "name": str(shape),
                "weights": count,
                "macs": macs(network),
                "answers": answers(model, made_up_weights(count)),
            }
        )
    (FOLDER / "networks.json").write_text(json.dumps(networks, indent=2) + "\n", "utf-8")


if __name__ == "__main__":
    main()
