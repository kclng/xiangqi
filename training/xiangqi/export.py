"""From PyTorch to ONNX, the format that the web app runs."""

from __future__ import annotations

import copy
import logging
import tempfile
from collections.abc import Iterable
from pathlib import Path

import numpy as np
import onnx
import torch
from numpy.typing import NDArray
from onnx import TensorProto, external_data_helper, helper, numpy_helper
from onnxruntime.quantization import (
    CalibrationDataReader,
    QuantFormat,
    QuantType,
    quantize_static,
)

from .board import FILES, RANKS
from .encoding import PLANES
from .model import Network

OPSET = 20
# Smaller tensors are left alone: they save nothing, and some are shapes and not weights.
_WEIGHTS = 64


def to_onnx(network: Network) -> onnx.ModelProto:
    """For any number of positions at once: `planes` in, `policy` and `value` logits out."""
    # It warns about a package for images that we do not use.
    logging.getLogger("torch.onnx").setLevel(logging.ERROR)
    # A copy, so that training goes on as before, whatever happens here. And a plain one, since
    # the one in training may be on a graphics card.
    network = copy.deepcopy(network).cpu().float().eval()
    program = torch.onnx.export(
        network,
        (torch.zeros(2, PLANES, RANKS, FILES),),
        input_names=["planes"],
        output_names=["policy", "value"],
        dynamic_shapes=({0: torch.export.Dim("positions")},),
        opset_version=OPSET,
        dynamo=True,
        verbose=False,
    )
    assert program is not None
    model = program.model_proto
    _strip(model)
    onnx.checker.check_model(model, full_check=True)
    return model


def _strip(model: onnx.ModelProto) -> None:
    """Without the exporter's notes, such as the line of our code that each step comes from."""
    graph = model.graph
    del model.metadata_props[:], model.functions[:], graph.metadata_props[:], graph.value_info[:]
    for item in (*graph.node, *graph.initializer, *graph.input, *graph.output):
        item.doc_string = ""
        del item.metadata_props[:]


def halve(model: onnx.ModelProto) -> onnx.ModelProto:
    """The same model with its weights stored in 16 bits: half the download.

    They become 32 bits again when it is loaded. So it is as fast as before, and runs everywhere.
    """
    small = onnx.ModelProto()
    small.CopyFrom(model)
    casts = []
    for tensor in small.graph.initializer:
        if tensor.data_type != TensorProto.FLOAT or np.prod(tensor.dims) < _WEIGHTS:
            continue
        name = tensor.name
        half = numpy_helper.to_array(tensor).astype(np.float16)
        if not np.isfinite(half).all():
            raise ValueError(f"{name} does not fit into 16 bits")
        tensor.CopyFrom(numpy_helper.from_array(half, f"{name}.half"))
        casts.append(helper.make_node("Cast", [tensor.name], [name], to=TensorProto.FLOAT))
    nodes = list(small.graph.node)
    del small.graph.node[:]
    small.graph.node.extend(casts + nodes)
    onnx.checker.check_model(small, full_check=True)
    return small


class _Examples(CalibrationDataReader):  # type: ignore[misc]
    def __init__(self, batches: Iterable[NDArray[np.float32]]):
        self._batches = iter(batches)

    def get_next(self) -> dict[str, NDArray[np.float32]] | None:
        planes = next(self._batches, None)
        return None if planes is None else {"planes": planes}


def quantize(model: onnx.ModelProto, examples: Iterable[NDArray[np.float32]]) -> onnx.ModelProto:
    """The same model, which also computes in 8 bits. Smaller and faster, but less exact.

    `examples` are batches of typical positions, to find out how large the numbers get. Every
    channel has its own scale for its weights: as fast, and more exact after normalization.
    """
    with tempfile.TemporaryDirectory() as folder:
        full, small = Path(folder, "full.onnx"), Path(folder, "small.onnx")
        onnx.save(model, full)
        quantize_static(
            full,
            small,
            _Examples(examples),
            quant_format=QuantFormat.QDQ,
            activation_type=QuantType.QUInt8,
            weight_type=QuantType.QInt8,
            per_channel=True,
        )
        result = onnx.load(small)
    _strip(result)
    return result


def without_weights(model: onnx.ModelProto) -> tuple[onnx.ModelProto, int]:
    """The model with its weights left out, and how many it needs.

    For a model from `halve` or `quantize`. The weights have to come in one piece, named
    "weights", in 16 or 8 bits.
    """
    bare = onnx.ModelProto()
    bare.CopyFrom(model)
    count = 0
    for tensor in bare.graph.initializer:
        # The 8-bit ones with one dimension are the zero points of the scales.
        small = tensor.data_type == TensorProto.INT8 and len(tensor.dims) > 1
        if not small and tensor.data_type != TensorProto.FLOAT16:
            continue
        bytes_each = 1 if small else 2
        size = int(np.prod(tensor.dims))
        tensor.ClearField("raw_data")
        tensor.ClearField("float_data")
        external_data_helper.set_external_data(
            _external(tensor), "weights", offset=count * bytes_each, length=size * bytes_each
        )
        count += size
    return bare, count


def _external(tensor: TensorProto) -> TensorProto:
    # The helper refuses a tensor without raw data, and then leaves that in place.
    tensor.raw_data = b""
    return tensor
