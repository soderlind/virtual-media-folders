import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	attachmentIdByFile,
	createFolder,
	foldersOf,
	importMedia,
	makePng,
	runActions,
	uid,
	wp,
} from './lib/wp.ts';
import { folderNav, mediaItem, openFolder, trackConsoleErrors, uploadViaUi } from './lib/ui.ts';

const SETTINGS = '/wp-admin/upload.php?page=vmfo-settings';

test.describe( 'Rules Engine', () => {
	test( 'AC-07 a filename rule assigns matching uploads to its folder', async ( { page } ) => {
		const id = uid();
		const target = `e2e-rule-target-${ id }`;
		const targetId = createFolder( target );
		const file = makePng( `e2e-rule-${ id }` );

		await page.goto( `${ SETTINGS }&tab=rules-engine` );
		await page.getByRole( 'button', { name: 'Add Rule' } ).click();
		const dialog = page.getByRole( 'dialog', { name: 'Add Rule' } );
		await dialog.getByRole( 'textbox', { name: 'Rule Name' } ).fill( `e2e-rule-${ id }` );
		await dialog.getByRole( 'combobox' ).first().selectOption( { label: target } );
		await dialog.getByRole( 'button', { name: 'Add Condition' } ).click();
		await dialog
			.getByRole( 'combobox' )
			.filter( { has: page.getByRole( 'option', { name: 'Select condition…' } ) } )
			.selectOption( { label: 'Filename matches regex' } );
		await dialog.getByPlaceholder( '^IMG_.*' ).fill( `e2e-rule-${ id }` );
		await dialog.getByRole( 'button', { name: 'Save Rule' } ).click();
		await expect( dialog ).toBeHidden();
		await expect( page.getByText( `e2e-rule-${ id }`, { exact: true } ) ).toBeVisible();

		await openFolder( page, 'uncategorized' );
		await uploadViaUi( page, file );
		await expect.poll( () => attachmentIdByFile( `e2e-rule-${ id }.png` ), { timeout: 30_000 } ).not.toBeNull();
		const att = attachmentIdByFile( `e2e-rule-${ id }.png` )!;
		await expect.poll( () => foldersOf( att ) ).toEqual( [ targetId ] );
	} );
} );

test.describe( 'Multi-folder', () => {
	test( 'AC-08 add an item to a second folder and remove it again', async ( { page } ) => {
		const id = uid();
		const home = createFolder( `e2e-mf-x-${ id }` );
		const extra = `e2e-mf-z-${ id }`;
		const extraId = createFolder( extra );
		const file = makePng( `e2e-mf-${ id }` );
		const att = importMedia( file, [ home ] );

		await openFolder( page, home );
		await page.getByRole( 'button', { name: 'Bulk select' } ).click();
		await mediaItem( page, file ).click();
		await folderNav( page ).getByRole( 'button', { name: 'Add to folder' } ).click();
		await page.getByRole( 'button', { name: extra, exact: true } ).click();
		await expect( page.getByText( /Added to/ ) ).toBeVisible();
		await expect.poll( () => foldersOf( att ).sort() ).toEqual( [ home, extraId ].sort() );

		await openFolder( page, extraId );
		await expect( mediaItem( page, file ) ).toBeVisible();
		await mediaItem( page, file ).getByRole( 'button', { name: 'Remove from folder' } ).click();
		await expect( page.getByText( 'Removed from folder.' ) ).toBeVisible();
		await expect.poll( () => foldersOf( att ) ).toEqual( [ home ] );
	} );
} );

test.describe( 'Folder Exporter', () => {
	test( 'AC-09 export a folder as a ZIP containing its files', async ( { page } ) => {
		const id = uid();
		const name = `e2e-export-${ id }`;
		const folder = createFolder( name );
		const files = [ `e2e-exp-a-${ id }`, `e2e-exp-b-${ id }` ];
		files.forEach( ( f ) => importMedia( makePng( f ), [ folder ] ) );

		await page.goto( `${ SETTINGS }&tab=folder-exporter` );
		await page.getByRole( 'combobox', { name: 'Folder' } ).selectOption( { label: `${ name } (2)` } );
		await page.getByRole( 'button', { name: 'Export as ZIP' } ).click();

		const download = page.getByRole( 'button', { name: 'Download ZIP' } );
		await expect( async () => {
			runActions( 'vmfa-folder-exporter' );
			await expect( download ).toBeVisible( { timeout: 3_000 } );
		} ).toPass( { timeout: 60_000 } );

		const pending = page.waitForEvent( 'download' );
		await download.click();
		const zip = path.join( tmpdir(), 'vmf-e2e', `${ name }.zip` );
		await ( await pending ).saveAs( zip );
		const listing = execFileSync( 'unzip', [ '-Z1', zip ], { encoding: 'utf8' } );
		for ( const f of files ) {
			expect( listing ).toContain( `${ f }.png` );
		}
	} );
} );

