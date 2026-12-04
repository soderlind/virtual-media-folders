import { defineConfig, devices } from '@playwright/test';

process.loadEnvFile( new URL( '../../.env', import.meta.url ).pathname );

/**
 * Runs against an already running Local site (no webServer): the suite shares one live
 * WordPress install, so tests run serially in a single worker.
 */
export default defineConfig( {
	testDir: '.',
	testMatch: '**/*.e2e.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [ [ 'list' ], [ 'html', { open: 'never' } ] ],
	globalSetup: './global-setup.ts',
	globalTeardown: './global-teardown.ts',
	use: {
		baseURL: process.env.WP_BASE_URL,
		storageState: '.auth/admin.json',
		viewport: { width: 1440, height: 900 },
		// WP 7.2 wp-admin enables cross-document view transitions unless reduced motion is preferred;
		// in headless Chromium they stall requestAnimationFrame after a click navigation.
		contextOptions: { reducedMotion: 'reduce' },
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
	},
	projects: [ { name: 'chromium', use: { ...devices[ 'Desktop Chrome' ], viewport: { width: 1440, height: 900 } } } ],
} );
