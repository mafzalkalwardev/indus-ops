# Owner intelligence

Private history stays out of git. The hub can store it only after the owner types it into the Voice panel or calls the owner-memory API. The database holds ciphertext. `data/` is gitignored.

## Identity the code may show

The public profile stored in source is the name Muhammad Afzal Kalwar, the conversational name Afzal, the GitHub user `mafzalkalwardev`, the portfolio, Linktree, and Tapvio URLs, the languages Sindhi, Urdu, and English, the timezone Asia/Karachi, and the professional positioning he asked to use. Education, family, finances, and other private history are not in the repository.

Nothing in that profile is treated as a completed project. INDUS AI OS and INDUS Ops are separate entries. A missing checkout is `not-verified`. A present checkout is `checkout-present`. Neither status means finished.

## Workspaces

Notes are stored in one of four workspaces: `agency`, `carrier-directory`, `transports`, or `personal`. A read from one workspace does not return another. Fleet memory search does not read this table. Customer-facing agents have no route to it.

Each record has provenance, confidence, a timestamp, visibility `owner`, and can be corrected, exported, or deleted. A correction leaves the old row out of the normal read. Delete wipes the ciphertext.

Passwords, API keys, and private-key blocks are rejected. They belong in the credential vault.

## Rules the hub keeps in front of the owner

Local models, no paid API without approval, a split between planning and execution, no claim of completion without evidence, and untrusted treatment of inbound mail and pages. Emergency stop remains on the Missions tab.

## Integrations

`prepareOutreach` records that a carrier email or call may be drafted only when consent is present and the lead is not suppressed. The function's `sent` field is false. It does not contact Voxyrn, Mailforge, or a social network. Registering a social account with `impersonation: true` is refused.

## Anonymized survey findings

Responses are still being collected. Nothing from that survey was imported in this change.

`POST /api/owner/survey` accepts 1 to 40 consolidated findings only when `ownerApproved` is true. Each finding is stored as `opinion` or `fact`. An opinion is labeled “Opinion, not a verified fact” and is not promoted. The table has no respondent, email, name, or address column. A payload that carries one of those keys, or a statement with an email or a phone number, is rejected. Statements are encrypted with the owner key.

## Panel

The hub Voice tab is owner-login only. It auditions an agent, sets speed, pause, language, and breath frequency, and can stop the active job. Speaking animation follows the live queue, not a timer pretending to talk.