test.describe( 'Media Cleanup', () => {
	test( 'AC-10 a scan completes and the result tabs render', async ( { page } ) => {
		const errors = trackConsoleErrors( page );
		const done = page.getByRole( 'tabpanel' ).getByText( 'Scan completed successfully.' );
		await page.goto( `${ SETTINGS }&tab=media-cleanup&subtab=scan` );

		page.on( 'dialog', ( d ) => d.accept() );
		await page.getByRole( 'button', { name: /^(Re-scan|Start Scan|Scan)/ } ).first().click();
		await expect( async () => {
			runActions( 'vmfa-media-cleanup' );
			await page.reload();
			await expect( done ).toBeVisible( { timeout: 3_000 } );
		} ).toPass( { timeout: 90_000 } );

		for ( const tab of [ 'Unused', 'Duplicates', 'Oversized' ] ) {
			await page.locator( '#wpbody-content' ).getByRole( 'link', { name: tab, exact: true } ).click();
			await expect( page ).toHaveURL( /subtab=/ );
			await expect( page.getByRole( 'tabpanel' ) ).toBeVisible();
			await page.waitForLoadState( 'networkidle' );
		}
		expect( errors ).toEqual( [] );
	} );
} );

test.describe( 'Smart Folders', () => {
	test( 'AC-11 a fresh upload is listed in the "Uploaded This Month" smart folder', async ( { page } ) => {
		const id = uid();
		const folder = createFolder( `e2e-smart-${ id }` );
		const file = makePng( `e2e-smart-${ id }` );
		importMedia( file, [ folder ] );

		await openFolder( page, 'uncategorized' );
		await expect( mediaItem( page, file ) ).toHaveCount( 0 );
		await folderNav( page ).getByRole( 'button', { name: 'Switch to Smart Folders' } ).click();
		await page.getByText( 'Uploaded This Month' ).click();
		await expect( mediaItem( page, file ) ).toBeVisible();
	} );
} );

test.describe( 'Search', () => {
	test( 'AC-12 searching the grid by a unique name returns the item', async ( { page } ) => {
		const file = makePng( `e2e-find-${ uid() }` );
		// No search token in common with the query; still contains "e2e-" so teardown removes it.
		const decoy = makePng( `decoye2e-${ uid() }` );
		importMedia( file );
		importMedia( decoy );

		await page.goto( '/wp-admin/upload.php?mode=grid' );
		await expect( mediaItem( page, decoy ) ).toBeVisible();
		await page.getByRole( 'searchbox', { name: 'Search media' } ).fill( path.basename( file, '.png' ) );
		await expect( mediaItem( page, file ) ).toBeVisible();
		await expect( mediaItem( page, decoy ) ).toBeHidden();
	} );
} );

test.describe( 'Add-on Manager', () => {
	test( 'AC-13 every active add-on in the catalog is listed as Active', async ( { page } ) => {
		const titles = wp( 'plugin', 'list', '--status=active', '--field=title' )
			.split( '\n' )
			.filter( ( t ) => t.startsWith( 'Virtual Media Folders - ' ) )
			.map( ( t ) => t.replace( 'Virtual Media Folders - ', '' ) )
			.filter( ( t ) => t !== 'Add-On Manager' );
		expect( titles.length ).toBeGreaterThan( 0 );

		await page.goto( '/wp-admin/upload.php?page=vmfa-addons' );
		await expect( page.getByRole( 'heading', { name: 'Virtual Media Folders Add-ons' } ) ).toBeVisible();
		// The catalog lists a curated subset of add-ons, so only check the active ones it shows.
		let listed = 0;
		for ( const title of titles ) {
			// Each catalog entry is a card; scope the status text to the card holding this title.
			const card = page.locator( '.vmfa-card' ).filter( {
				has: page.getByRole( 'heading', { name: title, exact: true, level: 3 } ),
			} );
			if ( ( await card.count() ) === 0 ) {
				continue;
			}
			listed++;
			await expect.soft( card.getByText( 'Status: Active' ), `${ title } listed as Active` ).toBeVisible();
		}
		expect( listed ).toBeGreaterThan( 0 );
	} );
} );

test.describe( 'Settings', () => {
	const tabs = [
		'general',
		'ai-organizer',
		'editorial-workflow',
		'folder-exporter',
		'media-cleanup',
		'migrate',
		'rules-engine',
		'search',
		'smart-folders',
	];

	test( 'AC-14 every settings tab renders without console errors', async ( { page } ) => {
		const errors = trackConsoleErrors( page );
		for ( const tab of tabs ) {
			await page.goto( `${ SETTINGS }&tab=${ tab }` );
			await expect.soft( page.getByRole( 'heading', { name: 'Virtual Media Folders Settings', level: 1 } ) ).toBeVisible();
			await page.waitForLoadState( 'networkidle' );
		}
		for ( const sub of [ 'Media Scanner', 'Settings', 'AI Provider' ] ) {
			await page.goto( `${ SETTINGS }&tab=ai-organizer` );
			await page.locator( '#wpbody-content' ).getByRole( 'link', { name: sub, exact: true } ).click();
			await expect.soft( page.getByRole( 'heading', { name: 'Virtual Media Folders Settings', level: 1 } ) ).toBeVisible();
			await page.waitForLoadState( 'networkidle' );
		}
		expect( errors ).toEqual( [] );
	} );
} );
