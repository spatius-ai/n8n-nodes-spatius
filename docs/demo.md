# Two-minute walkthrough

Record only an isolated demo with fictitious data. Keep credential forms, personal data, execution exports, URLs and network panels out of frame. Label mocked footage clearly. Use pre-recorded results to avoid duplicate submissions.

| Time | Screen and narration |
| --- | --- |
| 0:00–0:15 | Show an inactive Manual Trigger → Spatius workflow. “This example uses simulated Spatius responses and a one-second local MP4. We will track an asynchronous job and pass the file to another step.” |
| 0:15–0:30 | Select the saved **Spatius API** credential. Show only its successful test indicator. “The credential holds the application pair. The test checks read access. Creation requires a separate budget check.” |
| 0:30–0:45 | Open **Avatar → Get Many**, limit to five and show fixture names. “Choose an owned avatar from the list or enter an accessible avatar ID.” |
| 0:45–1:05 | Open **Video → Create**. Choose **From List**, **Script**, text and a demo voice. Point out **Audio URL**, request ID, lead-in 0 and the default disabled wait. “Each input item submits one job. Keep its request ID and inputs together.” |
| 1:05–1:25 | Show the saved receipt, then **Get Job** and a completed example. “Save jobId. Check status about every 15 seconds. Stop on failure or expiry. Resume a timed-out workflow with the existing job ID.” |
| 1:25–1:45 | Open **Video → Download** and its Binary tab. Show field **data** and preview the fixture. “The node obtains a fresh link and fetches the MP4 without sending application credentials to the file host.” |
| 1:45–2:00 | Show a separate prepared **Create** example with **Wait for Completion** and **Download Video** enabled. “Without a background image, this returns a transparent HEVC MP4. A downstream storage step reads binary field data. Require human approval for any AI tool that creates jobs.” |
