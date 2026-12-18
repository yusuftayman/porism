# Contributing to porism

Thanks for helping. The most useful contributions are:

- **Reports from real runs.** What you modelled, what the agents got right and wrong, and what it cost. Open an issue;
  leave out anything confidential about your codebase.
- **Adapters for more test runners** (pytest, RSpec, JUnit, xUnit, cargo test). See [docs/adapters.md](docs/adapters.md):
  include the known-violation helper, the sync test, and a run of the example's rules translated to that runner.
- **Fixes to the workflows' prompts**, with the run that showed the problem.

## Before you open a pull request

```bash
cd examples/shop && npm ci && cd ../..
TLA2TOOLS=/path/to/tla2tools.jar sh scripts/selftest.sh   # needs elan on PATH for the Lean step
```

The selftest checks the syntax of every script, runs all three workflows with stub agents, runs the example's suite
and model-sync, and reruns TLC and Lean. Keep `examples/shop/formal/tools/` identical to `repo-files/formal/tools/`.

## Style

- One change per pull request, with the reason in the description.
- Every file ends with a newline.
- No comments in code unless they state a constraint the code cannot show.
