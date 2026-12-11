# Alteryx → Data Platform Mapper

**A free, browser-native tool that parses Alteryx workflows and generates production-ready medallion architecture SQL for Snowflake and Databricks.**

Built by [Resultant](https://resultant.com) — Databricks Select Partner & Snowflake Partner.

---

## What It Does

Drop your Alteryx `.yxmd` / `.yxmc` workflow files into the tool and get back:

- **Bronze layer** — deduplicated raw source tables with audit columns and load patterns
- **Silver layer** — conformed transformation layer with SCD Type 2, join logic, and formula translation
- **Gold layer** — business aggregation tables with KPI views (current-day, MTD, YTD)
- **Metric views (Databricks)** — one Unity Catalog metric view per Gold KPI set, so Genie and dashboards read certified definitions; ratio KPIs like per cap are written as ratio of sums

All SQL is generated instantly in the browser. **Your data never leaves your machine.**

---

## Two Versions

| File | Platform | SQL Dialect |
|------|----------|-------------|
| `alteryx_to_databricks.html` | Databricks / Delta Lake | Unity Catalog managed tables (`CATALOG.SCHEMA.TABLE`), liquid clustering (`CLUSTER BY`), Unity Catalog metric views for Genie |
| `alteryx_to_snowflake.html` | Snowflake | `CREATE OR REPLACE TABLE`, `DATABASE.SCHEMA.TABLE`, `VARCHAR / NUMBER / TIMESTAMP_NTZ`, `CLUSTER BY` |

Both files are **generated artifacts** — built from `src/` via `python build.py`. Do not hand-edit the HTML files directly.

---

## How to Use

1. Download either HTML file
2. Open it in any modern browser — no install, no server, no login
3. Drop in your Alteryx workflow files (`.yxmd`, `.yxmc`, `.yxwz`)
4. Set your catalog/database and schema names in the header
5. Review the Source Catalog, Transformations, and Aggregations tabs
6. Export SQL as individual layer files or a single ZIP

---

## Demo Samples

`samples/` holds fictional Alteryx workflows you can drop straight into the tool (regenerate with `python samples/make_samples.py`):

- `samples/sports/`: ticketed vs. scanned attendance, concessions per cap, season ticket holder spend
- `samples/manufacturing_sap/`: open order backlog and supplier spend on standard SAP tables

---

## Key Features

- **Multi-workflow support** — load several workflows at once; sources appearing across multiple workflows are automatically consolidated into a single table
- **Auto-merge heuristics** — Jaccard similarity (threshold 0.85) automatically merges tables with similar names (`tbl_orders` + `fact_orders` → one Bronze table)
- **Source quarantine** — Excel sheets, file inputs, and empty queries are detected and blocked from Bronze DDL generation with clear warnings
- **Macro awareness** — detects macro references and warns when `.yxmc` files haven't been loaded
- **Field conflict detection** — flags cases where the same field appears with different types across workflows and resolves automatically
- **Formula translation** — converts Alteryx formula syntax to native SQL functions for each platform
- **Session save/load** — save your parsed state as JSON and reload it in a future session
- **Fully offline** — no backend, no telemetry, no API calls unless you explicitly opt into AI review (coming soon)

---

## For Developers — Build System

```bash
# Regenerate both HTML deliverables from src/
python build.py
```

All platform differences (SQL dialect, brand colors, logos) live in `src/platforms/snowflake.json` and `src/platforms/databricks.json`. Shared logic lives in `src/core/`. The HTML template is `src/templates/base.html`.

---

## Roadmap

- [x] **Phase 1** — Auto-merge heuristics with Jaccard similarity
- [x] **Build system** — modular `src/` split with `build.py`; no more hand-maintaining duplicate files
- [ ] **Phase 1.5** — Connection graph traversal: walk `connections[]` to build correct Silver join chains and collapse Summarize tools into a single Gold entity
- [ ] **Phase 2** — AI-assisted review: optional Claude integration (user supplies their own API key) to suggest entity merges, relationships, and naming improvements

---

## About Resultant

Resultant is a data and analytics consulting firm with 400+ consultants helping mid-market and enterprise companies modernize their data platforms. We are a Databricks Select Partner and Snowflake Partner with deep experience migrating Alteryx-based workflows to cloud-native architectures.

**Contact:** Brian Vinson — bvinson@resultant.com | [resultant.com](https://resultant.com)
