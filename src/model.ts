/*
 *  Hierarchy Leaderboard by Abenathi - ranking, movement, sorting, Top N / Others, search and the visible row list.
 *  Pure functions over the tree built in data.ts (no DOM).
 */
"use strict";

import { Node, ReadResult, ReadConfig, PriorMode, combine, newNode } from "./data";

export interface RankOptions {
    scope: "parent" | "overall";
    rankBy: string;
    rankOrder: "asc" | "desc";
    priorMode: PriorMode;
}

export interface RowOptions {
    mode: "tree" | "flat";
    /** Zero-based depth of the flat list. */
    flatDepth: number;
    isExpanded: (n: Node) => boolean;
    query: string;
    topN: { on: boolean; n: number; others: boolean; label: string };
    sortBy: string;
    sortOrder: "asc" | "desc";
    maxRows: number;
    scope: "parent" | "overall";
}

export interface RowItem { node: Node; depth: number; hasKids: boolean; expanded: boolean; }
export interface RowsResult { rows: RowItem[]; total: number; cut: number; }

/** Value of a node for ranking / sorting. */
export function metric(n: Node, key: string): number | string | null {
    switch (key) {
        case "value": return n.value;
        case "pct": return n.pct;
        case "target": return n.target;
        case "extra1": return n.extra[0];
        case "extra2": return n.extra[1];
        case "extra3": return n.extra[2];
        case "prior": return n.prior;
        case "move": return n.move;
        case "name": return n.name;
        default: return n.value;
    }
}

function numMetric(n: Node, key: string): number | null {
    const v = metric(n, key);
    return typeof v === "number" ? v : null;
}

/** Competition ranking (1, 2, 2, 4). Rows without a value get no rank. */
function rankGroup(group: Node[], key: string, order: "asc" | "desc", set: (n: Node, r: number | null) => void): void {
    const withV = group.filter(n => numMetric(n, key) !== null);
    withV.sort((a, b) => order === "desc" ? (numMetric(b, key) as number) - (numMetric(a, key) as number) : (numMetric(a, key) as number) - (numMetric(b, key) as number));
    let last: number | null = null;
    let lastRank = 0;
    withV.forEach((n, i) => {
        const v = numMetric(n, key) as number;
        if (last === null || v !== last) {
            lastRank = i + 1;
            last = v;
        }
        set(n, lastRank);
    });
    group.forEach(n => {
        if (numMetric(n, key) === null) {
            set(n, null);
        }
    });
}

export function scopeGroups(res: ReadResult, depth: number, scope: "parent" | "overall"): Node[][] {
    if (scope === "overall" || depth === 0) {
        return [res.byDepth[depth] || []];
    }
    return (res.byDepth[depth - 1] || []).map(p => p.children);
}

/** Ranks every level in its scope and works out movement. Rank numbers always use the full data (not Top N / search). */
export function computeRanks(res: ReadResult, o: RankOptions): void {
    for (let d = 0; d < res.byDepth.length; d++) {
        const groups = scopeGroups(res, d, o.scope);
        groups.forEach(g => {
            rankGroup(g, o.rankBy, o.rankOrder, (n, r) => { n.rank = r; });
            if (o.priorMode === "valueRank") {
                rankGroup(g, "prior", o.rankOrder, (n, r) => { n.priorRank = r; });
            }
        });
    }
    res.all.forEach(n => {
        n.move = null;
        n.movePct = null;
        if (o.priorMode === "rank") {
            if (n.isLeaf && n.prior !== null && n.rank !== null) {
                n.move = n.prior - n.rank;
            }
        } else if (o.priorMode === "valueRank") {
            if (n.priorRank !== null && n.rank !== null) {
                n.move = n.priorRank - n.rank;
            }
        } else if (n.value !== null && n.prior !== null && n.prior !== 0) {
            n.movePct = (n.value - n.prior) / Math.abs(n.prior);
            n.move = o.rankOrder === "asc" ? -n.movePct : n.movePct;
        }
    });
}

