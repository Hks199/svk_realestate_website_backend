import ExcelJS from "exceljs";
import {
  ESTIMATE_DISCLAIMER,
  ESTIMATOR_LIMITS,
  MATERIAL_ID_PATTERN,
  PACKAGE_ID_PATTERN,
} from "../constants/index.js";
import { stripTags } from "../middlewares/sanitize.middleware.js";
import type {
  IEstimatorMaterial,
  IEstimatorPackage,
  IExtraCharge,
  IScopeItem,
  ITermGroup,
} from "../models/index.js";
import { slugify } from "../utils/helpers.js";

/**
 * Reads and writes the estimator Excel file (Sunvika_Estimator_Developer_File.xlsx).
 *
 * Sheets are found by name and columns by their header text, so the file keeps
 * importing when columns are reordered or extra columns / sheets are added.
 * Every problem is reported with its sheet and row number; nothing is saved
 * while any error remains (see estimator.service.ts importWorkbook).
 */

export type ParsedPackage = Omit<IEstimatorPackage, "createdAt" | "updatedAt" | "updatedBy" | "isPublished">;

export interface ImportIssue {
  sheet: string;
  row?: number;
  message: string;
}

export interface ParsedWorkbook {
  packages: ParsedPackage[];
  /** Undefined when the sheet is not in the file: the current values are kept. */
  extraCharges?: IExtraCharge[];
  termGroups?: ITermGroup[];
  disclaimer?: string;
  quoteValidityDays?: number;
  sheets: string[];
  errors: ImportIssue[];
  warnings: ImportIssue[];
}

export const SHEETS = {
  packages: "12 Packages",
  options: "Options Data",
  scope: "Scope Data",
  extras: "Extra Charges",
  terms: "Terms",
  readme: "README",
} as const;

/* ───────────── Cell helpers ───────────── */

const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

type Scalar = string | number | null;

/** Plain value of a cell: formula results, rich text and hyperlinks are unwrapped. */
function scalar(v: ExcelJS.CellValue | undefined): Scalar {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") {
    const t = stripTags(v.replace(/\r\n?/g, "\n")).trim();
    return t === "" ? null : t;
  }
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("error" in v) return null;
    if ("result" in v) return scalar(v.result as ExcelJS.CellValue);
    if ("richText" in v) return scalar(v.richText.map((r) => r.text).join(""));
    if ("text" in v) return scalar(String(v.text));
    if ("sharedFormula" in v) return null;
  }
  return null;
}

const asText = (v: Scalar | undefined) => (v === null || v === undefined ? undefined : String(v));

/** Accepts 1400, "1400", "1,400", "₹ 1,400", "+ ₹18". Returns null for text like "On quote". */
function asNumber(v: Scalar | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const cleaned = v.replace(/[₹,\s+]|rs\.?/gi, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

function findSheet(wb: ExcelJS.Workbook, name: string) {
  const want = norm(name);
  return (
    wb.worksheets.find((w) => norm(w.name) === want) ??
    // "Packages" for "12 Packages", "Options" for "Options Data"…
    wb.worksheets.find((w) => norm(w.name).includes(want.replace(/^\d+|data$/g, "")))
  );
}

type Matcher = { exact?: string[]; prefix?: string[] };

/**
 * Finds the header row (within the first 25 rows) that contains every required column
 * and returns the column number of each field.
 */
function findHeader<K extends string>(
  ws: ExcelJS.Worksheet,
  fields: Record<K, Matcher>,
  required: NoInfer<K>[],
): { row: number; col: Partial<Record<K, number>> } | null {
  const last = Math.min(ws.rowCount, 25);
  for (let r = 1; r <= last; r++) {
    const row = ws.getRow(r);
    const col: Partial<Record<K, number>> = {};
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      const h = norm(scalar(cell.value));
      if (!h) return;
      for (const [key, m] of Object.entries(fields) as [K, Matcher][]) {
        if (col[key]) continue;
        if (m.exact?.includes(h) || m.prefix?.some((p) => h.startsWith(p))) {
          col[key] = c;
          break;
        }
      }
    });
    if (required.every((k) => col[k])) return { row: r, col };
  }
  return null;
}

