# Effismith: data envelopment analysis (DEA)

Which banks, hospitals, schools or regions do most with what they have, and what could the others learn from them? That is data envelopment analysis (DEA). Effismith does it from a spreadsheet, for free, in the browser or on Mac, Windows and Linux.

[**Use it in the browser**](https://will21133.github.io/effismith/online/) · [**Download**](https://github.com/will21133/effismith/releases/latest) · [How the numbers are checked](https://will21133.github.io/checks/) · [中文](docs/README.zh-CN.md)

![Roles of the columns, efficiency scores of bus companies, what one of them could improve, productivity over time, and text for a paper](docs/images/demo.gif)

Many courses still teach DEA with DEAP 2.1: save the data as text, write an instruction file, run it, search the output. DEAP is free and fine for CCR, BCC and the Malmquist index. It cannot do slacks-based measures, super-efficiency or undesirable outputs such as emissions, and the programs that can usually cost money.

Here you import the table, say which columns are inputs and which are outputs, and choose a model.

## Which model?

| Situation | Usual choice |
|---|---|
| Units decide what they use; the results are given | Input-oriented |
| Resources are fixed; more results are wanted | Output-oriented |
| Units differ a lot in size | BCC, and look at scale efficiency |
| Emissions, waste or bad loans matter | SBM with undesirable outputs, or the directional distance function |
| Too many units score 1 | Super-efficiency |
| Several years | Malmquist, or Malmquist–Luenberger with emissions |
| Units work under different conditions | Tobit, truncated regression, three-stage DEA |

## Results that look better than they are

- **Half the units score 1.** Too many indicators for too few units. The usual rule asks for max(m × s, 3 × (m + s)) units; the program warns you.
- **Everything is significant in the second stage.** The same region in ten years is not ten independent regions. Standard errors are clustered by unit unless you switch that off.
- **Three-stage DEA changed nothing.** When γ is close to 1, luck cannot be separated from inefficiency, and the adjustment means little. The program says so instead of printing a confident table.

## Checked against R

Scores agree to 6 digits with the packages `Benchmarking`, `lpSolve`, `AER` and `frontier` on a panel of 30 firms, and the textbook example of Tone is included. It has not been compared with DEAP directly.

**Not possible yet:** network DEA, window analysis, metafrontiers, cost efficiency. For these use MaxDEA or R.

## Install

[Download](https://github.com/will21133/effismith/releases/latest) `arm64.dmg` for a Mac with an M-series chip, `x86_64.dmg` for a Mac with Intel, or `x64-setup.exe` for Windows 10 or 11. For Linux there is a `.deb` (Ubuntu 22.04 or newer) and an `.AppImage`.

The first start brings a warning, because I have not bought a developer certificate. Mac: **System Settings → Privacy & Security → Open Anyway**. Windows: **More info → Run anyway**. The installers are built in public by [GitHub Actions](https://github.com/will21133/effismith/actions) from the code here. It works offline and has no account. It goes online only when you ask it to check for a new version, and then it asks GitHub for the version number and nothing more.

## With an AI assistant

If you use Claude or another assistant that supports MCP, it can help choose indicators and a model, run it, and explain single units. The scores come from Effismith, not from the language model. [How to connect it](docs/ai-assistants.md). Everything works without one.

## FAQ

**Do I get the same numbers as DEAP 2.1?** The CRS, VRS and scale efficiency models and the Malmquist index are the same ones, so scores should agree; Effismith was checked against R, not against DEAP itself. Slacks can differ when several solutions are equally good, because DEAP uses a multi-stage method.

**Why is there no super-efficiency score for one unit?** With variable returns to scale no combination of the others may be able to match it. This is a known property of the model; Effismith says so. Constant returns to scale or SBM avoid it.

**Can inputs or outputs be negative?** No. Use another indicator, or shift the variable and say so in the paper.

**What do stars in the second stage mean?** \* p < .10, \*\* p < .05, \*\*\* p < .01, as is usual in economics.

<details>
<summary><b>Everything it can do, in detail</b></summary>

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

</details>

## Running from source

Node.js 22.18 or newer.

```bash
git clone https://github.com/will21133/effismith.git
cd effismith && npm install
npm run app     # opens in your browser
npm test
```

## How it was made

I am a student and wrote this with a lot of help from AI coding tools; the commit history shows it. The scores are tested against R rather than taken on trust.

## Related tools

From the same author, all free and open source ([website](https://will21133.github.io)): [Plotsmith](https://github.com/will21133/plotsmith) (scientific figures and curve fitting) · [Semsmith](https://github.com/will21133/semsmith) (structural equation models) · [Qualsmith](https://github.com/will21133/qualsmith) (interviews and qualitative coding) · [Powersmith](https://github.com/will21133/powersmith) (sample size and power) · [DOEsmith](https://github.com/will21133/doesmith) (design of experiments, response surfaces) · [Tidysmith](https://github.com/will21133/tidysmith) (data cleaning) · [Tracesmith](https://github.com/will21133/tracesmith) (numbers from chart images) · [Phylo Studio](https://github.com/will21133/phylo-studio) (phylogenetic trees).

## Licence

GPL-3.0-or-later. To cite Effismith, use the [citation file](CITATION.cff).
