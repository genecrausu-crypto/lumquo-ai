# Creative provider catalogue notes

Last reviewed: December 30, 2026.

## Free no-key image route

Pollinations Classic documents a no-account, no-key image endpoint at
`https://image.pollinations.ai/prompt/{prompt}`. Its published limits are one image
per 45 seconds per IP and output scaled within 768×768. This is a limited public
endpoint, not a guaranteed production API. Prompts are sent to Pollinations.

Official reference: https://gen.pollinations.ai/docs/tag/image

## Account-based free quota: Cloudflare Workers AI

Cloudflare Workers AI includes 10,000 Neurons per day on the Free plan. On Workers
Paid, usage above that allocation is billed at $0.011 per 1,000 Neurons. Free-plan
requests fail after the daily allocation is exhausted. FLUX.1 schnell is listed as
a Cloudflare-hosted text-to-image model.

This is not a no-key API: a Cloudflare account and a server-side Workers AI binding
or API token are required. The catalogue therefore marks it `metered_api`,
`not_connected`, and disabled by default. It has no registered Lumquo adapter.
Do not enable it, request credentials, or call it without separate owner approval
of account setup and usage boundaries.

Official references:
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/

## Manual consumer apps versus APIs

A consumer app's free allowance is not a free developer API. Google announced a temporary
Google Vids offer of up to 25 AI videos per month through January 31, 2027 for personal
Google and Google Workspace accounts; the normal allowance is lower and account eligibility
or rollout may vary. This is still a manual app workflow: Lumquo cannot call the Vids app or
consume the user's allowance. Paid developer APIs remain disconnected. Local inference
remains out of scope for the known 4 GB Radeon RX 580.

## Video generation

No true AI-video provider is connected to Lumquo's end-to-end project workflow.
The browser-rendered Video Studio creates storyboard-style animation, not
provider-generated footage. Manual Google Vids export/import remains distinct
from API automation. The current temporary consumer-app allowance does not make Vids a
free developer API or an automated Lumquo video provider.
