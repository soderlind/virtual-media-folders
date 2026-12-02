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
	if (!collection) {
		return;
	}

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
	return query;
}

/**
 * Send each file's captured folder as the vmfo_upload_folder upload parameter.
 *
 * @param {Object} uploader A wp.Uploader instance.
 */
function bindUploadFolderParam(uploader) {
	const plupload = uploader?.uploader;
	if (!plupload || plupload._vmfoUploadFolderBound) {
		return;
	}
	plupload._vmfoUploadFolderBound = true;

	// WordPress 7.2 snapshots multipart params before creating queue models.
	plupload.bind('FilesAdded', (up) => {
		const browser = window.wp.media?.frame?.content?.get();
		const collection = browser?.el?.isConnected && browser.$el?.is(':visible') ? browser.collection : null;
		const folder = collection?.props.get('vmfo_folder');
		const isUncategorized = 'all' === collection?.props.get('vmfo_folder_exclude');
		if (isUncategorized) {
			up.settings.multipart_params.vmfo_upload_folder = 0;
		} else if (folder) {
			up.settings.multipart_params.vmfo_upload_folder = folder;
		} else {
			delete up.settings.multipart_params.vmfo_upload_folder;
		}
	}, null, 200);

	plupload.bind('BeforeUpload', (up, file) => {
		const folder = file.attachment?.vmfoUploadFolder;
		if (undefined === folder) {
			delete up.settings.multipart_params.vmfo_upload_folder;
		} else {
			up.settings.multipart_params.vmfo_upload_folder = folder;
		}
	});
}

/**
 * Bind upload parameters to every wp.Uploader, including media modals created later.
 *
 * @return void
 */
function bindUploadFolderParamToNewUploaders() {
	const prototype = window.wp?.Uploader?.prototype;
	if (!prototype || prototype._vmfoUploadFolderInitBound || typeof prototype.init !== 'function') {
		return;
	}

	prototype._vmfoUploadFolderInitBound = true;
	const originalInit = prototype.init;
	prototype.init = function () {
		originalInit.apply(this, arguments);
		bindUploadFolderParam(this);
	};
}

/**
 * Reconcile the tile and notify the caller once an upload finishes.
 *
 * WordPress 7.2 silently clears uploading before fetching the finished model.
 * Include the original view in that fetch so redirected uploads can be removed.
 *
 * @param {Object}   browser    The attachments browser view.
 * @param {Object}   attachment The placeholder attachment.
 * @param {Object}   query      The folder query, if one is active.
 * @param {Function} onComplete Called after the upload finishes.
 */
function watchUploadCompletion(browser, attachment, query, onComplete) {
	const originalFetch = attachment.fetch;
	let uploadFetch;
	let completionScheduled = false;
	let destroyed = false;
	if (query) {
		uploadFetch = function (options = {}) {
			return originalFetch.call(this, {
				...options,
				data: { ...options.data, vmfo_upload_folder: attachment.vmfoUploadFolder },
			});
		};
		attachment.fetch = uploadFetch;
	}

	const cleanup = () => {
		attachment.off('change', complete);
		attachment.off('sync', complete);
		attachment.off('destroy', onDestroy);
		if (attachment.fetch === uploadFetch) {
			attachment.fetch = originalFetch;
		}
	};
	const onDestroy = () => {
		destroyed = true;
		cleanup();
	};
	const complete = () => {
		if (destroyed || completionScheduled || attachment.get('uploading') || !attachment.id) {
			return;
		}
		completionScheduled = true;

		Promise.resolve().then(() => {
			if (destroyed) {
				return;
			}
			if (attachment.get('uploading') || !attachment.id) {
				completionScheduled = false;
				return;
			}
			cleanup();

			if (query && false === attachment.get('vmfoInUploadFolder')) {
				query.remove(attachment);
				// Remove from the grid only if it still shows the original query.
				if (browser.collection !== query && browser.collection.mirroring === query) {
					browser.collection.remove(attachment);
				}
			}

			const view = browser.attachments?._viewsByCid?.[attachment.cid];
			if (view) {
				view.$el.attr('data-id', attachment.id);
				if (attachment.get('title')) {
					view.$el.attr('aria-label', attachment.get('title'));
				}
			}
			onComplete?.();
		});
	};
	attachment.on('change', complete);
	attachment.on('sync', complete);
	attachment.once('destroy', onDestroy);
}

/**
 * Handle uploads for an attachments browser.
 *
 * Uses listenTo so the listener on the global upload queue is removed with
 * the view. Only a visible browser handles an upload, because the block
 * editor keeps hidden media modals (and their browsers) alive.
 *
 * @param {Object}   browser    The attachments browser view.
 * @param {Function} onComplete Called after each upload finishes.
 */
export function setupFolderUploads(browser, onComplete) {
	const queue = window.wp?.Uploader?.queue;
	if (!queue || browser._vmfoUploadsBound) {
		return;
	}
	browser._vmfoUploadsBound = true;

	bindUploadFolderParamToNewUploaders();
	bindUploadFolderParam(browser.controller?.uploader?.uploader);
	bindUploadFolderParam(window.wp.media?.frame?.uploader?.uploader);

	browser.listenTo(queue, 'add', (attachment) => {
		if (!browser.el.isConnected || !browser.$el.is(':visible')) {
			return;
		}
		const query = handleFolderViewUpload(browser, attachment);
		watchUploadCompletion(browser, attachment, query, onComplete);
	});
}
