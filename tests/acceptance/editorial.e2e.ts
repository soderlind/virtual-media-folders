import { expect, test } from '@playwright/test';
import { attachmentIdByFile, createFolder, folderIdBySlug, foldersOf, importMedia, makePng, uid } from './lib/wp.ts';
import { openFolder, uploadViaUi } from './lib/ui.ts';

const NEEDS_REVIEW_SLUG = 'vmfa-needs-review';

test.describe( 'Editorial workflow', () => {
	test( 'AC-05 editor uploads go to the inbox, admin uploads stay in the selected folder', async ( { page, browser } ) => {
		const id = uid();
		const folder = createFolder( `e2e-inbox-x-${ id }` );
		const inbox = folderIdBySlug( NEEDS_REVIEW_SLUG );
		expect( inbox, 'Needs Review folder exists' ).not.toBeNull();

		const editorCtx = await browser.newContext( { storageState: '.auth/editor.json', reducedMotion: 'reduce' } );
		try {
			const editor = await editorCtx.newPage();
			const editorFile = makePng( `e2e-ed-${ id }` );
			await openFolder( editor, folder );
			await uploadViaUi( editor, editorFile );
			await expect.poll( () => attachmentIdByFile( `e2e-ed-${ id }.png` ), { timeout: 30_000 } ).not.toBeNull();
			const editorAtt = attachmentIdByFile( `e2e-ed-${ id }.png` )!;
			await expect.poll( () => foldersOf( editorAtt ) ).toEqual( [ inbox ] );
		} finally {
			await editorCtx.close();
		}

		const adminFile = makePng( `e2e-adm-${ id }` );
		await openFolder( page, folder );
		await uploadViaUi( page, adminFile );
		await expect.poll( () => attachmentIdByFile( `e2e-adm-${ id }.png` ), { timeout: 30_000 } ).not.toBeNull();
		const adminAtt = attachmentIdByFile( `e2e-adm-${ id }.png` )!;
		await expect.poll( () => foldersOf( adminAtt ) ).toEqual( [ folder ] );
	} );

	test( 'AC-06 approve an inbox item into a folder on Media Review', async ( { page } ) => {
		const id = uid();
		const target = `e2e-approved-${ id }`;
		const targetId = createFolder( target );
		const inbox = folderIdBySlug( NEEDS_REVIEW_SLUG )!;
		const title = `e2e-review-${ id }`;
		const att = importMedia( makePng( title ), [ inbox ] );

		await page.goto( '/wp-admin/upload.php?page=vmfa-review' );
		await expect( page.getByRole( 'heading', { name: /^Media Review/, level: 1 } ) ).toBeVisible();
		const item = page.getByRole( 'listitem' ).filter( { has: page.getByRole( 'heading', { name: title, exact: true } ) } );
		await item.getByRole( 'checkbox' ).check();
		await page
			.getByRole( 'combobox' )
			.filter( { has: page.getByRole( 'option', { name: 'Select destination…' } ) } )
			.selectOption( { label: target } );
		page.once( 'dialog', ( d ) => d.accept() );
		await page.getByRole( 'button', { name: /Apply$/ } ).click();

		await expect.poll( () => foldersOf( att ) ).toEqual( [ targetId ] );
		await page.reload();
		await expect( page.getByRole( 'heading', { name: title, exact: true } ) ).toHaveCount( 0 );
	} );
} );
