# Experiments

An experiment asks one question with several arms. Each arm is runs that only differ in their seed,
and all arms are compared with one baseline, on the same data. `python -m xiangqi.report
training/experiments/<name>.json` makes its page, `runs/<name>.html`: a table of every arm, a chart
of all of them, and the details of each, one at a time.

A file has:

- `format`: 1. A file in another format is refused rather than read wrong.
- `name`: also the name of the page.
- `question`: what the experiment is to find out.
- `data`: a list of the dataset files the runs learned from, from the root of the repository, for
  the commands that train them again. Where they are, they are checked against the digest.
- `digest`: of that data. An arm with other data is refused, as its losses would not compare.
- `baseline`: the name of one of the arms, or `saved` for the baseline in `training/baselines/`
  for the same data.
- `arms`: in the order the page shows them, each with a `name` and its `runs`, the folders from
  the root of the repository. At most 7 and the baseline, so that each has a color of its own. A
  run can only be in one arm, and the runs of an arm can only differ in their seed.

How each run was trained is read from the run itself, on the page, so that it cannot differ from
what was done. Its command trains it again into a new folder, `<run>-again`. The runs are not in git: a page can only be made again where they are.

| Experiment | Question                                                   |
| ---------- | ---------------------------------------------------------- |
| `formats`  | Does training in bf16 or fp16 learn as well as in 32 bits? |
