/*
 *  Hierarchy Leaderboard by Abenathi - format pane model (formatting model API).
 *  Every text size lives in the "Text sizes" card (minimum 10, clamped again in code).
 *  Each column has its own card (show, header text, width, alignment, number format).
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { dataViewWildcard } from "powerbi-visuals-utils-dataviewutils";

import SimpleCard = formattingSettings.SimpleCard;
import Slice = formattingSettings.Slice;

export const MIN_FONT = 10;
export const DEFAULT_FONT = "Calibri";
export const DEFAULT_FONT_CSS = "Calibri, 'Segoe UI', Arial, sans-serif";
export const MIN_COL = 24;
export const MAX_COL = 900;

function range(min: number, max: number): powerbi.visuals.NumUpDownFormat {
    return { minValue: { type: powerbi.visuals.ValidatorType.Min, value: min }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max } };
}
function num(name: string, displayName: string, value: number, min: number, max: number, description?: string): formattingSettings.NumUpDown {
    return new formattingSettings.NumUpDown({ name, displayName, value, description, options: range(min, max) });
}
function toggle(name: string, displayName: string, value: boolean, description?: string): formattingSettings.ToggleSwitch {
    return new formattingSettings.ToggleSwitch({ name, displayName, value, description });
}
function color(name: string, displayName: string, value: string, description?: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value }, description });
}
function fxColor(name: string, displayName: string, value: string, description: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({
        name, displayName, description, value: { value },
        selector: dataViewWildcard.createDataViewWildcardSelector(dataViewWildcard.DataViewWildcardMatchingOption.InstancesAndTotals),
        instanceKind: powerbi.VisualEnumerationInstanceKinds.ConstantOrRule
    });
}
function text(name: string, displayName: string, value: string, placeholder = "", description?: string): formattingSettings.TextInput {
    return new formattingSettings.TextInput({ name, displayName, value, placeholder, description });
}
function dropdown(name: string, displayName: string, items: powerbi.IEnumMember[], index = 0, description?: string): formattingSettings.ItemDropdown {
    return new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index], description });
}
function items(pairs: [string, string][]): powerbi.IEnumMember[] {
    return pairs.map(p => ({ value: p[0], displayName: p[1] }));
}

export const UNIT_ITEMS = items([["auto", "Auto"], ["none", "None"], ["K", "Thousands (K)"], ["M", "Millions (M)"], ["B", "Billions (bn)"], ["T", "Trillions (tn)"]]);
export const ROLLUP_ITEMS = items([["auto", "Automatic (sum, average for % measures)"], ["sum", "Sum of children"], ["avg", "Average of children"], ["max", "Maximum of children"], ["min", "Minimum of children"], ["none", "Blank"]]);
export const ALIGN_ITEMS = items([["left", "Left"], ["center", "Center"], ["right", "Right"]]);
const MODE_ITEMS = items([["tree", "Expand / collapse tree"], ["flat", "Flat ranked list at one level"]]);
const FLAT_LEVEL_ITEMS = items([["last", "Lowest level (last field)"], ["1", "Level 1 (first field)"], ["2", "Level 2"], ["3", "Level 3"], ["4", "Level 4"], ["5", "Level 5"], ["6", "Level 6"]]);
const EXPAND_ITEMS = items([["0", "Collapsed (level 1 only)"], ["1", "Levels 1 and 2"], ["2", "Levels 1 to 3"], ["3", "Levels 1 to 4"], ["all", "Everything expanded"]]);
const SCOPE_ITEMS = items([["parent", "Within the parent group"], ["overall", "Overall (whole level)"]]);
const RANKBY_ITEMS = items([["value", "Primary measure"], ["pct", "% of target"], ["target", "Target"], ["extra1", "Extra measure 1"], ["extra2", "Extra measure 2"], ["extra3", "Extra measure 3"]]);
const ORDER_ITEMS = items([["desc", "Highest first"], ["asc", "Lowest first"]]);
const SORTBY_ITEMS = items([["rank", "Rank (same as Rank by)"], ["value", "Primary measure"], ["pct", "% of target"], ["target", "Target"], ["extra1", "Extra measure 1"], ["extra2", "Extra measure 2"], ["extra3", "Extra measure 3"], ["move", "Movement"], ["name", "Name"]]);
const SORTDIR_ITEMS = items([["desc", "Descending (high to low, Z to A)"], ["asc", "Ascending (low to high, A to Z)"]]);
const MEDAL_ITEMS = items([["ribbon", "Medal with ribbon"], ["circle", "Filled circle"], ["ring", "Ring"]]);
const MOVE_ITEMS = items([["valueRank", "Prior measure is a value: arrows show rank change"], ["rank", "Prior measure is a rank number"], ["valuePct", "Prior measure is a value: arrows show % change"]]);
const BARSCALE_ITEMS = items([["scope", "Largest value in the rank scope"], ["level", "Largest value at the same level"], ["all", "Largest value of all rows"]]);

/** Bold / italic pair (the family is global). */
export interface FontStyle { bold: formattingSettings.ToggleSwitch; italic: formattingSettings.ToggleSwitch; slices: Slice[]; }
function fontStyle(prefix: string, bold = false): FontStyle {
    const b = toggle(prefix + "Bold", "Bold", bold);
    const i = toggle(prefix + "Italic", "Italic", false);
    return { bold: b, italic: i, slices: [b, i] };
}

