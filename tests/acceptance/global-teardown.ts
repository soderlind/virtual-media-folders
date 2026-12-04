import { existsSync, readFileSync, rmSync } from 'node:fs';
import { wp, removeAiStub } from './lib/wp.ts';
import { STATE_FILE } from './global-setup.ts';

/** Remove every e2e artefact and restore settings changed by global setup. */
export default async function globalTeardown(): Promise<void> {
	removeAiStub();

	wp(
		'eval',
		`global $wpdb;
		$ids = $wpdb->get_col( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attached_file' AND meta_value LIKE '%e2e-%'" );
		foreach ( $ids as $id ) { wp_delete_attachment( (int) $id, true ); }
		register_taxonomy( 'happyfiles_category', 'attachment' );
		foreach ( [ 'vmfo_folder', 'happyfiles_category' ] as $tax ) {
			foreach ( get_terms( [ 'taxonomy' => $tax, 'hide_empty' => false, 'name__like' => 'e2e-' ] ) as $t ) {
				if ( 0 === strpos( $t->name, 'e2e-' ) ) { wp_delete_term( $t->term_id, $tax ); }
			}
		}
		$rules = get_option( 'vmfa_rules_engine_rules', [] );
		if ( is_array( $rules ) ) {
			update_option( 'vmfa_rules_engine_rules', array_values( array_filter( $rules, fn( $r ) => 0 !== strpos( (string) ( $r['name'] ?? '' ), 'e2e-' ) ) ) );
		}`
	);

	if ( existsSync( STATE_FILE ) ) {
		const { vmfo_options: original } = JSON.parse( readFileSync( STATE_FILE, 'utf8' ) );
		if ( original === null ) {
			wp( 'option', 'delete', 'vmfo_options' );
		} else {
			wp( 'eval', `update_option( 'vmfo_options', json_decode( ${ JSON.stringify( JSON.stringify( original ) ) }, true ) );` );
		}
		rmSync( STATE_FILE );
	}
}
