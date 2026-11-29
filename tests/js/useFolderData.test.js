import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import useFolderData, { getFolderFromHistory, getFolderFromUrl } from '../../src/shared/hooks/useFolderData';

vi.mock('@wordpress/api-fetch', () => ({
	default: vi.fn(),
}));

vi.mock('../../src/shared/utils/folderApi', () => ({
	getCachedFolders: () => null,
	setCachedFolders: vi.fn(),
	foldersEqual: () => false,
}));

import apiFetch from '@wordpress/api-fetch';

const totalResponse = { headers: { get: () => '0' } };

function deferred() {
	let resolve;
	const promise = new Promise((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

describe('useFolderData', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		window.history.replaceState({}, '', '/wp-admin/upload.php');
	});

	afterEach(() => {
		window.history.replaceState({}, '', '/');
	});

	it('fetches the folder list once on mount', async () => {
		apiFetch.mockImplementation(({ parse }) => Promise.resolve(parse === false ? totalResponse : []));

		renderHook(() => useFolderData());

		await waitFor(() => expect(apiFetch).toHaveBeenCalled());
		const folderCalls = apiFetch.mock.calls.filter(([opts]) => opts.path === '/vmfo/v1/folders');
		expect(folderCalls).toHaveLength(1);
	});

	it('ignores an older response that arrives after a newer one', async () => {
		const first = deferred();
		const second = deferred();
		const pending = [first, second];
		apiFetch.mockImplementation(({ path, parse }) => {
			if (parse === false) {
				return Promise.resolve(totalResponse);
			}
			if (path === '/vmfo/v1/folders') {
				return pending.shift().promise;
			}
			return Promise.resolve({});
		});

		const { result } = renderHook(() => useFolderData());
		await waitFor(() => expect(pending).toHaveLength(1));

		act(() => {
			result.current.fetchFolders('', true);
		});

		await act(async () => {
			second.resolve([{ id: 2, name: 'New', parent: 0 }]);
			first.resolve([{ id: 1, name: 'Old', parent: 0 }]);
		});

		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.flatFolders.map((f) => f.name)).toEqual(['New']);
	});

	it('falls back to the default folder when ?vmfo_folder= no longer exists', async () => {
		window.history.replaceState({}, '', '/wp-admin/upload.php?mode=folder&vmfo_folder=999');
		apiFetch.mockImplementation(({ parse }) =>
			Promise.resolve(parse === false ? totalResponse : [{ id: 1, name: 'Images', parent: 0 }])
		);
		const onFolderSelect = vi.fn();

		const { result } = renderHook(() =>
			useFolderData({ trackUrl: true, onFolderSelect, defaultFolder: 'uncategorized' })
		);

		await waitFor(() => expect(result.current.selectedId).toBe('uncategorized'));
		expect(onFolderSelect).toHaveBeenNthCalledWith(1, 999, { replace: true });
		expect(onFolderSelect).toHaveBeenLastCalledWith('uncategorized', { replace: true });
		expect(new URLSearchParams(window.location.search).get('vmfo_folder')).toBe('uncategorized');
	});

	it('keeps a folder the user picked while ?vmfo_folder= was being checked', async () => {
		window.history.replaceState({}, '', '/wp-admin/upload.php?mode=folder&vmfo_folder=999');
		const folders = deferred();
		apiFetch.mockImplementation(({ path, parse }) => {
			if (parse === false) {
				return Promise.resolve(totalResponse);
			}
			return path === '/vmfo/v1/folders' ? folders.promise : Promise.resolve({});
		});
		const onFolderSelect = vi.fn();

		const { result } = renderHook(() =>
			useFolderData({ trackUrl: true, onFolderSelect, defaultFolder: 'uncategorized' })
		);
		act(() => {
			result.current.handleSelect(1);
		});
		await act(async () => {
			folders.resolve([{ id: 1, name: 'Images', parent: 0 }]);
		});

		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.selectedId).toBe(1);
		expect(onFolderSelect).not.toHaveBeenCalledWith('uncategorized');
	});

	it.each([
		['?mode=folder&vmfo_folder=5', 5],
		['?mode=folder&vmfo_folder=uncategorized', 'uncategorized'],
		['?mode=folder', 'uncategorized'],
		['', 'uncategorized'],
		['?mode=grid', null],
	])('reads the folder from %s', (search, expected) => {
		expect(getFolderFromUrl(search, 'uncategorized')).toBe(expected);
	});

	it('prefers the folder recorded in history state over the URL', () => {
		// WordPress rewrites the grid URL to bare upload.php, which alone means the default folder.
		expect(getFolderFromHistory({ vmfoFolder: null }, '', 'uncategorized')).toBeNull();
		expect(getFolderFromHistory({}, '?mode=folder&vmfo_folder=5', 'uncategorized')).toBe(5);
		expect(getFolderFromHistory(null, '', 'uncategorized')).toBe('uncategorized');
	});

	it('keeps a ?vmfo_folder= that exists', async () => {
		window.history.replaceState({}, '', '/wp-admin/upload.php?mode=folder&vmfo_folder=1');
		apiFetch.mockImplementation(({ parse }) =>
			Promise.resolve(parse === false ? totalResponse : [{ id: 1, name: 'Images', parent: 0 }])
		);
		const onFolderSelect = vi.fn();

		const { result } = renderHook(() => useFolderData({ trackUrl: true, onFolderSelect }));

		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.selectedId).toBe(1);
		expect(onFolderSelect).toHaveBeenCalledTimes(1);
	});
});
