/**
 * Folder state of the Media Library grid.
 *
 * The `vmf-folder-filtered` class only controls CSS (it hides the inline
 * uploader) and is removed when "Add Media File" is clicked inside a folder,
 * so the selected folder is read from the grid's query props instead.
 */

/**
 * Get the attachments collection shown in the Media Library grid.
 *
 * @return {Object|null} The browser's Backbone collection, or null.
 */
export function getGridCollection() {
	return window.wp?.media?.frame?.content?.get?.()?.collection ?? null;
}

/**
 * Get the folder the grid is filtered by.
 *
 * @return {number|string|null} Folder ID, 'uncategorized', or null for "All Media".
 */
export function getViewedFolder() {
	const props = getGridCollection()?.props;
	if (!props) {
		return null;
	}
	if ('all' === props.get('vmfo_folder_exclude')) {
		return 'uncategorized';
	}
	const folderId = parseInt(props.get('vmfo_folder'), 10);
	return Number.isNaN(folderId) ? null : folderId;
}

/**
 * Whether the grid shows a single folder (including Uncategorized).
 *
 * @return {boolean} True when a folder is selected, false for "All Media".
 */
export function isFolderView() {
	return null !== getViewedFolder();
}

/**
 * Remove attachments from the grid without re-fetching it.
 *
 * Removes them from the mirrored query as well, since the grid re-validates
 * against it and would otherwise keep them.
 *
 * @param {number[]} ids Attachment IDs.
 */
export function removeFromGrid(ids) {
	const collection = getGridCollection();
	if (!collection) {
		return;
	}
	const query = collection.mirroring || collection;
	const models = ids.map((id) => collection.get(id) || query.get(id)).filter(Boolean);
	query.remove(models);
	if (collection !== query) {
		collection.remove(models);
	}
}
