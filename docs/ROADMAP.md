# Wiki implementation scope
This foundation stores only empty space/category definitions. Actual articles are created by authorised staff later, and no example or production content is seeded.

## Release 1 (foundation)
Stable article IDs, 14 spaces, category navigation, role grants, draft/published separation, immutable revisions, independent publishing, search, audit and archive. Current database is SQLite and the UI is server-rendered; this is a deliberately small runnable starting point, not a Frappe fork. The initial Markdown preview is intentionally limited; no external content is fetched.

## Release 2 (content and governance)
- Create/edit/reorder spaces and categories, nested pages, redirect history, article title changes, templates, tags, backlinks and favourites.
- Rich-text editor (Tiptap candidate), safe Markdown import/export, rich tables and media.
- Document library: private object storage, upload size/type limits, quarantine, malware scanning, file-version history, previews/text extraction, page attachments, grant-checked downloads, retention and backup.
- Knowledge inbox and decision register: draft records only, dedupe, source provenance, human approval, classifications, effective dates, owners, review dates and audit.
- Revision comparison/restore as a new draft; review queue, reminders and publication withdrawal. Index authorised current revisions only, with pagination and ranking.
- Admin user and permission management, revocation, SSO, stronger rate limits, observability and security review.
- Portable export, disaster recovery rehearsal and production acceptance.

## Release 3 (connections)
Google Drive/Gmail selected-file or selected-thread capture, GitHub documentation import, ChatGPT manual export/intake or supported authorised integration, ProInspect and Stripe references, API tokens with scopes, sync jobs and provenance. Imports must never automatically publish. No access to all ChatGPT history is assumed. Keep transactional property data and credentials in their source systems.

## Release 4 (knowledge assistant)
Permission-filtered retrieval using approved article revisions and scanned documents; cite source/version, abstain where no evidence, distinguish drafts and approved knowledge. No sensitive data in prompts beyond authorised scope. Test cross-space leakage and stale-index removal.

## Deployment decision
Standalone wiki.proinspect.systems proposed. Hosting not selected or provisioned; SQLite requires persistent storage, one writer, TLS, backups and restricted network access. For horizontal scaling use PostgreSQL and private object storage. Reuse ProInspect branding and identity only following integration approval. No DNS, external services, user provisioning or production deployment in this foundation.