/** Values of one row by field. A column the sheet does not have reads as null. */
function readRow<K extends string>(row: ExcelJS.Row, col: Partial<Record<K, number>>) {
  const out = {} as Record<K, Scalar>;
  for (const [k, c] of Object.entries(col) as [K, number][]) out[k] = scalar(row.getCell(c).value);
  return out;
}

const isBlank = (o: Record<string, Scalar>) => Object.values(o).every((v) => v === null);

/* ───────────── Parser ───────────── */

export async function parseWorkbook(buffer: Buffer): Promise<ParsedWorkbook> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    return {
      packages: [],
      sheets: [],
      errors: [{ sheet: "File", message: "This file could not be read. Save it as an Excel workbook (.xlsx) and try again." }],
      warnings: [],
    };
  }

  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const err = (sheet: string, message: string, row?: number) => {
    if (errors.length < 200) errors.push({ sheet, row, message });
  };
  const warn = (sheet: string, message: string, row?: number) => {
    if (warnings.length < 200) warnings.push({ sheet, row, message });
  };
  const out: ParsedWorkbook = { packages: [], sheets: wb.worksheets.map((w) => w.name), errors, warnings };

  /* 1. Packages ───────────────────────────────────────────── */
  const pkgSheet = findSheet(wb, SHEETS.packages);
  if (!pkgSheet) {
    err(SHEETS.packages, `Sheet "${SHEETS.packages}" was not found. It lists each package with its rate.`);
    return out;
  }
  const pkgHead = findHeader(
    pkgSheet,
    {
      packageId: { exact: ["packageid", "id"] },
      category: { exact: ["category"] },
      tier: { exact: ["package", "tier", "level"] },
      name: { exact: ["nameonwebsite", "name", "packagename", "websitename"] },
      rate: { prefix: ["rate", "baserate"] },
      tagline: { prefix: ["tagline"] },
      bestFor: { exact: ["bestfor"] },
    },
    ["packageId", "category", "tier", "rate"],
  );
  if (!pkgHead) {
    err(pkgSheet.name, "Header row not found. It needs the columns Package ID, Category, Package and Rate.");
    return out;
  }

  const byId = new Map<string, ParsedPackage>();
  const categoryOrder = new Map<string, number>();
  for (let r = pkgHead.row + 1; r <= pkgSheet.rowCount; r++) {
    const v = readRow(pkgSheet.getRow(r), pkgHead.col);
    if (isBlank(v)) {
      if (byId.size) break; // the table ends at the first empty row (notes may follow)
      continue;
    }
    const id = asText(v.packageId)?.toUpperCase();
    if (!id || !PACKAGE_ID_PATTERN.test(id)) {
      err(pkgSheet.name, `"${asText(v.packageId) ?? ""}" is not a valid package ID (e.g. G-B, GF-S, V-P)`, r);
      continue;
    }
    if (byId.has(id)) {
      err(pkgSheet.name, `Package ${id} is listed twice`, r);
      continue;
    }
    const rate = asNumber(v.rate);
    if (rate === null || rate <= 0 || rate > ESTIMATOR_LIMITS.maxRate) {
      err(pkgSheet.name, `${id}: rate must be a number above 0`, r);
      continue;
    }
    const category = asText(v.category);
    const tier = asText(v.tier);
    if (!category || !tier) {
      err(pkgSheet.name, `${id}: category and package (Basic, Standard…) are required`, r);
      continue;
    }
    const name = asText(v.name) ?? `${category} - ${tier}`;
    // "Grey + Finish - Basic" → "Grey + Finish": the short name used by "Applies to" columns.
    const parts = name.split(/\s+-\s+/);
    const categoryLabel =
      parts.length > 1 && norm(parts.at(-1)) === norm(tier) ? parts.slice(0, -1).join(" - ") : category;
    if (!categoryOrder.has(category)) categoryOrder.set(category, categoryOrder.size);
    if (!Number.isInteger(rate)) warn(pkgSheet.name, `${id}: rate ${rate} is not a whole number of rupees`, r);

    byId.set(id, {
      packageId: id,
      category,
      categoryLabel,
      categoryKey: slugify(categoryLabel),
      categoryOrder: categoryOrder.get(category)!,
      tier,
      name,
      rate,
      tagline: asText(v.tagline),
      bestFor: asText(v.bestFor),
      order: byId.size,
      materials: [],
      scope: [],
    });
  }
  if (byId.size === 0 && !errors.length) err(pkgSheet.name, "No packages found below the header row");
  if (byId.size > ESTIMATOR_LIMITS.packages) err(pkgSheet.name, `At most ${ESTIMATOR_LIMITS.packages} packages are allowed`);

  /* 2. Options ────────────────────────────────────────────── */
  const optSheet = findSheet(wb, SHEETS.options);
  if (!optSheet) {
    warn(SHEETS.options, `Sheet "${SHEETS.options}" was not found, so packages have no material choices`);
  } else {
    const head = findHeader(
      optSheet,
      {
        packageId: { exact: ["packageid"] },
        baseRate: { exact: ["baserate"] },
        section: { exact: ["section"] },
        materialId: { exact: ["materialid"] },
        materialName: { exact: ["materialname", "material"] },
        optionNo: { exact: ["optionno", "optionnumber", "option"] },
        code: { exact: ["optioncode", "code"] },
        optionName: { exact: ["optionname"] },
        specification: { exact: ["specification", "spec"] },
        extra: { exact: ["extrapersqft", "extra", "extrarate"] },
      },
      ["packageId", "materialId", "optionNo", "optionName", "extra"],
    );
    if (!head) {
      err(optSheet.name, "Header row not found. It needs package_id, material_id, option_no, option_name and extra_per_sqft.");
    } else {
      const materials = new Map<string, Map<string, IEstimatorMaterial>>();
      const rateChecked = new Set<string>();
      for (let r = head.row + 1; r <= optSheet.rowCount; r++) {
        const v = readRow(optSheet.getRow(r), head.col);
        if (isBlank(v)) continue;
        const pid = asText(v.packageId)?.toUpperCase() ?? "";
        const pkg = byId.get(pid);
        if (!pkg) {
          err(optSheet.name, `Package "${pid}" is not in the ${pkgSheet.name} sheet`, r);
          continue;
        }
        const mid = asText(v.materialId)?.toUpperCase() ?? "";
        if (!MATERIAL_ID_PATTERN.test(mid)) {
          err(optSheet.name, `"${mid}" is not a valid material ID (capital letters and digits, e.g. TMT)`, r);
          continue;
        }
        const optionNo = asNumber(v.optionNo);
        if (optionNo === null || !Number.isInteger(optionNo) || optionNo < 1 || optionNo > 99) {
          err(optSheet.name, `${pid} ${mid}: option number must be a whole number from 1`, r);
          continue;
        }
        const extra = asNumber(v.extra);
        if (extra === null || extra < 0 || extra > ESTIMATOR_LIMITS.maxRate) {
          err(optSheet.name, `${pid} ${mid} option ${optionNo}: extra per sq ft must be 0 or more`, r);
          continue;
        }
        const optionName = asText(v.optionName);
        if (!optionName) {
          err(optSheet.name, `${pid} ${mid} option ${optionNo}: option name is empty`, r);
          continue;
        }
        const base = asNumber(v.baseRate);
        if (base !== null && base !== pkg.rate && !rateChecked.has(pid)) {
          rateChecked.add(pid);
          warn(optSheet.name, `${pid}: base_rate here is ${base}, the package rate is ${pkg.rate}. The package rate is used.`, r);
        }

        const mats = materials.get(pid) ?? new Map<string, IEstimatorMaterial>();
        materials.set(pid, mats);
        let mat = mats.get(mid);
        const materialName = asText(v.materialName) ?? mid;
        const section = asText(v.section) ?? "General";
        if (!mat) {
          mat = { materialId: mid, name: materialName, section, options: [] };
          mats.set(mid, mat);
        } else if (mat.name !== materialName) {
          warn(optSheet.name, `${pid} ${mid}: material name "${materialName}" differs from "${mat.name}"; the first is used`, r);
        }
        if (mat.options.some((o) => o.optionNo === optionNo)) {
          err(optSheet.name, `${pid} ${mid}: option ${optionNo} is listed twice`, r);
          continue;
        }
        if (!Number.isInteger(extra)) warn(optSheet.name, `${pid} ${mid} option ${optionNo}: extra ${extra} is not a whole number`, r);
        mat.options.push({
          optionNo,
          code: asText(v.code) ?? `${mid}-${optionNo}`,
          name: optionName,
          specification: asText(v.specification),
          extra,
        });
      }

      for (const [pid, mats] of materials) {
        const pkg = byId.get(pid)!;
        if (mats.size > ESTIMATOR_LIMITS.materialsPerPackage) {
          err(optSheet.name, `${pid}: at most ${ESTIMATOR_LIMITS.materialsPerPackage} materials per package`);
        }
        for (const mat of mats.values()) {
          mat.options.sort((a, b) => a.optionNo - b.optionNo);
          const first = mat.options[0]!;
          if (first.optionNo !== 1) err(optSheet.name, `${pid} ${mat.materialId}: option 1 (the included option) is missing`);
          else if (first.extra !== 0) {
            err(optSheet.name, `${pid} ${mat.materialId}: option 1 is the included option, so its extra must be 0 (found ${first.extra})`);
          }
          if (mat.options.length > ESTIMATOR_LIMITS.optionsPerMaterial) {
            err(optSheet.name, `${pid} ${mat.materialId}: at most ${ESTIMATOR_LIMITS.optionsPerMaterial} options per material`);
          }
          if (mat.options.length === 1) warn(optSheet.name, `${pid} ${mat.materialId}: only one option, so the customer has nothing to choose`);
        }
        pkg.materials = [...mats.values()];
      }
      for (const pkg of byId.values()) {
        if (!pkg.materials.length) warn(optSheet.name, `${pkg.packageId} has no material options`);
      }
    }
  }

  /* 3. Scope ──────────────────────────────────────────────── */
  const scopeSheet = findSheet(wb, SHEETS.scope);
  if (!scopeSheet) {
    warn(SHEETS.scope, `Sheet "${SHEETS.scope}" was not found, so packages have no "what is included" list`);
  } else {
    const head = findHeader(
      scopeSheet,
      {
        scopeId: { exact: ["scopeid"] },
        packageId: { exact: ["packageid"] },
        order: { exact: ["sortorder", "order"] },
        section: { exact: ["section"] },
        item: { exact: ["item"] },
        description: { exact: ["description"] },
        includedText: { exact: ["includedtext", "included", "whatisincluded"] },
        note: { exact: ["note", "notes"] },
        materialId: { exact: ["materialid"] },
      },
      ["packageId", "section", "item"],
    );
    if (!head) {
      err(scopeSheet.name, "Header row not found. It needs package_id, section and item.");
    } else {
      const rows = new Map<string, (IScopeItem & { sort: number })[]>();
      for (let r = head.row + 1; r <= scopeSheet.rowCount; r++) {
        const v = readRow(scopeSheet.getRow(r), head.col);
        if (isBlank(v)) continue;
        const pid = asText(v.packageId)?.toUpperCase() ?? "";
        const pkg = byId.get(pid);
        if (!pkg) {
          err(scopeSheet.name, `Package "${pid}" is not in the ${pkgSheet.name} sheet`, r);
          continue;
        }
        const section = asText(v.section);
        const item = asText(v.item);
        if (!section || !item) {
          err(scopeSheet.name, `${pid}: section and item are required`, r);
          continue;
        }
        let materialId = asText(v.materialId)?.toUpperCase();
        if (materialId && !pkg.materials.some((m) => m.materialId === materialId)) {
          warn(scopeSheet.name, `${pid} "${item}": material ${materialId} has no options in this package, so the link is dropped`, r);
          materialId = undefined;
        }
        const list = rows.get(pid) ?? [];
        rows.set(pid, list);
        list.push({
          scopeId: asText(v.scopeId),
          section,
          item,
          description: asText(v.description),
          includedText: asText(v.includedText),
          note: asText(v.note),
          materialId,
          sort: asNumber(v.order) ?? list.length + 1,
        });
      }
      for (const [pid, list] of rows) {
        if (list.length > ESTIMATOR_LIMITS.scopePerPackage) {
          err(scopeSheet.name, `${pid}: at most ${ESTIMATOR_LIMITS.scopePerPackage} scope items per package`);
        }
        byId.get(pid)!.scope = list.sort((a, b) => a.sort - b.sort).map(({ sort: _sort, ...rest }) => rest);
      }
    }
  }

  const labels = [...new Set([...byId.values()].map((p) => p.categoryLabel))];

  /* 4. Extra charges ──────────────────────────────────────── */
  const extraSheet = findSheet(wb, SHEETS.extras);
  if (extraSheet) {
    const head = findHeader(
      extraSheet,
      {
        work: { exact: ["work", "item", "charge"] },
        detail: { exact: ["detail", "details", "description"] },
        unit: { exact: ["unit"] },
        rate: { prefix: ["rate"] },
        appliesTo: { exact: ["appliesto", "packages"] },
      },
      ["work", "rate"],
    );
    if (!head) err(extraSheet.name, "Header row not found. It needs the columns Work and Rate.");
    else {
      const list: IExtraCharge[] = [];
      for (let r = head.row + 1; r <= extraSheet.rowCount; r++) {
        const v = readRow(extraSheet.getRow(r), head.col);
        if (isBlank(v)) continue;
        const work = asText(v.work);
        if (!work) {
          err(extraSheet.name, "Work is empty", r);
          continue;
        }
        const rate = asNumber(v.rate);
        const unit = asText(v.unit);
        const appliesTo = matchLabels(asText(v.appliesTo) ?? "", labels, true);
        for (const a of appliesTo.unknown) warn(extraSheet.name, `"${work}": "${a}" is not a package category`, r);
        list.push({
          work,
          detail: asText(v.detail),
          unit: unit && unit !== "-" ? unit : undefined,
          rate: rate !== null && rate >= 0 ? rate : null,
          rateText: rate === null ? (asText(v.rate) ?? "On quote") : undefined,
          appliesTo: appliesTo.found,
        });
      }
      if (list.length > ESTIMATOR_LIMITS.extraCharges) err(extraSheet.name, `At most ${ESTIMATOR_LIMITS.extraCharges} extra charges`);
      out.extraCharges = list;
    }
  }

  /* 5. Terms: a row with text only in column A starts a group, rows with A and B are its terms. */
  const termSheet = findSheet(wb, SHEETS.terms);
  if (termSheet) {
    const groups: ITermGroup[] = [];
    let current: ITermGroup | null = null;
    termSheet.eachRow({ includeEmpty: false }, (row) => {
      const a = asText(scalar(row.getCell(1).value));
      const b = asText(scalar(row.getCell(2).value));
      if (a && !b) {
        current = { title: a, appliesTo: matchLabels(a, labels, false).found, items: [] };
        groups.push(current);
      } else if (a && b) {
        if (!current) {
          current = { title: "Terms and conditions", appliesTo: [], items: [] };
          groups.push(current);
        }
        current.items.push({ title: a, text: b });
      }
    });
    // Title and instruction lines become empty groups: drop them.
    out.termGroups = groups.filter((g) => g.items.length > 0);
    if (!out.termGroups.length) warn(termSheet.name, "No terms found (term in column A, its text in column B)");
    const validity = out.termGroups
      .flatMap((g) => g.items)
      .find((t) => /validity/i.test(t.title))
      ?.text.match(/(\d+)\s*days?/i);
    if (validity) out.quoteValidityDays = Math.min(365, Number(validity[1]));
  }

  /* 6. README: the required wording of the estimate label. */
  const readme = findSheet(wb, SHEETS.readme);
  if (readme) {
    readme.eachRow({ includeEmpty: false }, (row) => {
      const cells = (row.values as ExcelJS.CellValue[]).map((c) => asText(scalar(c)) ?? "");
      if (cells.some((c) => /estimate label/i.test(c))) {
        const quoted = cells.join(" ").match(/['‘"“]([^'’"”]{10,})['’"”]/);
        if (quoted?.[1]) out.disclaimer = quoted[1].trim();
      }
    });
  }

  out.packages = [...byId.values()];
  return out;
}

