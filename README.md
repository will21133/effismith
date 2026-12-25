# Effismith

**Free, open-source data envelopment analysis (DEA) for Mac and Windows.** Import a table of firms, banks, provinces, schools or ports, say what they use and what they achieve, and see who is efficient, what the others could improve, whether productivity rose, and why. A modern alternative to DEAP and MaxDEA, with an MCP server so AI assistants can work with you.

[Download](https://github.com/will21133/effismith/releases/latest) · [中文说明](docs/README.zh-CN.md) · [Connect an AI assistant](#use-it-with-an-ai-assistant-mcp) · [FAQ](#faq)

![Effismith: efficiency scores of bus companies and mean efficiency over four years](docs/images/screenshot.jpg)

## Why

DEAP 2.1, still one of the most used DEA programs, is a Fortran program compiled for IBM-compatible PCs that reads a hand-written instruction file. The commercial programs run on Windows only or cost money; the free route is writing R code. Effismith covers what most papers and theses need, explains itself in plain words, runs on Mac and Windows and works offline.

It is made for students and researchers in economics, management, public policy, finance, energy, transport and education.

## What it does

- **Models**: CCR (constant returns to scale), BCC (variable), non-increasing and non-decreasing returns; input- or output-oriented; **SBM** (slacks-based measure), also non-oriented; **undesirable outputs** such as emissions or bad loans; **directional distance function** (DDF; Chung, Färe and Grosskopf, 1997) with weak or free disposability, and a warning when a heavy polluter looks efficient only by assumption; **super-efficiency**, to rank efficient units.
- **Decomposition**: technical = pure technical × scale efficiency, and whether returns to scale are increasing, constant or decreasing.
- **What to improve**: targets, slacks and reference units for every unit, with a plot of the frontier.
- **Panel data**: **Malmquist productivity index**, and with DDF and undesirable outputs the **Malmquist–Luenberger index**, split into efficiency change, technical change, pure efficiency and scale; neighbouring periods or one global frontier.
- **Why**: **Tobit**, **truncated regression with bootstrap** (Simar and Wilson, 2007) or least-squares regression on environmental variables; **three-stage DEA** (Fried et al., 2002) with stochastic frontier regressions of the slacks. In panel data the standard errors are clustered by unit.
- **How sure**: smoothed bootstrap (Simar and Wilson, 1998) with bias-corrected scores and intervals.
- **Does the model matter?** The usual alternatives side by side, with rank correlations and the units whose rank moves most.
- **Data you can put right**: a warning leads to its rows; correct a value or leave a row out with a reason, and the report says so.
- **Checks in plain language**: values in the wrong unit, too few units for the number of indicators, negative or missing values, zeros, inputs that fall when outputs rise, infeasible super-efficiency.
- **For your paper**: text with the numbers filled in, Word report with three-line tables, charts and references, Excel, CSV with the scores, charts as PNG or SVG, and an R script that repeats the results.

Data from Excel, CSV or SPSS. In English and Chinese. Your data stays on your computer.

## Download

| | |
|---|---|
| Mac with Apple silicon (M1 or later) | `Effismith_…_arm64.dmg` |
| Mac with Intel | `Effismith_…_x86_64.dmg` |
| Windows 10 / 11 | `Effismith_…_x64-setup.exe` |

Get them from the [latest release](https://github.com/will21133/effismith/releases/latest). The apps are not signed with a paid certificate. On a Mac, the first time, open **System Settings → Privacy & Security** and choose **Open Anyway**. On Windows choose **More info → Run anyway**.

## Which model should I use?

| Situation | Usual choice |
|---|---|
| Units decide what they use; results are given (public services, utilities) | Input-oriented |
| Resources are fixed; more results are wanted (schools, sales teams) | Output-oriented |
| Units differ a lot in size | BCC (variable returns), and look at scale efficiency |
| Emissions, waste or bad loans matter | SBM with undesirable outputs, or the directional distance function |
| Many units score 1 and must be ranked | Super-efficiency |
| Several years | Malmquist index; with emissions the Malmquist–Luenberger index (DDF) |
| Units work under different conditions | Tobit or truncated regression, three-stage DEA |

A common rule asks for at least max(m × s, 3 × (m + s)) units for m inputs and s outputs.

## Use it with an AI assistant (MCP)

Effismith includes a [Model Context Protocol](https://modelcontextprotocol.io) server. An assistant such as Claude can import your table, discuss the choice of indicators and model, measure efficiency, look at single units and write up the results. The numbers come from Effismith's engine, not from the language model, and you see the same project in the app.

In the app, choose **Connect AI** and copy the configuration. From source:

```json
{
  "mcpServers": {
    "effismith": { "command": "node", "args": ["/path/to/effismith/mcp/main.ts"] }
  }
}
```

Then ask, for example:

> How efficient are the banks in ~/Downloads/banks.xlsx? Staff and branches are the inputs, loans and deposits the outputs, bad loans are undesirable. Use Effismith.

> Which provinces could save most energy, and whom should they learn from? Did productivity rise between 2015 and 2024?

| Tool | What it does |
|---|---|
| `list_projects`, `create_project`, `get_project` | Projects with their roles and options |
| `import_data`, `set_roles`, `check_data`, `correct_values`, `leave_out_rows` | Table, meaning of the columns, problems in the data |
| `measure_efficiency` | Scores, decomposition, returns to scale, rank, bootstrap |
| `compare_models` | Several models side by side: do the conclusions hold? |
| `unit_details` | Targets, gaps and reference units of one unit |
| `productivity_change` | Malmquist or Malmquist–Luenberger index and its parts |
| `explain_efficiency`, `three_stage` | Tobit, truncated regression or least squares; three-stage DEA |
| `report`, `export` | Text in English or Chinese; Word, Excel, CSV, R |

## Accuracy

The test suite compares Effismith with R on a panel of 30 firms over four years: CCR, BCC and the other returns to scale in both directions, slacks and super-efficiency (package `Benchmarking`), SBM and super-SBM with and without undesirable outputs in three orientations and the directional distance function (linear programmes solved with `lpSolve`), the Malmquist and Malmquist–Luenberger indexes, Tobit (`AER`), truncated regression, stochastic frontiers (`frontier`) and the bootstrap. Scores agree to 6 digits. The six-unit example of Tone (2001, 2002) is included.

## FAQ

**Is Effismith a free alternative to DEAP and MaxDEA?** For the models above, yes. Network DEA, window analysis, cost efficiency and metafrontiers are not available yet.

**Do I get the same numbers as DEAP 2.1?** The CRS, VRS and scale efficiency models and the Malmquist index are the same ones, so scores should agree; Effismith was checked against R, not against DEAP itself. Slacks can differ when several solutions are equally good, because DEAP uses a multi-stage method.

**Why is there no super-efficiency score for one unit?** With variable returns to scale no combination of the others may be able to match it. This is a known property of the model; Effismith says so. Constant returns to scale or SBM avoid it.

**Can inputs or outputs be negative?** No. Use another indicator, or shift the variable and say so in the paper.

**How many units do I need?** The *Data* page tells you when there are too few for your indicators.

**What do stars in the second stage mean?** \* p < .10, \*\* p < .05, \*\*\* p < .01, as is usual in economics.

**Can I cite it?** See [CITATION.cff](CITATION.cff).

## Run from source

Node.js 22.18 or later:

```bash
git clone https://github.com/will21133/effismith.git
cd effismith
npm install
npm run app
```

`npm test` runs the tests. `npm run desktop` builds the Mac app, `npm run desktop:win` the Windows installer (Rust needed). The engine is in `core/` (TypeScript, no dependencies), the local service in `app/`, the MCP server in `mcp/`, the interface in `web/`.

## Related tools

From the same author, all free and open source ([website](https://will21133.github.io)): [Plotsmith](https://github.com/will21133/plotsmith) (scientific figures and curve fitting) · [Semsmith](https://github.com/will21133/semsmith) (structural equation models) · [Qualsmith](https://github.com/will21133/qualsmith) (interviews and qualitative coding) · [Powersmith](https://github.com/will21133/powersmith) (sample size and power) · [DOEsmith](https://github.com/will21133/doesmith) (design of experiments, response surfaces) · [Tidysmith](https://github.com/will21133/tidysmith) (data cleaning) · [Tracesmith](https://github.com/will21133/tracesmith) (numbers from chart images) · [Phylo Studio](https://github.com/will21133/phylo-studio) (phylogenetic trees).

## Licence

GPL-3.0-or-later.
