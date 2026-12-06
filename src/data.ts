/*
 *  Hierarchy Leaderboard by Abenathi - reads the Power BI table DataView into a tree of nodes.
 *  Roles are found through column.roles, so field order and names do not matter.
 *  Each table row is one lowest-level member; parents are rolled up from their children.
 */
"use strict";

import powerbi from "powerbi-visuals-api";

import DataView = powerbi.DataView;
import DataViewObjects = powerbi.DataViewObjects;
import PrimitiveValue = powerbi.PrimitiveValue;
import ISelectionId = powerbi.visuals.ISelectionId;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;

export type Rollup = "auto" | "sum" | "avg" | "max" | "min" | "none";
export type PriorMode = "valueRank" | "rank" | "valuePct";

export interface Tip { name: string; value: PrimitiveValue; format?: string; }
export interface FieldInfo { name: string; format?: string; }

export interface ReadConfig {
    rollupValue: Rollup;
    rollupTarget: Rollup;
    rollupExtra: Rollup[];
    rollupPrior: Rollup;
    priorMode: PriorMode;
    lowerIsBetter: boolean;
}

export interface Node {
    key: string;
    name: string;
    depth: number;
    parent: Node | null;
    children: Node[];
    /** Table rows (lowest level) under this node. */
    rows: number[];
    value: number | null;
    target: number | null;
    extra: (number | null)[];
    prior: number | null;
    /** Attainment as a fraction (value / target, or target / value when lower is better). */
    pct: number | null;
    rank: number | null;
    priorRank: number | null;
    /** Rank places gained (positive = moved up) or the signed change of the value. */
    move: number | null;
    movePct: number | null;
    isLeaf: boolean;
    isOthers: boolean;
    /** fx colours of the first row (lowest-level rows only). */
    barColor?: string;
    progressColor?: string;
}

export interface ReadResult {
    roots: Node[];
    byDepth: Node[][];
    all: Node[];
    levelNames: string[];
    diagnostic: string | null;
    notes: string[];
    bound: Set<string>;
    fields: { value?: FieldInfo; target?: FieldInfo; prior?: FieldInfo; extra: FieldInfo[] };
    rowIds: (ISelectionId | undefined)[];
    tipCols: { name: string; format?: string; values: PrimitiveValue[]; numeric: boolean }[];
    rowCount: number;
    /** The read config with every Automatic rollup resolved from the field formats. */
    cfg: ReadConfig;
}

export const ROLE_LABELS: Record<string, string> = {
    levels: "Hierarchy levels", value: "Primary measure", target: "Target", extra: "Extra measures", prior: "Prior rank / prior period", tooltips: "Tooltips"
};

const SEP = "\u001f";

export function toNumber(v: PrimitiveValue | undefined | null): number | null {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") {
        return null;
    }
    if (typeof v === "number") {
        return isFinite(v) ? v : null;
    }
    if (v instanceof Date) {
        return null;
    }
    let s = String(v).trim();
    if (!s) {
        return null;
    }
    let neg = false;
    if (/^\(.*\)$/.test(s)) {
        neg = true;
        s = s.slice(1, -1);
    }
    const pct = /%\s*$/.test(s);
    s = s.replace(/%\s*$/, "").replace(/^[^\d+\-.,]+/, "").replace(/[^\d.,eE+\-]/g, "");
    if (!s) {
        return null;
    }
    if (/,\d{1,2}$/.test(s) && s.indexOf(".") < 0) {
        s = s.replace(",", ".");
    } else {
        s = s.replace(/,/g, "");
    }
    const n = Number(s);
    if (!isFinite(n)) {
        return null;
    }
    const out = pct ? n / 100 : n;
    return neg ? -out : out;
}

export function resolveRollup(r: Rollup, format?: string): Rollup {
    return r === "auto" ? (format && format.indexOf("%") >= 0 ? "avg" : "sum") : r;
}

