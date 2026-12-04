import { chromium, type FullConfig } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { wp } from './lib/wp.ts';

export const STATE_FILE = '.auth/site-state.json';

async function login( baseURL: string, user: string, pass: string, file: string ): Promise<void> {
	const browser = await chromium.launch();
	const page = await browser.newPage( { baseURL } );
	await page.goto( '/wp-login.php' );
	await page.getByLabel( 'Username or Email Address' ).fill( user );
	await page.getByLabel( 'Password', { exact: true } ).fill( pass );
	await page.getByRole( 'button', { name: 'Log In' } ).click();
	await page.waitForURL( /wp-admin/ );
	await page.context().storageState( { path: file } );
	await browser.close();
}

export default async function globalSetup( config: FullConfig ): Promise<void> {
	const baseURL = config.projects[ 0 ].use.baseURL as string;
	mkdirSync( '.auth', { recursive: true } );

	// Remember the original VMF options so teardown can restore them, then show "All Media".
	const original = wp( 'eval', `echo wp_json_encode( get_option( 'vmfo_options', null ) );` );
	writeFileSync( STATE_FILE, JSON.stringify( { vmfo_options: JSON.parse( original ) } ) );
	wp(
		'eval',
		`update_option( 'vmfo_options', array_merge( (array) get_option( 'vmfo_options', [] ), [ 'show_all_media' => true ] ) );`
	);

	await login( baseURL, process.env.WP_ADMIN_USER!, process.env.WP_ADMIN_PASS!, '.auth/admin.json' );
	await login( baseURL, process.env.WP_EDITOR_USER!, process.env.WP_EDITOR_PASS!, '.auth/editor.json' );
}
