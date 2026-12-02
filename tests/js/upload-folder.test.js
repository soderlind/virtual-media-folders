import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupFolderUploads } from '../../src/shared/upload-folder';

class Model extends EventEmitter {
	constructor(attributes = {}) {
		super();
		this.attributes = { ...attributes };
		this.cid = 'upload-1';
		this.id = attributes.id;
		this.fetch = vi.fn();
	}

	get(key) {
		return this.attributes[key];
	}

	set(attributes, options = {}) {
		const changed = Object.keys(attributes).filter((key) => this.attributes[key] !== attributes[key]);
		Object.assign(this.attributes, attributes);
		this.id = this.attributes.id;
		if (!options.silent && changed.length) {
			changed.forEach((key) => this.emit(`change:${key}`, this, this.attributes[key]));
			this.emit('change', this);
		}
	}
}

function createBrowser() {
	const queue = new EventEmitter();
	queue.add = (model) => queue.emit('add', model);

	const createPlupload = () => {
		const handlers = {};
		return {
			settings: { multipart_params: { existing: 'value' } },
			bind(event, callback, context, priority = 0) {
				handlers[event] ||= [];
				handlers[event].push({ callback, priority });
			},
			trigger(event, ...args) {
				(handlers[event] || [])
					.slice()
					.sort((a, b) => b.priority - a.priority)
					.forEach(({ callback }) => callback(this, ...args));
			},
		};
	};
	const plupload = createPlupload();
	const uploader = { uploader: plupload };
	function WPUploader() {}
	WPUploader.prototype.init = vi.fn();
	WPUploader.queue = queue;
	const controller = new EventEmitter();
	controller.uploader = { uploader };
	const query = {
		models: new Set(),
		add(model) {
			this.models.add(model);
		},
		remove(model) {
			this.models.delete(model);
		},
	};
	const props = new Model({ vmfo_folder: 42 });
	const attributes = {};
	const browser = {
		el: document.createElement('div'),
		$el: { is: () => true },
		controller,
		collection: { props, mirroring: query, remove: vi.fn() },
		attachments: {
			_viewsByCid: {
				'upload-1': {
					$el: {
						attr(key, value) {
							attributes[key] = value;
						},
					},
				},
			},
		},
		listenTo(source, event, callback) {
			source.on(event, callback);
		},
	};
	document.body.appendChild(browser.el);
	controller.content = { get: () => browser };
	window.wp = { Uploader: WPUploader, media: { frame: controller } };

	return { browser, props, query, queue, plupload, attributes, WPUploader, createPlupload };
}

afterEach(() => {
	delete window.wp;
	document.body.innerHTML = '';
});

describe('folder-aware uploads', () => {
	it('sets the viewed folder before the client-side pipeline snapshots a batch', () => {
		const { browser, props, queue, plupload } = createBrowser();
		const snapshots = [];
		plupload.bind('FilesAdded', (up, files) => {
			snapshots.push({ ...up.settings.multipart_params });
			files.forEach((file) => queue.add(file.attachment));
		}, null, 100);
		setupFolderUploads(browser);

		plupload.trigger('FilesAdded', [{ attachment: new Model({ uploading: true }) }]);
		props.set({ vmfo_folder: undefined, vmfo_folder_exclude: 'all' });
		plupload.trigger('FilesAdded', [{ attachment: new Model({ uploading: true }) }]);
		props.set({ vmfo_folder_exclude: undefined });
		plupload.trigger('FilesAdded', [{ attachment: new Model({ uploading: true }) }]);

		expect(snapshots).toEqual([
			{ existing: 'value', vmfo_upload_folder: 42 },
			{ existing: 'value', vmfo_upload_folder: 0 },
			{ existing: 'value' },
		]);
	});

	it('binds upload parameters to uploader instances created after the folder view', () => {
		const { browser, queue, WPUploader, createPlupload } = createBrowser();
		setupFolderUploads(browser);
		const futurePlupload = createPlupload();
		const futureUploader = { uploader: futurePlupload };
		const snapshots = [];
		futurePlupload.bind('FilesAdded', (up, files) => {
			snapshots.push({ ...up.settings.multipart_params });
			files.forEach((file) => queue.add(file.attachment));
		}, null, 100);

		WPUploader.prototype.init.call(futureUploader);
		futurePlupload.trigger('FilesAdded', [{ attachment: new Model({ uploading: true }) }]);

		expect(snapshots).toEqual([{ existing: 'value', vmfo_upload_folder: 42 }]);
		expect(futureUploader.uploader._vmfoUploadFolderBound).toBe(true);
	});

	it('keeps the original folder for each classic queued upload', () => {
		const { browser, props, queue, plupload } = createBrowser();
		setupFolderUploads(browser);
		const first = new Model({ uploading: true });
		const second = new Model({ uploading: true });
		queue.add(first);
		props.set({ vmfo_folder: 7 });
		queue.add(second);

		plupload.trigger('BeforeUpload', { attachment: first });
		expect(plupload.settings.multipart_params.vmfo_upload_folder).toBe(42);
		plupload.trigger('BeforeUpload', { attachment: second });
		expect(plupload.settings.multipart_params.vmfo_upload_folder).toBe(7);
	});

	it.each([true, false])(
		'reconciles client-side uploads when membership is %s',
		async (inFolder) => {
			const { browser, query, queue, attributes } = createBrowser();
			const onComplete = vi.fn();
			setupFolderUploads(browser, onComplete);
			const model = new Model({ uploading: true });
			const fetch = vi.fn(function () {
				this.set({ title: 'Uploaded image', vmfoInUploadFolder: inFolder });
			});
			model.fetch = fetch;
			queue.add(model);
			if (!inFolder) {
				model.on('change', () => query.add(model));
			}

			model.set({ id: 123 });
			model.set({ uploading: false }, { silent: true });
			model.fetch({ data: { existing: 'value' } });
			await Promise.resolve();

			expect(fetch).toHaveBeenCalledWith({
				data: { existing: 'value', vmfo_upload_folder: 42 },
			});
			expect(query.models.has(model)).toBe(inFolder);
			if (!inFolder) {
				expect(browser.collection.remove).toHaveBeenCalledWith(model);
			}
			expect(onComplete).toHaveBeenCalledTimes(1);
			if (inFolder) {
				expect(attributes).toEqual({ 'data-id': 123, 'aria-label': 'Uploaded image' });
			}
			model.set({ title: 'Renamed' });
			expect(onComplete).toHaveBeenCalledTimes(1);
		}
	);

	it('refreshes counts after a classic upload finishes', async () => {
		const { browser, queue, attributes } = createBrowser();
		const onComplete = vi.fn();
		setupFolderUploads(browser, onComplete);
		const model = new Model({ uploading: true });
		queue.add(model);

		expect(onComplete).not.toHaveBeenCalled();
		model.set({ id: 123, title: 'Uploaded image', uploading: false, vmfoInUploadFolder: true });
		await Promise.resolve();

		expect(onComplete).toHaveBeenCalledTimes(1);
		expect(attributes).toEqual({ 'data-id': 123, 'aria-label': 'Uploaded image' });
	});
});
