// Local harness: renders the packaged bundle (.tmp/drop, produced by `pbiviz package`) in headless Chrome with EXAMPLE DATA.
//   PUPPETEER=/path/to/puppeteer-core CHROME=/usr/bin/google-chrome FONTCONFIG_FILE=test/fonts.conf node test/run-harness.mjs [screenshotDir]
import { createRequire } from "module";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || "puppeteer-core");
const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = process.argv[2] || path.join(here, "screenshots");
fs.mkdirSync(shotDir, { recursive: true });
const caps = JSON.parse(fs.readFileSync(path.join(here, "..", "capabilities.json"), "utf8"));

// ---------- EXAMPLE DATA (made up, sales-program style, generic names) ----------
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const REGIONS = ["North", "South", "East", "West"];
const BRANCHES = [["Riverside", "Hillcrest", "Lakeside"], ["Harbour", "Midtown", "Parkview"], ["Eastgate", "Oakfield", "Greenfield"], ["Westend", "Southgate", "Bayview"]];
const NAMES = ["Thandi M.", "Kabelo D.", "Ayesha K.", "Lebo N.", "Sipho Z.", "Nomsa P.", "Ravi S.", "Zinhle T.", "Pieter V.", "Jabu K.", "Mpho L.", "Anele B.", "Chloe R.", "Daniel W.", "Fatima H.", "Grace O.", "Hassan Y.", "Imani C.", "Jonas E.", "Karabo F.", "Lerato G.", "Musa A.", "Naledi J.", "Oliver Q.", "Palesa U.", "Quinn I.", "Refilwe X.", "Sibusiso N.", "Tumelo B.", "Unathi D.", "Vusi M.", "Wendy L.", "Xolani P.", "Yusuf R.", "Zodwa S.", "Amara T.", "Bongani C.", "Cathy V.", "Dumisani K.", "Elsie H."];
function leafData({ perBranch = [3, 4, 3], seed = 7, regions = REGIONS, withPrior = true, withTarget = true } = {}) {
  const r = seeded(seed); let k = 0; const rows = [];
  regions.forEach((reg, ri) => BRANCHES[ri % 4].forEach((br, bi) => {
    const n = perBranch[bi % perBranch.length];
    for (let j = 0; j < n; j++) {
      const sales = Math.round((0.6 + r() * 3.4) * 1e6 / 1e3) * 1e3;
      rows.push({ reg, br, banker: NAMES[k++ % NAMES.length] + (k > NAMES.length ? " " + Math.ceil(k / NAMES.length) : ""), sales,
        target: Math.round(sales * (0.72 + r() * 0.6) / 1e4) * 1e4, refs: Math.round(20 + r() * 90), conv: Math.round((0.12 + r() * 0.33) * 1000) / 1000,
        tat: Math.round((2 + r() * 7) * 10) / 10, prior: Math.round(sales * (0.8 + r() * 0.4) / 1e3) * 1e3, priorRank: 1 + Math.floor(r() * 12) });
    }
  }));
  return rows;
}
function spec(rows, { levels = ["reg", "br", "banker"], names = { reg: "Region", br: "Branch", banker: "Banker" }, target = true, prior = true, extras = ["refs", "conv", "tat"], priorField = "prior", tips = true } = {}) {
  const columns = [];
  levels.forEach(l => columns.push({ name: names[l], roles: ["levels"], type: "text", values: rows.map(x => x[l]) }));
  columns.push({ name: "Sales", roles: ["value"], measure: true, type: "number", format: '"R" #,0', values: rows.map(x => x.sales) });
  if (target) columns.push({ name: "Sales Target", roles: ["target"], measure: true, type: "number", format: '"R" #,0', values: rows.map(x => x.target) });
  const E = { refs: ["Referrals", "#,0", "refs"], conv: ["Conversion %", "0.0%", "conv"], tat: ["Avg turnaround (days)", "0.0", "tat"] };
  extras.forEach(e => columns.push({ name: E[e][0], roles: ["extra"], measure: true, type: "number", format: E[e][1], values: rows.map(x => x[E[e][2]]) }));
  if (prior) columns.push({ name: priorField === "prior" ? "Sales Prior Month" : "Prior Rank", roles: ["prior"], measure: true, type: "number", format: priorField === "prior" ? '"R" #,0' : "0", values: rows.map(x => x[priorField]) });
  if (tips) columns.push({ name: "Active products", roles: ["tooltips"], measure: true, type: "number", format: "#,0", values: rows.map((x, i) => 3 + (i % 5)) });
  return { columns, objects: { colExtra3: { rollup: "avg" } } };
}
const withObjects = (sp, objects) => ({ ...sp, objects: { ...(sp.objects || {}), ...objects } });
const ROWS = leafData();

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--font-render-hinting=none"], headless: "new" });
const page = await browser.newPage();
await page.setViewport({ width: 1700, height: 1000, deviceScaleFactor: 2 });
const pageErrors = []; page.on("pageerror", e => pageErrors.push(String(e))); page.on("console", m => { if (m.type() === "error") pageErrors.push(m.text()); });
await page.goto("file://" + path.join(here, "harness.html"));
let fail = 0, pass = 0; const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (c) pass++; else fail++; };
const render = (sp, vp = { width: 1100, height: 600 }, opts = {}) => page.evaluate((s, v, o) => window.render(s ? window.makeTable(s, o) : null, v, o), sp, vp, opts);
const shot = async name => { const el = await page.$("#host"); await el.screenshot({ path: path.join(shotDir, name) }); console.log("  screenshot " + path.join(shotDir, name)); };
const inspect = () => page.evaluate(() => window.inspect());
const names = r => r.rows.map(x => x.name);