/* ---------------- Text sizes ---------------- */
class TextSizesCard extends SimpleCard {
    fontFamily = new formattingSettings.FontPicker({ name: "fontFamily", displayName: "Font family (all text)", value: DEFAULT_FONT });
    rowSize = num("rowSize", "Rows", 12, MIN_FONT, 40, "Minimum 10.");
    headerSize = num("headerSize", "Column headers", 12, MIN_FONT, 40, "Minimum 10.");
    rankSize = num("rankSize", "Rank number", 12, MIN_FONT, 40, "Minimum 10.");
    searchSize = num("searchSize", "Search box and buttons", 12, MIN_FONT, 40, "Minimum 10.");
    messageSize = num("messageSize", "Notes and messages", 12, MIN_FONT, 40, "Minimum 10.");
    name = "textSizes";
    displayName = "Text sizes";
    slices: Slice[] = [this.fontFamily, this.rowSize, this.headerSize, this.rankSize, this.searchSize, this.messageSize];
}

/* ---------------- Layout ---------------- */
class LayoutCard extends SimpleCard {
    mode = dropdown("mode", "Display mode", MODE_ITEMS, 0, "Tree: region, branch and banker rows you expand and collapse. Flat: one ranked list at the level you choose.");
    flatLevel = dropdown("flatLevel", "Flat list level", FLAT_LEVEL_ITEMS, 0, "Only used in flat mode.");
    initialExpand = dropdown("initialExpand", "Initially expanded (tree)", EXPAND_ITEMS, 1);
    rowHeight = num("rowHeight", "Row height", 34, 20, 90, "Never smaller than the text needs.");
    indent = num("indent", "Indent per level", 20, 0, 60);
    showHeader = toggle("showHeader", "Show column headers", true);
    headerHeight = num("headerHeight", "Header height", 34, 20, 90);
    fitWidth = toggle("fitWidth", "Stretch columns to fill extra width", true, "When the columns are narrower than the visual they grow in proportion. Off = exact widths.");
    showExpandButtons = toggle("showExpandButtons", "Show Expand all / Collapse all", true);
    zebra = toggle("zebra", "Alternate row shading", false);
    dividers = toggle("dividers", "Row dividers", true);
    padding = num("padding", "Padding around the table", 0, 0, 40);
    maxRows = num("maxRows", "Maximum rows drawn", 2000, 50, 10000, "A note tells you when rows are cut.");
    name = "layout";
    displayName = "Layout";
    slices: Slice[] = [this.mode, this.flatLevel, this.initialExpand, this.rowHeight, this.indent, this.showHeader, this.headerHeight, this.fitWidth, this.showExpandButtons, this.zebra, this.dividers, this.padding, this.maxRows];
}

