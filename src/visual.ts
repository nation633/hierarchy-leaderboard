/*
 *  Hierarchy Leaderboard by Abenathi
 *  Ranked hierarchy (region > branch > banker): expand / collapse tree or flat ranked list, medals, inline bars,
 *  % of target progress, extra measure columns, rank movement arrows, Top N with Others and search.
 *  Plain DOM + SVG (no HTML string injection, no external requests).
 */
"use strict";

import "./../style/visual.less";
import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import { VisualSettings, FontSpec, fontSpec, MIN_FONT, MIN_COL, MAX_COL, COL_KEYS, ColKey } from "./settings";
import { readTree, ReadResult, ReadConfig, Node, Rollup, PriorMode } from "./data";
import { computeRanks, buildRows, RowItem } from "./model";
import { Formatter, Unit } from "./format";

import IVisual = powerbi.extensibility.visual.IVisual;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

const SVG_NS = "http://www.w3.org/2000/svg";
const NAME = "Hierarchy Leaderboard by Abenathi";

interface Palette {
    background: string; headerBg: string; headerText: string; text: string; sub: string; divider: string; zebra: string; parentTint: string;
    hover: string; selected: string; track: string; hc: boolean; border: string;
}

interface ColSpec {
    key: ColKey;
    header: string;
    base: number;
    eff: number;
    align: string;
}

interface NumFmt { displayUnits: { value: unknown }; autoDecimals: { value: boolean }; decimals: { value: number }; prefix: { value: string }; suffix: { value: string }; }

