<div align="center">

<img src="docs/logo.svg" alt="Elpis logo" width="64" />

# Elpis

**Build an EB-1A green card petition from your research.**

Elpis turns a researcher's publications, peer reviews and documents into a complete,
exhibit-numbered petition letter: every criterion argued, every quotation checked
against its source, every exhibit numbered.

Next.js · TypeScript · Claude · PubMed · OpenAlex · Supabase

</div>

![Elpis landing page](docs/screenshots/landing.png)

> **Not legal advice.** Elpis is a drafting tool, not a law firm. Every fact, quotation,
> citation and exhibit it produces must be checked by the petitioner (ideally with an
> immigration attorney) before anything is filed.

## Why Elpis

The EB-1A "extraordinary ability" green card lets researchers petition for themselves,
but the petition letter is a 40-page legal argument backed by dozens of exhibits.
Researchers usually pay law firms thousands of dollars to assemble it, even though most
of the evidence (papers, citations, reviews, news coverage) already lives in public
databases.

Elpis does that assembly work. You enter your record once (a CV, a list of PubMed IDs,
review confirmations, letters), and Elpis researches, drafts, cites and formats the
letter for you, while keeping you in control of every claim it makes.

## What it does

- **Starts from a few PubMed IDs.** Elpis pulls titles, journals, co-authors,
  affiliations, countries and grants from PubMed. It fills in only what the source states
  exactly and flags anything ambiguous for you to check.
- **Reads your documents.** Claude reads uploaded CVs, employment letters, prior USCIS
  decisions and review emails (including scans) and extracts the facts each section needs.
- **Runs research agents.** Fifteen background agents gather supporting evidence, such as
  citation counts and the countries of citing authors, field-normalized citation ratios,
  journal rankings and acceptance rates, news coverage, editorial-board pages,
  institution rankings, h-index comparisons, and how a paper compares with work by Nobel
  laureates.
- **Drafts every criterion.** One agent per EB-1A criterion (judging, authorship, original
  contributions, major significance, sustained acclaim, top of the field, continuing work)
  drafts its section in a *fact → cited evidence → restrained conclusion* pattern. It
  never invents facts.
- **Checks every quotation.** Each quote is tied to the PDF it comes from. Elpis extracts
  the PDF's text and marks every quote *Verified*, *Not found* or *Check by eye*, and
  unverified quotes are blocked from the letter.
- **Numbers exhibits like a reference manager.** Citations are stored as references, not
  numbers. Section labels, table numbers and exhibit numbers are assigned when the letter
  is rendered, so adding, dropping or reordering evidence renumbers everything.
- **Exports a filing-ready packet.** One click produces the letter as PDF and Word
  documents, with tables, a citation map and charts, plus an exhibit bundle. Export stays
  blocked while any placeholder or unresolved citation remains.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/dashboard.png" alt="Petition dashboard with criterion agents" /></td>
    <td width="50%"><img src="docs/screenshots/assemble.png" alt="Assembled petition letter ready to export" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Your record and the criterion agents</sub></td>
    <td align="center"><sub>The assembled letter, ready to export</sub></td>
  </tr>
</table>

<sub>Screenshots show the built-in sample petition. Every person, paper and number in it is fictional.</sub>

## How it works

```
 Your record ──▶ Background pipeline ──▶ Criterion agents ──▶ Assembly ──▶ PDF / DOCX
 (CV, PMIDs,     (PubMed, OpenAlex,      (one per EB-1A       (cover letter,  + exhibit
  reviews,        Scimago, Europe PMC,    criterion; drafts    sections,       bundle
  letters)        news, rankings…)        from the record)     exhibits)
```

1. **Your record.** Facts are entered once and reused everywhere: your profile and key
   documents, journal and institution profiles, a quotation registry and a library of
   standard references (USCIS Policy Manual pages, citation-metric papers).
2. **Pipeline and research.** Saving your publications starts a background pipeline that
   builds the derived tables (unique journals, U.S. co-author institutions, funding
   agencies, rankings) and runs the research agents. Rows you edit by hand are never
   overwritten.
3. **Sections.** You claim the criteria you want to argue, and each criterion agent drafts
   its section from the current record.
4. **Assembly.** The cover letter, table of contents, criterion sections, conclusion and
   exhibit index are assembled, numbered and exported.

### Accuracy rules

- A PubMed record is used only when its title and year match your entry.
- A country is filled in only when an affiliation names exactly one country.
- Anything uncertain is left blank, highlighted and listed under *Things to check*.
- Quotations must be found in their source PDF before they can appear in the letter.
- Elpis never works around bot protection. When a site such as Scimago blocks automated
  requests, it asks you to download the data and attach the page yourself.

