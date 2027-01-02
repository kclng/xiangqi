"""The network: a small residual tower with a policy and a value (contract §7, spec §3.3)."""

from __future__ import annotations

from dataclasses import dataclass

import torch
from torch import Tensor, nn
from torch.nn import functional

from .board import FILES, RANKS, SQUARES
from .encoding import CONSTANT_PLANES, PLANES, POLICY_SIZE, Value

_VALUE_CHANNELS = 8
_VALUE_HIDDEN = 64


@dataclass(frozen=True)
class Shape:
    """How large a network is."""

    blocks: int
    channels: int
    # A learned number for every channel on every square, after the first layer, and one for
    # every move in the policy. Both start at 0, so that the network starts as without them.
    board_bias: bool = False

    def __str__(self) -> str:
        return f"{self.blocks}x{self.channels}" + (" with board bias" if self.board_bias else "")


class _Block(nn.Module):
    def __init__(self, channels: int):
        super().__init__()
        self.conv1 = nn.Conv2d(channels, channels, 3, padding=1, bias=False)
        self.norm1 = nn.BatchNorm2d(channels)
        self.conv2 = nn.Conv2d(channels, channels, 3, padding=1, bias=False)
        self.norm2 = nn.BatchNorm2d(channels)

    def forward(self, x: Tensor) -> Tensor:
        y = functional.relu(self.norm1(self.conv1(x)))
        return functional.relu(x + self.norm2(self.conv2(y)))


class Network(nn.Module):
    """From encoded positions to policy and value logits."""

    def __init__(self, shape: Shape):
        super().__init__()
        self.shape = shape
        channels = shape.channels
        self.stem = nn.Conv2d(PLANES, channels, 3, padding=1, bias=False)
        self.stem_norm = nn.BatchNorm2d(channels)
        self.blocks = nn.Sequential(*(_Block(channels) for _ in range(shape.blocks)))
        # A channel for every square to move to, over the squares to move from.
        self.policy = nn.Conv2d(channels, SQUARES, 1)
        self.value = nn.Conv2d(channels, _VALUE_CHANNELS, 1, bias=False)
        self.value_norm = nn.BatchNorm2d(_VALUE_CHANNELS)
        self.value_hidden = nn.Linear(_VALUE_CHANNELS * SQUARES + CONSTANT_PLANES, _VALUE_HIDDEN)
        self.value_out = nn.Linear(_VALUE_HIDDEN, len(Value))
        self.square_bias: nn.Parameter | None = None
        self.move_bias: nn.Parameter | None = None
        if shape.board_bias:
            self.square_bias = nn.Parameter(torch.zeros(1, channels, RANKS, FILES))
            self.move_bias = nn.Parameter(torch.zeros(POLICY_SIZE))

    def forward(self, planes: Tensor) -> tuple[Tensor, Tensor]:
        """Logits for the 8,100 moves and for win, draw and loss, for every position.

        The planes are in 32 bits. To calculate in bf16, use `torch.autocast` and leave the
        weights and the planes as they are.
        """
        x = self.stem(planes)
        if self.square_bias is not None:
            x = x + self.square_bias
        x = self.blocks(functional.relu(self.stem_norm(x)))
        policy = self.policy(x).reshape(-1, POLICY_SIZE)
        if self.move_bias is not None:
            policy = policy + self.move_bias
        value = functional.relu(self.value_norm(self.value(x))).flatten(1)
        # Once more without the tower, which has many other things to keep apart. Some of these
        # are rarely set, and then they decide the game.
        constants = planes[:, -CONSTANT_PLANES:, 0, 0]
        hidden = functional.relu(self.value_hidden(torch.cat([value, constants], dim=1)))
        return policy, self.value_out(hidden)


def macs(network: Network) -> int:
    """Multiplications, each with its addition, to evaluate one position.

    Of convolutions and linear layers, as is usual. The rest is small in comparison.
    """
    total = 0
    for module in network.modules():
        if isinstance(module, nn.Conv2d):
            total += module.weight.numel() * RANKS * FILES
        elif isinstance(module, nn.Linear):
            total += module.weight.numel()
    return total
