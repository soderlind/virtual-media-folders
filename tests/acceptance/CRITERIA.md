# Acceptance criteria: VMF with all add-ons

Contract for the Playwright suite in this folder. Every test title starts with one of these IDs.
Environment: Local site `http://plugins.local` (WordPress 7.2), Virtual Media Folders plus all 11 VMFA add-ons active.

Actors:

- **Admin**: `vmfe2eadmin` (administrator)
- **Editor**: `vmfe2eeditor` (editor, inbox configured during setup)

Credentials are in the git-ignored `../../.env`. All test data is prefixed `e2e-` and removed in global teardown.

| ID | Journey | Actor | Given | When | Then (evidence) |
| --- | --- | --- | --- | --- | --- |
| AC-01 | Core tree | Admin | Media Library in grid mode; setup enables **Show All Media** | page loads | The "Media folders" tree shows **All Media** and **Uncategorized** |
| AC-02 | Folder CRUD | Admin | Media Library grid | create folder X, rename it, delete it | X appears; the new name shows; after reload, X is gone |
| AC-03 | Bulk move | Admin | Two e2e attachments, folder X | select both, **Move to folder…** X, **Apply** | X shows a count of 2; filtering by X lists exactly those two |
| AC-04 | Upload into folder | Admin | Folder X selected | upload a file | After reload, the file is in X |
| AC-05 | Editorial inbox | Editor / Admin | Editor role has an inbox folder; folder X exists | editor uploads while X is selected | File lands in the inbox, not X. An admin doing the same keeps the file in X |
| AC-06 | Editorial review | Admin | A file in the inbox | approve it on **Media Review** to folder Y | File is in Y and no longer in the inbox |
| AC-07 | Rules engine | Admin | Rule: filename contains `e2e-rule`, then assign to folder R | upload `e2e-rule-*.png` | File is in R |
| AC-08 | Multi-folder | Admin | Attachment in X, folder Z | add it to Z, then remove it from Z | Listed in both X and Z; after removal, only in X |
| AC-09 | Folder exporter | Admin | X contains e2e files | export X | A ZIP downloads and contains X's files |
| AC-10 | Media cleanup | Admin | Cleanup screen | run a scan (**Re-scan** if one already exists) | Scan completes with no 5xx responses; the Unused, Duplicates and Oversized tabs render without errors |
| AC-11 | Smart folders | Admin | A fresh e2e image upload | open a Recent/Images smart folder | The e2e file is listed |
| AC-12 | Search | Admin | An e2e file with a unique name | search the grid for that name | The item is returned and an unrelated item is filtered out (Loupe search, or core search when Loupe is inactive) |
| AC-13 | Add-on Manager | Admin | Add-on Manager page | page loads | Every active add-on that the catalog lists shows **Status: Active**. The catalog is a curated subset, so add-ons it leaves out (for example Multi-Folder and Smart Folders) are not required |
| AC-14 | Settings smoke | Admin | VMF Settings | open each add-on tab, plus the AI Organizer tab and its sub-tabs (Media Scanner, Settings, AI Provider) | Each shows a heading and logs no console errors |
| AC-15 | AI scan | Admin | OpenAI HTTP calls are stubbed by a temporary mu-plugin | scan e2e images (the stub limits the scan to `e2e-ai-*` files), then **Apply** | A suggestion preview shows; the images move to the suggested folder |
| AC-16 | Migration | Admin | A HappyFiles folder `e2e-hf` with one attachment, seeded via WP-CLI | run Migration with HappyFiles as the source | VMF folder `e2e-hf` contains that attachment |

Policy:

- Chromium only, no retries.
- App bugs are reported, never patched by the suite. A test is marked `test.fail()` only with the maintainer's approval.
- Add-ons migrate, search and smart-folders stay active after the run.

How to run the suite and the test seams it uses: see [README.md](./README.md).
