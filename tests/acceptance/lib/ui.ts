import { expect, type Locator, type Page } from '@playwright/test';
import path from 'node:path';

const escape = ( s: string ): string => s.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );

export const folderNav = ( page: Page ): Locator => page.getByRole( 'navigation', { name: 'Media folders' } );

/** The clickable tree button for a folder, e.g. "e2e-x 2 items". */
export const folderButton = ( page: Page, name: string ): Locator =>
	folderNav( page ).getByRole( 'button', { name: new RegExp( `^${ escape( name ) } \\d+ items?$` ) } );

/** Grid item checkbox; WordPress titles uploads with the filename minus extension. */
export const mediaItem = ( page: Page, file: string ): Locator =>
	page.getByRole( 'checkbox', { name: path.basename( file, path.extname( file ) ), exact: true } );

export async function openFolder( page: Page, folder: number | 'uncategorized' ): Promise<void> {
	await page.goto( `/wp-admin/upload.php?mode=folder&vmfo_folder=${ folder }` );
	await expect( page.getByRole( 'tree', { name: 'Folder tree' } ) ).toBeVisible();
}

/** Upload through the Media Library "Add Media File" uploader. */
export async function uploadViaUi( page: Page, file: string ): Promise<void> {
	await page.getByRole( 'button', { name: 'Add Media File' } ).click();
	const chooser = page.waitForEvent( 'filechooser' );
	await page.getByRole( 'button', { name: 'Select Files' } ).click();
	await ( await chooser ).setFiles( file );
}

/** Collect console errors and 5xx responses (with URL) for the lifetime of the page. */
export function trackConsoleErrors( page: Page ): string[] {
	const errors: string[] = [];
	page.on( 'console', ( m ) => {
		// The bare resource message has no URL; the response listener below reports it instead.
		if ( m.type() === 'error' && ! m.text().startsWith( 'Failed to load resource' ) ) {
			errors.push( m.text() );
		}
	} );
	page.on( 'response', ( r ) => {
		if ( r.status() >= 500 ) {
			errors.push( `${ r.status() } ${ r.request().method() } ${ r.url() }` );
		}
	} );
	page.on( 'pageerror', ( e ) => errors.push( e.message ) );
	return errors;
}
