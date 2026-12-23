// SPDX-License-Identifier: AGPL-3.0-or-later
const identifier = /^g-p-[a-f0-9]{32}$/i;

export function projectPageId(address) {
	try {
		const url = new globalThis.URL(address);
		const match = /^\/g\/(g-p-[a-f0-9]{32})(?:-[^/]+)?\/project\/?$/i.exec(url.pathname);
		if (url.origin == "https://chatgpt.com" && match) {
			return match[1];
		}
	} catch { /* A new tab may have no address yet. */ }
}

export function projectRowId(target) {
	const row = target?.closest?.("[data-app-action-sidebar-project-id]");
	const id = row?.getAttribute("data-app-action-sidebar-project-id");
	if (identifier.test(id)) {
		return id;
	}
}

// Chrome builds the native menu before an extension can answer a right-click.
// Prepare visibility on entry, but take the ID only from the actual click.
export function watchProjectRows(win, runtime) {
	let visible = false, clicked;
	function prepare(event) {
		if (!event.isTrusted) {
			return;
		}
		const id = projectRowId(event.target);
		if (event.type == "contextmenu") {
			clicked = id;
			if (id) {
				// Keep the browser menu available on rows with a site menu.
				event.stopImmediatePropagation();
			}
		}
		if (visible != !!id || event.type == "pointerdown" && event.button == 2 || event.type == "contextmenu") {
			visible = !!id;
			runtime.sendMessage({ method: "ui.projectMenu", visible }).catch(() => {});
		}
	}
	for (const type of ["pointerover", "pointerdown", "focusin", "contextmenu"]) {
		win.addEventListener(type, prepare, true);
	}
	runtime.onMessage.addListener(message => {
		if (message.method == "content.projectTarget") {
			const id = clicked;
			if (message.consume) {
				clicked = undefined;
			}
			return Promise.resolve({ id });
		}
	});
}
