<?php
/**
 * Admin class tests.
 *
 * @package VirtualMediaFolders
 */

declare(strict_types=1);

namespace VirtualMediaFolders\Tests;

use Brain\Monkey;
use Brain\Monkey\Functions;
use Brain\Monkey\Filters;
use VirtualMediaFolders\Admin;
use PHPUnit\Framework\TestCase;

/**
 * Tests for Admin class.
 */
class AdminTest extends TestCase {
	/**
	 * Set up before each test.
	 */
	protected function setUp(): void {
		parent::setUp();
		Monkey\setUp();
	}

	/**
	 * Tear down after each test.
	 */
	protected function tearDown(): void {
		Monkey\tearDown();
		parent::tearDown();
	}

	/**
	 * Test init registers hooks including wp_generate_attachment_metadata filter.
	 */
	public function test_init_registers_action(): void {
		Admin::init();

		$this->assertTrue(
			has_action( 'admin_enqueue_scripts', [ Admin::class, 'enqueue_scripts' ] ) !== false
		);
		$this->assertTrue(
			has_filter( 'wp_generate_attachment_metadata', [ Admin::class, 'assign_default_folder' ] ) !== false
		);
	}

	/**
	 * Test enqueue_scripts returns early for non-media pages.
	 */
	public function test_enqueue_scripts_skips_non_media_pages(): void {
		Functions\expect( 'wp_enqueue_script' )->never();
		Functions\expect( 'wp_enqueue_style' )->never();

		Admin::enqueue_scripts( 'edit.php' );

		$this->assertTrue( true ); // Expectation verified by Brain\Monkey
	}

	/**
	 * Test enqueue_scripts returns early when asset file doesn't exist.
	 */
	public function test_enqueue_scripts_skips_when_no_asset_file(): void {
		if ( ! defined( 'VMFO_PATH' ) ) {
			define( 'VMFO_PATH', '/tmp/vmf-test/' );
		}

		Functions\expect( 'wp_enqueue_script' )->never();
		Functions\expect( 'wp_enqueue_style' )->never();

		Admin::enqueue_scripts( 'upload.php' );

		$this->assertTrue( true ); // Expectation verified by Brain\Monkey
	}

	/**
	 * Test assign_default_folder skips non-create context.
	 */
	public function test_assign_default_folder_skips_non_create(): void {
		Functions\expect( 'apply_filters' )->never();

		$metadata = [ 'width' => 1920, 'height' => 1080 ];
		$result   = Admin::assign_default_folder( $metadata, 123, 'update' );

		$this->assertSame( $metadata, $result );
	}

	/**
	 * Test assign_default_folder applies vmfo_upload_folder filter.
	 */
	public function test_assign_default_folder_applies_filter(): void {
		// Mock get_option so Settings::get( 'default_folder' ) returns 5.
		Functions\when( 'get_option' )->justReturn(
			[ 'default_folder' => 5, 'show_all_media' => true, 'show_uncategorized' => true ]
		);

		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->with( 5, 123, [ 'width' => 1920 ] )
			->andReturn( 5 );

		Functions\expect( 'get_term' )
			->once()
			->with( 5, 'vmfo_folder' )
			->andReturn( (object) [ 'term_id' => 5 ] );

		Functions\expect( 'is_wp_error' )
			->once()
			->andReturn( false );

		Functions\expect( 'wp_set_object_terms' )
			->once()
			->with( 123, [ 5 ], 'vmfo_folder' );

		$metadata = [ 'width' => 1920 ];
		$result   = Admin::assign_default_folder( $metadata, 123, 'create' );

		$this->assertSame( $metadata, $result );
	}

	/**
	 * Test assign_default_folder skips when filter returns 0.
	 */
	public function test_assign_default_folder_skips_when_filter_returns_zero(): void {
		// Mock get_option so Settings::get( 'default_folder' ) returns 0.
		Functions\when( 'get_option' )->justReturn(
			[ 'default_folder' => 0, 'show_all_media' => true, 'show_uncategorized' => true ]
		);

		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->andReturn( 0 );

		Functions\expect( 'get_term' )->never();
		Functions\expect( 'wp_set_object_terms' )->never();

		$metadata = [ 'width' => 1920 ];
		$result   = Admin::assign_default_folder( $metadata, 123, 'create' );

		$this->assertSame( $metadata, $result );
	}