## Tech stack

| Layer | Choice |
| --- | --- |
| App | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Framer Motion |
| AI | Claude, via the Anthropic SDK, for document reading and argument drafting, with a deterministic offline mode |
| Data sources | PubMed / NCBI E-utilities, PubMed Central, Europe PMC, OpenAlex, iCite, Semantic Scholar, Scimago, Wikipedia / Wikidata, Nobel Prize API |
| Documents | `docx`, `pdf-lib`, `pdfjs-dist` (PDF text extraction), `d3-geo` (citation maps), headless Chromium (printing evidence pages) |
| Auth and storage | Supabase (Postgres with row-level security, Auth, private Storage), or a local demo store |
| Validation | Zod, PDF signature checks, a grounding check for every drafted claim |
| Tests | Vitest (unit and integration) and Playwright (end-to-end) |

## Getting started

**Requirements:** Node.js 20 or newer, and npm.

```bash
git clone https://github.com/nathans3/Elpis.git
cd Elpis
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and click **Try the demo**. No account
or database is needed. Without Supabase settings, Elpis runs in **demo mode** and keeps
its data in a local `.data/` folder (git-ignored). From the dashboard you can load the
fictional sample petition to see what a complete letter looks like.

### Configuration

Everything is configured in `.env.local`. See [`.env.example`](.env.example) for the
full list with comments. The main settings:

| Variable | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Lets Claude read uploaded documents and draft the letter's reasoning paragraphs |
| `AI_PROVIDER` | `anthropic` (Claude, as in `.env.example`), `offline` (deterministic drafting templates, no Claude drafting), or `claude-code` (see below) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | A real backend with accounts and private storage. Leave these as placeholders for demo mode. |
| `PUBMED_PROVIDER`, `PUBMED_API_KEY`, `PUBMED_EMAIL` | PubMed enrichment. The NCBI key is optional and raises the rate limit. |
| `OPENALEX_PROVIDER`, `OPENALEX_API_KEY` | Citation research through OpenAlex (free, with an optional key) |
| `RANKING_PROVIDER`, `RANKING_CAPTURE` | Scimago rankings, and printing evidence pages with headless Chromium |

All keys are read on the server only and never reach the browser.

**Local development without an API key.** Setting `AI_PROVIDER="claude-code"` sends each
Claude step to the local [Claude Code](https://claude.com/claude-code) CLI, signed in with
your own Claude plan (run `claude auth login` once). Calls count against that plan's
usage limits. This mode is for local development only.

### Real backend (optional)

1. Create a [Supabase](https://supabase.com) project and fill in the three Supabase
   variables in `.env.local`.
2. Apply the schema (requires `psql`):

   ```bash
   DATABASE_URL="postgres://..." npm run db:migrate
   ```

   Or run `supabase db push` with the Supabase CLI. The migration creates the tables,
   row-level security policies and a private `evidence` storage bucket.
3. Restart `npm run dev`. Sign-up and login now persist real petitions.

## Testing

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm test            # Vitest: unit and integration tests
npm run test:e2e    # Playwright (first run: npx playwright install chromium)
```

The Vitest suite (400+ tests) covers the drafting templates, exhibit numbering, quotation
matching, PubMed parsing, the research agents, document assembly and a full-size
end-to-end petition build. Standard-reference quotations are checked against saved copies
of their source pages.

## Project structure

```
src/
  app/              Next.js routes, pages and API handlers
  components/       UI: intake wizard, workspaces, evidence library, assembly
  lib/
    agents/         Criterion task catalog and job runner
    ai/             Server-only AI providers (Claude, Claude Code CLI, offline)
    criteria/       Criterion registry, table schemas, completion rules
    drafting/       Grounded section builders and argument templates
    documents/      Letter assembly, DOCX/PDF export, figures and logos
    exhibits/       Exhibit numbering engine
    pipeline/       PubMed enrichment, rankings and full-text lookup
    research/       Research agents (citations, news, rankings, Nobel comparison…)
    quotes/         Quotation registry and PDF matching
    demo/           Local demo store and the fictional sample petition
    db/             Supabase repository
supabase/           Postgres schema, row-level security and storage policies
tests/              Vitest unit/integration tests and Playwright end-to-end tests
```

## Security and privacy

- Evidence uploads must be PDFs: both the declared type and the file signature are checked.
- Uploads pass a pluggable malware-scan step before they are used.
- Storage is private. Browsers only ever receive short-lived signed URLs.
- Postgres row-level security limits every petition to its owner.
- API keys stay on the server, and `.env*.local` and `.data/` are git-ignored.
