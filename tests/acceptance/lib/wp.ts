import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

export const TAXONOMY = 'vmfo_folder';
export const SITE_DIR = process.env.WP_SITE_DIR ?? path.join( homedir(), 'Sites/plugins/app/public' );
const WRAPPER = process.env.WP_CLI_WRAPPER ?? path.join( homedir(), '.agents/skills/wp-cli-local/scripts/wp' );

/** Run a WP-CLI command against the Local site and return trimmed stdout. */
export function wp( ...args: string[] ): string {
	return execFileSync( 'bash', [ WRAPPER, ...args ], {
		cwd: SITE_DIR,
		encoding: 'utf8',
		stdio: [ 'ignore', 'pipe', 'pipe' ],
	} )
		.split( '\n' )
		.filter( ( line ) => ! line.startsWith( '[plugins] wp ' ) )
		.join( '\n' )
		.trim();
}

/** Evaluate PHP and decode its JSON output. The code must `echo wp_json_encode(...)`. */
export function wpJson<T = unknown>( php: string ): T {
	const out = wp( 'eval', php );
	return JSON.parse( out.slice( out.search( /[[{"\d-]/ ) ) ) as T;
}

export const uid = (): string => Math.random().toString( 36 ).slice( 2, 8 );

export function createFolder( name: string, parent = 0 ): number {
	return Number( wp( 'term', 'create', TAXONOMY, name, `--parent=${ parent }`, '--porcelain' ) );
}

export function folderIdBySlug( slug: string ): number | null {
	const id = wpJson<number>(
		`$t = get_term_by( 'slug', ${ JSON.stringify( slug ) }, '${ TAXONOMY }' ); echo wp_json_encode( $t ? $t->term_id : 0 );`
	);
	return id || null;
}

/** Run due Action Scheduler jobs for a group now instead of waiting for WP-Cron. */
export function runActions( group: string ): string {
	return wp( 'action-scheduler', 'run', `--group=${ group }` );
}

const STUB_TARGET = path.join( SITE_DIR, 'wp-content/mu-plugins/vmf-e2e-stub.php' );

/** Install the AI stub mu-plugin; it only acts while `vmf_e2e_ai_folder` is set. */
export function installAiStub( folderId: number ): void {
	copyFileSync( new URL( '../fixtures/vmf-e2e-stub.php', import.meta.url ), STUB_TARGET );
	wp( 'option', 'update', 'vmf_e2e_ai_folder', String( folderId ) );
}

export function removeAiStub(): void {
	rmSync( STUB_TARGET, { force: true } );
	try {
		wp( 'option', 'delete', 'vmf_e2e_ai_folder' );
	} catch {
		// Option was not set.
	}
}

export function folderIdByName( name: string ): number | null {
	const id = wpJson<number>(
		`$t = get_term_by( 'name', ${ JSON.stringify( name ) }, '${ TAXONOMY }' ); echo wp_json_encode( $t ? $t->term_id : 0 );`
	);
	return id || null;
}

/** Folder IDs assigned to an attachment. */
export function foldersOf( attachmentId: number ): number[] {
	return wpJson<number[]>(
		`echo wp_json_encode( array_map( 'intval', wp_get_object_terms( ${ attachmentId }, '${ TAXONOMY }', [ 'fields' => 'ids' ] ) ) );`
	);
}

/** Newest attachment whose stored file path contains `basename`. */
export function attachmentIdByFile( basename: string ): number | null {
	const id = wpJson<number>(
		`global $wpdb; echo wp_json_encode( (int) $wpdb->get_var( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attached_file' AND meta_value LIKE %s ORDER BY post_id DESC LIMIT 1", '%' . $wpdb->esc_like( ${ JSON.stringify( basename ) } ) . '%' ) ) );`
	);
	return id || null;
}

/** Import a file as an attachment owned by the e2e admin, optionally into folders. */
export function importMedia( file: string, folders: number[] = [] ): number {
	const id = Number( wp( 'media', 'import', file, `--user=${ process.env.WP_ADMIN_USER }`, '--porcelain' ) );
	if ( folders.length ) {
		wp( 'eval', `wp_set_object_terms( ${ id }, [ ${ folders.join( ',' ) } ], '${ TAXONOMY }' );` );
	}
	return id;
}

const CRC_TABLE = Array.from( { length: 256 }, ( _, n ) => {
	let c = n;
	for ( let k = 0; k < 8; k++ ) {
		c = c & 1 ? 0xedb88320 ^ ( c >>> 1 ) : c >>> 1;
	}
	return c >>> 0;
} );

function crc32( buf: Buffer ): number {
	let c = 0xffffffff;
	for ( const b of buf ) {
		c = CRC_TABLE[ ( c ^ b ) & 0xff ] ^ ( c >>> 8 );
	}
	return ( c ^ 0xffffffff ) >>> 0;
}

function chunk( type: string, data: Buffer ): Buffer {
	const len = Buffer.alloc( 4 );
	len.writeUInt32BE( data.length );
	const td = Buffer.concat( [ Buffer.from( type ), data ] );
	const crc = Buffer.alloc( 4 );
	crc.writeUInt32BE( crc32( td ) );
	return Buffer.concat( [ len, td, crc ] );
}

/** Write a small PNG with random colours (unique bytes, so never a duplicate) and return its path. */
export function makePng( name: string, size = 32 ): string {
	const dir = path.join( tmpdir(), 'vmf-e2e' );
	mkdirSync( dir, { recursive: true } );
	const [ r, g, b ] = [ 0, 0, 0 ].map( () => Math.floor( Math.random() * 256 ) );
	const row = Buffer.alloc( 1 + size * 3 );
	for ( let x = 0; x < size; x++ ) {
		row.set( [ r, ( g + x ) % 256, b ], 1 + x * 3 );
	}
	const ihdr = Buffer.alloc( 13 );
	ihdr.writeUInt32BE( size, 0 );
	ihdr.writeUInt32BE( size, 4 );
	ihdr.set( [ 8, 2, 0, 0, 0 ], 8 );
	const png = Buffer.concat( [
		Buffer.from( [ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ] ),
		chunk( 'IHDR', ihdr ),
		chunk( 'IDAT', deflateSync( Buffer.concat( Array( size ).fill( row ) ) ) ),
		chunk( 'IEND', Buffer.alloc( 0 ) ),
	] );
	const file = path.join( dir, name.endsWith( '.png' ) ? name : `${ name }.png` );
	writeFileSync( file, png );
	return file;
}
