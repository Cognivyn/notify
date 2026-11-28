# Publishing 0.2.0

`@cognivyn/notify@0.2.0` is published from a tag. The GitHub Actions file below is documented rather than committed because the available GitHub credential lacks the `workflow` scope and rejects writes under `.github/workflows/`. A maintainer with that scope should add it verbatim as `.github/workflows/publish.yml`.

```yaml
name: Publish

on:
  push:
    tags:
      - "notify-v*"

permissions:
  contents: read
  id-token: write

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: 1.4.2
      - run: bun install --frozen-lockfile
      - run: bun run type-check
      - run: bun test
      - run: bun run build
      - run: bun publish --access public
        env:
          NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}
```

Release steps:

1. Confirm the changelog and all workspace versions are `0.2.0`.
2. Tag `notify-v0.2.0` and push it.
3. Verify the package appears on npm and that `@cognivyn/channels/whatsapp` exports `buildDocumentTemplate()`.

Live Fast2SMS verification (both Meta-style and simple modes) with a test number must be recorded by an operator before rollout; it cannot be performed from CI.
