"""The network, its export to ONNX, and the files of the speed test page."""

import json
import math
from pathlib import Path

import constraints
import numpy as np
import onnx
import onnxruntime
import pytest
import torch

from xiangqi.board import parse_move
from xiangqi.encoding import CONSTANT_PLANES, MIRRORED_POLICY, encode, policy_index
from xiangqi.export import halve, quantize, to_onnx, without_weights
from xiangqi.game import Game
from xiangqi.model import Network, Shape, macs
from xiangqi.speed_networks import (
    FOLDER,
    answers,
    examples,
    made_up_bytes,
    made_up_halves,
    models,
)

SMALL = Shape(1, 8)
# The bits of made-up weights, also in web/test/speed.test.ts.
HALVES = [9700, 9972, 41992, 42403, 9319]


def network(shape: Shape = SMALL) -> Network:
    torch.manual_seed(1)
    return Network(shape).eval()


def positions() -> np.ndarray:
    game, planes = Game(), []
    for move in ("h2e2", "h9g7", "h0g2"):
        planes.append(encode(game))
        game.push(parse_move(move))
    return np.stack(planes)


def test_it_answers_for_every_position_by_itself():
    net, planes = network(), torch.from_numpy(positions())
    policy, value = net(planes)
    assert (policy.shape, value.shape) == ((3, 8100), (3, 3))
    alone = net(planes[1:2])
    assert torch.allclose(policy[1], alone[0][0], atol=1e-6)
    assert torch.allclose(value[1], alone[1][0], atol=1e-6)


def test_a_channel_of_the_policy_is_a_square_to_move_to():
    net = network()
    torch.nn.init.zeros_(net.policy.weight)
    torch.nn.init.zeros_(net.policy.bias)
    net.policy.bias.data[22] = 1  # e2
    policy, _ = net(torch.from_numpy(positions()))
    for move in ("h2e2", "a9e2"):
        assert policy[0, policy_index(parse_move(move), 0)] == 1
    assert policy[0].sum() == 90


def test_an_untrained_network_prefers_nothing():
    policy, value = network(Shape(6, 64))(torch.from_numpy(positions()))
    for logits in (policy, value):
        chances = logits.softmax(1)
        entropy = -(chances * chances.log()).sum(1)
        assert (entropy > 0.99 * math.log(logits.shape[1])).all()


@pytest.mark.parametrize("half", [torch.bfloat16, torch.float16])
def test_it_can_calculate_in_16_bits_with_weights_in_32_bits(half):
    net = network().train()
    with torch.autocast("cpu", half):
        policy, value = net(torch.from_numpy(positions()))
    assert policy.dtype == value.dtype == half
    (policy.float().square().mean() + value.float().square().mean()).backward()
    assert all(p.grad is not None and p.grad.dtype == torch.float32 for p in net.parameters())


def test_every_constant_plane_reaches_the_value_without_the_tower():
    net = network()
    torch.nn.init.zeros_(net.value.weight)
    planes = torch.from_numpy(positions())
    before = net(planes)[1]
    for plane in range(18 - CONSTANT_PLANES, 18):
        changed = planes.clone()
        changed[:, plane] += 1
        assert not torch.allclose(net(changed)[1], before)


def test_the_starting_size_fits_the_limits_of_the_spec():
    size = network(Shape(6, 64))
    assert macs(size) == 41_357_248 < 50_000_000
    assert len(halve(to_onnx(size)).SerializeToString()) < 5_000_000


@pytest.mark.parametrize("change", [lambda model: model, halve], ids=["32 bits", "16 bits"])
def test_onnx_gives_the_same_answers(change):
    net, planes = network(), positions()
    session = onnxruntime.InferenceSession(change(to_onnx(net)).SerializeToString())
    found = session.run(["policy", "value"], {"planes": planes})
    for ours, theirs in zip(net(torch.from_numpy(planes)), found, strict=True):
        assert np.allclose(ours.detach().numpy(), theirs, atol=2e-3 if change is halve else 1e-5)


def test_an_export_leaves_the_network_in_training():
    net = network().train()
    to_onnx(net)
    assert net.training and net.blocks[0].norm1.training


def test_weights_that_do_not_fit_into_16_bits_are_refused():
    net = network()
    net.value_hidden.weight.data[0, 0] = 1e6
    with pytest.raises(ValueError, match="16 bits"):
        halve(to_onnx(net))


def test_exported_files_say_nothing_about_the_computer_they_were_made_on():
    data = to_onnx(network()).SerializeToString()
    assert b".py" not in data and b"/home" not in data


def test_made_up_weights_are_those_of_the_web_page():
    assert made_up_halves(5).view(np.uint16).tolist() == HALVES
    assert abs(made_up_halves(100_000).astype(np.float32).mean()) < 1e-3
    assert made_up_bytes(5).tolist() == [-34, -17, 0, 26, -58]


def test_the_files_of_the_speed_test_are_up_to_date():
    listed = json.loads((FOLDER / "networks.json").read_text("utf-8"))
    for (name, bits, multiplications, fresh), entry in zip(models(), listed, strict=True):
        assert entry["name"] == name
        model = onnx.load(FOLDER / entry["file"], load_external_data=False)
        # The same steps, and weights of the same sizes. Random weights do not matter.
        bare, count = without_weights(fresh)
        assert list(model.graph.node) == list(bare.graph.node)
        assert [(t.name, t.data_type, t.dims) for t in model.graph.initializer] == [
            (t.name, t.data_type, t.dims) for t in bare.graph.initializer
        ]
        assert (entry["bits"], entry["weights"], entry["macs"]) == (bits, count, multiplications)
        weights = made_up_bytes(count) if bits == 8 else made_up_halves(count)
        found = answers(model, weights)
        tolerance = 5e-3 if bits == 8 else 5e-5
        for ours, theirs in zip(found, entry["answers"], strict=True):
            for part in ("policy", "value"):
                assert np.allclose(ours[part], theirs[part], atol=tolerance)


def test_the_speed_test_checks_every_constant_plane():
    constant = examples()[:, -CONSTANT_PLANES:]
    assert (constant == constant[:, :, :1, :1]).all()
    assert constant.max(axis=(0, 2, 3)).all()


def test_python_and_the_web_app_run_the_same_onnx_runtime():
    lock = json.loads((Path(__file__).parents[2] / "package-lock.json").read_text("utf-8"))
    web = lock["packages"]["node_modules/onnxruntime-web"]["version"]
    assert onnxruntime.__version__ == web


def test_8_bits_are_close_to_32():
    net, planes = network(), positions()
    full = to_onnx(net)
    small = quantize(full, [planes])
    run = [
        onnxruntime.InferenceSession(model.SerializeToString()).run(["policy"], {"planes": planes})
        for model in (full, small)
    ]
    assert np.corrcoef(run[0][0].reshape(-1), run[1][0].reshape(-1))[0, 1] > 0.99


def test_the_policy_of_a_mirrored_batch():
    """How training will use MIRRORED_POLICY: on the targets of a whole batch."""
    target = np.zeros((2, 8100), np.float32)
    target[0, policy_index(parse_move("b0c2"), 0)] = 1
    assert target[:, MIRRORED_POLICY][0, policy_index(parse_move("h0g2"), 0)] == 1


def test_every_indirect_package_has_an_exact_version():
    # Install with them, or make them new: see constraints.py.
    assert constraints.text() == constraints.PATH.read_text("utf-8")
