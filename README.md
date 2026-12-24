# @spatius/n8n-nodes-spatius

Create a presenter video from a script or audio file, track generation jobs and pass the MP4 to another [n8n](https://n8n.io/) node. You can also create and look up [Spatius](https://docs.spatius.ai/) avatars.

## Installation

This community node is awaiting publication. For local evaluation, follow [Local validation](docs/acceptance.md) on a disposable self-hosted instance. After publication, an administrator can install `@spatius/n8n-nodes-spatius` under **Settings → Community nodes** on a self-hosted instance that permits community packages. Cloud availability requires n8n verification.

## Credentials

1. Create a dedicated application in [Spatius Studio](https://app.spatius.ai) with access to the intended resources.
2. In n8n create a **Spatius API** credential. Enter **App ID** and **API Key** from the same application. Save and test it. A successful avatar list confirms read access only.
3. Assign the credential to the Spatius node. Keep both values out of workflows, AI prompts and screenshots.

The node sends `X-App-ID` and `X-API-Key` only to `https://console.spatius.ai/v1/open`. It requires no session token. The credential check calls `GET /avatars?pagination.pageSize=1`. The App ID is a visible application identifier. The API Key is masked. Keep the credential editor out of recordings.

## Operations

| Resource | Operation | Input and output |
| --- | --- | --- |
| Video | Create | Choose an avatar and source. Returns `jobId`, `status` and `createdAt` by default. |
| Video | Get Job | Supply **Job ID**. Read `job.status` and available details such as `job.error`, `job.expiresAt` and the separate `videoUrlExpiresAt` and `hevcVideoUrlExpiresAt` timestamps when present. |
| Video | Get Many Jobs | One job per item. Filter by queued, processing, succeeded, failed or expired. |
| Video | Download | Supply **Job ID**. Returns job details and `binary.data` (MP4). |
| Avatar | Create | Set **Image URL** and optionally **Name**. Returns a job receipt. With **Wait for Completion**, use `job.avatarId` after success. |
| Avatar | Get | Supply **Avatar ID**. Returns `avatar`. |
| Avatar | Get Many | One owned avatar per item, including `id` and `name`. |
| Avatar | Get Job | Supply **Job ID**. Returns `job`. |
| Avatar | Get Many Jobs | One job per item. Filter by queued, processing, succeeded or failed. |

Use **Return All** or set a **Limit**. The node follows opaque page tokens and keeps filters and page size (at most 99) stable. List operations return separate items paired to the input. An empty list produces no items.

## Generate a video

Start with one input item. Each item can submit a billable job. Confirm your budget and rights to the media first.

1. Choose **Video → Create**. Pick an avatar **From List** or enter an accessible UUID **By ID**.
2. Set **Source** to **Script** and fill in **Text** and **Voice ID**. Set language and speed under **Script Options** if needed. To use recorded speech, choose **Audio URL** and enter a direct public media URL. Supply only one source.
3. Under **Options**, optionally add a name, a stable **Request ID**, background, dimensions, scale, position or idle time. Explicit dimensions must be even, from 64 to 1920, with at most 2,073,600 pixels. Position represents the avatar center relative to the top left. Idle time is billable. Omitted fields stay omitted.
4. Leave **Wait for Completion** off for asynchronous use. Store `{{$json.jobId}}`, wait about 15 seconds, then call **Get Job**. Loop only while queued or processing and set a deadline. For a successful job use **Download** with `{{$json.job.id}}`. Stop on failed or expired.
5. Alternatively, enable **Wait for Completion** and **Download Video** on Create. Pass binary field `data` to a storage node. The node fetches a fresh link from job details and downloads without app headers or redirects. Each link lasts up to 15 minutes. Neither signed URL appears in JSON output.

### Choose a background and MP4 format

| Create options | MP4 returned by Download or Wait + Download Video |
| --- | --- |
| Leave **Background URL** unset | Transparent HEVC MP4. The API also provides a VP9 WebM as the primary file. The node selects the separate HEVC link and checks its own expiry. Use a player or editor with HEVC support. |
| Set **Background URL** to a public image | The primary MP4 with the image applied. Use **Background Fit** to choose Cover, Contain or Stretch. For a solid color, supply an image of that color. |
| Earlier opaque jobs | The primary MP4 and its corresponding expiry. |

If the selected link expires, run **Download** again with the same job ID to refresh it. A WebM-only response cannot supply an MP4 and will produce an error. No conversion takes place. See [Video generation](https://docs.spatius.ai/api-reference/video-generation).

The two [example workflows](examples) are inactive and contain no credentials. Import one into a disposable instance, replace placeholders and assign credentials before running it. The video example generates a transparent HEVC MP4 and can incur charges. For AI agents, expose only operations the agent needs and require human approval for creation.

## Limits and recovery

- Wait polls video every 15 seconds and avatar every 5 seconds. The per-item polling deadline defaults to 600 seconds (1–3,600). It starts after submission. Download has a separate 120-second HTTP timeout. Waiting occupies an execution slot. Large files are buffered in memory.
- Keep **Retry On Fail** off for creation. Reads retry transient failures up to twice. A timeout does not cancel the job. Check existing jobs first. After explicit approval, retry an uncertain video submission only with the same request UUID and identical body, including omitted options. A conflict (409) calls for checking the original request. Avatar creation has no retry key. Never automatically recreate a failed job.
- For avatar creation use an approved account and a public JPEG or opaque PNG with one visible face, at most 5 MiB and a shorter side of at least 340 pixels. Keep input URLs accessible through preparation. Use public DNS names. Downloads require HTTPS on the default port. Keep n8n SSRF protection enabled and restrict access to execution history, which can contain personal data.
- A successful credential test does not establish quota or create permissions. Confirm billing and avatar access separately.

## Compatibility and development

Tested locally on n8n 2.50.19 and Node.js 24.13.1. The included test harness uses simulated Spatius responses. Uses n8n's HTTP helpers and the host's `n8n-workflow` peer. No external runtime dependencies.

```sh
npm ci
npm run build
npm run lint
npm test
npx --yes @n8n/scan-community-package@1.8.1 .
npm pack
```

When changing the version, update the user agent in `nodes/Spatius/version.ts` and run the version test.

[Authentication](https://docs.spatius.ai/api-reference/authentication) · [Video API](https://docs.spatius.ai/openapi/video-open-api.json) · [Avatar API](https://docs.spatius.ai/openapi/avatar-open-api.json) · [Polling and retries](https://docs.spatius.ai/agent-tools/mcp.md) · [License](LICENSE)
