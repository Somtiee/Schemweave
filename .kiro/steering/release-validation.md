---
inclusion: manual
---

# Release validation

Include this file with `#release-validation` in chat when you want a full pre-release check. Kiro does not offer an on-demand trigger for new hooks, so the manual check is delivered as this manually included steering document and as the `validate:release` npm script. No slash command is defined.

When asked to run the release validation, run these commands in this order and stop reporting success at the first failure:

1. `npm run typecheck`
2. `npm run lint`
3. `npm run test`
4. `npm run build`

Report each step as passed or failed with its exit code. Name the failing step. Never report overall success if any step failed. Do not edit source files during the validation. Running `npm run validate:release` performs the same four steps in one command.
