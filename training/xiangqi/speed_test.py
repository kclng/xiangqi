"""Makes the networks of the speed test page: `python -m xiangqi.speed_test`.

How fast a network is does not depend on its weights. So these files hold only what it computes,
and the page makes up the weights. They are always the same, so that the page can also check that
it gets the same answers as here.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime
import torch
from numpy.typing import NDArray

from .board import parse_move
from .encoding import encode
from .export import quantize, to_onnx, without_weights
from .game import Game
from .model import Network, Shape, macs

FOLDER = Path(__file__).resolve().parents[2] / "web" / "src" / "speed" / "networks"
SHAPES = (Shape(4, 48), Shape(6, 64), Shape(8, 96), Shape(10, 128))
# These also in 8 bits, to see how much faster that is.
QUANTIZED = (Shape(6, 64), Shape(10, 128))
# Enough to notice a mistake: all of the value, and some of the policy.
POLICY_SAMPLE = slice(0, 8100, 900)


def _states(count: int) -> NDArray[np.uint32]:
    # The same generator as in the random games: state = state * a + c, in 32 bits.
    powers = np.cumprod(np.full(count, 1664525, np.uint32), dtype=np.uint32)
    sums = np.cumsum(np.concatenate([[1], powers[:-1]]).astype(np.uint32), dtype=np.uint32)
    return powers + sums * np.uint32(1013904223)


def made_up_weights(count: int) -> NDArray[np.float32]:
    """Evenly spread from -0.05 to 0.05. `web/src/speed/weights.ts` makes the same ones."""
    return ((_states(count) / 2**32 - 0.5) / 10).astype(np.float32)


def made_up_bytes(count: int) -> NDArray[np.int8]:
    """The same for 8 bits: from -64 to 63.

    Larger ones would not be added up in the same way on every processor.
    """
    return ((_states(count) >> 25).astype(np.int16) - 64).astype(np.int8)


def answers(model: onnx.ModelProto, weights: NDArray[Any]) -> dict[str, list[float]]:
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


def _typical_positions() -> NDArray[np.float32]:
    game, planes = Game(), []
    for move in ("h2e2", "h9g7", "h0g2", "i9h9", "i0h0", "b9c7", "h0h6", "c6c5"):
        planes.append(encode(game))
        game.push(parse_move(move))
    return np.stack(planes)


def models() -> Iterator[tuple[str, int, int, onnx.ModelProto]]:
    """Name, bits and multiplications of each network, and what it computes."""
    torch.manual_seed(1)
    for shape in SHAPES:
        network = Network(shape)
        for weights in network.parameters():
            if weights.dim() > 1:  # and leave normalization as it is, doing nothing
                torch.nn.init.uniform_(weights, -0.05, 0.05)
        model = to_onnx(network)
        yield str(shape), 32, macs(network), model
        if shape in QUANTIZED:
            yield f"{shape} 8-bit", 8, macs(network), quantize(model, [_typical_positions()])


def file_name(name: str) -> str:
    return f"{name.replace(' ', '-')}.onnx"


def main() -> None:
    FOLDER.mkdir(parents=True, exist_ok=True)
    networks: list[dict[str, Any]] = []
    for name, bits, multiplications, model in models():
        bare, count = without_weights(model)
        (FOLDER / file_name(name)).write_bytes(bare.SerializeToString())
        weights = made_up_bytes(count) if bits == 8 else made_up_weights(count)
        networks.append(
            {
                "name": name,
                "file": file_name(name),
                "bits": bits,
                "weights": count,
                "macs": multiplications,
                "answers": answers(bare, weights),
            }
        )
    (FOLDER / "networks.json").write_text(json.dumps(networks, indent=2) + "\n", "utf-8")


if __name__ == "__main__":
    main()
