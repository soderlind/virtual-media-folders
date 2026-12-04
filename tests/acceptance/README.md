# Acceptance tests: VMF with all add-ons

These Playwright tests cover Virtual Media Folders running on a real WordPress site with every VMFA add-on active. Each test checks one criterion from [CRITERIA.md](./CRITERIA.md), and the test titles start with that criterion's ID.

## Prerequisites

- A running Local by Flywheel site (WordPress 7.2+) with VMF and all VMFA add-ons active. HappyFiles does not need to be active.
- WP-CLI, called through the `wp-cli-local` wrapper script. Set `WP_CLI_WRAPPER` to point at a different wrapper.
- Node 23.6+, so the TypeScript helpers run without a build step.
- A git-ignored `../../.env` file in the VMF root:

  ```sh
  WP_BASE_URL=http://plugins.local
  WP_SITE_DIR=/path/to/app/public
  WP_ADMIN_USER=vmfe2eadmin
  WP_ADMIN_PASS=…
  WP_EDITOR_USER=vmfe2eeditor
  WP_EDITOR_PASS=…
  ```

  The editor role needs an Editorial Workflow inbox folder.

## Run

```sh
cd tests/acceptance
npm ci
npx playwright install chromium
npx playwright test                 # full suite, about 2 minutes
npx playwright test -g "AC-06"      # a single criterion
npx playwright show-report
```

## How the suite controls the site

- **State changes:** global setup saves `vmfo_options`, then turns on Show All Media. Global teardown restores the saved option and deletes every attachment, folder, HappyFiles term and rule whose name starts with `e2e-`.
- **Background jobs:** Action Scheduler groups (`vmfa-folder-exporter`, `vmfa-media-cleanup`, `vmfa-ai-organizer`, `vmfa-migrate`) run through WP-CLI. The tests don't wait for WP-Cron.
- **AI stub:** for AC-15, [fixtures/vmf-e2e-stub.php](./fixtures/vmf-e2e-stub.php) is copied into `mu-plugins` for the duration of the test. It answers the OpenAI HTTP call and limits the scan to `e2e-ai-*` files. Teardown always removes it. If a run is aborted, check that it is gone, because a leftover mu-plugin is loaded on every request.
- **HappyFiles:** AC-16 creates `happyfiles_category` terms directly, so HappyFiles itself does not need to be installed.
- **View transitions:** WordPress 7.2 turns on cross-document view transitions in wp-admin. In headless Chromium this stalls `requestAnimationFrame` after navigation, and clicks then hang. The config sets `contextOptions: { reducedMotion: 'reduce' }`, which makes WordPress skip the transitions. A top-level `use.reducedMotion` does not work for this. Any context you create yourself needs the same option.

## AI contribution attribution

Assisted-by: GitHub Copilot:claude-opus-4 [Playwright]
