import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BulkFolderAction from '../../src/admin/components/BulkFolderAction.jsx';

vi.mock('@wordpress/i18n', () => ({
	__: (text) => text,
	sprintf: (format, ...args) => args.reduce((str, arg) => str.replace(/%[sd]/, arg), format),
}));

vi.mock('../../src/shared/utils/folderApi', () => ({
	getCachedFolders: () => null,
	fetchAllFolders: vi.fn(() => Promise.resolve([
		{ id: 5, name: 'Target', parent: 0 },
		{ id: 7, name: 'Current', parent: 0 },
	])),
}));

function fakeCollection(initialModels, props = {}) {
	let models = [...initialModels];
	return {
		props: { get: (key) => props[key] },
		get: (id) => models.find((m) => m.id === id),
		remove: vi.fn((removed) => {
			models = models.filter((m) => !removed.includes(m));
		}),
		ids: () => models.map((m) => m.id),
	};
}

/**
 * Grid in folder 7 after "Add Media File" was clicked, so the browser no
 * longer has the vmf-folder-filtered class.
 */
function setupGrid(viewedFolder = 7) {
	document.body.innerHTML = `
		<div class="attachments-browser">
			<button class="select-mode-toggle-button"></button>
			<ul class="attachments">
				<li class="attachment selected" data-id="1"></li>
				<li class="attachment selected" data-id="2"></li>
				<li class="attachment" data-id="3"></li>
			</ul>
		</div>`;
	// Like Backbone, the grid and its mirrored query share model instances.
	const models = [1, 2, 3].map((id) => ({ id }));
	const query = fakeCollection(models);
	const collection = { ...fakeCollection(models, { vmfo_folder: viewedFolder }), mirroring: query };
	window.wp = { media: { frame: { content: { get: () => ({ collection }) } } } };
	return { query, collection };
}

async function moveSelectedTo(folderId) {
	render(<BulkFolderAction />);
	await screen.findByRole('option', { name: 'Target' });
	fireEvent.change(screen.getByRole('combobox'), { target: { value: String(folderId) } });
	fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
}

describe('BulkFolderAction bulk move', () => {
	let toggleClicks;

	beforeEach(() => {
		window.vmfData = { ajaxUrl: '/ajax', nonce: 'n' };
		window.vmfRefreshFolders = vi.fn(() => Promise.resolve());
		window.vmfSelectFolder = vi.fn();
		toggleClicks = 0;
	});

	afterEach(() => {
		delete window.wp;
		delete window.vmfRefreshFolders;
		delete window.vmfSelectFolder;
		document.body.innerHTML = '';
	});

	function mockResponse(body) {
		global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve(body) }));
		document.querySelector('.select-mode-toggle-button')
			.addEventListener('click', () => toggleClicks++);
	}

	it('keeps the grid and selection when the server reports an error', async () => {
		const { query, collection } = setupGrid();
		mockResponse({ success: false, data: { message: 'Folder not found.' } });

		await moveSelectedTo(5);

		await screen.findByText('Folder not found.');
		expect(query.ids()).toEqual([1, 2, 3]);
		expect(collection.ids()).toEqual([1, 2, 3]);
		expect(window.vmfRefreshFolders).not.toHaveBeenCalled();
		expect(toggleClicks).toBe(0);
	});

	it('removes only moved items from a folder view without the filtered class', async () => {
		const { query, collection } = setupGrid();
		mockResponse({ success: true, data: { message: '1 item moved.', failed_ids: [2] } });

		await moveSelectedTo(5);

		await waitFor(() => expect(toggleClicks).toBe(1));
		expect(query.ids()).toEqual([2, 3]);
		expect(collection.ids()).toEqual([2, 3]);
		expect(window.vmfSelectFolder).not.toHaveBeenCalled();
	});

	it('keeps items in the grid when moving them into the viewed folder', async () => {
		const { collection } = setupGrid(5);
		mockResponse({ success: true, data: { message: '2 items moved.', failed_ids: [] } });

		await moveSelectedTo(5);

		await waitFor(() => expect(toggleClicks).toBe(1));
		expect(collection.ids()).toEqual([1, 2, 3]);
	});
});