	/**
	 * Test assign_default_folder allows add-ons to override folder.
	 */
	public function test_assign_default_folder_addon_override(): void {
		// Mock get_option so Settings::get( 'default_folder' ) returns 5.
		Functions\when( 'get_option' )->justReturn(
			[ 'default_folder' => 5, 'show_all_media' => true, 'show_uncategorized' => true ]
		);

		// Simulate an add-on overriding the folder to 42.
		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->with( 5, 123, [ 'width' => 800 ] )
			->andReturn( 42 );

		Functions\expect( 'get_term' )
			->once()
			->with( 42, 'vmfo_folder' )
			->andReturn( (object) [ 'term_id' => 42 ] );

		Functions\expect( 'is_wp_error' )
			->once()
			->andReturn( false );

		Functions\expect( 'wp_set_object_terms' )
			->once()
			->with( 123, [ 42 ], 'vmfo_folder' );

		$metadata = [ 'width' => 800 ];
		$result   = Admin::assign_default_folder( $metadata, 123, 'create' );

		$this->assertSame( $metadata, $result );
	}

	/**
	 * Data provider for uploads made while a folder is being viewed.
	 *
	 * @return array<string, array{0: string, 1: int}>
	 */
	public static function viewed_folder_provider(): array {
		return [
			'folder'        => [ '42', 42 ],
			'uncategorized' => [ '0', 0 ],
		];
	}

	/**
	 * Test uploads from a folder view default to that folder instead of the setting.
	 */
	#[\PHPUnit\Framework\Attributes\DataProvider( 'viewed_folder_provider' )]
	public function test_assign_default_folder_uses_viewed_folder( string $posted, int $expected ): void {
		$_POST = [ 'action' => 'upload-attachment', 'vmfo_upload_folder' => $posted ];

		Functions\when( 'get_option' )->justReturn(
			[ 'default_folder' => 5, 'show_all_media' => true, 'show_uncategorized' => true ]
		);
		Functions\when( 'wp_doing_ajax' )->justReturn( true );
		Functions\when( 'wp_unslash' )->returnArg();
		Functions\when( 'absint' )->alias( static fn( $value ) => abs( (int) $value ) );
		Functions\when( 'get_term' )->justReturn( (object) [ 'term_id' => $expected ] );
		Functions\when( 'is_wp_error' )->justReturn( false );

		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->with( $expected, 123, [] )
			->andReturnFirstArg();

		Functions\expect( 'wp_set_object_terms' )->times( $expected > 0 ? 1 : 0 );

		try {
			$this->assertSame( [], Admin::assign_default_folder( [], 123, 'create' ) );
		} finally {
			$_POST = [];
		}
	}

	/**
	 * Test REST uploads retain the viewed folder, including Uncategorized.
	 */
	#[\PHPUnit\Framework\Attributes\DataProvider( 'viewed_folder_provider' )]
	public function test_rest_upload_uses_viewed_folder( string $posted, int $expected ): void {
		$request = new class extends \WP_REST_Request {
			public function get_method(): string {
				return 'POST';
			}

			public function get_route(): string {
				return '/wp/v2/media';
			}
		};
		$request->set_param( 'vmfo_upload_folder', $posted );

		Functions\when( 'get_option' )->justReturn( [ 'default_folder' => 5 ] );
		Functions\when( 'absint' )->alias( static fn( $value ) => abs( (int) $value ) );
		Functions\when( 'get_term' )->justReturn( (object) [ 'term_id' => $expected ] );
		Functions\when( 'is_wp_error' )->justReturn( false );
		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->with( $expected, 123, [] )
			->andReturnFirstArg();
		Functions\expect( 'wp_set_object_terms' )->times( $expected > 0 ? 1 : 0 );

		Admin::capture_rest_upload_folder( (object) [ 'ID' => 123 ], $request, true );
		$this->assertSame( [], Admin::assign_default_folder( [], 123, 'create' ) );
	}

