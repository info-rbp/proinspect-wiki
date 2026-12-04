# ProInspect Wiki
Private-by-default knowledge application foundation. The repository contains code and an empty classification structure only. No ProInspect business articles, documents, credentials, prices, policies, decisions or production data are seeded.

## Start locally
Requires Node.js 22.13+ (built-in SQLite). No npm dependencies. Run `npm test`. Create a separate, non-repository users file:
```sh
mkdir -m 700 data
node scripts/hash-password.mjs
```
The command prompts for a password (input hidden in a TTY) and prints a salted scrypt hash. Set up `data/users.json` using the schema below; never commit this file or a real hash. At least one administrator is required. To publish, configure a different reviewer or administrator with access to the same space.
```json
[
  {"email":"admin@example.invalid","role":"admin","passwordHash":"REPLACE_WITH_GENERATED_HASH","spaces":[]},
  {"email":"reviewer@example.invalid","role":"reviewer","passwordHash":"REPLACE_WITH_DIFFERENT_GENERATED_HASH","spaces":["corporate"]}
]
```
```sh
WIKI_USERS_FILE=data/users.json npm start
```
Open http://127.0.0.1:8080. Default database is data/wiki.sqlite, default bind is 127.0.0.1. WIKI_DB, WIKI_HOST, WIKI_PORT and WIKI_ORIGIN can be overridden. Non-loopback binding requires explicit HTTPS WIKI_ORIGIN and a TLS reverse proxy; the server does not terminate TLS. No demo login or public registration.

## Implemented
14 knowledge spaces with 94 empty category headings; authenticated home, space/category navigation, article creation, text/Markdown-source editing with safe rendered preview, persistent SQLite, scoped search, immutable revisions, optimistic locking, submission/rejection/publication by a distinct reviewer, audit event log, archive, role checks and CSRF protection. A page with an unpublished edit retains the previous published revision for readers. Only published text is visible to readers. An article title is immutable in this first release.

## Not implemented / production gate
Document upload and scanning, document library, knowledge inbox, decision register, drag-and-drop hierarchy, WYSIWYG editor, rich media, full-text indexing, SSO, API/integration sync, assistant, operational backup/restore exercise, user administration UI, production hosting and DNS. See docs/ROADMAP.md. The current editor supports plain Markdown source and a deliberately limited safe preview (headings, paragraphs and lists). Production storage must be persistent, encrypted at rest, backed up, and tested; do not run on ephemeral container storage. Use a single writer instance for SQLite; plan a PostgreSQL migration for multi-instance hosting. Configure TLS, a trusted proxy, external login throttling and access policy, independent security review and release acceptance before public network exposure. Repository visibility is independent from wiki access; do not commit business knowledge or credentials.

## Cloudflare-native deployment candidate
See [deployment and security notes](docs/CLOUDFLARE_DEPLOYMENT.md). The dedicated cloudflare/worker.mjs application adds private document versioning, searchable text uploads, decision and inbox records, review dates and explicit staff grants. D1 account limit required an isolated SQLite Durable Object instead. Business content remains empty.
