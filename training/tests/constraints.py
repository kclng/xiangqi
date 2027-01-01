"""Makes `training/constraints.txt`: `python training/tests/constraints.py`.

From what is installed now. So after a change in `pyproject.toml`, first install with it and
without the old constraints, and then run this. On Linux, as in CI: some packages need others only
on some systems. On Python 3.12 and 3.13 it is the same, and the tests check both.
"""

import re
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path

from packaging.requirements import Requirement

PATH = Path(__file__).resolve().parents[1] / "constraints.txt"
HEAD = """\
# Exact versions of what our packages need themselves, for the same result on every machine.
# `pyproject.toml` has those that we use directly. Without those for graphics cards:
# PyTorch itself asks for nearly all of them in exact versions.
# Made by training/tests/constraints.py.
"""
GRAPHICS_CARDS = re.compile("nvidia|cuda|triton")
OURS = "xiangqi-training"


def _needs(name: str, extras: frozenset[str]) -> list[Requirement]:
    found = []
    for text in distribution(name).requires or []:
        need = Requirement(text)
        if need.marker is None or any(
            need.marker.evaluate({"extra": extra}) for extra in extras or {""}
        ):
            found.append(need)
    return found


def text() -> str:
    direct = {need.name for need in _needs(OURS, frozenset({"", "train", "dev"}))}
    # The packages still to look at, with the extras that were asked for.
    todo = [(OURS, frozenset({"", "train", "dev"}))]
    versions: dict[str, str] = {}
    done = set()
    while todo:
        package = todo.pop()
        if package in done:
            continue
        done.add(package)
        for need in _needs(*package):
            name = need.name.lower().replace("_", "-")
            if GRAPHICS_CARDS.match(name):
                continue
            try:
                versions[name] = distribution(name).version
            except PackageNotFoundError as error:
                raise SystemExit(f"{package[0]} needs {name}, which is not installed") from error
            todo.append((name, frozenset({"", *need.extras})))
    return HEAD + "".join(
        f"{name}=={version}\n" for name, version in sorted(versions.items()) if name not in direct
    )


if __name__ == "__main__":
    PATH.write_text(text(), "utf-8")