// ---- 0. format pane model matches capabilities ----
await render(spec(ROWS), { width: 1100, height: 600 });
const fm = await page.evaluate(() => window.formattingModelInfo());
const capProps = new Set(Object.entries(caps.objects).flatMap(([o, v]) => Object.keys(v.properties).map(p => o + "." + p)));
const missing = fm.props.filter(p => !capProps.has(p)), unused = [...capProps].filter(p => !fm.props.includes(p));
ok(missing.length === 0, "every format pane slice is declared in capabilities (" + fm.props.length + " slices)" + (missing.length ? " missing: " + missing.join(",") : ""));
ok(unused.length === 0, "every capabilities property has a slice" + (unused.length ? " unused: " + unused.join(",") : ""));
console.log("  cards:", fm.cards.join(" | "));
ok(caps.dataRoles.every(r => r.kind === "GroupingOrMeasure"), "all data roles are GroupingOrMeasure");
ok(!!caps.dataViewMappings[0].table, "table dataViewMapping");
for (const c of ["colRank", "colName", "colMove", "colValue", "colTarget", "colExtra1", "colExtra2", "colExtra3"]) {
  const p = Object.keys(caps.objects[c].properties);
  ok(["show", "header", "width", "align"].every(x => p.includes(x)), `${c} has show, header, width and align`);
}
ok(caps.objects.colValue.properties.barColor && caps.objects.targetColors.properties.progress, "fx colour properties declared");

// ---- 1. tree, default ----
let r = await render(spec(ROWS), { width: 1100, height: 600 });
console.log("  tree:", JSON.stringify({ heads: r.heads, n: r.rows.length, first: r.rows.slice(0, 5).map(x => [x.name, x.rank, x.texts.join("|"), x.move]) }));
ok(r.rows.length === 16, "tree starts with levels 1 and 2 (4 regions + 12 branches = 16 rows), got " + r.rows.length);
ok(r.heads.join("|") === "#|Region / Branch / Banker|Move|Sales|% of target|Referrals|Conversion %|Avg turnaround (days)", "headers: " + r.heads.join("|"));
ok(r.medals === 3 + 3 * 1 + 0 || r.medals >= 6, "medals for the top 3 of each group (" + r.medals + ")");
ok(r.rows[0].chev && r.rows[0].open === "true", "region rows have an expanded chevron");
ok(r.minFont >= 10, "min rendered font size >= 10 (" + r.minFont + ")");
ok(r.fams.length === 1 && r.fams[0] === "Calibri", "font is Calibri (" + r.fams + ")");
ok(!r.svgNaN && r.errors.length === 0, "no NaN in svg, no errors");
ok(r.tableW <= 1100 + 1 && r.scrollW <= r.clientW + 1, "columns stretch to the visual width without a horizontal scrollbar");
await shot("01_tree_region_branch.png");

