/**
 * Shared hook for fetching and managing folder data.
 *
 * Uses optimistic loading: displays cached folders instantly,
 * then fetches fresh data and counts in the background.
 *
 * Used by both Media Library FolderTree and Gutenberg FolderSidebar.
 * Supports filtering counts by media type to match WordPress filter dropdown.
 */

import { useState, useEffect, useCallback, useRef } from '@wordpress/element';
import apiFetch from '@wordpress/api-fetch';
import {
	getCachedFolders,
	setCachedFolders,
	foldersEqual,
} from '../utils/folderApi';

/**
 * Build a hierarchical tree from flat taxonomy terms.
 *
 * @param {Array} terms Flat array of term objects with parent property.
 * @return {Array} Nested tree structure.
 */
export function buildTree(terms) {
	const map = {};
	const roots = [];

	// Create map
	terms.forEach((term) => {
		map[term.id] = { ...term, children: [] };
	});

	// Build tree
	terms.forEach((term) => {
		if (term.parent && map[term.parent]) {
			map[term.parent].children.push(map[term.id]);
		} else {
			roots.push(map[term.id]);
		}
	});

	return roots;
}

/**
 * Normalize media type for WordPress REST API.
 * WordPress media_type parameter only accepts: image, video, audio, application, text
 * Complex MIME type strings need to be simplified.
 *
 * @param {string} mediaType The media type from the filter dropdown.
 * @return {string} Normalized media type for API calls.
 */
function normalizeMediaType(mediaType) {
	if (!mediaType || mediaType === 'all') {
		return '';
	}
	
	// If it contains commas or slashes, it's a complex MIME type list
	// Extract the base type (e.g., 'application' from 'application/pdf,application/msword')
	if (mediaType.includes('/') || mediaType.includes(',')) {
		const firstType = mediaType.split(',')[0].split('/')[0];
		// Only return valid WordPress media_type values
		if (['image', 'video', 'audio', 'application', 'text'].includes(firstType)) {
			return firstType;
		}
		return '';
	}
	
	return mediaType;
}

/**
 * Custom hook for fetching folder data with optimistic loading.
 *
 * Displays cached folders instantly, then fetches fresh data in background.
 * Only updates state if folder structure has changed.
 *
 * @param {Object} options Hook options.
 * @param {boolean} options.trackUrl Whether to sync with URL params (admin only).
 * @param {Function} options.onFolderSelect Callback when folder selection changes.
 * @param {string} options.mediaType Filter counts by media type (e.g., 'image', 'audio', 'video').
 * @param {string|number|null} options.defaultFolder Default folder when no URL param is set.
 * @return {Object} Folder data and state.
 */
/**
 * Folder selected by a Media Library URL.
 *
 * Used on page load and when Back/Forward restores an entry.
 *
 * @param {string}             search        location.search.
 * @param {number|string|null} defaultFolder Folder used when the URL names none.
 * @return {number|string|null} Folder ID, 'uncategorized', or null for "All Media".
 */
export function getFolderFromUrl(search, defaultFolder) {
	const params = new URLSearchParams(search);
	const urlFolder = params.get('vmfo_folder');
	const urlMode = params.get('mode');

	if (urlFolder) {
		return urlFolder === 'uncategorized' ? 'uncategorized' : parseInt(urlFolder, 10);
	}
	// mode=grid or mode=list show all media, ignoring the default folder setting.
	if (urlMode === 'grid' || urlMode === 'list') {
		return null;
	}
	return defaultFolder;
}

/**
 * Folder to show when Back/Forward restores a history entry.
 *
 * Entries created by the folder tree record the folder in their state. Other
 * entries fall back to the URL, since WordPress may rewrite the grid URL.
 *
 * @param {Object|null}        state         history.state of the restored entry.
 * @param {string}             search        location.search.
 * @param {number|string|null} defaultFolder Folder used when the URL names none.
 * @return {number|string|null} Folder ID, 'uncategorized', or null for "All Media".
 */
export function getFolderFromHistory(state, search, defaultFolder) {
	if (state && Object.prototype.hasOwnProperty.call(state, 'vmfoFolder')) {
		return state.vmfoFolder;
	}
	return getFolderFromUrl(search, defaultFolder);
}