/* ---------------- Ranking & sorting ---------------- */
class RankingCard extends SimpleCard {
    scope = dropdown("scope", "Rank", SCOPE_ITEMS, 0, "Within the parent group: banker 1 of each branch. Overall: ranks across the whole level.");
    rankBy = dropdown("rankBy", "Rank by", RANKBY_ITEMS, 0);
    rankOrder = dropdown("rankOrder", "Rank order", ORDER_ITEMS, 0, "Use Lowest first when a smaller number is better (turnaround days).");
    sortBy = dropdown("sortBy", "Sort rows by", SORTBY_ITEMS, 0);
    sortOrder = dropdown("sortOrder", "Sort direction", SORTDIR_ITEMS, 0, "Not used when sorting by Rank.");
    name = "ranking";
    displayName = "Ranking and sorting";
    slices: Slice[] = [this.scope, this.rankBy, this.rankOrder, this.sortBy, this.sortOrder];
}

/* ---------------- Top N ---------------- */
class TopNCard extends SimpleCard {
    show = toggle("show", "Limit to the top N", false, "Per parent group in tree mode, per ranking scope in flat mode. Search shows all matches.");
    topLevelSlice = this.show;
    n = num("n", "N", 5, 1, 500);
    showOthers = toggle("showOthers", "Add an Others row", true, "Sums (or averages, per column) the rows that are cut.");
    othersLabel = text("othersLabel", "Others label", "Others", "Others");
    name = "topN";
    displayName = "Top N and Others";
    slices: Slice[] = [this.n, this.showOthers, this.othersLabel];
}

/* ---------------- Search ---------------- */
class SearchCard extends SimpleCard {
    show = toggle("show", "Show search box", true);
    topLevelSlice = this.show;
    placeholder = text("placeholder", "Placeholder text", "Search...", "Search...");
    width = num("width", "Box width", 240, 100, 700);
    name = "search";
    displayName = "Search";
    slices: Slice[] = [this.placeholder, this.width];
}

/* ---------------- Rank and medals ---------------- */
class MedalsCard extends SimpleCard {
    show = toggle("show", "Medals for the top 3", true);
    topLevelSlice = this.show;
    style = dropdown("style", "Medal style", MEDAL_ITEMS, 0);
    gold = color("gold", "Gold (1st)", "#D4A017");
    silver = color("silver", "Silver (2nd)", "#9AA5AE");
    bronze = color("bronze", "Bronze (3rd)", "#B8733A");
    numberColor = color("numberColor", "Rank number colour (4th and below)", "#5F6B73");
    tint = toggle("tint", "Tint the top 3 rows", false);
    tintOpacity = num("tintOpacity", "Tint strength %", 12, 2, 40);
    name = "medals";
    displayName = "Rank and medals";
    slices: Slice[] = [this.style, this.gold, this.silver, this.bronze, this.numberColor, this.tint, this.tintOpacity];
}

/* ---------------- Columns ---------------- */
class ColRankCard extends SimpleCard {
    show = toggle("show", "Show rank column", true);
    topLevelSlice = this.show;
    header = text("header", "Header text", "#", "#");
    width = num("width", "Width (px)", 50, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 1);
    name = "colRank";
    displayName = "Column: Rank";
    slices: Slice[] = [this.header, this.width, this.align];
}

class ColNameCard extends SimpleCard {
    show = toggle("show", "Show name column", true);
    topLevelSlice = this.show;
    header = text("header", "Header text", "", "Field names", "Empty = the level field names, for example Region / Branch / Banker.");
    width = num("width", "Width (px)", 220, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 0);
    boldParents = toggle("boldParents", "Bold parent rows", true);
    showParent = toggle("showParent", "Show the parent name under the label (flat mode)", true);
    color = color("color", "Text colour", "#252423");
    name = "colName";
    displayName = "Column: Name";
    slices: Slice[] = [this.header, this.width, this.align, this.boldParents, this.showParent, this.color];
}