export function sortNodes(list: Node[], key: string, dir: "asc" | "desc"): Node[] {
    const out = list.slice();
    const byName = (a: Node, b: Node): number => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    out.sort((a, b) => {
        if (key === "name") {
            return dir === "asc" ? byName(a, b) : byName(b, a);
        }
        if (key === "rank") {
            const ra = a.rank === null ? Infinity : a.rank;
            const rb = b.rank === null ? Infinity : b.rank;
            return ra === rb ? byName(a, b) : ra - rb;
        }
        const va = numMetric(a, key);
        const vb = numMetric(b, key);
        if (va === null || vb === null) {
            return va === vb ? byName(a, b) : va === null ? 1 : -1;
        }
        return va === vb ? byName(a, b) : dir === "desc" ? vb - va : va - vb;
    });
    return out;
}

function pathText(n: Node): string {
    const parts: string[] = [];
    let c: Node | null = n;
    while (c) {
        parts.unshift(c.name);
        c = c.parent;
    }
    return parts.join(" / ").toLowerCase();
}

export function buildRows(res: ReadResult, o: RowOptions, cfg: ReadConfig): RowsResult {
    const q = o.query.trim().toLowerCase();
    const rows: RowItem[] = [];
    let total = 0;
    const L = res.byDepth.length;
    const selfCache = new Map<string, boolean>();
    const selfMatch = (n: Node): boolean => {
        if (!q) {
            return true;
        }
        let v = selfCache.get(n.key);
        if (v === undefined) {
            v = (o.mode === "flat" ? pathText(n) : n.name.toLowerCase()).indexOf(q) >= 0;
            selfCache.set(n.key, v);
        }
        return v;
    };
    const descCache = new Map<string, boolean>();
    const descMatch = (n: Node): boolean => {
        let v = descCache.get(n.key);
        if (v === undefined) {
            v = n.children.some(c => selfMatch(c) || descMatch(c));
            descCache.set(n.key, v);
        }
        return v;
    };
    const makeOthers = (rest: Node[], parent: Node | null, depth: number): Node => {
        const n = newNode("others" + "\u001f" + (parent ? parent.key : "root") + "\u001f" + depth, o.topN.label || "Others", depth, parent);
        n.isOthers = true;
        n.isLeaf = depth === L - 1;
        rest.forEach(r => r.rows.forEach(i => n.rows.push(i)));
        combine(n, rest, cfg);
        return n;
    };
    /** Top N by rank, Others last, shown in the chosen sort order. */
    const arrange = (group: Node[], parent: Node | null, depth: number): Node[] => {
        let kept = group;
        let others: Node | null = null;
        if (o.topN.on && !q && group.length > o.topN.n) {
            const ranked = sortNodes(group, "rank", "asc");
            kept = ranked.slice(0, o.topN.n);
            if (o.topN.others) {
                others = makeOthers(ranked.slice(o.topN.n), parent, depth);
            }
        }
        const sorted = sortNodes(kept, o.sortBy, o.sortOrder);
        if (others) {
            sorted.push(others);
        }
        return sorted;
    };
    const push = (n: Node, depth: number, hasKids: boolean, expanded: boolean): void => {
        total++;
        if (rows.length < o.maxRows) {
            rows.push({ node: n, depth, hasKids, expanded });
        }
    };

    if (o.mode === "flat") {
        const fd = Math.max(0, Math.min(L - 1, o.flatDepth));
        const emit = (list: Node[]): void => {
            list.forEach(n => {
                if (n.isOthers || selfMatch(n)) {
                    push(n, 0, false, false);
                }
            });
        };
        if (o.scope === "overall") {
            emit(arrange(res.byDepth[fd] || [], null, fd));
        } else {
            const visit = (group: Node[], parent: Node | null, depth: number): void => {
                const ordered = arrange(group, parent, depth);
                if (depth === fd) {
                    emit(ordered);
                } else {
                    ordered.forEach(n => visit(n.children, n, depth + 1));
                }
            };
            visit(res.roots, null, 0);
        }
    } else {
        const walk = (group: Node[], parent: Node | null, depth: number, anc: boolean): void => {
            arrange(group, parent, depth).forEach(n => {
                const sm = !n.isOthers && selfMatch(n);
                const dm = !n.isOthers && descMatch(n);
                if (q && !anc && !sm && !dm && !n.isOthers) {
                    return;
                }
                const hasKids = n.children.length > 0;
                const open = hasKids && ((!!q && dm && !anc) || o.isExpanded(n));
                push(n, depth, hasKids, open);
                if (open) {
                    walk(n.children, n, depth + 1, anc || (!!q && sm));
                }
            });
        };
        walk(res.roots, null, 0, false);
    }
    return { rows, total, cut: Math.max(0, total - rows.length) };
}
