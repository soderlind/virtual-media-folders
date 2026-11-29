/**
 * Folder-aware uploads for wp.media attachment browsers.
 *
 * Used by the Media Library grid and by media modals in the block editor.
 */

/**
 * Upload into the folder being viewed and show the upload in its grid.
 *
 * Core only shows uploads (with progress) in queries it can match client-side,
 * so it ignores uploads while a folder filter (vmfo_folder / vmfo_folder_exclude)
 * is active. Runs for each file before plupload starts sending it.
 *
 * @param {Object} browser    The attachments browser view.
 * @param {Object} attachment The placeholder attachment added to wp.Uploader.queue.
 */
function handleFolderViewUpload(browser, attachment) {
	const collection = browser.collection;
	const uploader = browser.controller?.uploader?.uploader || window.wp.media?.frame?.uploader?.uploader;
	if (!collection || !uploader) {
		return;
	}

	bindUploadFolderParam(uploader);

	const folderId = collection.props.get('vmfo_folder');
	const isUncategorized = 'all' === collection.props.get('vmfo_folder_exclude');

	if (!folderId && !isUncategorized) {
		// "All Media": let the default folder setting apply; core shows the upload.
		return;
	}

	// Stored per file: the user may switch folders while earlier files are still queued.
	attachment.vmfoUploadFolder = isUncategorized ? 0 : folderId;

	// Add to the mirrored query so the upload also survives switching folders.
	const query = collection.mirroring || collection;
	query.add(attachment, { at: 0 });

	// The vmfo_upload_folder filter (e.g. Rules Engine) may have chosen another folder.
	attachment.once('change:uploading', () => {
		if (false !== attachment.get('vmfoInUploadFolder')) {
			return;
		}
		query.remove(attachment);
		// Observers keep attachments that pass validation, so remove from the
		// grid too, but only while it is still showing this query.
		if (collection !== query && collection.mirroring === query) {
			collection.remove(attachment);
		}
	});
}

/**
 * Send each file's captured folder as the vmfo_upload_folder upload parameter.
 *
 * @param {Object} uploader A wp.Uploader instance.
 */
function bindUploadFolderParam(uploader) {
	if (uploader._vmfoUploadFolderBound) {
		return;
	}
	uploader._vmfoUploadFolderBound = true;

	uploader.uploader.bind('BeforeUpload', (up, file) => {
		const folder = file.attachment?.vmfoUploadFolder;
		if (undefined === folder) {
			delete up.settings.multipart_params.vmfo_upload_folder;
		} else {
			up.settings.multipart_params.vmfo_upload_folder = folder;
		}
	});
}

/**
 * Update the grid tile's attributes once its upload finishes.
 *
 * Core sets aria-label and data-id only when the tile is created, so uploaded
 * tiles keep "uploading…" (before WP 7.2) and have no data-id, which drag and
 * drop needs to move them into a folder.
 *
 * @param {Object} browser    The attachments browser view.
 * @param {Object} attachment The placeholder attachment added to wp.Uploader.queue.
 */
function syncUploadedTile(browser, attachment) {
	attachment.once('change:uploading', () => {
		const view = browser.attachments?._viewsByCid?.[attachment.cid];
		if (!view || attachment.get('uploading') || !attachment.id) {
			return;
		}
		view.$el.attr('data-id', attachment.id);
		if (attachment.get('title')) {
			view.$el.attr('aria-label', attachment.get('title'));
		}
	});
}

/**
 * Handle uploads for an attachments browser.
 *
 * Uses listenTo so the listener on the global upload queue is removed with
 * the view. Only a visible browser handles an upload, because the block
 * editor keeps hidden media modals (and their browsers) alive.
 *
 * @param {Object} browser The attachments browser view.
 */
export function setupFolderUploads(browser) {
	const queue = window.wp?.Uploader?.queue;
	if (!queue || browser._vmfoUploadsBound) {
		return;
	}
	browser._vmfoUploadsBound = true;

	browser.listenTo(queue, 'add', (attachment) => {
		if (!browser.el.isConnected || !browser.$el.is(':visible')) {
			return;
		}
		handleFolderViewUpload(browser, attachment);
		syncUploadedTile(browser, attachment);
	});
}