class ColMoveCard extends SimpleCard {
    show = toggle("show", "Show movement column", true, "Shown when a Prior rank / prior period field is bound.");
    topLevelSlice = this.show;
    header = text("header", "Header text", "Move", "Move");
    width = num("width", "Width (px)", 72, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 1);
    mode = dropdown("mode", "Prior field means", MOVE_ITEMS, 0, "Rank number: movement = prior rank minus current rank (leaf rows only). Value: prior values are ranked the same way, or the % change is shown.");
    rollup = dropdown("rollup", "Parent rows (prior value)", ROLLUP_ITEMS, 0);
    showNumber = toggle("showNumber", "Show places / % next to the arrow", true);
    upColor = color("upColor", "Up colour", "#2E8B57");
    downColor = color("downColor", "Down colour", "#D64545");
    flatColor = color("flatColor", "No change colour", "#8A949C");
    name = "colMove";
    displayName = "Column: Movement";
    slices: Slice[] = [this.header, this.width, this.align, this.mode, this.rollup, this.showNumber, this.upColor, this.downColor, this.flatColor];
}

class ColValueCard extends SimpleCard {
    show = toggle("show", "Show primary measure column", true);
    topLevelSlice = this.show;
    header = text("header", "Header text", "", "Field name", "Empty = the measure name.");
    width = num("width", "Width (px)", 200, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 0, "Left: value before the bar. Right: value after the bar.");
    rollup = dropdown("rollup", "Parent rows", ROLLUP_ITEMS, 0, "How a parent row combines its children. Use Average for ratios and percentages.");
    displayUnits = dropdown("displayUnits", "Display units", UNIT_ITEMS, 0);
    autoDecimals = toggle("autoDecimals", "Automatic decimals", true);
    decimals = num("decimals", "Decimals", 1, 0, 8);
    prefix = text("prefix", "Prefix", "", "e.g. R");
    suffix = text("suffix", "Suffix", "", "e.g. m");
    showBar = toggle("showBar", "Inline bar", true);
    barScale = dropdown("barScale", "Bar scale", BARSCALE_ITEMS, 0);
    barHeight = num("barHeight", "Bar height", 10, 2, 40);
    barColor = fxColor("barColor", "Bar colour (fx)", "#1B7F79", "Use fx for rules, a gradient or a field value per row (lowest-level rows).");
    trackColor = color("trackColor", "Bar track colour", "#E8EDF0");
    colorByTarget = toggle("colorByTarget", "Colour the bar by % of target", false, "Uses the thresholds in Conditional colours. Needs a Target field.");
    font = fontStyle("value");
    color = color("color", "Text colour", "#252423");
    name = "colValue";
    displayName = "Column: Primary measure";
    slices: Slice[] = [this.header, this.width, this.align, this.rollup, this.displayUnits, this.autoDecimals, this.decimals, this.prefix, this.suffix, this.showBar, this.barScale, this.barHeight, this.barColor, this.trackColor, this.colorByTarget, ...this.font.slices, this.color];
}

class ColTargetCard extends SimpleCard {
    show = toggle("show", "Show % of target column", true, "Shown when a Target field is bound.");
    topLevelSlice = this.show;
    header = text("header", "Header text", "% of target", "% of target");
    width = num("width", "Width (px)", 170, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 0, "Left: label before the bar. Right: label after the bar.");
    rollup = dropdown("rollup", "Parent rows (target)", ROLLUP_ITEMS, 0, "Parent % of target = the parent's value divided by the parent's target.");
    decimals = num("decimals", "Decimals of the %", 1, 0, 4);
    showBar = toggle("showBar", "Progress bar", true);
    cap = toggle("cap", "Cap the bar at 100%", true, "Off: the bar runs to 150% and a tick marks 100%.");
    barHeight = num("barHeight", "Bar height", 10, 2, 40);
    trackColor = color("trackColor", "Bar track colour", "#E8EDF0");
    showTargetValue = toggle("showTargetValue", "Show the target value under the %", false);
    lowerIsBetter = toggle("lowerIsBetter", "Lower is better", false, "% of target = target / actual (for turnaround times, costs, defects).");
    statusLabel = toggle("statusLabel", "Colour the % label by status", true);
    displayUnits = dropdown("displayUnits", "Target display units", UNIT_ITEMS, 0);
    prefix = text("prefix", "Target prefix", "", "e.g. R");
    suffix = text("suffix", "Target suffix", "", "e.g. m");
    font = fontStyle("target");
    name = "colTarget";
    displayName = "Column: % of target";
    slices: Slice[] = [this.header, this.width, this.align, this.rollup, this.decimals, this.showBar, this.cap, this.barHeight, this.trackColor, this.showTargetValue, this.lowerIsBetter, this.statusLabel, this.displayUnits, this.prefix, this.suffix, ...this.font.slices];
}

