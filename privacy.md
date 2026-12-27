# Privacy and optional services

Llaquet Single File processes pages in Firefox or Chrome. By default your browser saves each archive on your computer. The extension can request resources referenced by the page, including images, fonts and frames that the page has not displayed yet.

When the capture engine asks the extension to fetch a resource in the background, it requests a copy without cookies if the resource comes from another site. An image already displayed on the page is an exception. In private windows and Firefox containers, the extension omits cookies from these background requests even for displayed images. A site that requires a sign-in may withhold a picture or another part of the page.

For a drawing the extension cannot read directly, Chrome can take a screenshot of the visible tab. The extension crops the screenshot in memory and returns only the drawing to the conversation. It checks which tab is active before and after the capture. The extension does not write the whole screenshot to disk or send it to a remote service.

## The batch list and chat deletion

The batch list can contain private conversation titles and addresses. The extension can fill in missing titles from open tabs in the same browsing mode. If ChatGPT fails to load a conversation, the list can include a brief explanation. Ordinary windows share a list in the browser profile’s local storage. The list survives a restart. Saved entries stay until you remove them. They can include warnings, the selected profile, and the outcome of an attempted deletion. The extension excludes the entire list from exported and synchronized settings. Private windows keep their own list in memory for the browser session. Adding an address does not open the page. When you start a batch, the browser visits each address using your current sign-in.

When you add a ChatGPT project, the extension uses your signed-in session to ask ChatGPT for the project’s list of conversations. It keeps the session token in memory only for that operation. It adds titles and addresses to the batch and discards any previews. The extension does not request the individual conversations until you start saving. If the browser cannot provide a separate private session, you cannot add a project in a private window.

**Enable ChatGPT Chat Deletion** is off by default. The browser keeps this setting locally. Only the side panel that started a batch can delete its successfully saved conversations. Closing the panel ends that permission. The list can retain the result of a deletion across restarts but cannot restore permission.

After you confirm your selection, the panel obtains your signed-in ChatGPT session and sends the conversation identifiers to ChatGPT’s deletion API. A private batch cannot use the ordinary window’s sign-in. The panel keeps the access token in memory for that operation. It never saves the token or sends it to another site. Deletion does not read the chat, inspect your downloads or request deletion of separate files. Removing rows from the batch list leaves your online chats alone.

## What leaves your computer

- If you choose a remote destination such as GitHub, WebDAV, Amazon S3, a form upload or a Model Context Protocol server, the extension sends the saved page to the service you configure. SingleFile Companion hands the page to a separate program on your computer.
- If you enable settings synchronization, your browser synchronizes the extension settings through your browser account.
- Proof of existence is off by default. If you turn it on, you choose which service to use. Woleet receives the SHA-256 hash of the saved file, a number calculated from its contents. OpenTimestamps servers receive a different number calculated from that hash and a new random value. Neither service receives the page through the proof request.
- A debug report can contain private messages, addresses and images. The extension copies the report to your clipboard with your permission. Review the report before sharing any part of it.

## Where the browser keeps OpenTimestamps proofs

In a regular window, the extension keeps each proof with the page address, title, filename, date and file hash in your browser profile. Opening **Proofs of existence** can contact the calendar servers to complete pending proofs. You can export the proofs or remove them from the list. Removing a proof from the list leaves any downloaded `.ots` file on disk.

In a private window, the extension skips the list. To keep a proof, save the page to disk in the background so the browser can also download the `.ots` file. If the browser cannot save a separate proof in a private window, the extension reports the problem.

## Updating from an earlier version

Starting with version 1.47.0.1, the fork no longer connects to Google Drive or Dropbox. It clears the old sign-in records from its own local storage and from synchronized settings when synchronization is enabled. The extension makes no request to either service to revoke access. You can review previous authorizations in your account settings at each service. The original SingleFile extension keeps its own settings.

Last updated December 27, 2026. [Revision history](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commits/main/privacy.md)
