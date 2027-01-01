"""From PyTorch to ONNX, the format that the web app runs."""

from __future__ import annotations

import logging

import numpy as np
import onnx
import torch
from onnx import TensorProto, external_data_helper, helper, numpy_helper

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
    training = network.training
    network.eval()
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
    network.train(training)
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


def _weights(model: onnx.ModelProto) -> list[TensorProto]:
    return [
        tensor
        for tensor in model.graph.initializer
        if tensor.data_type == TensorProto.FLOAT and np.prod(tensor.dims) >= _WEIGHTS
    ]


def halve(model: onnx.ModelProto) -> onnx.ModelProto:
    """The same model with its weights stored in 16 bits: half the download.

    They become 32 bits again when it is loaded. So it is as fast as before, and runs everywhere.
    """
    small = onnx.ModelProto()
    small.CopyFrom(model)
    casts = []
    for tensor in _weights(small):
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


def without_weights(model: onnx.ModelProto) -> tuple[onnx.ModelProto, int]:
    """The model with its weights left out, and how many it needs.

    They have to come in one piece, named "weights", as 32-bit numbers.
    """
    bare = onnx.ModelProto()
    bare.CopyFrom(model)
    count = 0
    for tensor in _weights(bare):
        size = int(np.prod(tensor.dims))
        tensor.ClearField("raw_data")
        tensor.ClearField("float_data")
        external_data_helper.set_external_data(
            _external(tensor), "weights", offset=count * 4, length=size * 4
        )
        count += size
    return bare, count


def _external(tensor: TensorProto) -> TensorProto:
    # The helper refuses a tensor without raw data, and then leaves that in place.
    tensor.raw_data = b""
    return tensor
