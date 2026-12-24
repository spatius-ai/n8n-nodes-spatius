# Release checklist

1. Verify the public repository and package metadata, documentation, example workflows, license and changelog. Review the diff and confirm the package version matches the User-Agent.
2. Run the [local validation](acceptance.md) and inspect the package with `npm pack --dry-run`. Verify the legacy MP4 and dual-link HEVC cases, expiry checks, anonymous downloads and JSON redaction. Check the [verification rules](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines.md) and [submission requirements](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes.md).
3. Confirm the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) is bound to the correct GitHub repository, workflow filename `publish.yml` and protected environment `npm`. Resolve first-publication access with the package owner before attempting a release. Use a GitHub-hosted runner and require environment review.
4. After approval, run the manual publication workflow on main with the exact reviewed version. Check npm contents, provenance and the published package scan. Local scans omit attestation and source verification.
5. Submit the published package to the n8n Creator Portal only with authorization to represent the integration.
