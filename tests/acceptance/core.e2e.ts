import { expect, test } from '@playwright/test';
import { attachmentIdByFile, createFolder, folderIdByName, foldersOf, importMedia, makePng, uid } from './lib/wp.ts';
import { folderButton, folderNav, mediaItem, openFolder, uploadViaUi } from './lib/ui.ts';

test.describe( 'Core folders', () => {
	test( 'AC-01 folder tree shows All Media and Uncategorized', async ( { page } ) => {
		await page.goto( '/wp-admin/upload.php?mode=folder' );
		const tree = page.getByRole( 'tree', { name: 'Folder tree' } );
		await expect( tree.getByRole( 'button', { name: /^All Media\b/ } ) ).toBeVisible();
		await expect( tree.getByRole( 'button', { name: /^Uncategorized \d+ items?$/ } ) ).toBeVisible();
	} );

	test( 'AC-02 create, rename and delete a folder', async ( { page } ) => {
		const name = `e2e-crud-${ uid() }`;
		const renamed = `${ name }-renamed`;
		await openFolder( page, 'uncategorized' );

		await folderNav( page ).getByRole( 'button', { name: 'Create Folder' } ).click();
		const create = page.getByRole( 'dialog', { name: 'Create Folder' } );
		await create.getByRole( 'textbox', { name: 'Folder Name' } ).fill( name );
		await create.getByRole( 'button', { name: 'Create' } ).click();
		await expect( folderButton( page, name ) ).toBeVisible();

		await folderButton( page, name ).click();
		await expect( page ).toHaveURL( /vmfo_folder=\d+/ );
		await folderNav( page ).getByRole( 'button', { name: 'Rename Folder' } ).click();
		const edit = page.getByRole( 'dialog', { name: 'Edit Folder' } );
		await edit.getByRole( 'textbox', { name: 'Folder Name' } ).fill( renamed );
		await edit.getByRole( 'button', { name: 'Save' } ).click();
		await expect( folderButton( page, renamed ) ).toBeVisible();

		await folderButton( page, renamed ).click();
		await folderNav( page ).getByRole( 'button', { name: 'Delete Folder' } ).click();
		const del = page.getByRole( 'dialog', { name: 'Delete Folder' } );
		await del.getByRole( 'button', { name: 'Delete', exact: true } ).click();
		await expect( del ).toBeHidden();

		await page.reload();
		await expect( page.getByRole( 'tree', { name: 'Folder tree' } ) ).toBeVisible();
		await expect( folderButton( page, renamed ) ).toHaveCount( 0 );
		expect( folderIdByName( renamed ) ).toBeNull();
	} );

	test( 'AC-03 bulk move two items into a folder', async ( { page } ) => {
		const id = uid();
		const source = createFolder( `e2e-src-${ id }` );
		const target = `e2e-bulk-${ id }`;
		const targetId = createFolder( target );
		const files = [ makePng( `e2e-bulk-a-${ id }` ), makePng( `e2e-bulk-b-${ id }` ) ];
		const atts = files.map( ( f ) => importMedia( f, [ source ] ) );

		await openFolder( page, source );
		await page.getByRole( 'button', { name: 'Bulk select' } ).click();
		for ( const f of files ) {
			await mediaItem( page, f ).click();
		}
		await folderNav( page ).getByRole( 'combobox' ).selectOption( { label: target } );
		await folderNav( page ).getByRole( 'button', { name: 'Apply' } ).click();

		await expect( folderButton( page, target ) ).toHaveAccessibleName( `${ target } 2 items` );
		for ( const a of atts ) {
			await expect.poll( () => foldersOf( a ) ).toEqual( [ targetId ] );
		}
		await openFolder( page, targetId );
		for ( const f of files ) {
			await expect( mediaItem( page, f ) ).toBeVisible();
		}
		await expect( page.getByRole( 'checkbox', { name: new RegExp( `^e2e-bulk-[ab]-${ id }$` ) } ) ).toHaveCount( 2 );
	} );

	test( 'AC-04 upload into the selected folder', async ( { page } ) => {
		const name = `e2e-up-${ uid() }`;
		const folder = createFolder( name );
		const file = makePng( name );

		await openFolder( page, folder );
		await uploadViaUi( page, file );
		await expect.poll( () => attachmentIdByFile( `${ name }.png` ), { timeout: 30_000 } ).not.toBeNull();
		const att = attachmentIdByFile( `${ name }.png` )!;
		await expect.poll( () => foldersOf( att ) ).toEqual( [ folder ] );

		await page.reload();
		await expect( mediaItem( page, file ) ).toBeVisible();
	} );
} );
