import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEMO_PETITION_ID,
  DEMO_PETITION_2_ID,
  DEMO_SEED_VERSION,
  DEMO_USER_ID,
} from "./constants";

type Row = Record<string, unknown>;

interface DemoData {
  seedVersion?: number;
  tables: Record<string, Row[]>;
  /** Legacy: files were once kept here as base64; they now live in FILES_DIR. */
  files: Record<string, string>;
}

// Tests point ELPIS_DEMO_DIR at a temporary folder so they never touch your demo data.
const DATA_DIR = process.env.ELPIS_DEMO_DIR || join(process.cwd(), ".data");
const DATA_FILE = join(DATA_DIR, "demo-store.json");
// Uploaded and generated PDFs, one file each, so saving a row never rewrites them.
const FILES_DIR = join(DATA_DIR, "files");

function filePath(path: string): string {
  return join(FILES_DIR, encodeURIComponent(path));
}

function writeAtomic(target: string, data: string | Uint8Array): void {
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;

  writeFileSync(temp, data);
  renameSync(temp, target);
}

/** Move files kept inside the JSON (older stores) out to FILES_DIR. */
function moveFilesOut(data: DemoData): boolean {
  const entries = Object.entries(data.files ?? {});

  if (entries.length === 0) return false;

  mkdirSync(FILES_DIR, { recursive: true });

  for (const [path, encoded] of entries) {
    if (!existsSync(filePath(path))) writeAtomic(filePath(path), Buffer.from(encoded, "base64"));
  }

  data.files = {};

  return true;
}

const COMPOSITE_KEYS: Record<string, string[]> = {
  profiles: ["id"],
  petitions: ["id"],
  evidence_items: ["id"],
  evidence_rows: ["id"],
  criterion_inputs: ["petition_id", "criterion_key"],
  section_drafts: ["petition_id", "criterion_key"],
  audit_logs: ["id"],
};

let cache: DemoData | null = null;

function nowIso(): string {
  return new Date().toISOString();
}

