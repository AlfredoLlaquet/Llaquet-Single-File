# Privacy and optional services

Llaquet Single File processes pages in Firefox or Chrome. By default your browser saves each archive on your computer. The extension can request resources referenced by the page, including images, fonts and frames that the page has not displayed yet.

For a drawing the extension cannot read directly, Chrome can take a screenshot of the visible tab. The extension crops the screenshot in memory and returns only the drawing to the conversation. It checks which tab is active before and after the capture. The extension does not write the whole screenshot to disk or send it to a remote service.

## The batch list and chat deletion

The batch list can contain private conversation titles and addresses. The extension can fill in missing titles from open tabs in the same browsing mode. If ChatGPT fails to load a conversation, the list can include a brief explanation. Ordinary windows share a list in the browser profile’s local storage. The list survives a restart. Saved entries stay until you remove them. They can include warnings, the selected profile, the identifier of the last message, the browser’s download identifier and start time, and the outcome of an attempted deletion. The extension excludes the entire list from exported and synchronized settings. Private windows keep their own list in memory for the browser session. Adding an address does not open the page. When you start a batch, the browser visits each address using your current sign-in.

**Enable ChatGPT Chat Deletion** is off by default. The browser keeps this choice locally. Deletion requires a separate confirmation in the batch list. For eligible chats in ordinary windows, the extension asks ChatGPT for your current session and uses its access token in memory to check and delete selected chats at chatgpt.com. It does not store the token or send it to other sites. It compares the conversation and last message identifiers with the saved records. Private windows and chats that need the web interface use temporary tabs in the signed-in browser. The extension does not request deletion of separately saved files. Removing an entry from the list does not send a deletion request.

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

Last updated December 21, 2026. [Revision history](https://github.com/AlfredoLlaquet/Llaquet-Single-File/commits/main/privacy.md)