/**
 * Finds category labels in text such as "Grey, Finish and Grey + Finish packages".
 * Longest labels are matched first, so "Grey + Finish" does not also count as "Grey".
 */
function matchLabels(textIn: string, labels: string[], reportUnknown: boolean) {
  let rest = ` ${textIn.toLowerCase()} `;
  const found: string[] = [];
  if (/^\s*(all|all packages|-)?\s*$/i.test(textIn)) return { found, unknown: [] as string[] };
  for (const label of [...labels].sort((a, b) => b.length - a.length)) {
    const l = label.toLowerCase();
    const re = new RegExp(`(^|[^a-z])${l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[^a-z]|$)`);
    if (re.test(rest)) {
      found.push(label);
      rest = rest.replace(re, "$1 ");
    }
  }
  const unknown = reportUnknown
    ? rest
        .split(/,|\band\b/)
        .map((s) => s.trim())
        .filter((s) => s && !/^(packages?|all)$/i.test(s))
    : [];
  return { found: labels.filter((l) => found.includes(l)), unknown };
}

/* ───────────── Writer: same layout, so an exported file can be edited and imported again ───────────── */

export interface ExportInput {
  packages: Pick<
    IEstimatorPackage,
    "packageId" | "category" | "tier" | "name" | "rate" | "tagline" | "bestFor" | "materials" | "scope"
  >[];
  extraCharges: IExtraCharge[];
  termGroups: ITermGroup[];
  disclaimer?: string;
}

