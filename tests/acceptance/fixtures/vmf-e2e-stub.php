<?php
/**
 * Plugin Name: VMF e2e AI stub
 * Description: Temporary acceptance-test stub, active only while the vmf_e2e_ai_folder option is set. Answers OpenAI chat requests without calling the network and scopes the AI Organizer unassigned-media scan to e2e files. Installed and removed by the Playwright suite.
 */

defined( 'ABSPATH' ) || exit;

add_filter(
	'pre_http_request',
	static function ( $pre, $args, $url ) {
		$folder_id = (int) get_option( 'vmf_e2e_ai_folder', 0 );
		if ( ! $folder_id || false === strpos( (string) $url, 'openai' ) || false === strpos( (string) $url, 'chat/completions' ) ) {
			return $pre;
		}

		$body  = is_string( $args['body'] ?? null ) ? $args['body'] : '';
		$term   = get_term( $folder_id, 'vmfo_folder' );
		$is_e2e = $term && ! is_wp_error( $term ) && false !== strpos( $body, 'Filename: e2e-ai-' );

		$answer = $is_e2e
			? array(
				'visual_description' => 'e2e stub image',
				'action'             => 'existing',
				'folder_id'          => $folder_id,
				'folder_path'        => $term->name,
				'new_folder_path'    => null,
				'confidence'         => 0.99,
				'reason'             => 'e2e stub suggestion',
			)
			: array(
				'visual_description' => null,
				'action'             => 'skip',
				'folder_id'          => null,
				'folder_path'        => null,
				'new_folder_path'    => null,
				'confidence'         => 0.0,
				'reason'             => 'e2e stub: not test media',
			);

		return array(
			'headers'  => array( 'content-type' => 'application/json' ),
			'body'     => wp_json_encode(
				array(
					'choices' => array( array( 'message' => array( 'role' => 'assistant', 'content' => wp_json_encode( $answer ) ) ) ),
					'usage'   => array( 'prompt_tokens' => 1, 'completion_tokens' => 1, 'total_tokens' => 2 ),
				)
			),
			'response' => array( 'code' => 200, 'message' => 'OK' ),
			'cookies'  => array(),
			'filename' => null,
		);
	},
	10,
	3
);

// Keep real media out of the AI scan: narrow AIAnalysisService::get_unassigned_media_ids() to e2e files.
add_filter(
	'query',
	static function ( $sql ) {
		static $busy = false;
		if ( $busy
			|| false === strpos( $sql, 'SELECT p.ID' )
			|| false === strpos( $sql, "tt.taxonomy = 'vmfo_folder' AND tr.object_id = p.ID" )
			|| false === strpos( $sql, 'ORDER BY p.ID ASC' ) ) {
			return $sql;
		}
		$busy    = true;
		$enabled = (bool) get_option( 'vmf_e2e_ai_folder' );
		$busy    = false;
		if ( ! $enabled ) {
			return $sql;
		}
		global $wpdb;
		$scope = " AND p.ID IN ( SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attached_file' AND meta_value LIKE '%e2e-ai-%' ) ";
		return str_replace( 'ORDER BY p.ID ASC', $scope . 'ORDER BY p.ID ASC', $sql );
	}
);
