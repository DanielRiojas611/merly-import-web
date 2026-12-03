# MariaDB migration – phase 1

Branch is not production-ready. QA and PROD database connectivity and basic rollback probe were verified manually before this change. This commit adds an opt-in server-side catalog transport only; it deliberately does not switch the catalog publisher or administrative writes. No secrets are stored here.

Environment variables (Preview only initially):
- MERLY_STORAGE=mariadb
- MERLY_MARIA_CATALOG_URL=https://datos.merlyimport.com/api/merly_catalog_qa.php
- MERLY_MARIA_TOKEN (secret)

Next: verify response contract against deployed PHP; compare public product ranking and normalized snapshot; implement operation-specific transactional writes for products, drafts, audits, site content and leads; validate QA isolation of published snapshots; certify E2E and compare latency before switching production. Do not remove DATABASE_URL or cancel Neon yet.