	/**
	 * Test invalid REST upload-folder values are rejected before the upload.
	 */
	public function test_rest_upload_rejects_invalid_folder(): void {
		$request = new class extends \WP_REST_Request {
			public function get_method(): string {
				return 'POST';
			}

			public function get_route(): string {
				return '/wp/v2/media';
			}
		};
		$request->set_param( 'vmfo_upload_folder', [ 'invalid' ] );
		Functions\when( '__' )->returnArg();

		$result = Admin::validate_rest_upload_folder( null, [], $request );

		$this->assertInstanceOf( \WP_Error::class, $result );
		$this->assertSame( 400, $result->data['status'] );
	}

	/**
	 * Data provider for folder-view upload membership.
	 *
	 * @return array<string, array{string, array, bool, bool}>
	 */
	public static function upload_folder_membership_provider(): array {
		return [
			'assigned to viewed folder'          => [ '42', [ '42' ], false, true ],
			'redirected to another folder'       => [ '42', [ '7' ], false, false ],
			'redirected to child, children off'  => [ '42', [ '43' ], false, false ],
			'redirected to child, children on'   => [ '42', [ '43' ], true, true ],
			'uncategorized stays uncategorized'  => [ '0', [], false, true ],
			'uncategorized redirected to folder' => [ '0', [ '7' ], false, false ],
		];
	}

	/**
	 * Test folder-view upload responses say whether the file belongs in the viewed folder.
	 */
	#[\PHPUnit\Framework\Attributes\DataProvider( 'upload_folder_membership_provider' )]
	public function test_add_upload_folders_to_js_for_folder_view_uploads(
		string $viewed,
		array $assigned,
		bool $include_children,
		bool $expected
	): void {
		$attachment = (object) [ 'ID' => 123 ];

		$_POST = [ 'action' => 'upload-attachment', 'vmfo_upload_folder' => $viewed ];
		Functions\when( 'wp_doing_ajax' )->justReturn( true );
		Functions\when( 'wp_unslash' )->returnArg();
		Functions\when( 'absint' )->alias( static fn( $value ) => abs( (int) $value ) );
		Functions\when( 'is_wp_error' )->justReturn( false );
		Functions\when( 'term_is_ancestor_of' )->alias(
			static fn( $ancestor, $child ) => 42 === (int) $ancestor && 43 === (int) $child
		);
		Filters\expectApplied( 'vmfo_include_child_folders' )->andReturn( $include_children );
		Functions\expect( 'wp_get_object_terms' )
			->once()
			->with( 123, 'vmfo_folder', [ 'fields' => 'ids' ] )
			->andReturn( $assigned );

		try {
			$this->assertSame(
				[ 'id' => 123, 'vmfoInUploadFolder' => $expected ],
				Admin::add_upload_folders_to_js( [ 'id' => 123 ], $attachment )
			);
		} finally {
			$_POST = [];
		}
	}

	/**
	 * Test the client-side pipeline's attachment fetch reports folder membership.
	 */
	public function test_add_upload_folders_to_js_for_pipeline_fetch(): void {
		$_POST = [ 'action' => 'get-attachment', 'vmfo_upload_folder' => '42' ];
		Functions\when( 'wp_doing_ajax' )->justReturn( true );
		Functions\when( 'wp_unslash' )->returnArg();
		Functions\when( 'absint' )->alias( static fn( $value ) => abs( (int) $value ) );
		Functions\when( 'is_wp_error' )->justReturn( false );
		Functions\when( 'term_is_ancestor_of' )->justReturn( true );
		Filters\expectApplied( 'vmfo_include_child_folders' )->andReturn( true );
		Functions\expect( 'wp_get_object_terms' )->once()->andReturn( [ '43' ] );

		try {
			$this->assertSame(
				[ 'id' => 123, 'vmfoInUploadFolder' => true ],
				Admin::add_upload_folders_to_js( [ 'id' => 123 ], (object) [ 'ID' => 123 ] )
			);
		} finally {
			$_POST = [];
		}
	}

