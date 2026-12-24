# @spatius/n8n-nodes-spatius

Official **[Spatius](https://www.spatius.ai)** community node for [n8n](https://n8n.io/) — generate AI avatar videos from scripts or audio files, create custom avatars, track rendering jobs, and download MP4 files in your workflows. Supports **AI Agent tool usage**.

- **Generate presenter videos** from text scripts (with voice, language, and speed controls) or your own audio URL
- **Create and manage custom avatars** from a portrait image URL
- **Built-in polling & binary MP4 output** so you can pass rendered videos straight to Google Drive, Slack, S3, or social publishing nodes
- **AI Agent ready** (`usableAsTool: true`) — attach Spatius directly to an n8n AI Agent

Get your **App ID** and **API Key** in [Spatius Studio](https://app.spatius.ai).

## Installation

### Self-hosted n8n

Follow the [n8n community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/):

1. Open your n8n instance and go to **Settings → Community nodes**.
2. Click **Install a community node**.
3. Enter `@spatius/n8n-nodes-spatius`, confirm the prompt, and click **Install**.

### n8n Cloud

Search for **Spatius** in the n8n Nodes panel once official community node verification is live.

## Credentials

1. Open [Spatius Studio](https://app.spatius.ai) and create or select an application.
2. Copy the application's **App ID** and **API Key**.
3. In n8n, create a new **Spatius API** credential, paste both values, and click **Test** to verify access.

The credential sends `X-App-ID` and `X-API-Key` to `https://console.spatius.ai/v1/open`. See [Authentication](https://docs.spatius.ai/api-reference/authentication) for details.

## Operations

| Resource | Operation | Description |
| --- | --- | --- |
| **Video** | **Create** | Generate an avatar video from a **Script** (text + voice ID) or **Audio URL**. Optionally wait for completion and download the MP4. |
| **Video** | **Get Job** | Check rendering status (`queued`, `processing`, `succeeded`, `failed`, `expired`) and job metadata by **Job ID**. |
| **Video** | **Get Many Jobs** | List video jobs with optional status filter and pagination (`Return All` or `Limit`). |
| **Video** | **Download** | Fetch a fresh signed link for a completed **Job ID** and return the MP4 in `binary.data`. |
| **Avatar** | **Create** | Create a custom avatar from a public portrait **Image URL** (optional **Wait for Completion**). |
| **Avatar** | **Get** | Retrieve details for a specific **Avatar ID**. |
| **Avatar** | **Get Many** | List avatars owned by your account (`id`, `name`, and metadata). |
| **Avatar** | **Get Many Public** | Browse Prism (default) or Spectrum avatars, or select both. Exclude specific avatars with a comma-separated list of UUIDs. |
| **Avatar** | **Get Many Custom** | List Studio and API creations. Filter by status and read `avatarModel` when available. Requires an Open API policy. |
| **Avatar** | **Get Job** | Check avatar creation job status by **Job ID**. |
| **Avatar** | **Get Many Jobs** | List avatar creation jobs with optional status filter. |
| **Account** | **Get Credits** | Read [available credits](https://docs.spatius.ai/api-reference/credits/get-credit-balance) in `balance.availableCredits` as an integer string. Unlimited accounts return `balance.isUnlimited: true` without an amount. |
| **Account** | **Get Subscription** | Check the [plan](https://docs.spatius.ai/api-reference/subscription/get-account-subscription), billing period, status, realtime connection and session limits, and any `scheduledChange`. |

Use **Return All** or **Limit** for lists. Each result becomes one n8n item. For video, use a Prism avatar. Pass the public avatar’s `id` or a successful custom avatar’s `avatarId` via **By ID**.

Account operations cover all apps on the account. `subscription.entitlements.monthlyCredits` is the plan allowance. Use **Get Credits** for the remaining balance.

## Quick Start: Generate a Video

1. Add the **Spatius** node and select **Video → Create**.
2. Select an avatar **From List** (or pass a UUID via **By ID**).
3. Choose a **Source**:
   - **Script**: enter **Text** and **Voice ID** (optional language and speed under **Script Options**).
   - **Audio URL**: provide a direct public HTTPS URL to your audio file.
4. Pick a delivery mode:
   - **One-step (Wait + Download)**: enable **Wait for Completion** and **Download Video** to receive the rendered MP4 directly in `binary.data` for downstream nodes (Google Drive, Slack, HTTP Upload, etc.).
   - **Async (recommended for batches)**: leave **Wait for Completion** off, save `{{$json.jobId}}`, poll with **Video → Get Job**, and fetch the file with **Video → Download** once `status` is `succeeded`.

### Background & MP4 Format

| Background setting | Returned MP4 (`Download` or `Wait + Download Video`) |
| --- | --- |
| **Background URL** set (public image) | MP4 composited over your background image (`Cover`, `Contain`, or `Stretch`). |
| **Background URL** omitted | Transparent HEVC MP4 (using the API's separate `hevcVideoUrl` link; requires an HEVC-capable player or editor). |

See [Video Generation API](https://docs.spatius.ai/api-reference/video-generation) for details. Sample workflow JSON files are available in the [examples folder on GitHub](https://github.com/spatius-ai/n8n-nodes-spatius/tree/main/examples).

## Using with AI Agents

The Spatius node can be attached directly as a tool to an n8n **AI Agent** node. When giving an agent access to video or avatar creation, limit exposed operations to what the workflow needs and consider adding a human-in-the-loop approval step for billable generation actions.

## Notes & Limits

- **Polling & timeouts**: Built-in wait polls video jobs every 15 s and avatar jobs every 5 s (default deadline 600 s, configurable 1–3,600 s). Download timeout is 120 s.
- **Signed URL expiry**: Download links last up to 15 minutes and expire no later than the job itself. If a link expires while the job is still available, run **Video → Download** again with the same **Job ID** to refresh it.
- **Retries & idempotency**: Keep n8n **Retry On Fail** off for creation operations to avoid duplicate billable jobs. For uncertain video submissions, reuse the same **Request ID** UUID with an identical request body.
- **Dimensions & avatar images**: Explicit video width/height must be even integers between 64 and 1920 (up to 2,073,600 pixels). Avatar creation requires an approved account and a public JPEG or opaque PNG with one clear face (≤ 5 MiB, shorter side ≥ 340 px).

## Compatibility

- Tested on **n8n 2.50.19** and **Node.js 24**.
- Uses n8n's built-in HTTP helpers with **zero external runtime dependencies** (`dependencies: {}`).

## Resources

- [Spatius Website](https://www.spatius.ai)
- [Spatius Studio (API Keys & Avatars)](https://app.spatius.ai)
- [Authentication Docs](https://docs.spatius.ai/api-reference/authentication)
- [Video Generation API Docs](https://docs.spatius.ai/api-reference/video-generation)
- [Avatar API Docs](https://docs.spatius.ai/api-reference/avatars/create-an-avatar)
- [n8n Community Nodes Documentation](https://docs.n8n.io/integrations/community-nodes/installation/)
- [GitHub Repository & Examples](https://github.com/spatius-ai/n8n-nodes-spatius) · [MIT License](https://github.com/spatius-ai/n8n-nodes-spatius/blob/main/LICENSE)

## Development

```sh
npm ci
npm run build
npm run lint
npm test
npx --yes @n8n/scan-community-package@1.8.1 .
npm pack
```
