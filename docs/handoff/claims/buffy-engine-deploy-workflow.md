---
agent: buffy
status: validated
branch: ci/engine-deploy-workflow
pr: 281
touches: .github/workflows/engine-deploy.yml, sites/engine/wrangler.toml, .gitignore, docs/OWNER_GUIDE.md, docs/STATUS.md
date: 2026-12-19
---
Workflow manual `Engine deploy` (`workflow_dispatch`) que despliega el Worker `closer-engine` desde `main` con el secreto existente `CLOUDFLARE_API_TOKEN`; versiona `sites/engine/wrangler.toml` para que GitHub Actions use la configuración real y comprueba `/api/status` después de publicar. No toca D1, secretos del Worker ni otros workflows.
