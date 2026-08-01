# mcpX product documentation

This workspace contains the public mcpX documentation site. It is built with
Next.js and Fumadocs; product pages live in `content/docs`.

## Local development

From the repository root:

```bash
npm run dev --workspace docs
```

Open `http://localhost:3000`. The root route redirects to the product onboarding
guide at `/docs/welcome`.

## Content principles

- Write for people installing or using mcpX.
- Keep repository maintenance, packaging, and publishing instructions out of the
  public navigation.
- Verify tool names and behavior against `server/src/mcp.ts` and the tool modules.
- Verify permission and privacy claims against `extension/manifest.json` and the
  runtime implementation.
- Prefer runnable setup examples and clear recovery steps over internal detail.

## Checks

```bash
npm run lint --workspace docs
npm run typecheck --workspace docs
npm run build --workspace docs
```