function seed(): DemoData {
  const evEmployment = "00000000-0000-4000-8000-000000000101";
  const evReview1 = "00000000-0000-4000-8000-000000000102";
  const evReview2 = "00000000-0000-4000-8000-000000000103";
  const evPub1 = "00000000-0000-4000-8000-000000000104";
  const evPub2 = "00000000-0000-4000-8000-000000000105";

  return {
    seedVersion: DEMO_SEED_VERSION,
    files: {},
    tables: {
      profiles: [
        {
          id: DEMO_USER_ID,
          full_name: "Dr. Maya Chen",
          field: "Cell biology",
          locale: "en",
          consent_accepted_at: nowIso(),
          created_at: nowIso(),
        },
      ],
      petitions: [
        {
          id: DEMO_PETITION_ID,
          owner_id: DEMO_USER_ID,
          title: "EB-1A Petition — Dr. Maya Chen",
          locale: "en",
          status: "draft",
          created_at: nowIso(),
          updated_at: nowIso(),
        },
        {
          id: DEMO_PETITION_2_ID,
          owner_id: DEMO_USER_ID,
          title: "EB-1A Petition — New Application",
          locale: "en",
          status: "draft",
          created_at: nowIso(),
          updated_at: nowIso(),
        },
      ],
      evidence_items: [
        {
          id: evEmployment,
          petition_id: DEMO_PETITION_ID,
          title: "University of Michigan employment letter",
          order_index: 0,
          source: "user_upload",
          storage_path: null,
          mime_type: "application/pdf",
          byte_size: 0,
          checksum: null,
          extraction_date: null,
          verification_status: "verified",
          scan_clean: true,
          criterion_keys: ["continued_work", "continued_work:employer"],
          research_meta: null,
          deleted_at: null,
          created_at: nowIso(),
        },
        {
          id: evReview1,
          petition_id: DEMO_PETITION_ID,
          title: "PeerJ review confirmation, 2023",
          order_index: 1,
          source: "user_upload",
          storage_path: null,
          mime_type: "application/pdf",
          byte_size: 0,
          checksum: null,
          extraction_date: null,
          verification_status: "verified",
          scan_clean: true,
          criterion_keys: ["judging", "authorship"],
          research_meta: null,
          deleted_at: null,
          created_at: nowIso(),
        },
        {
          id: evReview2,
          petition_id: DEMO_PETITION_ID,
          title: "Cells review confirmation, 2024",
          order_index: 2,
          source: "user_upload",
          storage_path: null,
          mime_type: "application/pdf",
          byte_size: 0,
          checksum: null,
          extraction_date: null,
          verification_status: "verified",
          scan_clean: true,
          criterion_keys: ["judging", "authorship"],
          research_meta: null,
          deleted_at: null,
          created_at: nowIso(),
        },
        {
          id: evPub1,
          petition_id: DEMO_PETITION_ID,
          title: "eLife publication PDF, 2021",
          order_index: 3,
          source: "user_upload",
          storage_path: null,
          mime_type: "application/pdf",
          byte_size: 0,
          checksum: null,
          extraction_date: null,
          verification_status: "verified",
          scan_clean: true,
          criterion_keys: ["authorship", "original_contributions", "major_significance"],
          research_meta: null,
          deleted_at: null,
          created_at: nowIso(),
        },
        {
          id: evPub2,
          petition_id: DEMO_PETITION_ID,
          title: "Cell Reports publication PDF, 2022",
          order_index: 4,
          source: "user_upload",
          storage_path: null,
          mime_type: "application/pdf",
          byte_size: 0,
          checksum: null,
          extraction_date: null,
          verification_status: "verified",
          scan_clean: true,
          criterion_keys: ["authorship", "original_contributions", "major_significance"],
          research_meta: null,
          deleted_at: null,
          created_at: nowIso(),
        },
      ],
      evidence_rows: [
        {
          id: "00000000-0000-4000-8000-000000000201",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "judging",
          table_key: "manuscript_reviews",
          row_index: 0,
          values: {
            year: "2023",
            journal: "PeerJ",
            manuscript_title: "Heat stress responses in zebrafish fibroblasts",
          },
          evidence_item_ids: [evReview1],
          created_at: nowIso(),
        },
        {
          id: "00000000-0000-4000-8000-000000000202",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "judging",
          table_key: "manuscript_reviews",
          row_index: 1,
          values: {
            year: "2024",
            journal: "Cells",
            manuscript_title: "Mitochondrial quality control in aging muscle",
          },
          evidence_item_ids: [evReview2],
          created_at: nowIso(),
        },
        {
          id: "00000000-0000-4000-8000-000000000203",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "authorship",
          table_key: "publications",
          row_index: 0,
          values: {
            year: "2021",
            journal: "eLife",
            title: "Lysosomal signaling in intestinal stem cells",
          },
          evidence_item_ids: [evPub1],
          created_at: nowIso(),
        },
        {
          id: "00000000-0000-4000-8000-000000000204",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "authorship",
          table_key: "publications",
          row_index: 1,
          values: {
            year: "2022",
            journal: "Cell Reports",
            title: "Mitochondrial fission regulates aging in muscle stem cells",
          },
          evidence_item_ids: [evPub2],
          created_at: nowIso(),
        },
        {
          id: "00000000-0000-4000-8000-000000000206",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "authorship",
          table_key: "presentations",
          row_index: 0,
          values: {
            year: "2023",
            conference: "ASCB Annual Meeting",
            abstract_title: "Lysosomal signals that keep stem cells at rest",
          },
          evidence_item_ids: [],
          created_at: nowIso(),
        },
        {
          id: "00000000-0000-4000-8000-000000000207",
          petition_id: DEMO_PETITION_ID,
          criterion_key: "continued_work",
          table_key: "collaborations",
          row_index: 0,
          values: {
            year: "2024",
            institution: "University of Michigan",
            description: "Ongoing collaboration on stem cell aging.",
          },
          evidence_item_ids: [evEmployment],
          created_at: nowIso(),
        },
      ],
      criterion_inputs: [
        {
          petition_id: DEMO_PETITION_ID,
          criterion_key: "continued_work",
          values: {
            employer: "University of Michigan",
            job_title: "Postdoctoral Scholar",
            field: "Cell biology",
            personal_statement:
              "I am committed to continuing my research on stem cell aging in the United States, including ongoing collaborations at the University of Michigan.",
          },
          updated_at: nowIso(),
        },
        {
          petition_id: DEMO_PETITION_ID,
          criterion_key: "original_contributions",
          values: {
            contribution_summary:
              "My work showed that lysosomal signaling keeps intestinal stem cells at rest, linking a nutrient-sensing pathway to tissue renewal.",
          },
          updated_at: nowIso(),
        },
        {
          petition_id: DEMO_PETITION_ID,
          criterion_key: "major_significance",
          values: {
            significance_summary:
              "Independent groups have applied the link between lysosomal signaling and stem cell quiescence, supporting that the contribution is of major significance to the field.",
          },
          updated_at: nowIso(),
        },
        {
          petition_id: DEMO_PETITION_ID,
          criterion_key: "prospective_benefit",
          values: {
            benefit_statement:
              "Research on stem cell aging underpins treatments for muscle loss, tissue injury and age-related disease. I seek to continue this work in the United States.",
          },
          updated_at: nowIso(),
        },
      ],
      section_drafts: [],
      audit_logs: [],
    },
  };
}