	/**
	 * Data provider for move responses in a folder view.
	 *
	 * @return array<string, array{array, bool, array}>
	 */
	public static function move_view_membership_provider(): array {
		return [
			'no view folder sent'          => [ [], false, [] ],
			'moved out of viewed folder'   => [ [ 'view_folder' => '7' ], false, [ 'in_view' => false ] ],
			'moved to child, children off' => [ [ 'view_folder' => '42' ], false, [ 'in_view' => false ] ],
			'moved to child, children on'  => [ [ 'view_folder' => '42' ], true, [ 'in_view' => true ] ],
		];
	}

	/**
	 * Test moves report whether the item is still listed in the folder being viewed.
	 */
	#[\PHPUnit\Framework\Attributes\DataProvider( 'move_view_membership_provider' )]
	public function test_move_to_folder_reports_view_membership( array $view, bool $include_children, array $expected ): void {
		$_POST = [ 'media_id' => '123', 'folder_id' => '43' ] + $view;

		Functions\when( 'check_ajax_referer' )->justReturn( true );
		Functions\when( 'current_user_can' )->justReturn( true );
		Functions\when( 'wp_unslash' )->returnArg();
		Functions\when( 'sanitize_text_field' )->returnArg();
		Functions\when( 'absint' )->alias( static fn( $value ) => abs( (int) $value ) );
		Functions\when( '__' )->returnArg();
		Functions\when( 'is_wp_error' )->justReturn( false );
		Functions\when( 'get_post' )->justReturn( (object) [ 'post_type' => 'attachment' ] );
		Functions\when( 'get_term' )->justReturn( (object) [ 'name' => 'Child' ] );
		Functions\when( 'wp_set_object_terms' )->justReturn( [ 43 ] );
		Functions\when( 'wp_get_object_terms' )->justReturn( [ 43 ] );
		Functions\when( 'term_is_ancestor_of' )->alias(
			static fn( $ancestor, $child ) => 42 === (int) $ancestor && 43 === (int) $child
		);
		Filters\expectApplied( 'vmfo_include_child_folders' )->andReturn( $include_children );
		Functions\when( 'wp_send_json_success' )->alias(
			static function ( $data ) {
				throw new \RuntimeException( json_encode( $data ) );
			}
		);

		try {
			Admin::ajax_move_to_folder();
			$this->fail( 'Expected a JSON response.' );
		} catch ( \RuntimeException $response ) {
			$data = json_decode( $response->getMessage(), true );
			$this->assertSame( $expected, array_intersect_key( $data, [ 'in_view' => true ] ) );
		} finally {
			$_POST = [];
		}
	}

	/**
	 * Test other upload responses are left unchanged.
	 */
	public function test_add_upload_folders_to_js_ignores_other_uploads(): void {
		$this->assertSame( [ 'id' => 123 ], Admin::add_upload_folders_to_js( [ 'id' => 123 ], (object) [ 'ID' => 123 ] ) );
	}

	/**
	 * Test the viewed folder is ignored outside the media upload AJAX action.
	 */
	public function test_assign_default_folder_ignores_viewed_folder_for_other_actions(): void {
		$_POST = [ 'action' => 'something-else', 'vmfo_upload_folder' => '42' ];

		Functions\when( 'get_option' )->justReturn(
			[ 'default_folder' => 0, 'show_all_media' => true, 'show_uncategorized' => true ]
		);
		Functions\when( 'wp_doing_ajax' )->justReturn( true );

		Filters\expectApplied( 'vmfo_upload_folder' )
			->once()
			->with( 0, 123, [] )
			->andReturn( 0 );

		Functions\expect( 'wp_set_object_terms' )->never();

		try {
			$this->assertSame( [], Admin::assign_default_folder( [], 123, 'create' ) );
		} finally {
			$_POST = [];
		}
	}
}