export default function useFolderData({ trackUrl = false, onFolderSelect, mediaType = '', defaultFolder = null } = {}) {
	// Initialize with cached/preloaded data for instant render
	const initialFolders = getCachedFolders() || [];
	const initialTree = initialFolders.length > 0 ? buildTree(initialFolders) : [];
	const hasInitialData = initialFolders.length > 0;

	const [folders, setFolders] = useState(initialTree);
	const [flatFolders, setFlatFolders] = useState(initialFolders);
	const [selectedId, setSelectedId] = useState(defaultFolder);
	const selectedIdRef = useRef(selectedId);
	selectedIdRef.current = selectedId;
	const [loading, setLoading] = useState(!hasInitialData);
	const [uncategorizedCount, setUncategorizedCount] = useState(0);
	// IDs from the server (not the cache), used to validate the selected folder.
	const [serverFolderIds, setServerFolderIds] = useState(null);
	const lastFetchedFolders = useRef(hasInitialData ? initialFolders : null);
	// Increments per fetch so a slow, older response can't overwrite a newer one.
	const fetchSequence = useRef(0);
	
	// Use ref for callback to avoid re-running effects when callback changes
	const onFolderSelectRef = useRef(onFolderSelect);
	useEffect(() => {
		onFolderSelectRef.current = onFolderSelect;
	}, [onFolderSelect]);
	
	// Track if initial selection has been applied to prevent duplicate calls
	const initialSelectionApplied = useRef(false);
	// Folder ID read from ?vmfo_folder= on load, checked once against the server's folders.
	const urlFolderToValidate = useRef(null);
	
	// Track if component is mounted to prevent state updates after unmount
	const isMounted = useRef(true);
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	/**
	 * Sort folders by vmfo_order (if present) then by name.
	 */
	const sortFolders = useCallback((folderList) => {
		return [...folderList].sort((a, b) => {
			const orderA = a.vmfo_order;
			const orderB = b.vmfo_order;
			// If both have custom order, use it
			if (orderA !== undefined && orderA !== null && orderB !== undefined && orderB !== null) {
				return orderA - orderB;
			}
			// If only one has order, it comes first
			if (orderA !== undefined && orderA !== null) return -1;
			if (orderB !== undefined && orderB !== null) return 1;
			// Neither has order, sort by name
			return a.name.localeCompare(b.name);
		});
	}, []);

	/**
	 * Apply folder data to state (used by both cache and fresh data).
	 */
	const applyFolderData = useCallback((folderList, counts = null) => {
		const sorted = sortFolders(folderList);
		const withCounts = counts
			? sorted.map((f) => ({ ...f, count: counts[f.id] ?? f.count }))
			: sorted;

		setFlatFolders(withCounts);
		setFolders(buildTree(withCounts));
	}, [sortFolders]);

	/**
	 * Fetch uncategorized count in background.
	 */
	const fetchUncategorizedCount = useCallback(async (typeFilter, foldersWithCounts, isCurrent = () => true) => {
		try {
			const normalizedType = normalizeMediaType(typeFilter);
			let mediaPath = '/wp/v2/media?per_page=1';
			if (normalizedType) {
				mediaPath += `&media_type=${encodeURIComponent(normalizedType)}`;
			}

			const totalResponse = await apiFetch({ path: mediaPath, parse: false });
			
			if (!isMounted.current || !isCurrent()) return;
			
			const totalCount = parseInt(totalResponse.headers.get('X-WP-Total'), 10) || 0;

			let categorizedCount = 0;
			foldersWithCounts.forEach((folder) => {
				categorizedCount += folder.count || 0;
			});

			setUncategorizedCount(Math.max(0, totalCount - categorizedCount));
		} catch (error) {
			// Silently fail - uncategorized count is non-critical
		}
	}, []);

	/**
	 * Fetch folders from REST API with optional media type filtering.
	 * Uses optimistic loading: state is already initialized with cached data,
	 * this function refreshes in background and updates if changed.
	 */
	const fetchFolders = useCallback(async (typeFilter = mediaType, forceRefresh = false) => {
		const sequence = ++fetchSequence.current;
		const isCurrent = () => isMounted.current && sequence === fetchSequence.current;
		try {
			// Fetch fresh folder structure from custom endpoint
			// This endpoint already includes vmfo_order and is sorted
			const freshFolders = await apiFetch({
				path: '/vmfo/v1/folders',
			});

			if (!isCurrent()) return;

			setServerFolderIds(freshFolders.map((f) => f.id));

			// Check if structure changed (deep equality on essential props)
			const structureChanged = forceRefresh || !foldersEqual(lastFetchedFolders.current, freshFolders);

			if (structureChanged) {
				applyFolderData(freshFolders);
				setCachedFolders(freshFolders);
				lastFetchedFolders.current = freshFolders;
			}

			// Fetch filtered counts in background (if media type filter active)
			let finalFolders = freshFolders;
			if (typeFilter) {
				try {
					const filteredCounts = await apiFetch({
						path: `/vmfo/v1/folders/counts?media_type=${encodeURIComponent(typeFilter)}`,
					});
					
					if (!isCurrent()) return;
					
					finalFolders = freshFolders.map((f) => ({
						...f,
						count: filteredCounts[f.id] ?? f.count,
					}));
					applyFolderData(finalFolders);
				} catch (countError) {
					// Use default counts
				}
			}

			// Fetch uncategorized count in background
			fetchUncategorizedCount(typeFilter, finalFolders, isCurrent);
		} catch (error) {
			console.error('Error fetching folders:', error);
		} finally {
			if (isCurrent()) {
				setLoading(false);
			}
		}
	}, [mediaType, applyFolderData, fetchUncategorizedCount]);

	useEffect(() => {
		// Prevent duplicate initial selection calls
		if (initialSelectionApplied.current) {
			return;
		}
		initialSelectionApplied.current = true;
		
		// Get initial folder from URL (admin only)
		let initialFolder = defaultFolder;
		
		if (trackUrl) {
			initialFolder = getFolderFromUrl(window.location.search, defaultFolder);
			setSelectedId(initialFolder);
			window.history.replaceState({ ...window.history.state, vmfoFolder: initialFolder }, '', window.location.href);
			if (new URLSearchParams(window.location.search).get('vmfo_folder') && typeof initialFolder === 'number') {
				urlFolderToValidate.current = initialFolder;
			}
		}

		// The media type effect below does the initial fetch.

		// Apply the initial folder filter if it's not "All Media" (null)
		// This ensures the media library is filtered on page load
		if (initialFolder !== null) {
			onFolderSelectRef.current?.(initialFolder, { replace: true });
		}
	}, [trackUrl, defaultFolder]);

	// A stale or invalid ?vmfo_folder= would show an empty grid: fall back to the default.
	useEffect(() => {
		const urlFolder = urlFolderToValidate.current;
		if (null === urlFolder || !serverFolderIds) {
			return;
		}
		urlFolderToValidate.current = null;
		// Skip if valid, or if the user already picked another folder while loading.
		if (serverFolderIds.includes(urlFolder) || selectedIdRef.current !== urlFolder) {
			return;
		}
		const url = new URL(window.location.href);
		if (defaultFolder) {
			url.searchParams.set('vmfo_folder', defaultFolder);
		} else {
			url.searchParams.delete('vmfo_folder');
		}
		window.history.replaceState({ ...window.history.state, vmfoFolder: defaultFolder }, '', url);
		setSelectedId(defaultFolder);
		onFolderSelectRef.current?.(defaultFolder, { replace: true });
	}, [serverFolderIds, defaultFolder]);

	// Re-fetch when media type changes
	useEffect(() => {
		if (mediaType !== undefined) {
			fetchFolders(mediaType);
		}
	}, [mediaType, fetchFolders]);

	/**
	 * Handle folder selection.
	 *
	 * @param {number|string|null} folderId The folder ID to select.
	 */
	const handleSelect = useCallback((folderId) => {
		setSelectedId(folderId);
		onFolderSelectRef.current?.(folderId);
	}, []);

	return {
		folders,
		flatFolders,
		selectedId,
		setSelectedId,
		loading,
		uncategorizedCount,
		fetchFolders,
		handleSelect,
	};
}
