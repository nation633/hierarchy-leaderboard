/*
 *  Value / label formatting. Uses each field's own Power BI format string (currency, %, decimals, dates)
 *  through the Power BI value formatter; display units and decimals can override it.
 */
"use strict";

import { valueFormatter } from "powerbi-visuals-utils-formattingutils";
type IValueFormatter = ReturnType<typeof valueFormatter.create>;

export type Unit = "auto" | "none" | "K" | "M" | "B" | "T";

const GENERIC = "#,0.##";
export const MINUS = "-";

export function isPercentFormat(f?: string): boolean { return !!f && f.indexOf("%") >= 0; }

export class Formatter {
    private cache = new Map<string, IValueFormatter>();
    constructor(private locale: string) { }

    private get(key: string, make: () => IValueFormatter): IValueFormatter {
        let f = this.cache.get(key);
        if (!f) { f = make(); this.cache.set(key, f); }
        return f;
    }
    private plain(format: string): IValueFormatter {
        return this.get("p|" + format, () => valueFormatter.create({ format, cultureSelector: this.locale, allowFormatBeautification: false }));
    }
    private safe(fn: () => string, fallback: string): string {
        try { const s = fn(); return s === undefined || s === null ? fallback : s; } catch (e) { return fallback; }
    }

    /** Full-precision text (tooltips): the field's own format string. */
    full(v: number | null, format?: string): string {
        if (v === null || v === undefined) return "(Blank)";
        return this.safe(() => this.plain(format || GENERIC).format(v), String(v));
    }

    /** Display text with units / decimals. `ref` picks the unit in "auto" (largest magnitude on the card). decimals < 0 = automatic. */
    value(v: number, format: string | undefined, unit: Unit, ref: number, decimals: number): string {
        if (isPercentFormat(format)) {
            if (decimals >= 0) {
                return this.safe(() => this.plain("0" + (decimals > 0 ? "." + "0".repeat(decimals) : "") + "%").format(v), String(v));
            }
            return this.full(v, format);
        }
        const fmt = format || "#,0";
        let scale = 0;
        if (unit === "auto") { const a = Math.abs(ref); scale = a >= 1e12 ? 1e12 : a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : a >= 1e4 ? 1e3 : 0; }
        else if (unit === "K") scale = 1e3; else if (unit === "M") scale = 1e6; else if (unit === "B") scale = 1e9; else if (unit === "T") scale = 1e12;
        if (v === 0) scale = 0;
        const auto = decimals < 0;
        if (scale === 0) {
            if (auto) return this.full(v, format);
            return this.safe(() => this.plain(withDecimals(fmt, decimals)).format(v), String(v));
        }
        const key = `u|${fmt}|${scale}|${decimals}`;
        const text = this.safe(() => this.get(key, () => valueFormatter.create({ format: fmt, value: scale, cultureSelector: this.locale, precision: auto ? 1 : decimals })).format(v), String(v));
        return text;
    }

    /** Variance text with a sign: "+1.2M" / "-300". */
    signed(v: number, format: string | undefined, unit: Unit, ref: number, decimals: number, showSign: boolean): string {
        const body = isPercentFormat(format)
            ? this.safe(() => this.plain("0" + (decimals !== 0 ? "." + "0".repeat(decimals < 0 ? 1 : decimals) : "")).format(Math.abs(v) * 100), String(Math.abs(v) * 100)) + " pp"
            : this.value(Math.abs(v), format, unit, ref, decimals);
        if (!showSign) return body;
        return (v > 0 ? "+" : v < 0 ? MINUS : "") + body;
    }

    /** Fraction as percent text: 0.0842 -> "8.4%" ("+8.4%" when signed). */
    percent(frac: number, decimals: number, showSign: boolean): string {
        const body = this.safe(() => this.plain("0" + (decimals > 0 ? "." + "0".repeat(decimals) : "") + "%").format(Math.abs(frac)), String(Math.abs(frac) * 100) + "%");
        if (!showSign) return body;
        const zero = Math.round(Math.abs(frac) * Math.pow(10, decimals + 2)) === 0;
        return (frac > 0 && !zero ? "+" : frac < 0 && !zero ? MINUS : "") + body;
    }

    date(ts: number, format: string): string {
        const d = new Date(ts);
        return this.safe(() => valueFormatter.format(d, format, false, this.locale), d.toLocaleDateString());
    }

    /** Tooltip text for any cell. */
    cell(v: unknown, format?: string): string {
        if (v === null || v === undefined || v === "") return "(Blank)";
        if (v instanceof Date) return this.safe(() => valueFormatter.format(v, format || "d", false, this.locale), v.toLocaleDateString());
        if (typeof v === "number") return this.full(v, format);
        return String(v);
    }
}

/** Replaces the decimal section of a numeric format string with exactly `decimals` digits (keeps prefixes / suffixes). */
function withDecimals(fmt: string, decimals: number): string {
    const m = /([#0,]*[#0])(\.[#0]*)?/.exec(fmt);
    if (!m) return fmt;
    const rep = m[1] + (decimals > 0 ? "." + "0".repeat(decimals) : "");
    return fmt.slice(0, m.index) + rep + fmt.slice(m.index + m[0].length);
}