class ColExtra1Card extends SimpleCard {
    show = toggle("show", "Show extra measure 1", true, "Shown when the field is bound.");
    topLevelSlice = this.show;
    header = text("header", "Header text", "", "Field name", "Empty = the measure name.");
    width = num("width", "Width (px)", 100, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 2);
    rollup = dropdown("rollup", "Parent rows", ROLLUP_ITEMS, 0, "How a parent row combines its children. Use Average for ratios and percentages.");
    displayUnits = dropdown("displayUnits", "Display units", UNIT_ITEMS, 0);
    autoDecimals = toggle("autoDecimals", "Automatic decimals", true);
    decimals = num("decimals", "Decimals", 0, 0, 8);
    prefix = text("prefix", "Prefix", "", "e.g. R");
    suffix = text("suffix", "Suffix", "", "e.g. %");
    font = fontStyle("extra");
    color = color("color", "Text colour", "#252423");
    name = "colExtra1";
    displayName = "Column: Extra measure 1";
    slices: Slice[] = [this.header, this.width, this.align, this.rollup, this.displayUnits, this.autoDecimals, this.decimals, this.prefix, this.suffix, ...this.font.slices, this.color];
}

class ColExtra2Card extends SimpleCard {
    show = toggle("show", "Show extra measure 2", true, "Shown when the field is bound.");
    topLevelSlice = this.show;
    header = text("header", "Header text", "", "Field name", "Empty = the measure name.");
    width = num("width", "Width (px)", 100, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 2);
    rollup = dropdown("rollup", "Parent rows", ROLLUP_ITEMS, 0, "How a parent row combines its children. Use Average for ratios and percentages.");
    displayUnits = dropdown("displayUnits", "Display units", UNIT_ITEMS, 0);
    autoDecimals = toggle("autoDecimals", "Automatic decimals", true);
    decimals = num("decimals", "Decimals", 0, 0, 8);
    prefix = text("prefix", "Prefix", "", "e.g. R");
    suffix = text("suffix", "Suffix", "", "e.g. %");
    font = fontStyle("extra");
    color = color("color", "Text colour", "#252423");
    name = "colExtra2";
    displayName = "Column: Extra measure 2";
    slices: Slice[] = [this.header, this.width, this.align, this.rollup, this.displayUnits, this.autoDecimals, this.decimals, this.prefix, this.suffix, ...this.font.slices, this.color];
}

class ColExtra3Card extends SimpleCard {
    show = toggle("show", "Show extra measure 3", true, "Shown when the field is bound.");
    topLevelSlice = this.show;
    header = text("header", "Header text", "", "Field name", "Empty = the measure name.");
    width = num("width", "Width (px)", 100, MIN_COL, MAX_COL, "Also set by dragging the header border.");
    align = dropdown("align", "Alignment", ALIGN_ITEMS, 2);
    rollup = dropdown("rollup", "Parent rows", ROLLUP_ITEMS, 0, "How a parent row combines its children. Use Average for ratios and percentages.");
    displayUnits = dropdown("displayUnits", "Display units", UNIT_ITEMS, 0);
    autoDecimals = toggle("autoDecimals", "Automatic decimals", true);
    decimals = num("decimals", "Decimals", 0, 0, 8);
    prefix = text("prefix", "Prefix", "", "e.g. R");
    suffix = text("suffix", "Suffix", "", "e.g. %");
    font = fontStyle("extra");
    color = color("color", "Text colour", "#252423");
    name = "colExtra3";
    displayName = "Column: Extra measure 3";
    slices: Slice[] = [this.header, this.width, this.align, this.rollup, this.displayUnits, this.autoDecimals, this.decimals, this.prefix, this.suffix, ...this.font.slices, this.color];
}

