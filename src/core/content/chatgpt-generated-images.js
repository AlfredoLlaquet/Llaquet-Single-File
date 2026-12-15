// SPDX-License-Identifier: AGPL-3.0-or-later
import { isReferenceIcon } from "./chatgpt-controls.js";

// ChatGPT draws a temporary cover over some pictures. The archive keeps the picture itself.
export const REPLY_IMAGE_COMPONENT = ":is([data-d-component='image'],[data-markdown-media-loading='true']:not(img))";
export const REPLY_IMAGE_COVER = REPLY_IMAGE_COMPONENT + " > [data-d-image-loading]";
const GALLERY = "[data-testid='generated-image-gallery'],[data-generated-image],[data-generated-image-thumbnail],[data-testid*='imagegen' i]";
const DELETED = "[data-image-status='deleted'],[data-image-status='removed'],[data-state='deleted'],[data-testid='deleted-image'],[data-testid='image-deleted'],[data-image-deleted='true']";
const UNAVAILABLE = "[data-image-status='unavailable'],[data-image-status='failed'],[data-testid='image-unavailable']";
const STATUS = REPLY_IMAGE_COMPONENT + ",img,[role='img'],[role='status'],[role='alert'],button[disabled],[aria-disabled='true']";
const NOTICES = [
	/^(?:(?:this |the |generated )?images? (?:was |were |has been |have been |is |are )?(?:deleted|removed|unavailable|no longer available)(?: from (?:your |the )?(?:space|library))?|(?:deleted|removed|unavailable) images?)[.!]?$/i,
	/^(?:esta |la )?imagen (?:(?:ha sido )?(?:eliminada|borrada)|se ha (?:eliminado|borrado)|no disponible)[.!]?$/i,
	/^(?:aquesta |l['’])?imatge (?:(?:ha estat )?(?:eliminada|esborrada)|s['’]ha (?:eliminat|esborrat)|no disponible)[.!]?$/i
];

function isImageNotice(label) {
	return NOTICES.some(pattern => pattern.test(label));
}

export function generatedImageTile(source) {
	return source.closest(GALLERY);
}

// A missing file, a failed request or an expired link tells us nothing about who removed a picture.
export function deletedImage(source, label) {
	return source.matches(DELETED) || isImageNotice(label) && /deleted|removed|eliminad|borrad|eliminat|esborrat/i.test(label);
}

export function generatedImageStatus(source) {
	const gallery = generatedImageTile(source);
	const terminal = source.matches(DELETED + "," + UNAVAILABLE);
	if (!terminal && !source.matches(STATUS) && !(gallery && !source.childElementCount)) {
		return;
	}
	if (isReferenceIcon(source) || source.localName == "img" && source.naturalWidth && !terminal) {
		return;
	}
	const label = (source.getAttribute("aria-label") || source.getAttribute("alt") || source.getAttribute("title") || source.textContent).trim();
	const finalTile = gallery && source.matches("[role='img'],button[disabled]") && label &&
		!source.matches("[aria-busy='true'],[data-markdown-media-loading='true']") &&
		!source.querySelector("img,canvas,iframe,[role='progressbar'],[aria-busy='true'],.animate-spin") && !/^(?:loading|generating|cargando|generando)\b/i.test(label);
	const knownLabel = isImageNotice(label);
	if (terminal || knownLabel || finalTile || gallery && source.matches("img[src],img[srcset]") && source.complete && !source.naturalWidth) {
		// An explicit notice can still contain a defunct thumbnail. Keep its label, but never
		// replace an entire gallery or a message that also contains a caption or a live sibling.
		const thumbnails = source.querySelectorAll("img");
		if (source.matches("[data-message-author-role],[data-message-role],[data-turn]") || source.querySelector("p,pre,table,iframe,canvas") ||
			thumbnails.length > 1 || thumbnails[0]?.naturalWidth) {
			return;
		}
		if (!label) {
			return deletedImage(source, label) ? "Image deleted" : "Image unavailable";
		}
		return source.localName == "img" && !knownLabel ?
			label + (deletedImage(source, label) ? " (image deleted)" : " (image unavailable)") : label;
	}
}