/** When this copy was read or written; another server bundle may write later. */
let cacheMtime = 0;

function fileMtime(): number {
  try {
    return statSync(DATA_FILE).mtimeMs;
  } catch {
    return 0;
  }
}

function load(): DemoData {
  // Next.js compiles each route separately in development, so several copies
  // of this module share one file. Re-read it whenever another copy has
  // written since, or a delete in one route is undone by a stale write here.
  if (cache && fileMtime() <= cacheMtime) {
    return cache;
  }

  // Writes are atomic (temp file + rename), so a read never sees half a file.
  // A file that exists but cannot be read is never replaced by a fresh seed:
  // that would wipe every petition.
  if (existsSync(DATA_FILE)) {
    cache = JSON.parse(readFileSync(DATA_FILE, "utf8")) as DemoData;
    cacheMtime = fileMtime();

    if (cache.seedVersion !== DEMO_SEED_VERSION) {
      cache = seed();
      persist();
    } else if (moveFilesOut(cache)) {
      persist();
    }

    return cache;
  }

  cache = seed();
  persist();

  return cache;
}

function persist(): void {
  if (!cache) {
    return;
  }

  mkdirSync(DATA_DIR, { recursive: true });
  writeAtomic(DATA_FILE, JSON.stringify(cache));
  cacheMtime = fileMtime();
}

function getTable(name: string): Row[] {
  const data = load();

  if (!data.tables[name]) {
    data.tables[name] = [];
  }

  return data.tables[name]!;
}

function matches(row: Row, filters: { col: string; value: unknown }[]): boolean {
  return filters.every((filter) => row[filter.col] === filter.value);
}

function pick(row: Row, columns: string | null): Row {
  if (!columns || columns === "*") {
    return { ...row };
  }

  const keys = columns.split(",").map((part) => part.trim());
  const out: Row = {};

  for (const key of keys) {
    out[key] = row[key];
  }

  return out;
}

function applyDefaults(table: string, row: Row): Row {
  const next = { ...row };

  if (!next.id && COMPOSITE_KEYS[table]?.includes("id")) {
    next.id = crypto.randomUUID();
  }

  if (table === "petitions") {
    next.status = next.status ?? "draft";
    next.created_at = next.created_at ?? nowIso();
    next.updated_at = nowIso();
  }

  if (table === "evidence_items") {
    next.created_at = next.created_at ?? nowIso();
    next.deleted_at = next.deleted_at ?? null;
    next.mime_type = next.mime_type ?? "application/pdf";
    next.scan_clean = next.scan_clean ?? false;
    next.verification_status = next.verification_status ?? "unverified";
    next.criterion_keys = next.criterion_keys ?? [];
    next.research_meta = next.research_meta ?? null;
  }

  if (table === "evidence_rows") {
    next.created_at = next.created_at ?? nowIso();
  }

  if (table === "audit_logs") {
    next.id = next.id ?? crypto.randomUUID();
    next.created_at = next.created_at ?? nowIso();
    next.detail = next.detail ?? {};
  }

  return next;
}

function sameKey(table: string, a: Row, b: Row): boolean {
  const keys = COMPOSITE_KEYS[table] ?? ["id"];

  return keys.every((key) => a[key] !== undefined && a[key] === b[key]);
}

export class DemoQuery {
  private filters: { col: string; value: unknown }[] = [];
  private orderCol: string | null = null;
  private orderAsc = true;
  private limitCount: number | null = null;
  private columns: string | null = null;
  private pending:
    | { kind: "select" }
    | { kind: "insert"; rows: Row[] }
    | { kind: "update"; patch: Row }
    | { kind: "delete" }
    | { kind: "upsert"; rows: Row[] } = { kind: "select" };

  constructor(private table: string) {}

  select(columns?: string): this {
    this.columns = columns ?? "*";

    return this;
  }

  eq(col: string, value: unknown): this {
    this.filters.push({ col, value });

    return this;
  }

  order(col: string, opts?: { ascending?: boolean }): this {
    this.orderCol = col;
    this.orderAsc = opts?.ascending ?? true;

    return this;
  }

  limit(count: number): this {
    this.limitCount = count;

    return this;
  }

  insert(payload: Row | Row[]): this {
    this.pending = {
      kind: "insert",
      rows: Array.isArray(payload) ? payload : [payload],
    };

    return this;
  }

