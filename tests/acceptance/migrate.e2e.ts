import { expect, test } from '@playwright/test';
import { folderIdByName, foldersOf, importMedia, makePng, runActions, uid, wp } from './lib/wp.ts';

test.describe( 'Migration', () => {
	test( 'AC-16 migrate a HappyFiles folder and its assignment', async ( { page } ) => {
		const id = uid();
		const folder = `e2e-hf-${ id }`;
		const att = importMedia( makePng( `e2e-hf-${ id }` ) );
		// HappyFiles is not installed; its taxonomy data is enough for the migrate driver to detect it.
		wp(
			'eval',
			`register_taxonomy( 'happyfiles_category', 'attachment' );
			$t = wp_insert_term( ${ JSON.stringify( folder ) }, 'happyfiles_category' );
			if ( is_wp_error( $t ) ) { WP_CLI::error( $t->get_error_message() ); }
			wp_set_object_terms( ${ att }, [ $t['term_id'] ], 'happyfiles_category' );`
		);

		await page.goto( '/wp-admin/upload.php?page=vmfo-settings&tab=migrate' );
		await page.getByRole( 'row', { name: /^HappyFiles / } ).getByRole( 'button', { name: 'Select' } ).click();
		await expect( page.getByRole( 'listitem' ).filter( { hasText: folder } ) ).toBeVisible();
		await page.getByRole( 'button', { name: 'Start Migration' } ).click();

		await expect( async () => {
			runActions( 'vmfa-migrate' );
			await expect( page.locator( '#wpbody-content' ).getByText( 'Migration completed successfully!' ) ).toBeVisible( { timeout: 3_000 } );
		} ).toPass( { timeout: 60_000 } );

		const vmfFolder = folderIdByName( folder );
		expect( vmfFolder, `VMF folder ${ folder } created` ).not.toBeNull();
		expect( foldersOf( att ) ).toContain( vmfFolder );
	} );
} );