export function roll(vals: (number | null)[], r: Rollup): number | null {
    const v = vals.filter((x): x is number => x !== null);
    if (!v.length || r === "none") {
        return null;
    }
    switch (r) {
        case "avg": return v.reduce((a, b) => a + b, 0) / v.length;
        case "max": return Math.max(...v);
        case "min": return Math.min(...v);
        default: return v.reduce((a, b) => a + b, 0);
    }
}

export function attainment(value: number | null, target: number | null, lowerIsBetter: boolean): number | null {
    if (value === null || target === null) {
        return null;
    }
    if (lowerIsBetter) {
        return value > 0 && target >= 0 ? target / value : null;
    }
    return target > 0 ? value / target : null;
}

/** Fills the measure fields of a node from its children (or from other nodes for the Others row). */
export function combine(into: Node, kids: Node[], cfg: ReadConfig): void {
    into.value = roll(kids.map(k => k.value), cfg.rollupValue);
    into.target = roll(kids.map(k => k.target), cfg.rollupTarget);
    into.extra = [0, 1, 2].map(i => roll(kids.map(k => k.extra[i]), cfg.rollupExtra[i] || "sum"));
    into.prior = cfg.priorMode === "rank" ? null : roll(kids.map(k => k.prior), cfg.rollupPrior);
    into.pct = attainment(into.value, into.target, cfg.lowerIsBetter);
}

export function newNode(key: string, name: string, depth: number, parent: Node | null): Node {
    return {
        key, name, depth, parent, children: [], rows: [], value: null, target: null, extra: [null, null, null], prior: null, pct: null,
        rank: null, priorRank: null, move: null, movePct: null, isLeaf: false, isOthers: false
    };
}

function mergeObjects(o: unknown): DataViewObjects | undefined {
    if (!o) {
        return undefined;
    }
    if (Array.isArray(o)) {
        const out: { [k: string]: unknown } = {};
        let any = false;
        for (const e of o) {
            if (e && typeof e === "object") {
                for (const k of Object.keys(e)) {
                    out[k] = Object.assign({}, out[k] as object, (e as { [k: string]: unknown })[k] as object);
                    any = true;
                }
            }
        }
        return any ? out as DataViewObjects : undefined;
    }
    return o as DataViewObjects;
}

function objColor(objects: DataViewObjects | undefined, objectName: string, prop: string): string | undefined {
    const o = objects && objects[objectName];
    const v = o ? (o as { [k: string]: unknown })[prop] as { solid?: { color?: string } } | undefined : undefined;
    return v && v.solid && v.solid.color ? v.solid.color : undefined;
}

function cellText(v: PrimitiveValue | undefined): string {
    if (v === null || v === undefined || v === "") {
        return "";
    }
    return v instanceof Date ? v.toLocaleDateString() : String(v);
}

interface Col { source: powerbi.DataViewMetadataColumn; values: PrimitiveValue[]; }

