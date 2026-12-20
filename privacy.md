# Privacy and optional services

Llaquetian Get Single File processes pages in Firefox. By default Firefox saves each archive on your computer. The extension can request resources referenced by the page, including images, fonts and frames that the page has not displayed yet.

## What leaves your computer

- If you choose a remote destination such as GitHub, WebDAV, Amazon S3, a form upload or a Model Context Protocol server, the extension sends the saved page to the service you configure. SingleFile Companion hands the page to a separate program on your computer.
- If you enable settings synchronization, Firefox synchronizes the extension settings through your browser account.
- Proof of existence is off by default. If you turn it on, you choose which service to use. Woleet receives the SHA-256 hash of the saved file, a number calculated from its contents. OpenTimestamps servers receive a different number calculated from that hash and a new random value. Neither service receives the page through the proof request.
- A debug report can contain private messages, addresses and images. The extension copies the report to your clipboard with your permission. Review the report before sharing any part of it.

## Where Firefox keeps OpenTimestamps proofs

In a regular window, the extension keeps each proof with the page address, title, filename, date and file hash in your Firefox profile. Opening **Proofs of existence** can contact the calendar servers to complete pending proofs. You can export the proofs or remove them from the list. Removing a proof from the list leaves any downloaded `.ots` file on disk.

In a private window, the extension skips the list. To keep a proof, save the page to disk in the background so Firefox can also download the `.ots` file. If Firefox cannot save a separate proof in a private window, the extension reports the problem.

## Updating from an earlier version

Starting with version 1.47.0.1, the fork no longer connects to Google Drive or Dropbox. It clears the old sign-in records from its own local storage and from synchronized settings when synchronization is enabled. The extension makes no request to either service to revoke access. You can review previous authorizations in your account settings at each service. The original SingleFile extension keeps its own settings.

Last updated December 20, 2026. [Revision history](https://github.com/AlfredoLlaquet/Llaquetian-Get-Single-File/commits/main/privacy.md)