  update(patch: Row): this {
    this.pending = { kind: "update", patch };

    return this;
  }

  delete(): this {
    this.pending = { kind: "delete" };

    return this;
  }

  upsert(payload: Row | Row[]): this {
    this.pending = {
      kind: "upsert",
      rows: Array.isArray(payload) ? payload : [payload],
    };

    return this;
  }

  then<TResult1 = { data: Row[] | null; error: Error | null }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: Row[] | null; error: Error | null }) => TResult1)
      | null,
    onrejected?: ((reason: unknown) => TResult2) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  async maybeSingle(): Promise<{ data: Row | null; error: Error | null }> {
    const { data, error } = this.execute();

    if (error) {
      return { data: null, error };
    }

    return { data: data?.[0] ?? null, error: null };
  }

  async single(): Promise<{ data: Row; error: Error | null }> {
    const { data, error } = this.execute();

    if (error) {
      return { data: {} as Row, error };
    }

    const row = data?.[0];

    if (!row) {
      return { data: {} as Row, error: new Error("not_found") };
    }

    return { data: row, error: null };
  }

  private execute(): { data: Row[] | null; error: Error | null } {
    try {
      const table = getTable(this.table);

      if (this.pending.kind === "insert") {
        const inserted = this.pending.rows.map((row) =>
          applyDefaults(this.table, row),
        );
        table.push(...inserted);
        persist();

        return { data: inserted.map((row) => pick(row, this.columns)), error: null };
      }

      if (this.pending.kind === "update") {
        const updated: Row[] = [];

        for (const row of table) {
          if (!matches(row, this.filters)) {
            continue;
          }

          Object.assign(row, this.pending.patch);
          updated.push(pick(row, this.columns ?? "*"));
        }

        persist();

        return { data: updated, error: null };
      }

      if (this.pending.kind === "delete") {
        const remaining = table.filter((row) => !matches(row, this.filters));
        load().tables[this.table] = remaining;
        persist();

        return { data: [], error: null };
      }

      if (this.pending.kind === "upsert") {
        const result: Row[] = [];

        for (const incoming of this.pending.rows) {
          const next = applyDefaults(this.table, incoming);
          const existing = table.find((row) => sameKey(this.table, row, next));

          if (existing) {
            Object.assign(existing, next);
            result.push(pick(existing, this.columns ?? "*"));
            continue;
          }

          table.push(next);
          result.push(pick(next, this.columns ?? "*"));
        }

        persist();

        return { data: result, error: null };
      }

      let rows = table.filter((row) => matches(row, this.filters));

      if (this.orderCol) {
        const col = this.orderCol;
        const asc = this.orderAsc;
        rows = [...rows].sort((a, b) => {
          const left = a[col];
          const right = b[col];

          if (left === right) {
            return 0;
          }

          if (left === undefined || left === null) {
            return 1;
          }

          if (right === undefined || right === null) {
            return -1;
          }

          if (left < right) {
            return asc ? -1 : 1;
          }

          return asc ? 1 : -1;
        });
      }

      if (this.limitCount !== null) {
        rows = rows.slice(0, this.limitCount);
      }

      return {
        data: rows.map((row) => pick(row, this.columns)),
        error: null,
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error : new Error("demo_store_error"),
      };
    }
  }
}

export function demoFrom(table: string): DemoQuery {
  return new DemoQuery(table);
}

export function saveDemoFile(path: string, bytes: Uint8Array): void {
  mkdirSync(FILES_DIR, { recursive: true });
  writeAtomic(filePath(path), bytes);
}

export function readDemoFile(path: string): Uint8Array | null {
  try {
    return new Uint8Array(readFileSync(filePath(path)));
  } catch {
    const encoded = load().files[path];

    return encoded ? new Uint8Array(Buffer.from(encoded, "base64")) : null;
  }
}

export function createDemoClient() {
  return {
    from: (table: string) => demoFrom(table),
    storage: {
      from: (_bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          saveDemoFile(path, bytes);

          return { data: { path }, error: null };
        },
        download: async (path: string) => {
          const bytes = readDemoFile(path);

          return bytes
            ? { data: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), error: null }
            : { data: null, error: new Error("not_found") };
        },
        remove: async (paths: string[]) => {
          const data = load();
          paths.forEach((path) => {
            rmSync(filePath(path), { force: true });
            delete data.files[path];
          });
          persist();

          return { data: paths.map((name) => ({ name })), error: null };
        },
        createSignedUrl: async (path: string) => {
          return {
            data: {
              signedUrl: `/api/demo/files/${path}`,
            },
            error: null,
          };
        },
      }),
    },
  };
}
