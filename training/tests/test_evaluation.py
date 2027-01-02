"""That `evaluation/` plays what the network says. Needs Node and the engine's build."""

import json
import shutil
import subprocess

import torch

from xiangqi.board import format_move
from xiangqi.encoding import encode, policy_index
from xiangqi.export import halve, to_onnx
from xiangqi.fen import format_fen
from xiangqi.game import Game
from xiangqi.model import Network, Shape
from xiangqi.playouts import FIXTURES

ROOT = FIXTURES.parents[1]
SCRIPT = """
import { GameState, formatIccsMove, parseFen } from '@xiangqi/engine';
import { network } from './src/players.ts';
const [path, ...fens] = process.argv.slice(1);
const choose = await network({ network: path });
for (const fen of fens) {
  console.log(formatIccsMove(await choose(GameState.start(parseFen(fen).position), 1)));
}
"""


def test_a_network_plays_the_same_move_in_node(tmp_path):
    torch.manual_seed(5)
    network = Network(Shape(1, 8)).eval()
    # Apart enough that rounding to 16 bits cannot change which one is first.
    torch.nn.init.normal_(network.policy.weight, std=2)
    path = tmp_path / "network.onnx"
    path.write_bytes(halve(to_onnx(network)).SerializeToString())

    game, fens, ours = Game(), [], []
    for _ in range(12):
        side = game.position.side
        with torch.no_grad():
            policy, _ = network(torch.from_numpy(encode(game))[None])
        legal = {move: policy[0, policy_index(move, side)].item() for move in game.legal_moves}
        best = max(legal, key=legal.__getitem__)
        fens.append(format_fen(game.position))
        ours.append(format_move(best))
        game.push(best)
    # The moves that say that a position came up before would be missing in the FEN.
    assert len({fen.split(" ")[0] for fen in fens}) == len(fens)

    node = shutil.which("node")
    assert node, "Node is needed for this test"
    run = subprocess.run(
        [node, "--input-type=module", "-e", SCRIPT, str(path), *fens],
        cwd=ROOT / "evaluation",
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.split() == ours, json.dumps(fens)