const NAVY = "FF0B1F4D";

function titled(ws: ExcelJS.Worksheet, title: string, subtitle: string, header: string[], widths: number[]) {
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: NAVY } };
  ws.getCell("A2").value = subtitle;
  ws.getCell("A2").font = { italic: true, color: { argb: "FF6B7280" } };
  const h = ws.getRow(4);
  h.values = header;
  h.font = { bold: true, color: { argb: "FFFFFFFF" } };
  h.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: 4 }];
}

const label = (extra: number, optionNo: number) =>
  optionNo === 1 ? "Included" : extra === 0 ? "Same rate" : `+ ₹${extra.toLocaleString("en-IN")} per sq ft`;

export async function buildWorkbook(data: ExportInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sunvika admin panel";
  wb.created = new Date();

  const readme = wb.addWorksheet(SHEETS.readme);
  readme.getColumn(1).width = 26;
  readme.getColumn(2).width = 110;
  readme.addRows([
    ["Sunvika Package Estimator", "Exported from the admin panel. Edit and import it again in Admin → Estimator → Import Excel."],
    [],
    ["Final rate per sq ft", "base rate + sum of extra_per_sqft for every selected option"],
    ["Total estimate", "Final rate per sq ft x built-up area"],
    ["Option 1", "Always the included option: its extra_per_sqft must be 0"],
    ["Keys", "package_id and material_id are the keys. Keep them stable; change names and rates freely."],
    ["Estimate label", `Show: '${data.disclaimer ?? ESTIMATE_DISCLAIMER}'`],
    ["Columns not read", "record_id, category, tier, package_name, is_included, new_rate_per_sqft and display_label are filled for reading only."],
  ]);
  readme.getColumn(1).font = { bold: true };

  const pk = wb.addWorksheet(SHEETS.packages);
  titled(pk, "Packages", "Base rate per sq ft of built-up area. package_id is the key used in every other sheet.",
    ["Package ID", "Category", "Package", "Name on website", "Rate (₹ per sq ft)", "Tagline", "Best for"],
    [12, 20, 12, 26, 18, 28, 50]);
  for (const p of data.packages) pk.addRow([p.packageId, p.category, p.tier, p.name, p.rate, p.tagline ?? "", p.bestFor ?? ""]);

  const op = wb.addWorksheet(SHEETS.options);
  titled(op, "Options Data", "One row per option. option_no 1 is always the included option.",
    ["record_id", "package_id", "category", "tier", "package_name", "base_rate", "section", "material_id", "material_name",
      "option_no", "option_code", "option_name", "specification", "is_included", "extra_per_sqft", "new_rate_per_sqft", "display_label"],
    [18, 10, 16, 10, 22, 10, 20, 11, 28, 9, 12, 40, 50, 10, 13, 15, 22]);
  for (const p of data.packages) {
    for (const m of p.materials) {
      for (const o of m.options) {
        op.addRow([
          `${p.packageId}-${m.materialId}-${o.optionNo}`, p.packageId, p.category, p.tier, p.name, p.rate, m.section,
          m.materialId, m.name, o.optionNo, o.code, o.name, o.specification ?? "", o.optionNo === 1 ? "YES" : "NO",
          o.extra, p.rate + o.extra, label(o.extra, o.optionNo),
        ]);
      }
    }
  }

  const sc = wb.addWorksheet(SHEETS.scope);
  titled(sc, "Scope Data", "One row per package and item, for the 'What is included' section.",
    ["scope_id", "package_id", "sort_order", "section", "item", "description", "included_text", "note", "material_id"],
    [12, 10, 10, 20, 28, 60, 50, 36, 11]);
  for (const p of data.packages) {
    p.scope.forEach((s, i) =>
      sc.addRow([s.scopeId ?? `${p.packageId}-S${String(i + 1).padStart(2, "0")}`, p.packageId, i + 1, s.section, s.item,
        s.description ?? "", s.includedText ?? "", s.note ?? "", s.materialId ?? ""]),
    );
  }
  sc.getColumn(7).alignment = { wrapText: true, vertical: "top" };

  const ex = wb.addWorksheet(SHEETS.extras);
  titled(ex, "Extra Charges", "Work outside the package rate. Shown below the estimate; never added to the total.",
    ["Work", "Detail", "Unit", "Rate (₹)", "Applies to"], [40, 50, 10, 12, 34]);
  for (const e of data.extraCharges) {
    ex.addRow([e.work, e.detail ?? "", e.unit ?? "-", e.rate ?? e.rateText ?? "On quote", e.appliesTo.join(", ") || "All"]);
  }

  const tm = wb.addWorksheet(SHEETS.terms);
  tm.getColumn(1).width = 40;
  tm.getColumn(2).width = 100;
  tm.getCell("A1").value = "Terms and Conditions";
  tm.getCell("A1").font = { bold: true, size: 14, color: { argb: NAVY } };
  for (const g of data.termGroups) {
    tm.addRow([]);
    const h = tm.addRow([g.title]);
    h.font = { bold: true, color: { argb: NAVY } };
    for (const t of g.items) tm.addRow([t.title, t.text]);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