export function readTree(dataView: DataView | undefined, host: IVisualHost, cfgIn: ReadConfig): ReadResult {
    let cfg = cfgIn;
    const notes: string[] = [];
    const bound = new Set<string>();
    const empty = (diagnostic: string | null): ReadResult => ({
        roots: [], byDepth: [], all: [], levelNames: [], diagnostic, notes, bound, fields: { extra: [] }, rowIds: [], tipCols: [], rowCount: 0, cfg
    });
    const table = dataView && dataView.table;
    if (!table || !table.columns || !table.columns.length) {
        return empty(null);
    }
    const tableRows = table.rows || [];
    const all: { [role: string]: Col[] } = {};
    table.columns.forEach((c, j) => {
        const roles = c.roles || {};
        Object.keys(roles).forEach(r => {
            if (roles[r]) {
                bound.add(r);
                (all[r] = all[r] || []).push({ source: c, values: tableRows.map(row => row[j]) });
            }
        });
    });
    const bad = (diag: string): ReadResult => ({ ...empty(diag), bound });
    const levelCols = all.levels || [];
    if (!levelCols.length) {
        const have = Object.keys(all).map(r => ROLE_LABELS[r] || r);
        return bad("Add at least one field to Hierarchy levels, in order from the top level to the lowest (Region, Branch, Banker)." + (have.length ? " Bound so far: " + have.join(", ") + "." : ""));
    }
    const valueCol = (all.value || [])[0];
    if (!valueCol) {
        return bad("Add a field to Primary measure (a column or a DAX measure). Target, Extra measures and Prior are optional. Levels bound: " + levelCols.map(c => c.source.displayName).join(" / ") + ".");
    }
    if (!tableRows.length) {
        return bad("The fields are bound but the data returned no rows (check report and page filters).");
    }
    if ((all.value || []).length > 1) {
        notes.push(`Primary measure: only the first field (${valueCol.source.displayName}) is used.`);
    }
    const sample = (c: Col): string => {
        const bits = c.values.filter(v => v !== null && v !== undefined && v !== "").slice(0, 3).map(v => `"${String(v)}"`);
        return bits.length ? ` Example values: ${bits.join(", ")}.` : "";
    };
    const nums = (c: Col | undefined): (number | null)[] => c ? c.values.map(toNumber) : [];
    const readable = (c: Col): boolean => c.values.some(v => toNumber(v) !== null);
    const nonEmpty = (c: Col): boolean => c.values.some(v => v !== null && v !== undefined && v !== "");
    if (!readable(valueCol)) {
        return bad(`Primary measure values (${valueCol.source.displayName}) could not be read as numbers.` + sample(valueCol) + " Bind a numeric column or a DAX measure.");
    }
    let targetCol = (all.target || [])[0];
    if ((all.target || []).length > 1) {
        notes.push(`Target: only the first field (${targetCol.source.displayName}) is used.`);
    }
    if (targetCol && nonEmpty(targetCol) && !readable(targetCol)) {
        notes.push(`Target values (${targetCol.source.displayName}) are not numbers, so the target is ignored.` + sample(targetCol));
        targetCol = undefined as unknown as Col;
    }
    let priorCol = (all.prior || [])[0];
    if ((all.prior || []).length > 1) {
        notes.push(`Prior: only the first field (${priorCol.source.displayName}) is used.`);
    }
    if (priorCol && nonEmpty(priorCol) && !readable(priorCol)) {
        notes.push(`Prior values (${priorCol.source.displayName}) are not numbers, so movement is ignored.` + sample(priorCol));
        priorCol = undefined as unknown as Col;
    }
    const extraAll = all.extra || [];
    if (extraAll.length > 3) {
        notes.push(`Only the first 3 Extra measures are shown (${extraAll.slice(3).map(c => c.source.displayName).join(", ")} ignored).`);
    }
    const extraCols = extraAll.slice(0, 3).filter(c => {
        if (nonEmpty(c) && !readable(c)) {
            notes.push(`Extra measure ${c.source.displayName} is not numeric and is ignored.` + sample(c));
            return false;
        }
        return true;
    });
    levelCols.forEach(c => {
        if (c.source.isMeasure) {
            notes.push(`${c.source.displayName} is a measure used as a level; it is shown as text.`);
        }
    });
    if (levelCols.length > 6) {
        notes.push("More than 6 levels: only the first 6 are used.");
    }
    cfg = {
        ...cfgIn,
        rollupValue: resolveRollup(cfgIn.rollupValue, valueCol.source.format),
        rollupTarget: resolveRollup(cfgIn.rollupTarget, (targetCol || valueCol).source.format),
        rollupExtra: [0, 1, 2].map(i => resolveRollup(cfgIn.rollupExtra[i] || "auto", extraCols[i] && extraCols[i].source.format)),
        rollupPrior: resolveRollup(cfgIn.rollupPrior, (priorCol || valueCol).source.format)
    };
    const lc = levelCols.slice(0, 6);
    const L = lc.length;
    const valueNums = nums(valueCol);
    const targetNums = nums(targetCol);
    const priorNums = nums(priorCol);
    const extraNums = extraCols.map(nums);
    if (tableRows.length >= 30000) {
        notes.push("The data limit (30,000 rows) was reached; filter the report to see everything.");
    }

    const rowIds: (ISelectionId | undefined)[] = [];
    for (let i = 0; i < tableRows.length; i++) {
        try {
            rowIds.push(host.createSelectionIdBuilder().withTable(table, i).createSelectionId());
        } catch (e) {
            rowIds.push(undefined);
        }
    }

    // ---- build the tree ----
    const map = new Map<string, Node>();
    const byDepth: Node[][] = [];
    for (let d = 0; d < L; d++) {
        byDepth.push([]);
    }
    const roots: Node[] = [];
    let blanks = 0;
    for (let i = 0; i < tableRows.length; i++) {
        const path = lc.map(c => {
            const t = cellText(c.values[i]);
            if (!t) {
                blanks++;
            }
            return t || "(Blank)";
        });
        let parent: Node | null = null;
        for (let d = 0; d < L; d++) {
            const key = path.slice(0, d + 1).join(SEP);
            let node = map.get(key);
            if (!node) {
                node = newNode(key, path[d], d, parent);
                node.isLeaf = d === L - 1;
                map.set(key, node);
                byDepth[d].push(node);
                if (parent) {
                    parent.children.push(node);
                } else {
                    roots.push(node);
                }
            }
            node.rows.push(i);
            parent = node;
        }
    }
    if (blanks) {
        notes.push(`${blanks} blank level value(s) are shown as "(Blank)".`);
    }

    // ---- values: leaves from rows, parents from children ----
    let duplicates = 0;
    for (let d = L - 1; d >= 0; d--) {
        byDepth[d].forEach(n => {
            if (n.isLeaf) {
                if (n.rows.length > 1) {
                    duplicates++;
                }
                const pick = (arr: (number | null)[], r: Rollup): number | null => roll(n.rows.map(i => arr[i]), r);
                n.value = pick(valueNums, cfg.rollupValue);
                n.target = targetCol ? pick(targetNums, cfg.rollupTarget) : null;
                n.extra = [0, 1, 2].map(k => extraNums[k] ? pick(extraNums[k], cfg.rollupExtra[k] || "sum") : null);
                n.prior = priorCol ? pick(priorNums, cfg.rollupPrior) : null;
                n.pct = attainment(n.value, n.target, cfg.lowerIsBetter);
                const objs = mergeObjects((tableRows[n.rows[0]] as unknown as { objects?: unknown }).objects);
                n.barColor = objColor(objs, "colValue", "barColor");
                n.progressColor = objColor(objs, "targetColors", "progress");
            } else {
                combine(n, n.children, cfg);
                if (!targetCol) {
                    n.target = null;
                    n.pct = null;
                }
                if (!priorCol) {
                    n.prior = null;
                }
            }
        });
    }
    if (duplicates) {
        notes.push(`${duplicates} lowest-level member(s) appear on several rows; their values are combined with the column's Parent rows setting. Add a field to the levels to separate them.`);
    }

    const allNodes: Node[] = [];
    byDepth.forEach(l => l.forEach(n => allNodes.push(n)));
    const info = (c: Col | undefined): FieldInfo | undefined => c ? { name: c.source.displayName || "", format: c.source.format } : undefined;
    const tipCols = (all.tooltips || []).map(c => ({
        name: c.source.displayName || "", format: c.source.format, values: c.values,
        numeric: !!(c.source.type && c.source.type.numeric) || c.values.every(v => v === null || v === undefined || typeof v === "number")
    }));
    return {
        roots, byDepth, all: allNodes, levelNames: lc.map(c => c.source.displayName || ""), diagnostic: null, notes, bound,
        fields: { value: info(valueCol), target: info(targetCol), prior: info(priorCol), extra: extraCols.map(c => info(c) as FieldInfo) },
        rowIds, tipCols, rowCount: tableRows.length, cfg
    };
}