function svgEl(tag: string, attrs: { [k: string]: string | number }): SVGElement {
    const e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(k => e.setAttribute(k, String(attrs[k])));
    return e as SVGElement;
}
function div(cls: string, parent?: HTMLElement): HTMLDivElement {
    const d = document.createElement("div");
    d.className = cls;
    if (parent) {
        parent.appendChild(d);
    }
    return d;
}
function span(cls: string, txt: string, parent?: HTMLElement): HTMLSpanElement {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = txt;
    if (parent) {
        parent.appendChild(s);
    }
    return s;
}
function applyFont(el: HTMLElement, f: FontSpec, colour?: string): void {
    el.style.fontFamily = f.family;
    el.style.fontSize = f.size + "px";
    el.style.fontWeight = f.bold ? "700" : "400";
    el.style.fontStyle = f.italic ? "italic" : "normal";
    if (colour) {
        el.style.color = colour;
    }
}
function hexToRgba(hex: string, alpha: number): string {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim()) || /^#?([0-9a-f]{3})$/i.exec((hex || "").trim());
    if (!m) {
        return hex;
    }
    let h = m[1];
    if (h.length === 3) {
        h = h.split("").map(c => c + c).join("");
    }
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, alpha))})`;
}
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export class Visual implements IVisual {
    private host: IVisualHost;
    private selectionManager: ISelectionManager;
    private formattingSettingsService: FormattingSettingsService;
    private root: HTMLElement;
    private toolbar: HTMLElement;
    private searchWrap: HTMLElement;
    private searchInput: HTMLInputElement;
    private searchClear: HTMLButtonElement;
    private expandBtn: HTMLButtonElement;
    private collapseBtn: HTMLButtonElement;
    private scroller: HTMLElement;
    private notesEl: HTMLElement;
    private settings: VisualSettings = new VisualSettings();
    private viewport = { width: 400, height: 300 };
    private fmt: Formatter = new Formatter("en-US");
    private measureCtx: CanvasRenderingContext2D | null = null;
    private result: ReadResult | null = null;
    private cfg: ReadConfig | null = null;
    private query = "";
    private expanded = new Map<string, boolean>();
    private lastExpandKey = "";
    private rowEls: { el: HTMLElement; node: Node }[] = [];
    private selectedKeys = new Set<string>();
    private widthOverride: { [key: string]: number } = {};
    private drag: { key: ColKey; startX: number; startBase: number; startEff: number; others: number; avail: number; fit: boolean } | null = null;
    private dragFrame = 0;
    private sbw: number | null = null;
    private onMoveBound: (e: MouseEvent) => void;
    private onUpBound: () => void;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettingsService = new FormattingSettingsService();
        this.root = document.createElement("div");
        this.root.className = "hl-root";
        options.element.appendChild(this.root);

        this.toolbar = div("hl-toolbar", this.root);
        this.searchWrap = div("hl-search", this.toolbar);
        this.searchInput = document.createElement("input");
        this.searchInput.type = "text";
        this.searchInput.className = "hl-search-input";
        this.searchInput.setAttribute("aria-label", "Search the leaderboard");
        this.searchWrap.appendChild(this.searchInput);
        this.searchClear = document.createElement("button");
        this.searchClear.type = "button";
        this.searchClear.className = "hl-search-clear";
        this.searchClear.textContent = "\u00D7";
        this.searchClear.setAttribute("aria-label", "Clear the search");
        this.searchWrap.appendChild(this.searchClear);
        this.expandBtn = this.button("Expand all");
        this.collapseBtn = this.button("Collapse all");
        this.searchInput.addEventListener("input", () => {
            this.query = this.searchInput.value;
            this.refresh();
        });
        this.searchInput.addEventListener("keydown", (e: KeyboardEvent) => {
            e.stopPropagation();
            if (e.key === "Escape") {
                this.searchInput.value = "";
                this.query = "";
                this.refresh();
            }
        });
        this.searchClear.addEventListener("click", () => {
            this.searchInput.value = "";
            this.query = "";
            this.refresh();
            this.searchInput.focus();
        });
        this.expandBtn.addEventListener("click", () => this.setAll(true));
        this.collapseBtn.addEventListener("click", () => this.setAll(false));

        this.scroller = div("hl-scroll", this.root);
        this.notesEl = div("hl-notes", this.root);
        this.root.addEventListener("contextmenu", (e: MouseEvent) => {
            if (this.isBackground(e.target as HTMLElement)) {
                this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
                e.preventDefault();
            }
        });
        this.root.addEventListener("click", (e: MouseEvent) => {
            if (this.isBackground(e.target as HTMLElement)) {
                this.selectionManager.clear().then(() => this.syncSelection([]));
            }
        });
        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => this.syncSelection(ids));
        this.onMoveBound = (e: MouseEvent) => this.onDragMove(e);
        this.onUpBound = () => this.onDragEnd();
    }

    private button(label: string): HTMLButtonElement {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "hl-btn";
        b.textContent = label;
        this.toolbar.appendChild(b);
        return b;
    }

    public update(options: VisualUpdateOptions): void {
        const events = this.host.eventService;
        if (events) {
            events.renderingStarted(options);
        }
        try {
            const dv: DataView | undefined = options.dataViews && options.dataViews[0];
            this.viewport = options.viewport || this.viewport;
            this.fmt = new Formatter(this.host.locale || "en-US");
            this.settings = this.formattingSettingsService.populateFormattingSettingsModel(VisualSettings, dv);
            this.cfg = this.readConfig();
            this.result = readTree(dv, this.host, this.cfg);
            this.render();
            if (events) {
                events.renderingFinished(options);
            }
        } catch (e) {
            if (events) {
                events.renderingFailed(options, String(e));
            }
            this.clearTable();
            this.message("The visual could not render", String(e));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.settings);
    }

    /* ---------------- helpers ---------------- */

    private isBackground(t: HTMLElement): boolean {
        return t === this.root || t === this.scroller || t.classList.contains("hl-table") || t.classList.contains("hl-notes") || t.classList.contains("hl-toolbar");
    }
    private dd(slice: formattingSettings.ItemDropdown): string { const v = slice.value as powerbi.IEnumMember; return v ? String(v.value) : ""; }
    private family(): string { return String(this.settings.textSizes.fontFamily.value || ""); }
    private font(size: formattingSettings.NumUpDown | number, f?: { bold: { value: boolean }; italic: { value: boolean } }): FontSpec {
        const spec = fontSpec(this.family(), size);
        if (f) {
            spec.bold = !!f.bold.value;
            spec.italic = !!f.italic.value;
        }
        return spec;
    }
    private sz(slice: { value: number }): number { return Math.max(MIN_FONT, Number(slice.value) || MIN_FONT); }

    private readConfig(): ReadConfig {
        const s = this.settings;
        const r = (c: formattingSettings.ItemDropdown): Rollup => (this.dd(c) || "sum") as Rollup;
        return {
            rollupValue: r(s.colValue.rollup),
            rollupTarget: r(s.colTarget.rollup),
            rollupExtra: [r(s.colExtra1.rollup), r(s.colExtra2.rollup), r(s.colExtra3.rollup)],
            rollupPrior: r(s.colMove.rollup),
            priorMode: (this.dd(s.colMove.mode) || "valueRank") as PriorMode,
            lowerIsBetter: !!s.colTarget.lowerIsBetter.value
        };
    }

    private palette(): Palette {
        const s = this.settings.colors;
        const cp = this.host.colorPalette as unknown as { isHighContrast?: boolean; foreground?: { value: string }; background?: { value: string } };
        if (cp && cp.isHighContrast && cp.foreground && cp.background) {
            const fg = cp.foreground.value;
            const bg = cp.background.value;
            return { background: bg, headerBg: bg, headerText: fg, text: fg, sub: fg, divider: fg, zebra: bg, parentTint: bg, hover: bg, selected: bg, track: bg, hc: true, border: fg };
        }
        return {
            background: s.background.value.value, headerBg: s.headerBackground.value.value, headerText: s.headerText.value.value, text: s.text.value.value,
            sub: s.subText.value.value, divider: s.divider.value.value, zebra: s.zebra.value.value, parentTint: s.parentTint.value.value,
            hover: s.hover.value.value, selected: s.selected.value.value, track: this.settings.colValue.trackColor.value.value, hc: false, border: s.searchBorder.value.value
        };
    }

    private measure(text: string, f: FontSpec): number {
        if (!this.measureCtx) {
            this.measureCtx = document.createElement("canvas").getContext("2d");
        }
        const ctx = this.measureCtx;
        if (!ctx) {
            return text.length * f.size * 0.55;
        }
        ctx.font = `${f.italic ? "italic " : ""}${f.bold ? "700" : "400"} ${f.size}px ${f.family}`;
        return ctx.measureText(text).width;
    }

    private scrollbarWidth(): number {
        if (this.sbw === null) {
            const probe = div("hl-probe", this.root);
            this.sbw = Math.max(0, probe.offsetWidth - probe.clientWidth);
            this.root.removeChild(probe);
        }
        return this.sbw;
    }

    private clearTable(): void {
        while (this.scroller.firstChild) {
            this.scroller.removeChild(this.scroller.firstChild);
        }
        this.rowEls = [];
    }

    private message(title: string, body: string, bullets?: string[]): void {
        this.toolbar.style.display = "none";
        this.notesEl.style.display = "none";
        const box = div("hl-empty", this.scroller);
        const size = this.sz(this.settings.textSizes.messageSize);
        applyFont(box, this.font(size), "#3B4650");
        const t = div("hl-empty-title", box);
        t.textContent = title;
        t.style.fontSize = (size + 2) + "px";
        const p = div("hl-empty-body", box);
        p.textContent = body;
        if (bullets && bullets.length) {
            const ul = document.createElement("ul");
            bullets.forEach(b => {
                const li = document.createElement("li");
                li.textContent = b;
                ul.appendChild(li);
            });
            box.appendChild(ul);
        }
    }

    private unitOf(c: NumFmt): Unit {
        const v = c.displayUnits.value;
        return ((typeof v === "string" ? v : v && String((v as powerbi.IEnumMember).value)) || "auto") as Unit;
    }
    private num(v: number | null, c: NumFmt, format: string | undefined, ref: number): string {
        if (v === null) {
            return "";
        }
        const dec = c.autoDecimals.value ? -1 : Math.round(Number(c.decimals.value));
        return String(c.prefix.value || "") + this.fmt.value(v, format, this.unitOf(c), ref, dec) + String(c.suffix.value || "");
    }

    /* ---------------- state ---------------- */

    private isExpanded(n: Node): boolean {
        const ex = this.expanded.get(n.key);
        if (ex !== undefined) {
            return ex;
        }
        const v = this.dd(this.settings.layout.initialExpand);
        return v === "all" ? true : n.depth < Number(v);
    }
    private setAll(open: boolean): void {
        if (!this.result) {
            return;
        }
        this.result.all.forEach(n => {
            if (n.children.length) {
                this.expanded.set(n.key, open);
            }
        });
        this.refresh();
    }
    private toggle(n: Node): void {
        this.expanded.set(n.key, !this.isExpanded(n));
        this.refresh();
    }
    private refresh(): void {
        if (this.result && this.cfg) {
            try {
                this.render();
            } catch (e) {
                this.clearTable();
                this.message("The visual could not render", String(e));
            }
        }
    }

    private flatDepth(res: ReadResult): number {
        const v = this.dd(this.settings.layout.flatLevel);
        const last = res.byDepth.length - 1;
        return v === "last" || !v ? last : clamp(Number(v) - 1, 0, last);
    }

    /* ---------------- render ---------------- */

    private render(): void {
        this.clearTable();
        const res = this.result as ReadResult;
        const cfg = this.cfg as ReadConfig;
        const s = this.settings;
        this.root.style.fontFamily = this.font(MIN_FONT).family;
        this.root.style.background = "transparent";
        this.toolbar.style.display = "";
        this.notesEl.style.display = "";
        if (!res || (!res.roots.length && !res.diagnostic)) {
            this.message(NAME, "Add fields to see the leaderboard.", [
                "Hierarchy levels: Region, Branch, Banker (top level first). One field gives a flat list.",
                "Primary measure: what the leaderboard ranks by. Required.",
                "Target: adds % of target with a progress bar and colour.",
                "Extra measures: up to 3 more columns.",
                "Prior rank / prior period: adds the movement arrows."
            ]);
            return;
        }
        if (res.diagnostic) {
            this.message("Cannot draw the leaderboard", res.diagnostic);
            return;
        }
        const pal = this.palette();
        const L = s.layout;
        const mode = this.dd(L.mode) === "flat" ? "flat" : "tree";
        const scope = this.dd(s.ranking.scope) === "overall" ? "overall" : "parent";
        const rankOrder = this.dd(s.ranking.rankOrder) === "asc" ? "asc" : "desc";
        const priorMode = cfg.priorMode;
        const hasTarget = !!res.fields.target;
        const hasPrior = !!res.fields.prior;
        // Reset the manual expand / collapse state when the initial level changes.
        const exKey = this.dd(L.initialExpand) + "|" + mode;
        if (exKey !== this.lastExpandKey) {
            this.expanded.clear();
            this.lastExpandKey = exKey;
        }
        computeRanks(res, { scope, rankBy: this.dd(s.ranking.rankBy) || "value", rankOrder, priorMode });
        const rowsRes = buildRows(res, {
            mode, flatDepth: this.flatDepth(res), isExpanded: n => this.isExpanded(n), query: this.query,
            topN: { on: !!s.topN.show.value, n: Math.max(1, Math.round(Number(s.topN.n.value))), others: !!s.topN.showOthers.value, label: String(s.topN.othersLabel.value || "Others") },
            sortBy: this.dd(s.ranking.sortBy) || "rank", sortOrder: this.dd(s.ranking.sortOrder) === "asc" ? "asc" : "desc",
            maxRows: Math.round(Number(L.maxRows.value)), scope
        }, res.cfg);

        this.updateToolbar(mode, pal);
        // notes
        const notes = res.notes.slice();
        if (rowsRes.cut > 0) {
            notes.push(`Showing the first ${rowsRes.rows.length} of ${rowsRes.total} rows. Raise "Maximum rows drawn" in Layout, use Top N or search.`);
        }
        if (s.topN.show.value && this.query.trim()) {
            notes.push("Search shows every match, so Top N is paused while you search.");
        }
        if (priorMode === "rank" && hasPrior && mode === "tree") {
            notes.push("Prior rank: movement is shown for lowest-level rows only.");
        }
        this.drawNotes(notes, pal);

        // ---- columns ----
        const cols = this.columns(res, mode, hasTarget, hasPrior);
        const padding = Math.round(Number(L.padding.value));
        const rowFont = this.font(s.textSizes.rowSize);
        const rowH = this.rowHeight(rowFont.size, hasTarget);
        const headerH = L.showHeader.value ? Math.max(rowFont.size + 10, Math.round(Number(L.headerHeight.value))) : 0;
        const availH = this.scroller.clientHeight - 2 * padding;
        const needV = headerH + rowsRes.rows.length * rowH > availH;
        const availW = this.viewport.width - 2 * padding - (needV ? this.scrollbarWidth() : 0);
        const baseTotal = cols.reduce((a, c) => a + c.base, 0);
        const scale = L.fitWidth.value && baseTotal > 0 && availW > baseTotal ? availW / baseTotal : 1;
        let used = 0;
        cols.forEach((c, i) => {
            c.eff = i === cols.length - 1 ? Math.max(MIN_COL, Math.round(baseTotal * scale) - used) : Math.round(c.base * scale);
            used += c.eff;
        });
        const totalW = cols.reduce((a, c) => a + c.eff, 0);
        this.scroller.style.padding = padding + "px";
        this.scroller.style.background = pal.background;
        const table = div("hl-table", this.scroller);
        table.style.width = totalW + "px";
        table.style.minWidth = "0";
        this.scroller.dataset.fit = String(!!L.fitWidth.value);

        if (L.showHeader.value) {
            this.drawHeader(table, cols, pal, headerH, availW, !!L.fitWidth.value && availW > baseTotal);
        }

        // ---- column data ----
        const ref = (get: (n: Node) => number | null): number => {
            let m = 0;
            res.all.forEach(n => {
                const v = get(n);
                if (v !== null) {
                    m = Math.max(m, Math.abs(v));
                }
            });
            return m;
        };
        const refs = { value: ref(n => n.value), target: ref(n => n.target), e0: ref(n => n.extra[0]), e1: ref(n => n.extra[1]), e2: ref(n => n.extra[2]) };
        const barMax = this.barMaxima(res, scope);
        const valueFont = this.font(s.textSizes.rowSize, s.colValue.font);
        let valueTextW = 0;
        if (s.colValue.show.value) {
            rowsRes.rows.forEach(r => {
                valueTextW = Math.max(valueTextW, this.measure(this.num(r.node.value, s.colValue, res.fields.value && res.fields.value.format, refs.value) || "-", valueFont));
            });
        }
        const tgtFont = this.font(s.textSizes.rowSize, s.colTarget.font);
        let pctTextW = 0;
        if (hasTarget) {
            rowsRes.rows.forEach(r => {
                pctTextW = Math.max(pctTextW, this.measure(r.node.pct === null ? "-" : this.fmt.percent(r.node.pct, Math.round(Number(s.colTarget.decimals.value)), false), { ...tgtFont, bold: true }));
            });
        }

        const body = div("hl-body", table);
        this.rowEls = [];
        rowsRes.rows.forEach((item, idx) => {
            const el = this.buildRow(item, idx, cols, res, mode, pal, rowH, totalW, refs, barMax, valueTextW, pctTextW);
            body.appendChild(el);
            this.rowEls.push({ el, node: item.node });
        });
        if (!rowsRes.rows.length) {
            const e = div("hl-nomatch", body);
            applyFont(e, this.font(s.textSizes.messageSize), pal.sub);
            e.textContent = this.query.trim() ? `No rows match "${this.query.trim()}".` : "No rows to show.";
        }
        this.syncSelection(this.selectionManager.getSelectionIds() as ISelectionId[]);
    }

    private rowHeight(size: number, hasTarget: boolean): number {
        const L = this.settings.layout;
        let h = Math.max(Math.round(Number(L.rowHeight.value)), size + 8);
        if (this.settings.medals.show.value && this.dd(this.settings.medals.style) === "ribbon") {
            h = Math.max(h, Math.ceil(this.medalSize() * 1.25) + 4);
        }
        if (hasTarget && this.settings.colTarget.showTargetValue.value) {
            h = Math.max(h, size + MIN_FONT + 8);
        }
        return h;
    }
    private medalSize(): number { return Math.max(24, Math.round(this.sz(this.settings.textSizes.rankSize) * 2)); }

    private columns(res: ReadResult, mode: string, hasTarget: boolean, hasPrior: boolean): ColSpec[] {
        const s = this.settings;
        const out: ColSpec[] = [];
        const add = (key: ColKey, header: string, card: { width: { value: number }; align: formattingSettings.ItemDropdown }): void => {
            const w = this.widthOverride[key] !== undefined ? this.widthOverride[key] : Number(card.width.value);
            out.push({ key, header, base: clamp(Math.round(w) || MIN_COL, MIN_COL, MAX_COL), eff: 0, align: this.dd(card.align) || "left" });
        };
        if (s.colRank.show.value) {
            add("colRank", String(s.colRank.header.value), s.colRank);
        }
        if (s.colName.show.value) {
            const own = String(s.colName.header.value || "").trim();
            const auto = mode === "flat" ? res.levelNames[this.flatDepth(res)] : res.levelNames.join(" / ");
            add("colName", own || auto || "Name", s.colName);
        }
        if (s.colMove.show.value && hasPrior) {
            add("colMove", String(s.colMove.header.value), s.colMove);
        }
        if (s.colValue.show.value) {
            add("colValue", String(s.colValue.header.value || "").trim() || (res.fields.value && res.fields.value.name) || "Value", s.colValue);
        }
        if (s.colTarget.show.value && hasTarget) {
            add("colTarget", String(s.colTarget.header.value), s.colTarget);
        }
        const ex = [s.colExtra1, s.colExtra2, s.colExtra3];
        const exKeys: ColKey[] = ["colExtra1", "colExtra2", "colExtra3"];
        res.fields.extra.forEach((f, i) => {
            if (ex[i].show.value) {
                add(exKeys[i], String(ex[i].header.value || "").trim() || f.name, ex[i]);
            }
        });
        return out;
    }

    private updateToolbar(mode: string, pal: Palette): void {
        const s = this.settings;
        const showSearch = !!s.search.show.value;
        const showBtns = !!s.layout.showExpandButtons.value && mode === "tree" && !!this.result && this.result.byDepth.length > 1;
        this.toolbar.style.display = showSearch || showBtns ? "" : "none";
        this.searchWrap.style.display = showSearch ? "" : "none";
        this.expandBtn.style.display = showBtns ? "" : "none";
        this.collapseBtn.style.display = showBtns ? "" : "none";
        const f = this.font(s.textSizes.searchSize);
        this.searchInput.placeholder = String(s.search.placeholder.value || "Search...");
        this.searchWrap.style.width = Math.round(Number(s.search.width.value)) + "px";
        applyFont(this.searchInput, f, pal.text);
        applyFont(this.expandBtn, f, pal.text);
        applyFont(this.collapseBtn, f, pal.text);
        applyFont(this.searchClear, f, pal.sub);
        this.searchWrap.style.borderColor = pal.border;
        this.searchWrap.style.background = pal.hc ? "transparent" : "#FFFFFF";
        this.expandBtn.style.borderColor = pal.border;
        this.collapseBtn.style.borderColor = pal.border;
        this.searchClear.style.visibility = this.query ? "visible" : "hidden";
        if (this.searchInput.value !== this.query) {
            this.searchInput.value = this.query;
        }
        this.toolbar.style.background = pal.background;
        this.toolbar.style.borderBottom = `1px solid ${pal.divider}`;
    }

    private drawNotes(notes: string[], pal: Palette): void {
        while (this.notesEl.firstChild) {
            this.notesEl.removeChild(this.notesEl.firstChild);
        }
        const show = this.settings.notes.show.value && notes.length > 0;
        this.notesEl.style.display = show ? "" : "none";
        if (!show) {
            return;
        }
        const f = this.font(this.settings.textSizes.messageSize);
        notes.forEach(n => {
            const e = div("hl-note", this.notesEl);
            e.textContent = n;
            applyFont(e, f, pal.hc ? pal.text : this.settings.notes.color.value.value);
        });
        this.notesEl.style.background = pal.background;
    }

    private barMaxima(res: ReadResult, scope: string): { byGroup: Map<string, number>; byDepth: number[]; all: number } {
        const byGroup = new Map<string, number>();
        const byDepth: number[] = res.byDepth.map(() => 0);
        let all = 0;
        res.all.forEach(n => {
            const v = n.value === null ? 0 : Math.max(0, n.value);
            const g = scope === "overall" ? "d" + n.depth : n.parent ? n.parent.key : "root";
            byGroup.set(g, Math.max(byGroup.get(g) || 0, v));
            byDepth[n.depth] = Math.max(byDepth[n.depth], v);
            all = Math.max(all, v);
        });
        return { byGroup, byDepth, all };
    }

    /* ---------------- header + resize ---------------- */

    private drawHeader(table: HTMLElement, cols: ColSpec[], pal: Palette, h: number, availW: number, fitting: boolean): void {
        const f = this.font(this.settings.textSizes.headerSize, { bold: { value: true }, italic: { value: false } });
        const head = div("hl-head", table);
        head.style.height = h + "px";
        head.style.background = pal.headerBg;
        head.style.borderBottom = `1px solid ${pal.hc ? pal.border : pal.divider}`;
        const total = cols.reduce((a, c) => a + c.base, 0);
        cols.forEach(c => {
            const cell = div("hl-hcell", head);
            cell.style.width = c.eff + "px";
            cell.style.flex = `0 0 ${c.eff}px`;
            cell.style.justifyContent = c.align === "right" ? "flex-end" : c.align === "center" ? "center" : "flex-start";
            cell.style.textAlign = c.align;
            applyFont(cell, f, pal.headerText);
            const t = span("hl-htext", c.header, cell);
            t.title = c.header;
            if (this.settings.layout.showHeader.value) {
                const handle = div("hl-resize", cell);
                handle.title = "Drag to resize " + c.header;
                handle.addEventListener("mousedown", (e: MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.drag = { key: c.key, startX: e.clientX, startBase: c.base, startEff: c.eff, others: total - c.base, avail: availW, fit: fitting };
                    document.addEventListener("mousemove", this.onMoveBound);
                    document.addEventListener("mouseup", this.onUpBound);
                });
                handle.addEventListener("click", (e: MouseEvent) => e.stopPropagation());
            }
        });
    }

    private onDragMove(e: MouseEvent): void {
        if (!this.drag) {
            return;
        }
        const d = this.drag;
        const wanted = Math.max(MIN_COL, d.startEff + (e.clientX - d.startX));
        let nb = wanted;
        if (this.settings.layout.fitWidth.value && wanted < d.avail - d.others && d.avail - wanted > 1) {
            // Columns are stretched: pick the base width whose stretched width is `wanted`.
            nb = Math.round(wanted * d.others / (d.avail - wanted));
            if (d.others <= 0) {
                nb = wanted;
            }
        }
        nb = clamp(Math.round(nb), MIN_COL, MAX_COL);
        if (this.widthOverride[d.key] === nb) {
            return;
        }
        this.widthOverride[d.key] = nb;
        if (!this.dragFrame) {
            this.dragFrame = requestAnimationFrame(() => {
                this.dragFrame = 0;
                this.refresh();
            });
        }
    }

    private onDragEnd(): void {
        document.removeEventListener("mousemove", this.onMoveBound);
        document.removeEventListener("mouseup", this.onUpBound);
        if (!this.drag) {
            return;
        }
        const key = this.drag.key;
        this.drag = null;
        const w = this.widthOverride[key];
        if (w === undefined || !COL_KEYS.length) {
            return;
        }
        this.host.persistProperties({ merge: [{ objectName: key, selector: null, properties: { width: w } }] });
        // Keep the override until the saved value arrives, so the column does not jump back.
        const card = (this.settings as unknown as { [k: string]: { width: { value: number } } })[key];
        if (card) {
            card.width.value = w;
        }
        delete this.widthOverride[key];
        this.refresh();
    }

    /* ---------------- rows ---------------- */

    private statusColor(pct: number | null): string | undefined {
        if (pct === null) {
            return undefined;
        }
        const T = this.settings.targetColors;
        const p = pct * 100;
        return p >= Number(T.goodFrom.value) ? T.good.value.value : p >= Number(T.warnFrom.value) ? T.warn.value.value : T.bad.value.value;
    }

    private buildRow(item: RowItem, idx: number, cols: ColSpec[], res: ReadResult, mode: string, pal: Palette, rowH: number, totalW: number,
        refs: { value: number; target: number; e0: number; e1: number; e2: number }, barMax: { byGroup: Map<string, number>; byDepth: number[]; all: number },
        valueTextW: number, pctTextW: number): HTMLElement {
        const s = this.settings;
        const n = item.node;
        const el = div("hl-row", undefined);
        el.style.height = rowH + "px";
        el.style.width = totalW + "px";
        el.setAttribute("role", "row");
        el.tabIndex = 0;
        const isParent = mode === "tree" && n.children.length > 0;
        let bg = "transparent";
        if (!pal.hc) {
            if (s.layout.zebra.value && idx % 2 === 1) {
                bg = pal.zebra;
            }
            if (isParent) {
                bg = pal.parentTint;
            }
            if (s.medals.show.value && s.medals.tint.value && !n.isOthers && n.rank !== null && n.rank <= 3) {
                const col = n.rank === 1 ? s.medals.gold.value.value : n.rank === 2 ? s.medals.silver.value.value : s.medals.bronze.value.value;
                bg = hexToRgba(col, Number(s.medals.tintOpacity.value) / 100);
            }
        }
        el.style.background = bg;
        el.dataset.bg = bg;
        if (s.layout.dividers.value) {
            el.style.borderBottom = `1px solid ${pal.divider}`;
        }
        const rowFont = this.font(s.textSizes.rowSize);
        cols.forEach(c => {
            const cell = div("hl-cell", el);
            cell.style.width = c.eff + "px";
            cell.style.flex = `0 0 ${c.eff}px`;
            cell.style.justifyContent = c.align === "right" ? "flex-end" : c.align === "center" ? "center" : "flex-start";
            cell.style.textAlign = c.align;
            switch (c.key) {
                case "colRank": this.rankCell(cell, n, pal); break;
                case "colName": this.nameCell(cell, item, mode, res, pal, rowFont, c); break;
                case "colMove": this.moveCell(cell, n, rowFont, pal); break;
                case "colValue": this.valueCell(cell, n, res, pal, c, refs.value, barMax, valueTextW); break;
                case "colTarget": this.targetCell(cell, n, res, pal, c, refs.target, pctTextW); break;
                case "colExtra1": this.extraCell(cell, n, 0, res, pal, s.colExtra1, refs.e0); break;
                case "colExtra2": this.extraCell(cell, n, 1, res, pal, s.colExtra2, refs.e1); break;
                case "colExtra3": this.extraCell(cell, n, 2, res, pal, s.colExtra3, refs.e2); break;
                default: break;
            }
        });
        this.wireRow(el, n, res, mode);
        return el;
    }

    private medalColor(rank: number): string {
        const M = this.settings.medals;
        return rank === 1 ? M.gold.value.value : rank === 2 ? M.silver.value.value : M.bronze.value.value;
    }

    private rankCell(cell: HTMLElement, n: Node, pal: Palette): void {
        const M = this.settings.medals;
        const f = this.font(this.settings.textSizes.rankSize, { bold: { value: true }, italic: { value: false } });
        if (n.isOthers || n.rank === null) {
            const t = span("hl-rank", n.isOthers ? "" : "-", cell);
            applyFont(t, { ...f, bold: false }, pal.sub);
            return;
        }
        if (M.show.value && n.rank <= 3 && !pal.hc) {
            const colour = this.medalColor(n.rank);
            const style = this.dd(M.style);
            const D = this.medalSize();
            if (style === "ribbon") {
                const H = Math.round(D * 1.25);
                const r = D * 0.42;
                const cy = H - r - 1;
                const svg = svgEl("svg", { width: D, height: H, viewBox: `0 0 ${D} ${H}`, class: "hl-medal", role: "img", "aria-label": "Rank " + n.rank });
                svg.appendChild(svgEl("polygon", { points: `${D * 0.2},0 ${D * 0.44},0 ${D * 0.6},${cy} ${D * 0.36},${cy}`, fill: hexToRgba(colour, 0.65) }));
                svg.appendChild(svgEl("polygon", { points: `${D * 0.56},0 ${D * 0.8},0 ${D * 0.64},${cy} ${D * 0.4},${cy}`, fill: colour }));
                svg.appendChild(svgEl("circle", { cx: D / 2, cy, r, fill: colour, stroke: "#FFFFFF", "stroke-width": 1.5 }));
                svg.appendChild(svgEl("circle", { cx: D / 2, cy, r: r - 3, fill: "none", stroke: "rgba(255,255,255,0.55)", "stroke-width": 1 }));
                const t = svgEl("text", { x: D / 2, y: cy, "text-anchor": "middle", "dominant-baseline": "central", fill: "#FFFFFF" });
                t.textContent = String(n.rank);
                t.setAttribute("style", `font-family:${f.family};font-size:${f.size}px;font-weight:700`);
                svg.appendChild(t);
                cell.appendChild(svg);
            } else {
                const d = Math.round(D * 0.85);
                const b = span("hl-badge", String(n.rank), cell);
                b.style.width = d + "px";
                b.style.height = d + "px";
                b.style.borderRadius = "50%";
                applyFont(b, f);
                if (style === "ring") {
                    b.style.border = `2px solid ${colour}`;
                    b.style.color = colour;
                    b.style.background = "transparent";
                } else {
                    b.style.background = colour;
                    b.style.color = "#FFFFFF";
                }
            }
            return;
        }
        const t = span("hl-rank", String(n.rank), cell);
        applyFont(t, { ...f, bold: false }, pal.hc ? pal.text : M.numberColor.value.value);
    }

    private nameCell(cell: HTMLElement, item: RowItem, mode: string, res: ReadResult, pal: Palette, f: FontSpec, c: ColSpec): void {
        const s = this.settings;
        const n = item.node;
        const indent = mode === "tree" ? item.depth * Math.round(Number(s.layout.indent.value)) : 0;
        cell.style.paddingLeft = (8 + indent) + "px";
        if (mode === "tree") {
            if (item.hasKids) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "hl-chev";
                btn.setAttribute("aria-label", (item.expanded ? "Collapse " : "Expand ") + n.name);
                btn.setAttribute("aria-expanded", String(item.expanded));
                const size = Math.max(10, Math.round(f.size * 0.9));
                const svg = svgEl("svg", { width: size, height: size, viewBox: "0 0 10 10", "aria-hidden": "true" });
                svg.appendChild(svgEl("path", { d: item.expanded ? "M1.5 3 L5 7 L8.5 3" : "M3 1.5 L7 5 L3 8.5", fill: "none", stroke: pal.hc ? pal.text : "#5F6B73", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" }));
                btn.appendChild(svg);
                btn.addEventListener("click", (e: MouseEvent) => {
                    e.stopPropagation();
                    this.toggle(n);
                });
                cell.appendChild(btn);
            } else {
                const sp = span("hl-chev-sp", "", cell);
                sp.style.width = "18px";
            }
        }
        const wrap = div("hl-name", cell);
        const parent = mode === "flat" && s.colName.showParent.value && n.parent ? n.parent : null;
        const label = span("hl-label", n.name, wrap);
        const bold = n.isOthers ? false : (mode === "tree" ? !!s.colName.boldParents.value && item.hasKids : false);
        applyFont(label, { ...f, bold, italic: n.isOthers }, pal.hc ? pal.text : n.isOthers ? pal.sub : s.colName.color.value.value);
        label.title = n.name;
        if (parent) {
            const path: string[] = [];
            let p: Node | null = parent;
            while (p) {
                path.unshift(p.name);
                p = p.parent;
            }
            const sub = span("hl-sub", path.join(" / "), wrap);
            applyFont(sub, { ...f, size: Math.max(MIN_FONT, f.size - 1), bold: false }, pal.sub);
            sub.title = path.join(" / ");
        }
        wrap.style.textAlign = c.align;
    }

    private moveCell(cell: HTMLElement, n: Node, f: FontSpec, pal: Palette): void {
        const M = this.settings.colMove;
        if (n.isOthers || n.move === null) {
            return;
        }
        const mode = this.cfg ? this.cfg.priorMode : "valueRank";
        const dir = n.move > 0 ? 1 : n.move < 0 ? -1 : 0;
        const colour = pal.hc ? pal.text : dir > 0 ? M.upColor.value.value : dir < 0 ? M.downColor.value.value : M.flatColor.value.value;
        const box = div("hl-move", cell);
        applyFont(box, { ...f, bold: true }, colour);
        const size = Math.round(f.size * 0.85);
        box.appendChild(this.arrowSvg(dir, size, colour));
        if (M.showNumber.value && dir !== 0) {
            let txt: string;
            if (mode === "valuePct") {
                txt = n.movePct === null ? "" : this.fmt.percent(Math.abs(n.movePct), 1, false);
            } else {
                const a = Math.abs(n.move);
                txt = Number.isInteger(a) ? String(a) : a.toFixed(1);
            }
            span("hl-move-n", txt, box);
        }
    }

    private arrowSvg(dir: number, size: number, colour: string): SVGElement {
        const svg = svgEl("svg", { width: size, height: size, viewBox: "0 0 10 10", class: "hl-arrow", "aria-hidden": "true" });
        if (dir === 0) {
            svg.appendChild(svgEl("rect", { x: 1, y: 4, width: 8, height: 2.2, rx: 1, fill: colour }));
        } else {
            svg.appendChild(svgEl("path", { d: dir > 0 ? "M5 1.5 L9.5 8.5 H0.5 Z" : "M5 8.5 L9.5 1.5 H0.5 Z", fill: colour }));
        }
        return svg;
    }

    private valueCell(cell: HTMLElement, n: Node, res: ReadResult, pal: Palette, c: ColSpec, ref: number, barMax: { byGroup: Map<string, number>; byDepth: number[]; all: number }, textW: number): void {
        const V = this.settings.colValue;
        const f = this.font(this.settings.textSizes.rowSize, V.font);
        const txt = this.num(n.value, V, res.fields.value && res.fields.value.format, ref);
        const box = div("hl-valbox", cell);
        const textFirst = c.align !== "right";
        const mk = (): void => {
            const t = span("hl-valtext", txt || "-", box);
            applyFont(t, f, pal.hc ? pal.text : V.color.value.value);
            if (V.showBar.value) {
                t.style.width = Math.ceil(textW + 2) + "px";
                t.style.textAlign = "right";
            } else {
                t.style.textAlign = c.align;
                t.style.flex = "1 1 auto";
            }
            t.title = txt;
        };
        const bar = (): void => {
            if (!V.showBar.value) {
                return;
            }
            const scope = this.dd(this.settings.ranking.scope) === "overall" ? "overall" : "parent";
            const sc = this.dd(V.barScale);
            const g = scope === "overall" ? "d" + n.depth : n.parent ? n.parent.key : "root";
            const max = sc === "all" ? barMax.all : sc === "level" ? barMax.byDepth[n.depth] : (barMax.byGroup.get(g) || 0);
            const frac = n.value !== null && max > 0 ? clamp(Math.max(0, n.value) / max, 0, 1) : 0;
            const track = div("hl-track", box);
            track.style.height = Math.round(Number(V.barHeight.value)) + "px";
            track.style.background = pal.hc ? "transparent" : V.trackColor.value.value;
            if (pal.hc) {
                track.style.border = `1px solid ${pal.border}`;
            }
            const fill = div("hl-fill", track);
            fill.style.width = (n.isOthers ? 0 : frac * 100).toFixed(2) + "%";
            const status = V.colorByTarget.value ? this.statusColor(n.pct) : undefined;
            fill.style.background = pal.hc ? pal.text : (status || (!n.isOthers && n.barColor) || V.barColor.value.value);
        };
        if (textFirst) {
            mk();
            bar();
        } else {
            bar();
            mk();
        }
    }

    private targetCell(cell: HTMLElement, n: Node, res: ReadResult, pal: Palette, c: ColSpec, ref: number, textW: number): void {
        const T = this.settings.colTarget;
        const f = this.font(this.settings.textSizes.rowSize, T.font);
        const box = div("hl-valbox", cell);
        const pct = n.pct;
        const status = pal.hc ? pal.text : (!n.isOthers && n.progressColor) || this.statusColor(pct);
        const lab = div("hl-pctbox", box);
        const t = span("hl-valtext", pct === null ? "-" : this.fmt.percent(pct, Math.round(Number(T.decimals.value)), false), lab);
        applyFont(t, { ...f, bold: true }, T.statusLabel.value && status ? status : (pal.hc ? pal.text : "#252423"));
        if (T.showBar.value) {
            t.style.width = Math.ceil(textW + 2) + "px";
        }
        t.style.textAlign = T.showBar.value ? "right" : c.align;
        if (T.showTargetValue.value && n.target !== null) {
            const sub = span("hl-sub", "of " + this.num(n.target, { displayUnits: T.displayUnits, autoDecimals: { value: true }, decimals: { value: 0 }, prefix: T.prefix, suffix: T.suffix }, res.fields.target && res.fields.target.format, ref), lab);
            applyFont(sub, { ...f, size: Math.max(MIN_FONT, f.size - 2), bold: false }, pal.sub);
            sub.style.textAlign = T.showBar.value ? "right" : c.align;
        }
        if (!T.showBar.value) {
            lab.style.flex = "1 1 auto";
            return;
        }
        const track = div("hl-track", box);
        track.style.height = Math.round(Number(T.barHeight.value)) + "px";
        track.style.background = pal.hc ? "transparent" : T.trackColor.value.value;
        if (pal.hc) {
            track.style.border = `1px solid ${pal.border}`;
        }
        if (pct !== null) {
            const cap = !!T.cap.value;
            const top = cap ? 1 : 1.5;
            const fill = div("hl-fill", track);
            fill.style.width = (clamp(pct, 0, top) / top * 100).toFixed(2) + "%";
            fill.style.background = status || "#1B7F79";
            if (!cap) {
                const tick = div("hl-tick", track);
                tick.style.left = (100 / top).toFixed(2) + "%";
                tick.style.background = pal.hc ? pal.text : "#3B4650";
            }
        }
        if (c.align === "right") {
            box.style.flexDirection = "row-reverse";
        }
    }

    private extraCell(cell: HTMLElement, n: Node, i: number, res: ReadResult, pal: Palette, card: object, ref: number): void {
        const E = card as unknown as NumFmt & { font: { bold: { value: boolean }; italic: { value: boolean } }; color: { value: { value: string } } };
        const f = this.font(this.settings.textSizes.rowSize, E.font);
        const txt = this.num(n.extra[i], E, res.fields.extra[i] && res.fields.extra[i].format, ref);
        const t = span("hl-valtext", txt || "-", cell);
        applyFont(t, f, pal.hc ? pal.text : E.color.value.value);
        t.title = txt;
        t.style.textAlign = cell.style.textAlign || "right";
        t.style.flex = "1 1 auto";
    }

    /* ---------------- selection, tooltip, keyboard ---------------- */

    private nodeIds(n: Node, res: ReadResult): ISelectionId[] {
        return n.rows.map(i => res.rowIds[i]).filter((x): x is ISelectionId => !!x);
    }

    private wireRow(el: HTMLElement, n: Node, res: ReadResult, mode: string): void {
        el.addEventListener("click", (e: MouseEvent) => {
            e.stopPropagation();
            this.selectNode(n, e.ctrlKey || e.metaKey || e.shiftKey);
        });
        el.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                this.selectNode(n, e.ctrlKey || e.metaKey || e.shiftKey);
            } else if (mode === "tree" && n.children.length && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
                e.preventDefault();
                const open = this.isExpanded(n);
                if ((e.key === "ArrowRight") !== open) {
                    this.toggle(n);
                    this.focusNode(n.key);
                }
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = e.key === "ArrowDown" ? el.nextElementSibling : el.previousElementSibling;
                if (next && (next as HTMLElement).focus) {
                    (next as HTMLElement).focus();
                }
            }
        });
        el.dataset.key = n.key;
        el.addEventListener("contextmenu", (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const ids = this.nodeIds(n, res);
            this.selectionManager.showContextMenu(ids[0] || {}, { x: e.clientX, y: e.clientY });
        });
        const tipService = this.host.tooltipService;
        el.addEventListener("mousemove", (e: MouseEvent) => {
            if (!tipService || !tipService.enabled()) {
                return;
            }
            tipService.show({
                coordinates: [e.clientX, e.clientY], isTouchEvent: false,
                dataItems: this.tipItems(n, res), identities: this.nodeIds(n, res).slice(0, 50)
            });
        });
        el.addEventListener("mouseleave", () => {
            if (tipService) {
                tipService.hide({ immediately: false, isTouchEvent: false });
            }
        });
    }

    private focusNode(key: string): void {
        const hit = this.rowEls.find(r => r.node.key === key);
        if (hit) {
            hit.el.focus();
        }
    }

    private selectNode(n: Node, multi: boolean): void {
        const res = this.result;
        if (!res) {
            return;
        }
        const ids = this.nodeIds(n, res);
        if (!ids.length) {
            return;
        }
        this.selectionManager.select(ids, multi).then((sel: ISelectionId[]) => this.syncSelection(sel));
    }

    private syncSelection(ids: ISelectionId[]): void {
        this.selectedKeys = new Set<string>((ids || []).map(i => i.getKey()));
        const res = this.result;
        const any = this.selectedKeys.size > 0;
        const pal = this.palette();
        this.rowEls.forEach(r => {
            const hit = !!res && any && r.node.rows.some(i => {
                const id = res.rowIds[i];
                return !!id && this.selectedKeys.has(id.getKey());
            });
            r.el.classList.toggle("hl-selected", hit);
            r.el.style.background = hit && !pal.hc ? pal.selected : (r.el.dataset.bg || "transparent");
            r.el.style.opacity = any && !hit ? "0.55" : "1";
            if (hit && pal.hc) {
                r.el.style.outline = `2px solid ${pal.text}`;
                r.el.style.outlineOffset = "-2px";
            } else {
                r.el.style.outline = "";
            }
        });
    }

    private tipItems(n: Node, res: ReadResult): VisualTooltipDataItem[] {
        const out: VisualTooltipDataItem[] = [];
        const path: string[] = [];
        let p: Node | null = n;
        while (p) {
            path.unshift(p.name);
            p = p.parent;
        }
        const f = res.fields;
        out.push({ displayName: n.isOthers ? "Others" : res.levelNames[n.depth] || "Level " + (n.depth + 1), value: n.isOthers ? `${n.rows.length} row(s)` : n.name, header: path.join(" / ") });
        if (n.rank !== null) {
            out.push({ displayName: "Rank", value: String(n.rank) });
        }
        const val = (v: number | null, format?: string): string => v === null ? "(Blank)" : this.fmt.full(v, format);
        if (f.value) {
            out.push({ displayName: f.value.name, value: val(n.value, f.value.format) });
        }
        if (f.target) {
            out.push({ displayName: f.target.name, value: val(n.target, f.target.format) });
            if (n.pct !== null) {
                out.push({ displayName: "% of target", value: this.fmt.percent(n.pct, 1, false) });
            }
        }
        f.extra.forEach((e, i) => out.push({ displayName: e.name, value: val(n.extra[i], e.format) }));
        if (f.prior) {
            out.push({ displayName: f.prior.name, value: val(n.prior, f.prior.format) });
            if (n.move !== null) {
                const mode = this.cfg ? this.cfg.priorMode : "valueRank";
                const txt = mode === "valuePct" && n.movePct !== null ? this.fmt.percent(n.movePct, 1, true) : (n.move > 0 ? "up " : n.move < 0 ? "down " : "no change ") + (n.move === 0 ? "" : String(Math.abs(Math.round(n.move * 10) / 10)));
                out.push({ displayName: "Movement", value: txt.trim() });
            }
        }
        res.tipCols.forEach(c => {
            const vals = n.rows.map(i => c.values[i]);
            let shown: string;
            if (c.numeric) {
                const nums = vals.filter((v): v is number => typeof v === "number");
                shown = nums.length ? this.fmt.full(nums.reduce((a, b) => a + b, 0), c.format) : "(Blank)";
            } else {
                const uniq = Array.from(new Set(vals.map(v => this.fmt.cell(v, c.format))));
                shown = uniq.length === 1 ? uniq[0] : uniq.length + " values";
            }
            out.push({ displayName: c.name, value: shown });
        });
        return out;
    }
}
