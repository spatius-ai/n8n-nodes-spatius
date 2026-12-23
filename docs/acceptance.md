# Local validation

Use the mock harness to exercise all nine operations, credential testing, avatar selection and binary downloads without a Spatius account. The test verifies that the packed manifest matches the project, checks request authentication and compares both downloaded files to a generated MP4.

## Reproduce

Use a disposable directory, Node 24.13.1, npm 11.8.0, tar, ffmpeg with libx264 and ffprobe. Run from the repository root. The first block installs development tools and builds the package. The second installs a separate n8n runtime and HTTP fixtures. The mock is preloaded only into the isolated n8n processes. The test creates a random local owner and uses loopback ports, then shuts the server down and runs the saved inactive workflow via the n8n CLI. It retains a fresh temporary folder for inspection. Do not use a production instance or real credentials.

```sh
export T="$(mktemp -d)"
export TMPDIR="$T" npm_config_cache="$T/cache"
npm ci
npm run build
npm run lint
npm test
npm pack --pack-destination "$T"
npx --yes @n8n/scan-community-package@1.8.1 . --output "$T/scan.json"
```

```sh
mkdir "$T/runtime" "$T/harness"
(cd "$T/runtime" && npm install --legacy-peer-deps n8n@2.50.19)
(cd "$T/harness" && npm install nock@13.5.6)
NODE_PATH="$T/harness/node_modules:$T/runtime/node_modules" \
  node test/local.cjs "$T/runtime/node_modules/.bin/n8n" "$T/spatius-n8n-nodes-spatius-0.1.0.tgz"
```

The extra peer-resolution flag applies only to the standalone n8n test runtime. Package installation uses the committed lockfile and default strict lint configuration.
