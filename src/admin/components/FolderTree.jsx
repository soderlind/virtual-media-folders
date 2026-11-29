/**
 * FolderTree component.
 *
 * Renders a hierarchical tree of media folders with an "Uncategorized"
 * virtual folder for media without any folder assignment.
 * 
 * Uses shared components for the base tree structure, adding:
 * - DroppableFolder for drag-and-drop media to folders
 * - SortableFolderItem for reordering folders via drag-and-drop
 * - FolderManager for folder CRUD operations
 * - BulkFolderAction for bulk operations
 * - URL state management
 * - Global refresh function
 * - Media type filter tracking for accurate counts
 * - Settings integration (showUncategorized)
 */

import { useEffect, useCallback, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import {
	DndContext,
	KeyboardSensor,
	PointerSensor,
	useSensor,
	useSensors,
	closestCenter,
} from '@dnd-kit/core';
import {
	SortableContext,
	sortableKeyboardCoordinates,
	verticalListSortingStrategy,
	arrayMove,
} from '@dnd-kit/sortable';
import apiFetch from '@wordpress/api-fetch';
import useFolderData from '../../shared/hooks/useFolderData';
import useAnnounce from '../../shared/hooks/useAnnounce';
import useMoveMode from '../../shared/hooks/useMoveMode';
import { setCachedFolders } from '../../shared/utils/folderApi';
import { BaseFolderTree, LiveRegion } from '../../shared/components';
import { DroppableFolder } from './DroppableFolder';
import { SortableFolderItem } from './SortableFolderItem';
import FolderManager from './FolderManager';
import FolderSearch from './FolderSearch';
import BulkFolderAction from './BulkFolderAction';
import MoveModeBanner from './MoveModeBanner';

// Get settings from server
const { showAllMedia = true, showUncategorized = true, jumpToFolderAfterMove = false } = window.vmfData || {};

// Determine default folder based on settings:
// - If showAllMedia is true, default is null (All Media)
// - If showAllMedia is false, default is 'uncategorized'
const defaultFolder = showAllMedia ? null : 'uncategorized';

/**
 * FolderTree component.
 *
 * @param {Object}   props
 * @param {Function} props.onFolderSelect Called when a folder is selected.
 */
export default function FolderTree({ onFolderSelect }) {
	// Track the current media type filter from WordPress dropdown
	const [mediaType, setMediaType] = useState('');

	// Search/filter state for folders
	const [searchQuery, setSearchQuery] = useState('');

	// Screen reader announcements for accessibility
	const { announcement, announceReorder, announceFolderDeleted } = useAnnounce();

	// Keyboard-accessible move mode for moving media to folders
	const moveMode = useMoveMode((mediaIds, folderId) => {
		// Moves run in sequence, then counts and the grid are refreshed once.
		window.vmfMoveToFolder?.(mediaIds, folderId, { jump: jumpToFolderAfterMove });
	});

	const {
		folders: fetchedFolders,
		flatFolders,
		selectedId,
		setSelectedId,
		loading,
		uncategorizedCount,
		fetchFolders,
		handleSelect: baseHandleSelect,
	} = useFolderData({ 
		trackUrl: true, 
		onFolderSelect,
		mediaType,
		defaultFolder,
	});

	// Local state for optimistic UI updates during drag-drop
	const [folders, setFolders] = useState(fetchedFolders);

	// Sync local folders with fetched folders when data loads
	useEffect(() => {
		setFolders(fetchedFolders);
	}, [fetchedFolders]);

	/**
	 * Filter folders recursively based on search query.
	 * A folder matches if its name contains the query, or if any of its descendants match.
	 */
	const filterFolders = useCallback((folderList, query) => {
		if (!query.trim()) {
			return folderList;
		}
		const lowerQuery = query.toLowerCase();
		
		const filterRecursive = (folders) => {
			return folders.reduce((acc, folder) => {
				const nameMatches = folder.name.toLowerCase().includes(lowerQuery);
				const filteredChildren = folder.children ? filterRecursive(folder.children) : [];
				
				// Include folder if name matches or if any children match
				if (nameMatches || filteredChildren.length > 0) {
					acc.push({
						...folder,
						children: filteredChildren,
					});
				}
				return acc;
			}, []);
		};
		
		return filterRecursive(folderList);
	}, []);

	// Apply search filter to folders
	const filteredFolders = filterFolders(folders, searchQuery);

	// Listen for changes to the WordPress media type filter dropdown
	useEffect(() => {
		/**
		 * Get the current media type filter value from WordPress dropdown.
		 * WordPress uses select#media-attachment-filters with class .attachment-filters
		 */
		function getCurrentMediaType() {
			// The WordPress media type filter dropdown - try multiple selectors
			const filterSelect = document.querySelector(
				'select.attachment-filters[id="media-attachment-filters"], ' +
				'select.attachment-filters[id*="media-attachment"]'
			);
			if (filterSelect) {
				const value = filterSelect.value;
				// WordPress uses values like 'image', 'audio', 'video', 'application'
				// Also handles 'all' which means no filter
				return value === 'all' ? '' : value;
			}
			return '';
		}

		// Set initial value
		setMediaType(getCurrentMediaType());

		// Watch for changes to the filter dropdown using event delegation
		function handleFilterChange(e) {
			// Match any attachment-filters select that contains media type options
			if (e.target.matches('select.attachment-filters') && 
				(e.target.id === 'media-attachment-filters' || e.target.id.includes('media-attachment'))) {
				const value = e.target.value;
				setMediaType(value === 'all' ? '' : value);
			}
		}

		document.addEventListener('change', handleFilterChange);

		// Also watch for WordPress Backbone events if available
		const collection = window.wp?.media?.frame?.content?.get?.()?.collection;
		const handleTypeChange = () => setMediaType(getCurrentMediaType());
		collection?.on('change:type', handleTypeChange);

		return () => {
			document.removeEventListener('change', handleFilterChange);
			collection?.off('change:type', handleTypeChange);
		};
	}, []);

	// Extended select handler that also exposes globally
	const handleSelect = useCallback((folderId) => {
		baseHandleSelect(folderId);
	}, [baseHandleSelect]);

	// Handler for after folder deletion - move focus to Uncategorized or All Media
	const handleDelete = useCallback((deletedFolderName) => {
		// Announce deletion for screen readers
		if (deletedFolderName) {
			announceFolderDeleted(deletedFolderName);
		}
		// Move focus to Uncategorized if showAllMedia is disabled, or if uncategorized has items
		// Otherwise fall back to All Media (null)
		const targetFolder = !showAllMedia || uncategorizedCount > 0 ? 'uncategorized' : null;
		setSelectedId(targetFolder);
		onFolderSelect?.(targetFolder);
	}, [uncategorizedCount, setSelectedId, onFolderSelect, announceFolderDeleted]);

	// Refresh handler that also dispatches event for other components
	const handleRefresh = useCallback(async () => {
		// Fetch fresh data (this will update the cache internally)
		await fetchFolders(mediaType, true); // forceRefresh=true
		// Dispatch custom event AFTER fetch completes so other components get fresh cache
		window.dispatchEvent(new CustomEvent('vmf:folders-updated'));
	}, [fetchFolders, mediaType]);

	useEffect(() => {
		// Expose refresh function globally
		window.vmfRefreshFolders = handleRefresh;
		
		// Expose folder selection function globally (for drop-to-folder navigation)
		window.vmfSelectFolder = (folderId) => {
			setSelectedId(folderId);
			onFolderSelect?.(folderId);
		};

		// Back/forward: show the folder from the restored URL.
		const handlePopState = () => {
			const params = new URLSearchParams(window.location.search);
			if (params.get('mode') !== 'folder') {
				return;
			}
			const urlFolder = params.get('vmfo_folder');
			let folderId = defaultFolder;
			if (urlFolder) {
				folderId = urlFolder === 'uncategorized' ? 'uncategorized' : parseInt(urlFolder, 10);
			}
			setSelectedId(folderId);
			onFolderSelect?.(folderId);
		};
		window.addEventListener('popstate', handlePopState);
		
		return () => {
			delete window.vmfRefreshFolders;
			delete window.vmfSelectFolder;
			window.removeEventListener('popstate', handlePopState);
		};
	}, [handleRefresh, onFolderSelect, setSelectedId]);

	const sensors = useSensors(
		useSensor(PointerSensor, {
			activationConstraint: {
				distance: 8,
			},
		}),
		useSensor(KeyboardSensor, {
			coordinateGetter: sortableKeyboardCoordinates,
		})
	);

	// Handle folder drag end - reorder folders with optimistic UI update
	const handleDragEnd = useCallback((event) => {
		const { active, over } = event;

		if (!over || active.id === over.id) {
			return;
		}

		// Find the folders at root level and their order
		const rootFolderIds = folders.map((f) => f.id);
		const oldIndex = rootFolderIds.indexOf(active.id);
		const newIndex = rootFolderIds.indexOf(over.id);

		if (oldIndex === -1 || newIndex === -1) {
			return;
		}

		// Calculate new order
		const newOrder = arrayMove(rootFolderIds, oldIndex, newIndex);

		// Optimistic UI update - reorder folders immediately
		const reorderedFolders = arrayMove(folders, oldIndex, newIndex);
		setFolders(reorderedFolders);

		// Announce reorder for screen readers
		const movedFolder = folders.find((f) => f.id === active.id);
		if (movedFolder) {
			announceReorder(movedFolder.name, newIndex + 1);
		}

		// Update cache with new order so other components get correct order
		// Update vmfo_order for reordered root folders while keeping all folders
		const updatedFlatFolders = flatFolders.map((f) => {
			// Find if this folder is in the reordered list (root folders only)
			const newPosition = newOrder.indexOf(f.id);
			if (newPosition !== -1) {
				return { ...f, vmfo_order: newPosition };
			}
			// Keep existing order for non-root folders
			return f;
		});
		setCachedFolders(updatedFlatFolders);

		// Notify other components of the change
		window.dispatchEvent(new CustomEvent('vmf:folders-updated'));

		// Save to server in background
		apiFetch({
			path: '/vmfo/v1/folders/reorder',
			method: 'POST',
			data: {
				order: newOrder,
				parent: 0,
			},
		}).then(() => {
			// Refresh from server to ensure cache is in sync
			fetchFolders('', true);
		}).catch((error) => {
			console.error('Failed to reorder folders:', error);
			// Revert on error - fetch fresh data
			fetchFolders();
		});
	}, [folders, flatFolders, fetchFolders, announceReorder]);

	// Get root folder IDs for sortable context
	const rootFolderIds = filteredFolders.map((f) => f.id);

	// Handle keyboard drop when in move mode
	const handleKeyboardDrop = useCallback((folderId) => {
		if (!moveMode.isActive) return;
		
		// Get folder name for announcement
		let folderName = __('folder', 'virtual-media-folders');
		if (folderId === null) {
			folderName = __('All Media', 'virtual-media-folders');
		} else if (folderId === 'uncategorized') {
			folderName = __('Uncategorized', 'virtual-media-folders');
		} else {
			const folder = flatFolders.find(f => f.id === folderId);
			if (folder) {
				folderName = folder.name;
			}
		}
		
		moveMode.drop(folderId, folderName);
	}, [moveMode, flatFolders]);

	// Wrapper for folder items - combines DroppableFolder with SortableFolderItem
	const renderWrapper = useCallback(({ folderId, children }) => (
		<SortableFolderItem id={folderId} disabled={typeof folderId !== 'number'}>
			<DroppableFolder 
				folderId={folderId} 
				onKeyboardDrop={handleKeyboardDrop}
				isMoveModeActive={moveMode.isActive}
			>
				{children}
			</DroppableFolder>
		</SortableFolderItem>
	), [handleKeyboardDrop, moveMode.isActive]);

	// Wrapper for uncategorized item - uses DroppableFolder only (not sortable)
	const renderUncategorizedWrapper = useCallback(({ children }) => (
		<DroppableFolder 
			folderId="uncategorized"
			onKeyboardDrop={handleKeyboardDrop}
			isMoveModeActive={moveMode.isActive}
		>
			{children}
		</DroppableFolder>
	), [handleKeyboardDrop, moveMode.isActive]);

	// Only show search when there are more than 10 top-level folders
	const showSearch = folders.length > 10;

	// Header with folder management controls and move mode banner
	// Wrapped in sticky container so header stays visible when scrolling folders
	const renderHeader = useCallback(() => (
		<div className="vmf-folder-header">
			{moveMode.isActive && (
				<MoveModeBanner 
					itemCount={moveMode.grabbedMedia?.length || 0}
					onCancel={moveMode.cancel}
				/>
			)}
			<FolderManager
				folders={flatFolders}
				selectedId={selectedId}
				onRefresh={handleRefresh}
				onDelete={handleDelete}
				renderExtra={showSearch ? () => (
					<FolderSearch
						searchQuery={searchQuery}
						onSearchChange={setSearchQuery}
					/>
				) : undefined}
			/>
			<BulkFolderAction onComplete={handleRefresh} />
		</div>
	), [flatFolders, selectedId, handleRefresh, handleDelete, moveMode, searchQuery, showSearch]);

	return (
		<DndContext
			sensors={sensors}
			collisionDetection={closestCenter}
			onDragEnd={handleDragEnd}
		>
			{/* Screen reader live region for announcements */}
			<LiveRegion announcement={announcement || moveMode.announcement} />
			
			<SortableContext items={rootFolderIds} strategy={verticalListSortingStrategy}>
				<BaseFolderTree
					folders={filteredFolders}
					selectedId={selectedId}
					onSelect={handleSelect}
					uncategorizedCount={uncategorizedCount}
					showAllMedia={showAllMedia}
					showUncategorized={showUncategorized}
					loading={loading}
					renderWrapper={renderWrapper}
					renderUncategorizedWrapper={renderUncategorizedWrapper}
					renderHeader={renderHeader}
					enableKeyboardNav={true}
					enableAutoExpand={true}
					enableAria={true}
					isMoveModeActive={moveMode.isActive}
					forceExpand={!!searchQuery.trim()}
					loadingText={__('Loading folders…', 'virtual-media-folders')}
				/>
			</SortableContext>
		</DndContext>
	);
}
