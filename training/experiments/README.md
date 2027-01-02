# Experiments

An experiment asks one question with several arms. Each arm is runs that only differ in their seed,
and all arms are compared with one baseline, on the same data. `python -m xiangqi.report
training/experiments/<name>.json` makes its page, `runs/<name>.html`: a table of every arm, a chart
of all of them, and the details of each, one at a time.

A file has:

- `name`: also the name of the page.
- `question`: what the experiment is to find out.
- `data`: the dataset the runs learned from, for the commands that train them again.
- `digest`: of that data. An arm with other data is refused, as its losses would not compare.
- `baseline`: the name of one of the arms, or `saved` for the baseline in `training/baselines/`
  for the same data.
- `arms`: in the order the page shows them, each with a `name` and its `runs`, the folders from
  the root of the repository.

How each run was trained is read from the run itself, on the page, so that it cannot differ from
what was done. The runs are not in git: a page can only be made again where they are.

| Experiment | Question                                                   |
| ---------- | ---------------------------------------------------------- |
| `formats`  | Does training in bf16 or fp16 learn as well as in 32 bits? |
