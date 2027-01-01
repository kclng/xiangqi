"""The network, its export to ONNX, and the files of the speed test page."""

import json

import numpy as np
import onnx
import onnxruntime
import pytest
import torch

from xiangqi.board import parse_move
from xiangqi.encoding import MIRRORED_POLICY, encode, policy_index
from xiangqi.export import halve, to_onnx, without_weights
from xiangqi.game import Game
from xiangqi.model import CONSTANT_PLANES, Network, Shape, macs
from xiangqi.speed_test import FOLDER, SHAPES, answers, made_up_weights

SMALL = Shape(1, 8)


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


def test_weights_that_do_not_fit_into_16_bits_are_refused():
    net = network()
    net.value_hidden.weight.data[0, 0] = 1e6
    with pytest.raises(ValueError, match="16 bits"):
        halve(to_onnx(net))


def test_exported_files_say_nothing_about_the_computer_they_were_made_on():
    data = to_onnx(network()).SerializeToString()
    assert b".py" not in data and b"/home" not in data


def test_made_up_weights_are_those_of_the_web_page():
    # Also in web/test/speed.test.ts.
    expected = [-0.026354447, -0.013072933, 0.000424203, 0.020488326, -0.044945636]
    assert np.allclose(made_up_weights(5), expected, atol=1e-9)
    assert abs(made_up_weights(100_000).mean()) < 1e-3


def test_the_files_of_the_speed_test_are_up_to_date():
    listed = json.loads((FOLDER / "networks.json").read_text("utf-8"))
    assert [entry["name"] for entry in listed] == [str(shape) for shape in SHAPES]
    for shape, entry in zip(SHAPES, listed, strict=True):
        net = network(shape)
        model = onnx.load(FOLDER / f"{shape}.onnx", load_external_data=False)
        # The same steps, and weights of the same sizes. Random weights do not matter.
        fresh, count = without_weights(to_onnx(net))
        assert [node.op_type for node in model.graph.node] == [
            node.op_type for node in fresh.graph.node
        ]
        assert [t.dims for t in model.graph.initializer] == [
            t.dims for t in fresh.graph.initializer
        ]
        assert (entry["weights"], entry["macs"]) == (count, macs(net))
        found = answers(model, made_up_weights(count))
        for name in ("policy", "value"):
            assert np.allclose(found[name], entry["answers"][name], atol=5e-5)


def test_the_policy_of_a_mirrored_batch():
    """How training will use MIRRORED_POLICY: on the targets of a whole batch."""
    target = np.zeros((2, 8100), np.float32)
    target[0, policy_index(parse_move("b0c2"), 0)] = 1
    assert target[:, MIRRORED_POLICY][0, policy_index(parse_move("h0g2"), 0)] == 1