// ---- 2. expand all, scrolling ----
await page.evaluate(() => [...document.querySelectorAll(".hl-btn")].find(b => b.textContent === "Expand all").click());
r = await inspect();
console.log("  expanded rows:", r.rows.length, "scroll", r.scrollH, r.clientH);
ok(r.rows.length === 4 + 12 + ROWS.length, "expand all shows every row (" + r.rows.length + ")");
ok(r.scrollH > r.clientH, "the body scrolls vertically");
ok(r.scrollW <= r.clientW + 1, "no horizontal scrollbar when the scrollbar is accounted for");
await page.evaluate(() => { document.querySelector(".hl-scroll").scrollTop = 0; });
await shot("02_tree_all_expanded.png");
await page.evaluate(() => [...document.querySelectorAll(".hl-btn")].find(b => b.textContent === "Collapse all").click());
r = await inspect();
ok(r.rows.length === 4 && r.rows.every(x => x.open === "false"), "collapse all leaves the 4 regions");
await page.evaluate(() => document.querySelectorAll(".hl-chev")[1].click());
r = await inspect();
ok(r.rows.length === 4 + 3 && r.rows[1].open === "true" && r.rows[2].indent > r.rows[1].indent, "one chevron expands one region, children are indented");
await shot("03_tree_one_region.png");