/* ---------------- Conditional colour by % of target ---------------- */
class TargetColorsCard extends SimpleCard {
    goodFrom = num("goodFrom", "Good from (% of target)", 100, 0, 500);
    warnFrom = num("warnFrom", "Warning from (% of target)", 80, 0, 500, "Below this the status is bad.");
    good = color("good", "Good colour", "#2E8B57");
    warn = color("warn", "Warning colour", "#E0A100");
    bad = color("bad", "Bad colour", "#D64545");
    progress = fxColor("progress", "Progress colour (fx)", "#2E8B57", "Overrides the thresholds for a row. Use fx with rules, a gradient or a field value (lowest-level rows).");
    name = "targetColors";
    displayName = "Conditional colours (% of target)";
    slices: Slice[] = [this.goodFrom, this.warnFrom, this.good, this.warn, this.bad, this.progress];
}

/* ---------------- Colours ---------------- */
class ColorsCard extends SimpleCard {
    background = color("background", "Background", "#FFFFFF");
    headerBackground = color("headerBackground", "Header background", "#F3F6F8");
    headerText = color("headerText", "Header text", "#3B4650");
    text = color("text", "Row text", "#252423");
    subText = color("subText", "Secondary text", "#6B7780");
    divider = color("divider", "Divider lines", "#E3E8EB");
    zebra = color("zebra", "Alternate row shading", "#F8FAFB");
    parentTint = color("parentTint", "Parent row background", "#F3F7F7");
    hover = color("hover", "Hover row", "#EAF3F2");
    selected = color("selected", "Selected row", "#D6ECEA");
    searchBorder = color("searchBorder", "Search box border", "#C5CED4");
    name = "colors";
    displayName = "Colours";
    slices: Slice[] = [this.background, this.headerBackground, this.headerText, this.text, this.subText, this.divider, this.zebra, this.parentTint, this.hover, this.selected, this.searchBorder];
}

/* ---------------- Notes ---------------- */
class NotesCard extends SimpleCard {
    show = toggle("show", "Show data notes", true, "Short notes at the bottom about ignored fields, merged rows or cut rows.");
    topLevelSlice = this.show;
    color = color("color", "Colour", "#7B6A2B");
    name = "notes";
    displayName = "Data notes";
    slices: Slice[] = [this.color];
}

export class VisualSettings extends formattingSettings.Model {
    textSizes = new TextSizesCard();
    layout = new LayoutCard();
    ranking = new RankingCard();
    topN = new TopNCard();
    search = new SearchCard();
    medals = new MedalsCard();
    colRank = new ColRankCard();
    colName = new ColNameCard();
    colMove = new ColMoveCard();
    colValue = new ColValueCard();
    colTarget = new ColTargetCard();
    colExtra1 = new ColExtra1Card();
    colExtra2 = new ColExtra2Card();
    colExtra3 = new ColExtra3Card();
    targetColors = new TargetColorsCard();
    colors = new ColorsCard();
    notes = new NotesCard();
    cards = [this.textSizes, this.layout, this.ranking, this.topN, this.search, this.medals, this.colRank, this.colName, this.colValue, this.colTarget, this.colExtra1, this.colExtra2, this.colExtra3, this.colMove, this.targetColors, this.colors, this.notes];
}

/** The columns that can be resized, with their persisted object name. */
export type ColKey = "colRank" | "colName" | "colMove" | "colValue" | "colTarget" | "colExtra1" | "colExtra2" | "colExtra3";
export const COL_KEYS: ColKey[] = ["colRank", "colName", "colMove", "colValue", "colTarget", "colExtra1", "colExtra2", "colExtra3"];

/** Resolved text style: family (default Calibri), size clamped to the minimum of 10. */
export interface FontSpec { family: string; size: number; bold: boolean; italic: boolean; }
export function fontSpec(family: string, size: formattingSettings.NumUpDown | number, f?: FontStyle, boldOverride?: boolean): FontSpec {
    const fam = (family || "").trim();
    const raw = typeof size === "number" ? size : Number(size.value);
    return {
        family: !fam || fam === DEFAULT_FONT ? DEFAULT_FONT_CSS : (fam.indexOf(",") >= 0 ? fam : fam + ", " + DEFAULT_FONT_CSS),
        size: Math.max(MIN_FONT, raw || MIN_FONT),
        bold: boldOverride !== undefined ? boldOverride : !!(f && f.bold && f.bold.value),
        italic: !!(f && f.italic && f.italic.value)
    };
}
