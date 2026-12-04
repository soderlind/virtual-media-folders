import { expect, test } from '@playwright/test';
import { createFolder, foldersOf, importMedia, installAiStub, makePng, removeAiStub, runActions, uid } from './lib/wp.ts';

test.describe( 'AI Organizer', () => {
	test( 'AC-15 a stubbed AI scan previews a suggestion and applies it', async ( { page } ) => {
		const id = uid();
		const target = `e2e-ai-target-${ id }`;
		const targetId = createFolder( target );
		// The stub only answers for files named e2e-ai-* and scopes the scan to them.
		const att = importMedia( makePng( `e2e-ai-${ id }` ) );
		installAiStub( targetId );
		try {
			page.on( 'dialog', ( d ) => d.accept() );
			await page.goto( '/wp-admin/upload.php?page=vmfo-settings&tab=ai-organizer' );
			const startNew = page.getByRole( 'button', { name: 'Start New Scan' } );
			if ( await startNew.isVisible() ) {
				await startNew.click();
			}
			await expect( page.getByRole( 'radio', { name: 'Organize Unassigned' } ) ).toBeChecked();
			await expect( page.getByRole( 'checkbox', { name: 'Preview mode (dry run)' } ) ).toBeChecked();
			await page.getByRole( 'button', { name: 'Preview Changes' } ).click();

			const preview = page.getByRole( 'dialog', { name: 'Preview Changes' } );
			const row = preview.getByRole( 'row', { name: new RegExp( `^#${ att } ${ target } ` ) } );
			await expect( async () => {
				runActions( 'vmfa-ai-organizer' );
				await expect( row ).toBeVisible( { timeout: 3_000 } );
			} ).toPass( { timeout: 90_000 } );
			await expect( preview.getByText( /1\s*Will be assigned to existing folders/ ) ).toBeVisible();
			// Guard: never apply a preview that touches non-e2e media.
			await expect( preview.getByRole( 'row', { name: /^#\d+/ } ) ).toHaveCount( 1 );

			await preview.getByRole( 'button', { name: 'Apply Changes' } ).click();
			await expect( async () => {
				runActions( 'vmfa-ai-organizer' );
				expect( foldersOf( att ) ).toEqual( [ targetId ] );
			} ).toPass( { timeout: 60_000 } );
		} finally {
			removeAiStub();
		}
	} );
} );
