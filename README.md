# Hierarchy Leaderboard by Abenathi

A Power BI custom visual: a **ranked leaderboard over a hierarchy** (region > branch > banker), built for sales-program dashboards. Expand and collapse the tree, or flip to a flat ranked list at any level.

![Tree: regions and branches with medals, bars and % of target](docs/screenshots/20_hero_tree.png)
![Flat ranked list, Top 8 and Others](docs/screenshots/21_hero_flat_top8.png)

## Features

- **Hierarchy levels** in one well: add several fields (Region, Branch, Banker...), top level first. **Expand / collapse tree** rows (chevrons, Expand all / Collapse all, keyboard Left / Right) or a **flat ranked list at a chosen level**.
- **Rank number with medals** for the top 3 (medal with ribbon, filled circle or ring; gold / silver / bronze colours; optional row tint).
- **Primary measure** with an **inline bar** (scale: rank scope, level or all rows).
- Optional **Target** measure: **% of target** with a **progress bar**, status colours from thresholds, optional target value, **lower is better** mode.
- Up to **3 extra measure columns**, each with its own display units, decimals, prefix, suffix and parent-row rollup.
- Optional **prior rank / prior period** measure with **movement arrows** (rank change from a prior value, from a prior rank number, or % change).
- **Ranking within the parent group or overall**; **rank by** and **sort by** any measure (or name), either direction. Ties share a rank.
- **Top N with an "Others" row** (per parent group in tree mode).
- **Search box** (matches a row, and keeps its parents and children visible).
- **Conditional colour by % of target**: thresholds (good / warning / bad) plus **fx** (rules, gradient or field value) on the progress colour and on the bar colour.
- **Column widths** adjustable in the format pane **and by dragging the header borders** (saved to the report). Per column: show, header text, alignment.
- **Scrolling** with a sticky header, horizontal scroll when the columns are wider than the visual.
- **Tooltips** (all numbers, rank, movement, extra Tooltips fields, report-page tooltips) and **selection** (click a row, Ctrl / Shift to multi-select, cross-filters other visuals by the rows beneath it, context menu).
- Calibri by default; **minimum text size 10** everywhere (format pane validators and clamping in code).
- High-contrast mode, keyboard focus, no `innerHTML`, no external requests.
- Clear in-visual messages instead of a blank render (missing levels, missing measure, non-numeric values, no rows, rows cut).

![Medals, tint and right-aligned columns](docs/screenshots/12_circle_medals_tint_right_aligned.png)
![Conditional colour with fx](docs/screenshots/08_conditional_colour_fx.png)

## Field wells

All wells accept a **column or a DAX measure**.

| Well | Required | What to put there |
|---|---|---|
| **Hierarchy levels** | **yes** | Region, Branch, Banker, in order from the top. One field gives a flat list. Up to 6. |
| **Primary measure** | **yes** | What the leaderboard ranks by (sales, referrals, conversion). Its format string is used. |
| **Target** | no | Target / budget / plan for the primary measure. Adds % of target. |
| **Extra measures** | no | Up to 3 more measures as columns. |
| **Prior rank / prior period** | no | Last period's rank number, or last period's value of the primary measure. |
| **Tooltips** | no | Extra fields for the hover tooltip. Use measures. |

### How the numbers are built

Each row of the data is one **lowest-level member** (for example one banker). Parent rows (branch, region) are **rolled up from their children**. Each measure column has a **Parent rows** setting: *Automatic* (sum, but average for measures whose format is a %), Sum, Average, Maximum, Minimum or Blank. Use *Average* for ratios such as turnaround days. A parent's % of target is the parent's value divided by the parent's target.

Prior field modes (*Column: Movement > Prior field means*):

- **Prior value, rank change** (default): the prior values are ranked the same way as the current ones; the arrow is prior rank minus current rank.
- **Prior rank number**: movement = prior rank minus current rank. A prior rank only exists per lowest-level member, so parent rows show no arrow.
- **Prior value, % change**: arrow and % change of the value.

## Format pane guide

| Card | What it controls |
|---|---|
| **Text sizes** | Font family and the size of rows, headers, rank numbers, search box and messages. Minimum 10. |
| **Layout** | Tree or flat mode and the flat level, initially expanded levels, row height, indent, header, stretch columns, Expand / Collapse buttons, zebra, dividers, padding, maximum rows. |
| **Ranking and sorting** | Rank within parent or overall, rank by, rank order, sort by, sort direction. |
| **Top N and Others** | On / off, N, Others row and its label. |
| **Search** | Show, placeholder text, width. |
| **Rank and medals** | Medals on / off, style, gold / silver / bronze, rank number colour, top-3 row tint. |
| **Column: Rank / Name / Movement / Primary measure / % of target / Extra 1 / 2 / 3** | Show, header text, **width**, alignment, plus: number format and rollup, bar options, status label, target value, movement mode and colours. |
| **Conditional colours (% of target)** | Thresholds, good / warning / bad colours, **Progress colour (fx)**. |
| **Colours** | Background, header, text, dividers, zebra, parent rows, hover, selected row. |
| **Data notes** | Short notes about ignored fields, merged rows or cut rows. |

**fx (conditional formatting)** is available on *Primary measure > Bar colour* and *Conditional colours > Progress colour*: rules, gradient or a field value. It is applied per **lowest-level row** (parents and the Others row use the thresholds).

## Build

```bash
npm install
npm run caps      # regenerates capabilities.json from src/settings.ts
npm run lint
npx pbiviz package   # writes dist/*.pbiviz
```

`npm test` renders the packaged bundle in headless Chrome with example data (needs `puppeteer-core`): 78 checks covering the format pane vs capabilities, ranking, tree / flat modes, Top N and Others, search, movement, fx colours, resizing, selection and tooltips, diagnostics and text-size limits.

## Import into Power BI Desktop

Visualizations pane > **...** > *Import a visual from a file* > choose the `.pbiviz` from the GitHub release. Remove an older copy from the report first when updating.

## Status

Built and checked in a headless-browser harness with example data. **Not yet tested in Power BI Desktop / Service.** Not submitted to AppSource.

## License

MIT