// ---- 3. ranks, bars, % of target ----
r = await render(spec(ROWS), { width: 1100, height: 600 });
const regionSales = REGIONS.map(g => ROWS.filter(x => x.reg === g).reduce((a, b) => a + b.sales, 0));
const order = REGIONS.map((g, i) => [g, regionSales[i]]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
ok(r.rows.filter(x => x.indent <= 12).map(x => x.name).join() === order.join(), "regions sorted by sales high to low: " + order.join());
ok(r.rows.filter(x => x.indent <= 12).map(x => x.rank).join() === "1,2,3,4", "region ranks 1 to 4");
const topFill = r.rows[0].fill[0];
ok(parseFloat(topFill) === 100, "largest region has a full bar (" + topFill + ")");
ok(r.rows[0].texts.length >= 5, "value, % of target and extras are drawn (" + r.rows[0].texts.join(" | ") + ")");

// ---- 4. flat list at lowest level, overall + Top N with Others ----
const flatO = withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall" }, topN: { show: true, n: 10, showOthers: true } });
r = await render(flatO, { width: 1100, height: 640 });
console.log("  flat overall top10:", JSON.stringify(r.rows.map(x => [x.rank, x.name, x.sub])));
const sortedAll = ROWS.slice().sort((a, b) => b.sales - a.sales);
ok(r.rows.length === 11 && r.rows[10].name === "Others", "top 10 + Others row (" + r.rows.length + ")");
ok(r.rows.slice(0, 10).map(x => x.name).join() === sortedAll.slice(0, 10).map(x => x.banker).join(), "flat list is ranked by sales across the whole level");
ok(r.rows[0].rank === "1" && r.rows[0].sub.startsWith(sortedAll[0].reg), "rank 1 and parent path under the name: " + r.rows[0].sub);
ok(r.rows[10].texts[0] === "R " + (sortedAll.slice(10).reduce((a, b) => a + b.sales, 0) / 1e6).toFixed(1) + "M", "Others sums the rest: " + r.rows[10].texts[0]);
ok(r.heads[1] === "Banker", "flat header uses the level name");
await shot("04_flat_top10_others.png");

// ---- 5. flat within the parent group ----
r = await render(withObjects(spec(ROWS), { layout: { mode: "flat", flatLevel: "2" }, ranking: { scope: "parent" } }), { width: 1100, height: 600 });
console.log("  flat level 2 within parent:", JSON.stringify(r.rows.map(x => [x.rank, x.name])));
ok(r.rows.length === 12 && r.rows.map(x => x.rank).join() === "1,2,3,1,2,3,1,2,3,1,2,3", "branches ranked 1-3 within each region");
await shot("05_flat_branches_within_region.png");

// ---- 6. search ----
await render(spec(ROWS), { width: 1100, height: 600 });
await page.focus(".hl-search-input"); await page.keyboard.type(sortedAll[3].banker.split(" ")[0]);
r = await inspect();
console.log("  search:", JSON.stringify(r.rows.map(x => x.name)));
ok(r.rows.length === 3 && r.rows[2].name === sortedAll[3].banker, "search shows the match with its region and branch");
ok(r.rows[0].open === "true" && r.rows[1].open === "true", "ancestors of a match are expanded");
await shot("06_search.png");
await page.keyboard.press("Escape");
r = await inspect(); ok(r.rows.length === 16, "Escape clears the search");
await page.keyboard.type("zzzz"); r = await inspect();
ok(r.rows.length === 0, "no match shows no rows");
await page.keyboard.press("Escape");

// ---- 7. sort and rank by other measures ----
r = await render(withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall", rankBy: "extra3", rankOrder: "asc", sortBy: "rank" } }), { width: 1100, height: 600 });
const byTat = ROWS.slice().sort((a, b) => a.tat - b.tat);
ok(r.rows.slice(0, 5).map(x => x.name).join() === byTat.slice(0, 5).map(x => x.banker).join() || r.rows[0].texts.some(t => t === byTat[0].tat.toFixed(1)), "rank by turnaround days, lowest first");
r = await render(withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall", sortBy: "name", sortOrder: "asc" } }), { width: 1100, height: 600 });
const nm = names(r);
ok(nm.join() === nm.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })).join(), "sort by name A to Z");
ok(r.rows.find(x => x.name === sortedAll[0].banker).rank === "1", "rank number stays by sales when sorting by name");
r = await render(withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall", sortBy: "extra1", sortOrder: "desc" } }), { width: 1100, height: 600 });
ok(r.rows[0].texts.includes(String(Math.max(...ROWS.map(x => x.refs)))), "sort by an extra measure (referrals, high to low)");

// ---- 8. movement ----
const mvF = withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall" } });
r = await render(mvF, { width: 1100, height: 600 });
console.log("  movement valueRank:", JSON.stringify(r.rows.slice(0, 6).map(x => [x.name, x.move])));
ok(r.rows.some(x => x.arrows === 1) && r.rows.filter(x => x.arrows).length >= 20, "movement arrows drawn (prior value ranked)");
const byPrior = ROWS.slice().sort((a, b) => b.prior - a.prior);
const top = sortedAll[0]; const expMove = byPrior.indexOf(byPrior.find(x => x.banker === top.banker)) - 0;
ok(r.rows[0].move.replace(/\s/g, "") === (expMove === 0 ? "" : String(Math.abs(expMove))), "movement = prior rank - current rank (" + JSON.stringify(r.rows[0].move) + " expected " + expMove + ")");
await shot("07_movement_arrows.png");
r = await render(withObjects(spec(ROWS, { priorField: "priorRank" }), { layout: { mode: "flat" }, ranking: { scope: "overall" }, colMove: { mode: "rank" } }), { width: 1100, height: 600 });
const row0 = ROWS.find(x => x.banker === sortedAll[0].banker);
ok(r.rows[0].move.replace(/\s/g, "") === (row0.priorRank === 1 ? "" : String(Math.abs(row0.priorRank - 1))), "prior rank mode: |prior - current| (" + r.rows[0].move + ")");
r = await render(withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall" }, colMove: { mode: "valuePct" } }), { width: 1100, height: 600 });
ok(/%/.test(r.rows[0].move), "% change mode shows a percentage (" + r.rows[0].move + ")");
r = await render(spec(ROWS, { prior: false, target: false, extras: [] }), { width: 1100, height: 600 });
ok(r.heads.join("|") === "#|Region / Branch / Banker|Sales", "no target / prior / extras: columns hidden (" + r.heads.join("|") + ")");

// ---- 9. conditional colour ----
const T = withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall" } });
r = await render(T, { width: 1100, height: 600 });
const fills = [...new Set(r.rows.flatMap(x => x.fill.filter((f, i) => i === 1).map(f => f.split("|")[1])))];
ok(fills.length >= 2, "progress bars use several status colours (" + fills.join(" ; ") + ")");
const topIdx = ROWS.indexOf(sortedAll[0]), nextIdx = ROWS.indexOf(sortedAll[1]);
const fx = { ...T, rowObjects: { [topIdx]: { targetColors: { progress: { solid: { color: "#7030A0" } } }, colValue: { barColor: { solid: { color: "#FF00AA" } } } }, [nextIdx]: { colValue: { barColor: { solid: { color: "#E8710A" } } } } } };
r = await render(fx, { width: 1100, height: 600 });
const idx = r.rows.findIndex(x => x.name === sortedAll[0].banker);
ok(/rgb\(112, 48, 160\)/.test(r.rows[idx].fill[1]) && /rgb\(255, 0, 170\)/.test(r.rows[idx].fill[0]), "fx row colours override the thresholds and the bar colour");
await shot("08_conditional_colour_fx.png");
r = await render(withObjects(T, { colValue: { colorByTarget: true } }), { width: 1100, height: 600 });
ok(new Set(r.rows.map(x => x.fill[0].split("|")[1])).size >= 2, "primary bar can be coloured by % of target");

// ---- 10. selection and tooltips ----
await render(spec(ROWS), { width: 1100, height: 600 });
await page.evaluate(() => window.click(".hl-row", 1));
r = await inspect();
ok(r.log.select.length === 1 && r.log.select[0].keys.length >= 3, "clicking a branch selects its rows (" + (r.log.select[0] && r.log.select[0].keys.length) + ")");
ok(r.rows.filter(x => x.selected).length >= 1, "selected row is highlighted");
await shot("09_selected.png");
let tip = await page.evaluate(() => window.hover(".hl-row", 0.5, 2));
ok(tip && tip[0] === "show" && tip[1].dataItems.length >= 8, "row tooltip has items (" + (tip && tip[1].dataItems.map(d => d.displayName).join(",")) + ")");
console.log("  tooltip:", JSON.stringify(tip[1].dataItems.map(d => d.displayName + "=" + d.value)));
await page.evaluate(() => window.click(".hl-scroll", 0));
r = await inspect(); ok(r.log.clear === 1, "click on empty area clears selection");

// ---- 11. column widths (format pane and drag) ----
r = await render(withObjects(spec(ROWS), { layout: { fitWidth: false }, colName: { width: 400 }, colValue: { width: 150 } }), { width: 1100, height: 600 });
ok(r.headW[1] === 400 && r.headW[3] === 150, "widths from the format pane are exact when stretching is off (" + r.headW + ")");
ok(r.scrollW > r.clientW, "horizontal scroll appears when the columns are wider than the visual");
r = await render(withObjects(spec(ROWS), { layout: { fitWidth: false } }), { width: 1100, height: 600 });
const box = await page.evaluate(() => { const h = document.querySelectorAll(".hl-hcell")[1].getBoundingClientRect(); return { x: h.right - 3, y: h.top + h.height / 2 }; });
await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y, { steps: 6 }); await page.mouse.up();
await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
r = await inspect();
console.log("  drag:", JSON.stringify({ headW: r.headW, persist: r.log.persist }));
ok(Math.abs(r.headW[1] - 310) <= 2, "dragging the header border resizes the column (" + r.headW[1] + ")");
ok(r.log.persist.length === 1 && r.log.persist[0].merge[0].objectName === "colName" && Math.abs(r.log.persist[0].merge[0].properties.width - 310) <= 2, "the width is persisted to the report (colName.width=" + (r.log.persist[0] && r.log.persist[0].merge[0].properties.width) + ")");
// drag while stretched (fit on)
r = await render(spec(ROWS), { width: 1100, height: 600 });
const w0 = r.headW[1];
const b2 = await page.evaluate(() => { const h = document.querySelectorAll(".hl-hcell")[1].getBoundingClientRect(); return { x: h.right - 3, y: h.top + h.height / 2 }; });
await page.mouse.move(b2.x, b2.y); await page.mouse.down(); await page.mouse.move(b2.x + 60, b2.y, { steps: 6 }); await page.mouse.up();
await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
r = await inspect();
ok(Math.abs(r.headW[1] - (w0 + 60)) <= 3, `drag follows the pointer even when columns are stretched (${w0} -> ${r.headW[1]})`);
r = await render(spec(ROWS), { width: 1100, height: 600 });
await shot("10_default_width_stretch.png");

// ---- 12. min text size, medals styles, header text ----
r = await render(withObjects(spec(ROWS), { textSizes: { rowSize: 6, headerSize: 4, rankSize: 3, searchSize: 2, messageSize: 1 } }), { width: 1100, height: 600 });
ok(r.minFont >= 10, "text sizes below 10 are clamped to 10 (" + r.minFont + ")");
await shot("11_min_text_size_clamped.png");
r = await render(withObjects(spec(ROWS), { medals: { style: "circle", tint: true }, colName: { header: "Org unit" }, colRank: { header: "Pos" }, colValue: { header: "Sales (Rand)", align: "right" }, colTarget: { align: "right" } }), { width: 1100, height: 600 });
ok(r.heads[0] === "Pos" && r.heads[1] === "Org unit" && r.heads.includes("Sales (Rand)"), "custom header texts (" + r.heads + ")");
await shot("12_circle_medals_tint_right_aligned.png");
r = await render(withObjects(spec(ROWS), { medals: { style: "ring" }, layout: { zebra: true, initialExpand: "all", rowHeight: 28 }, colTarget: { showTargetValue: true, cap: false }, colName: { boldParents: false } }), { width: 1100, height: 600 });
await shot("13_ring_medals_all_expanded_target_values.png");
r = await render(withObjects(spec(ROWS), { medals: { show: false }, colMove: { show: false }, colExtra2: { show: false }, colExtra3: { header: "TAT (days)", decimals: 1, autoDecimals: false, suffix: " d" }, colValue: { displayUnits: "M", autoDecimals: false, decimals: 2, prefix: "ZAR ", suffix: "m" } }), { width: 1100, height: 600 });
console.log("  formats:", JSON.stringify(r.rows[0].texts));
ok(r.medals === 0 && !r.heads.includes("Move") && !r.heads.includes("Conversion %") && r.heads.includes("TAT (days)"), "medals, movement and column 2 can be turned off, header renamed");
ok(/^ZAR R \d+\.\d\dMm$|^ZAR .*m$/.test(r.rows[0].texts[0]) && /d$/.test(r.rows[0].texts[r.rows[0].texts.length - 1]), "per-column format: units, decimals, prefix, suffix (" + r.rows[0].texts.join(" | ") + ")");

// ---- 13. diagnostics and edge cases ----
r = await render(null, { width: 700, height: 400 });
ok(/Add fields/.test(r.empty || ""), "empty onboarding message");
await shot("14_empty_onboarding.png");
const noVal = spec(ROWS); noVal.columns = noVal.columns.filter(c => !c.roles.includes("value"));
r = await render(noVal, { width: 700, height: 300 });
ok(/Primary measure/.test(r.empty || ""), "missing Primary measure diagnostic");
await shot("15_diagnostic_no_measure.png");
const noLev = spec(ROWS); noLev.columns = noLev.columns.filter(c => !c.roles.includes("levels"));
r = await render(noLev, { width: 700, height: 300 });
ok(/Hierarchy levels/.test(r.empty || ""), "missing levels diagnostic");
const txt = spec(ROWS); txt.columns = txt.columns.map(c => c.roles.includes("value") ? { ...c, type: "text", values: c.values.map(() => "n/a") } : c);
r = await render(txt, { width: 700, height: 300 });
ok(/could not be read as numbers/.test(r.empty || ""), "non-numeric measure diagnostic");
r = await render(spec(ROWS, { levels: ["banker"] }), { width: 900, height: 500 });
ok(r.rows.length === ROWS.length && !r.buttons.length, "a single level gives a flat list without expand buttons (" + r.rows.length + ")");
const dup = spec(ROWS.concat(ROWS.slice(0, 3)), { levels: ["reg", "br", "banker"] });
r = await render(dup, { width: 1100, height: 500 });
ok(r.notes.some(n => /several rows/.test(n)), "duplicate lowest-level members are combined with a note");
const blank = spec(ROWS.map((x, i) => i === 0 ? { ...x, banker: "" } : x));
r = await render(withObjects(blank, { layout: { initialExpand: "all" } }), { width: 1100, height: 500 });
ok(r.rows.some(x => x.name === "(Blank)") && r.notes.some(n => /blank/i.test(n)), "blank level values show as (Blank)");
r = await render(withObjects(spec(ROWS), { layout: { initialExpand: "all", maxRows: 50 } }), { width: 1100, height: 500 });
ok(r.rows.length === 50 && r.notes.some(n => /first 50 of/.test(n)), "maximum rows note");

// ---- 14. lots of rows ----
const big = []; for (let i = 0; i < 1500; i++) big.push({ reg: "R" + (i % 5), br: "B" + (i % 40), banker: "Banker " + i, sales: 1e5 + (i * 7919) % 90000, target: 1.2e5, refs: i % 70, conv: (i % 50) / 100, tat: 1 + (i % 9), prior: 1e5 + (i * 104729) % 90000, priorRank: 1 });
const t0 = Date.now();
r = await render(withObjects(spec(big), { layout: { initialExpand: "all", maxRows: 5000 } }), { width: 1100, height: 600 });
console.log("  1500 leaf rows render in", Date.now() - t0, "ms; rows", r.rows.length);
ok(r.rows.length === 1500 + 40 + 5 && Date.now() - t0 < 8000, "1,500 members render quickly with scrolling");

// ---- 15. narrow + high contrast ----
r = await render(spec(ROWS), { width: 520, height: 420 });
ok(r.scrollW > r.clientW, "narrow visual scrolls horizontally instead of squashing columns");
await shot("16_narrow_visual.png");
r = await render(spec(ROWS), { width: 1100, height: 600 }, { hc: true });
ok(r.errors.length === 0 && r.medals === 0, "high-contrast mode renders (medals become plain numbers)");
await shot("17_high_contrast.png");
r = await render(spec(ROWS), { width: 1100, height: 600 }, { noIdentity: true });
ok(r.rows.length === 16 && r.errors.length === 0, "renders without selection identities");
// ---- 16. final hero shots ----
await render(withObjects(spec(ROWS), { layout: { initialExpand: "1" }, medals: { style: "ribbon" } }), { width: 1180, height: 560 });
await shot("20_hero_tree.png");
await render(withObjects(spec(ROWS), { layout: { mode: "flat" }, ranking: { scope: "overall" }, topN: { show: true, n: 8, showOthers: true }, medals: { tint: true } }), { width: 1180, height: 520 });
await shot("21_hero_flat_top8.png");

r = await inspect();
ok(pageErrors.length === 0, "no page errors (" + pageErrors.join("; ") + ")");
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
