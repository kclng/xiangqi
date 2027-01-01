"""Training data as a network needs it: made from the stored positions, many at a time.

All data is in memory, on the graphics card if there is one, and planes are made there. That is
many times faster than training, so nothing has to be prepared in parallel.
"""

from __future__ import annotations

from typing import NamedTuple

import numpy as np
import torch
from torch import Tensor

from .board import FILES, MAX_HALFMOVE, RANKS
from .dataset import MAX_MOVES, OWN_CHECKS, REPEATED, THEIR_CHECKS, Positions
from .encoding import CONSTANT_PLANES, MIRRORED_POLICY, PLANES


class Batch(NamedTuple):
    planes: Tensor
    # For every position MAX_MOVES policy indices. Those that are not `legal` mean nothing.
    # Always as many, because a graphics card is faster if nothing changes its size.
    moves: Tensor
    legal: Tensor
    chances: Tensor
    value: Tensor


class Data:
    def __init__(self, positions: Positions, device: torch.device):
        self.device = device

        def there(array: np.ndarray) -> Tensor:
            return torch.from_numpy(array).to(device)

        self._board = there(positions.board)
        self._flags = there(positions.flags)
        self._halfmove = there(positions.halfmove)
        self._value = there(positions.value)
        self._first = there(positions.first)
        self._moves = there(positions.moves)
        self._chances = there(positions.chances)
        self._mirrored_policy = there(MIRRORED_POLICY.astype(np.int64))
        self._places = torch.arange(MAX_MOVES, device=device)
        self._bits = torch.tensor([REPEATED, OWN_CHECKS, THEIR_CHECKS], device=device)

    def batch(self, rows: Tensor, mirrored: Tensor) -> Batch:
        """The positions at `rows`, those with `mirrored` from left to right."""
        first = self._first[rows]
        legal = self._places < (self._first[rows + 1] - first)[:, None]
        places = torch.where(legal, first[:, None] + self._places, 0)
        moves = self._moves[places].long()
        return Batch(
            planes=self._planes(rows, mirrored),
            moves=torch.where(mirrored[:, None], self._mirrored_policy[moves], moves),
            legal=legal,
            chances=torch.where(legal, self._chances[places].float(), 0),
            value=self._value[rows].float(),
        )

    def _planes(self, rows: Tensor, mirrored: Tensor) -> Tensor:
        """Exactly what `encode` gives (contract §7.2)."""
        board = self._board[rows].long().reshape(-1, RANKS, FILES)
        board = torch.where(mirrored[:, None, None], board.flip(2), board)
        # One more in front, for the squares without a piece.
        planes = torch.zeros(len(rows), 1 + PLANES, RANKS, FILES, device=self.device)
        planes.scatter_(1, board[:, None], 1.0)
        constants = torch.empty(len(rows), CONSTANT_PLANES, device=self.device)
        constants[:, :3] = (self._flags[rows][:, None] & self._bits) != 0
        constants[:, 3] = self._halfmove[rows].float() / MAX_HALFMOVE
        planes[:, -CONSTANT_PLANES:] = constants[:, :, None, None]
        # The fastest order in memory for the convolutions, about 1.5 times on our server.
        return planes[:, 1:].contiguous(memory_format=torch.channels_last)
