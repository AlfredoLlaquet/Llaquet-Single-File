<table>
  <tr>
    <td width="128" valign="middle">
      <a href="https://github.com/AlfredoLlaquet/bsd-first">
        <img src="./bsd-first.svg" alt="BSD first" width="128">
      </a>
    </td>
    <td valign="middle">This application was built and tested on BSD first to make it run well on as many operating systems as possible.</td>
  </tr>
</table>

# Llaquet Single File

Created and directed by **Alfredo Llaquet-Alsina**. Implemented by **ChatGPT**.

Save the ChatGPT conversation you have open in desktop Firefox or Google Chrome as **one HTML file you can read and search offline**. ChatGPT may show only a handful of messages at a time, even in a chat with hundreds. The extension scrolls to the beginning, then works its way down and copies each message while the browser can see it. It keeps the appearance of the conversation, including the buttons beside each message, and leaves out the sidebar and the box where you type a new message.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-Capturing.webp"><img src="screenshots/Llaquet-SingleFile-Capturing.svg" alt="The save panel shows 72 ChatGPT messages and the Pause and Cancel buttons."></a><br>
  <em>The counter in the upper right shows how many messages the extension has collected.</em>
</p>

You can also [save ChatGPT conversations and other web pages in batches](#save-a-batch-of-urls). Collect addresses as you browse, add several open tabs at once, or paste a list of URLs. You can [add all the conversations in a ChatGPT project](#add-a-chatgpt-project-to-a-batch) without opening each chat. When you’re ready, the extension opens each page and saves it as a separate HTML file. You can pause, resume, or cancel the batch, retry unsuccessful saves, and delete saved conversations from your ChatGPT account if you start the batch in the side panel and keep that panel open.

Alfredo Llaquet-Alsina’s extension builds on Gildas Lormeau’s [SingleFile for Firefox](https://github.com/gildas-lormeau/SingleFile) and [SingleFile for Chrome](https://github.com/gildas-lormeau/SingleFile-MV3).

## Contents

- [Install in Chrome](#install-in-chrome)
- [Update in Chrome](#update-in-chrome)
- [Install in Firefox](#install-in-firefox)
- [Update in Firefox](#update-in-firefox)
- [Save a conversation](#save-a-conversation)
- [Save a batch of URLs](#save-a-batch-of-urls)
  - [Add a ChatGPT project to a batch](#add-a-chatgpt-project-to-a-batch)
  - [Control a batch](#control-a-batch)
  - [Delete saved conversations from ChatGPT](#delete-saved-conversations-from-chatgpt)
- [What goes into the file](#what-goes-into-the-file)
- [Investigate a capture problem](#investigate-a-capture-problem)
- [About the Author](#about-the-author)
- [Nerd Section](#nerd-section)
  - [Scope and capture commands](#scope-and-capture-commands)
  - [How the scroll capture works](#how-the-scroll-capture-works)
  - [Formatting, media, and privacy](#formatting-media-and-privacy)
  - [Build, verification, and maintenance](#build-verification-and-maintenance)
  - [License and credits](#license-and-credits)

## Install in Chrome

1. [Download for Chrome][chrome-download]. Extract the ZIP into a folder you can leave in place, such as `Documents/Llaquet-Single-File`.
2. Enter `chrome://extensions` in Chrome’s address bar. Turn on **Developer mode** and click **Load unpacked**.
3. Select the extracted folder that contains `manifest.json`. Chrome adds **Llaquet Single File** to its list of extensions. To keep the button visible, open the **Extensions** menu on the toolbar and pin the extension.
4. Reload any ChatGPT tabs you already had open. Save a conversation with **Ctrl+Shift+E** (**Command+Shift+E** on a Mac) or the toolbar button.

Chrome remembers the folder when it restarts. Keep **Developer mode** on and leave the folder where you put it. To change the shortcut or resolve a conflict with another extension, open `chrome://extensions/shortcuts`. To stop using the extension, disable it or click **Remove** on its entry at `chrome://extensions`.

## Update in Chrome

Download the new [Chrome ZIP][chrome-download]. When no save is in progress, replace the contents of the folder you loaded with the contents of the new ZIP. Keep the same folder path, even if the folder still has the old name, Llaquetian Get Single File. Check that `manifest.json` is directly inside that folder. At `chrome://extensions`, click the reload button beside **Llaquet Single File** and check the version. Refresh any open ChatGPT tabs.

Version 1.50.0.1 fixes a blank tab that could appear in some versions of Chrome when you chose to open a saved page in a new tab.

[chrome-download]: https://raw.githubusercontent.com/AlfredoLlaquet/Llaquet-Single-File/main/downloads/Llaquet-Single-File-Chrome-1.50.0.2.zip

## Install in Firefox

1. [Download for Firefox][firefox-download] and keep the ZIP file in your Downloads folder.
2. In Firefox, enter `about:debugging#/runtime/this-firefox` in the address bar.
3. Click **Load Temporary Add-on** and select the ZIP you downloaded.

You’ll find **Llaquet Single File** in Firefox’s **Extensions** menu. It can run alongside the original SingleFile. After restarting Firefox, repeat steps 2 and 3 with the same ZIP.

## Update in Firefox

[Download for Firefox][firefox-download] to get the latest ZIP. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select the new ZIP. Refresh any open ChatGPT conversation before saving it.

**Version 1.50.0.1** fixes missing SVG pictures in automatic saves. It also recognizes some older compressed pages that Firefox could display but the extension could no longer open in the editor.

**Version 1.48.0.6** keeps messages in the same centered column when you open a saved conversation in a wider window. The fix applies to new saves. To correct an older copy, save the conversation again.

**Version 1.48.0.3** renames the extension and adds [batch saving for ChatGPT conversations](#save-a-batch-of-urls). Firefox recognizes the renamed extension by its existing add-on identifier.

**Version 1.48.0.2** includes SingleFile 1.48.0. Firefox can recover some images that a frame couldn’t load. Saving an archived page again preserves more embedded illustrations and PDF files. The new [OpenTimestamps option](#version-14801) is off by default.

Versions before 1.47.0.5 could silently leave out the beginning of a conversation when ChatGPT failed to load older messages. They could also misalign columns in plain-text tables.

Updating the extension leaves previously saved files unchanged. To correct an older copy, open the original conversation in ChatGPT and save it again.

If you are upgrading from a version before 1.47.0.1, Firefox saves pages to your computer for profiles that previously used Google Drive or Dropbox. Other destinations and capture settings stay as you configured them. Custom filenames may change because SingleFile handles spaces, encoded addresses and empty template values differently.

If you previously assigned your own shortcut to **Save the selected tabs or their selected contents**, Firefox keeps that choice when you update.

[firefox-download]: https://raw.githubusercontent.com/AlfredoLlaquet/Llaquet-Single-File/main/downloads/Llaquet-Single-File-Firefox-1.50.0.2.zip

## Save a conversation

Use the toolbar button or the shortcut for your browser to save the current tab or a group of selected tabs.

| Browser | Windows and Linux | macOS |
| --- | --- | --- |
| Chrome | **Ctrl+Shift+E** | **Command+Shift+E** |
| Firefox | **Ctrl+Alt+E** | **Control+Option+E** |

In each tab, the shortcut saves the highlighted content. When nothing is highlighted, it saves the whole page, including the full conversation on a supported ChatGPT page.

1. Open a conversation or its shared link in Chrome or Firefox. For a complete copy of the latest reply, give ChatGPT time to finish writing it. You can start anywhere in the conversation.
2. Press the shortcut or click **Llaquet Single File**. The extension activates the chat tab for you. **Preparing to save…** appears while the extension loads the capture tools. **Scrolling to chat start** means it is going back through the chat. At the top, **Waiting for earlier messages to load** explains why the chat can sit still for several seconds. The panel counts messages as the extension collects them from top to bottom. **Checking message order again** means the extension is revisiting part of the chat to see which message came first. **Preparing the HTML file** means collection has finished. A chat with hundreds of messages can take a few minutes.
3. **Cancel** stays at the top right of the panel. Immediately to its left, **Pause** stops the save and changes to **Resume**. When you can skip a wait, **Skip** appears to the left of **Pause**. The buttons stay in place as the panel changes size. The extension restores your reading position when collection ends.
4. Open the saved HTML file from your browser’s **Downloads**. Use **Ctrl+F** to find text anywhere in the saved conversation, or **Command+F** on a Mac. The file also opens when you are offline.

**If the extension cannot finish the HTML file**, look for **Save recovery copy** in the conversation tab. The extension offers this button when it still has the collected messages. Click it before you close or reload the tab or start another save there. The recovery file contains text and available pictures in a simpler layout. A tab crash can erase this temporary copy.

**If a picture takes too long**, click **Skip** to continue without the item named in the panel. Several pictures can load at once. The extension never waits for icons or for images that ChatGPT marks as deleted or unavailable.

ChatGPT sometimes shows an empty box before it supplies an image address. The extension waits up to three seconds for that address. If ChatGPT replaces the box with text in a finished reply, the extension keeps the text, caption and links and moves on immediately. Each image or visualization gets up to 20 seconds in all. Pausing stops the clock.

**If ChatGPT can’t load earlier messages**, the extension waits four seconds before clicking **Retry** beside the error. It can try up to five times. Click **Skip** to save the messages already available. If the extension can’t confirm that earlier messages appeared, it warns you in the panel, at the beginning of the saved conversation and in **Capture notes** at the end. ChatGPT may give no indication of how many messages are missing.

If a message stays empty, ChatGPT is still writing, or the extension detects a gap, it continues with what it can read. When the save finishes without a warning, the panel closes. When problems remain, the panel lists the warnings. For example, you might see “2 icons, 3 images and 4 visualizations failed to load.” The warning lists skipped items and confirmed deletions separately. You can dismiss the panel. The saved file ends with notes about problems that affect that copy. If the chat never shows any readable messages, the extension reports that it could not create an archive.

A note about message order can mean two things. The browser may never have shown enough neighboring messages together to establish their order, or ChatGPT may have shown the same messages in different orders as the page scrolled. The note tells you which happened. The extension keeps the messages it read and uses their positions to resolve any remaining uncertainty.

## Save a batch of URLs

You can collect pages as you browse and save them later. Right-click a page and open the **Llaquet Single File** menu. **Add current tab to batch** adds the page you’re reading. **Add selected tabs to batch** adds the tabs you’ve selected in that window, in tab order. Wait for the confirmation on the page before changing the selection. Right-click a link to choose **Add link to batch** without opening the destination.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-AddCurrentToBatch.webp"><img src="screenshots/Llaquet-SingleFile-AddCurrentToBatch.svg" width="550" alt="The Llaquet Single File menu in Chrome with Add current tab to batch highlighted."></a><br>
  <em>Add the page you’re reading without opening the batch list.</em>
</p>

To collect several links from a page, highlight the text containing the links, right-click the selection and choose **Save selected links**. The tab that opens shows just those links in their order on the page. Click **Show all URLs** to include the rest of your batch.

Open **Batch save URLs** to review the list. The side panel has **Add current tab** and **Add selected tabs**. In a full browser tab, use **Add selected tabs**. Leave the list open and hold **Ctrl** (**Command** on a Mac) while clicking the other tabs you want to include. The extension skips its own pages and browser settings. You can also paste one address or click **Add URLs…** to paste several, one per line.

The list shows each tab’s title. Hold the pointer over a title to see the full address. If you paste a link or the extension has no title for a page, the list can show the address until a title is available. You can search the full list by title or address.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-BatchSave.webp"><img src="screenshots/Llaquet-SingleFile-BatchSave.svg" alt="The Batch save URLs panel lists eight pages by title with a remove button beside each one."></a><br>
  <em>Review the titles, remove any pages you don’t need, then click <strong>Save pages</strong>.</em>
</p>

The panel and the full tab share one list across ordinary windows in the same browser profile. Closing the list or restarting the browser preserves the addresses, titles and save results. Adding the same URL twice leaves one copy. Private windows use a separate list that expires when the browser session ends.

Choose a profile or keep the current rules. Click **Save pages** to save each page separately. To combine several pages in an archive, click **Add to the archive in progress**. A filter limits the pages you save or remove to the matching rows. The extension leaves each address in place. **Pending** means the page is waiting its turn. **Saving...** appears only while the extension works on that page. Several ordinary pages can be in progress at once.

### Add a ChatGPT project to a batch

In **Chrome and Firefox**, sign in to ChatGPT and open the project’s home page in the current tab. In the extension’s side panel, select **Batch save URLs** and click **Add current project**. If you’re reading a chat in the project, return to the project’s home page to enable the button.

In **Firefox only**, you can also add a project without opening it. Right-click the project’s name or icon in ChatGPT’s sidebar and choose **Llaquet Single File → Add project to batch**.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-FirefoxAddChatsInProject.webp"><img src="screenshots/Llaquet-SingleFile-FirefoxAddChatsInProject.svg" width="550" alt="The Firefox context menu with Add project to batch highlighted in the Llaquet Single File submenu."></a><br>
  <em>Firefox adds the project you right-clicked, even if its list of chats is collapsed.</em>
</p>

The extension adds the titles and addresses to **Batch save URLs** and reports how many conversations it added. If ChatGPT stops responding partway through, the conversations already listed stay in the batch. Add the project again to pick up the rest. The extension skips chats already on the list.

Adding a project leaves the conversations unopened. Review the list and click **Save pages** when you’re ready to save them.

### Control a batch

Starting a batch opens **Batch progress** in a new tab. The side panel stays available. As the extension closes each temporary tab, you’ll see the progress tab again. If you switch to another page, the extension leaves you there.

The progress tab shows which pages the extension is saving, how many it has finished and how many remain. Use the filter beside **Pages** to find failures or warnings. The activity log records each result with the time. **Copy log** copies the log to your clipboard. The final report stays open when the batch finishes.

Closing the progress tab leaves the batch running. Choose **View batch progress** in **Batch save URLs** to reopen the report. Removing a page from the list also removes its history from the report.

**View pending saves** shows all the work in progress, grouped by batch. **View batch** takes you back to the list of addresses. Both views have the same batch controls at the top, in the side panel and in a full tab.

- **Pause** lets active saves finish and prevents the batch from starting another page. **Resume** continues with the waiting pages.
- **Cancel** beside a page stops that save. **Cancel batch** stops all the remaining work in that batch. The list keeps the results. **Resume** restarts unfinished pages in their original order with the same profile selection. **Cancel all** in **Pending saves** also stops unrelated saves.
- **Retry** attempts one failed page again. **Retry failed** attempts all the failures in that batch. If a browser restart interrupts the work, reopen the list to see what remains.
- **Saved** includes pages that produced warnings. **View warnings** explains what the extension could not capture. Warnings never pause the batch. **Save pages** skips completed entries, including pages already added to the archive in progress. To make another copy, remove the entry and add the address again.
- **Remove saved** clears completed rows that match the current filter. Removing a row leaves your downloaded files and online conversations alone.

The extension closes its temporary tabs after successful saves and cancellations. The tabs you collected the addresses from stay open.

**For ChatGPT**, add a conversation you can reopen in the same browser profile. A temporary chat that exists only in an open tab needs a direct toolbar save. Sign in before starting a batch of private chats.

The extension opens one chat at a time in the foreground of the window where you started the batch. It waits for the requested messages to appear. If ChatGPT replaces the page layout while loading, the extension looks for the messages again. If a chat fails to load or save, the extension pauses that batch, keeps the failed tab open for inspection and shows the reason in both views. **Retry** tries the failed chat again and continues if the save succeeds. **Resume** leaves that chat marked **Failed** and proceeds to the next address. **Cancel batch** stops the remaining saves. Other pages follow your usual settings. If the browser hides the chat, collection pauses. Click **Return to conversation** in the progress tab to continue. You can also select the chat’s address under **Pending saves**. If you clicked **Pause** yourself, click **Resume** when you’re ready. Switching virtual desktops only pauses collection when the browser reports that the page is hidden.

In Chrome and Chromium, the extension waits three seconds after closing a temporary chat tab before it opens the next chat. It also gives the first readable message two seconds to settle. If the tab stops responding during an ordinary background HTML save, the extension checks whether the download finished. It keeps a verified save and retries once in a fresh tab when no download started or the browser reported an interruption. If the outcome is uncertain, check your downloads before retrying.

To add a page from the keyboard, assign a shortcut to **Add current tab to batch**. In Firefox, open `about:addons` and choose **Manage Extension Shortcuts** from the gear menu. In Chrome, open `chrome://extensions/shortcuts`. This command starts without a shortcut, so your usual save shortcut keeps working.

### Delete saved conversations from ChatGPT

**Deletion permanently removes the entire conversation, including other branches and messages added after the save.** The extension leaves the files on your computer alone. It does not check your copies or reopen the chats before deleting them.

1. Open **Llaquet Single File** in the Firefox sidebar or Chrome side panel. In the panel’s settings, expand **Misc.** and select **Enable ChatGPT Chat Deletion**. The option is off by default. The browser remembers your choice.
2. In that same panel, open **Batch save URLs**, add the conversations you want to keep and click **Save pages**. You can also use addresses you added earlier from a tab or a context menu.
3. When a chat says **Saved**, choose **Delete from ChatGPT** beside it. To delete several chats, filter the list as needed and choose **Delete Saved ChatGPT Chats**. The confirmation lists the titles and addresses. Saving alone never deletes a chat.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-BatchDeleteChats.webp"><img src="screenshots/Llaquet-SingleFile-BatchDeleteChats.svg" width="360" alt="The side panel shows 64 of 64 saved, with the pointer on Delete Saved ChatGPT Chats."></a><br>
  <em>The button above the list lets you review several chats at once. Each saved chat also has its own delete button.</em>
</p>

**Keep the side panel open until you finish deleting.** You can switch between views inside the panel. Closing the panel or quitting the browser ends the option to delete those chats, even if a save finishes later. Reopening the panel restores the ordinary batch list alone. To make a fresh save, remove the old row and add the address again.

Only regular and project conversations saved from this panel qualify, including saves with warnings. Batches you start in a full tab or another window, shared links, failed saves and pages added to an archive in progress have no deletion controls here.

Use a window where the extension can access your ChatGPT sign-in. If a private window cannot provide its own session, the panel reports the problem and leaves the chats alone.

The panel sends one deletion request per conversation to ChatGPT’s API. **Deleted from ChatGPT** means ChatGPT accepted the request. A rejection affects only that chat. If ChatGPT does not reply, the panel records the outcome as unknown. In either case, the panel continues with the remaining chats. It never repeats a deletion request or opens ChatGPT’s menus.

**Pause** and **Resume** control the remaining deletions. **Cancel deletion** and closing the panel both stop further requests. A request already sent can still take effect. **Remove deleted** clears the matching rows for successful deletions.

<p align="center">
  <a href="screenshots/Llaquet-SingleFile-BatchDeletingChats.webp"><img src="screenshots/Llaquet-SingleFile-BatchDeletingChats.svg" width="360" alt="The side panel shows Pause and Cancel deletion above the chats marked Deleted from ChatGPT."></a><br>
  <em>The panel shows how many chats have been deleted (9) and how many remain (55).</em>
</p>

Deleting a conversation can pause its scheduled tasks. The extension requests deletion of the chat alone. Files saved separately in Library or Space have their own [retention rules](https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt).

## What goes into the file

The file contains the displayed exchange in reading order. It follows the chat's light or dark appearance, message alignment and spacing, typography, and prompt bubbles. Headings, code blocks, lists, tables, links and images within replies retain their place. Opening the file in a different-sized window can change where lines wrap. Its browser tab uses the conversation title and, when available, the site icon. Screen readers can identify each speaker without adding extra headings to the chat.

You can read, search and copy web addresses and link labels in your messages. Clicking them in the saved page does nothing. Ordinary links in replies still open their destinations. If ChatGPT shows only a button that opens a list of sources, the saved page shows the source name and any count of additional sources. The list cannot open offline. Controls such as **Copy**, **Edit** and **Read aloud** keep their appearance without performing any action.

A website icon may be missing beside a source name. The extension leaves the name in place and counts the missing icon in the warning panel. A missing photograph gets a short notice where the picture would have appeared. The text beside the missing photograph can use the full width of the reply.

Plain-text tables and code blocks keep their fixed-width lettering, spaces, tabs and line breaks. When word wrap is off, scroll sideways within a wide block to see the rest of each line.

Horizontal dividers keep their original thickness and the space above and below them. Bar charts keep their colors and the relative lengths of their bars when you resize the saved conversation.

The saved file shows the pictures you attached directly above your message, in their original order. Any picture the browser could read is available offline. If ChatGPT supplies only a preview, the file shows that preview.

The archive follows the reply branch you have open. A different regenerated reply can be saved by selecting that branch and saving again. The conversation sidebar and unsent drafts are excluded. Opening a linked file or an interactive tool may still require the original website.

ChatGPT fades some illustrations into view as you scroll. The extension saves the original picture in full color, including any transparency in the artwork. For an interactive graphic drawn in a frame, it saves a still image. Both kinds of pictures keep their place between the paragraphs. A short label takes the place of an unavailable or skipped picture. Deleted images keep the labels ChatGPT displayed. If the reply showed a description next to the missing thumbnail, the label appears on a separate line so the description can use the full width of the reply.

## Investigate a capture problem

1. Right-click a blank area of the open conversation. Choose **Llaquet Single File → Save conversation in debug mode**. Debug mode applies to this save only. The toolbar button and keyboard shortcut still run an ordinary save.
2. Allow your browser to copy text to the clipboard when it asks. At each capture problem, the extension pauses and copies a numbered report. The panel tells you when you can paste the report. If you decline permission, click **Copy report**. If your browser still prevents copying, the panel selects the report so you can press **Ctrl+C**.
3. **Paste the report somewhere private before pressing Continue.** The next stop can replace the clipboard. If the panel reports a change while a picture is loading, click **Copy report** again. The new copy includes the original report and a timed list of changes. Resizing the window alone can change the dimensions in that list without prompting you to copy the report again.
4. Choose **Continue** to resume or **Cancel** to end the capture. If the extension can no longer verify which messages belong to the conversation, **Continue** lets it finish with the messages it could verify.

If the extension cannot start the capture, the extension opens a separate report tab with the error and as much of the page as your browser lets it read.

Reports stay on your computer unless you share them. **Review a report before sharing it.** The full page HTML can include private messages, sidebar titles, unsent drafts and links to private files. The extension leaves the report out of the saved conversation.

## About the Author

Alfredo Llaquet-Alsina is a BSD enthusiast and a writer. His literary work is freely available at [www.TheCrumbs.org](https://www.thecrumbs.org/).

## Nerd Section

### Scope and capture commands

The scheduler treats a ChatGPT conversation as a foreground save for the duration of that task. It never writes the profile’s `processInForeground` preference. The collector uses the page’s visibility to suspend its progress timers. Selecting a tab in its own window does not request a change of desktop or bring another window to the front.

The conversation collector runs in desktop Firefox and Chrome. The toolbar button and a manual full-page save invoke it on eligible ChatGPT pages. A shortcut that saves a selection will use the collector when there is no selection. Explicit selection, frame, CSS-selector, and raw-page captures keep their SingleFile meanings. Automatic saves have their own upstream capture path. Whole-page saves on ordinary websites continue to use SingleFile.

The only command with a default shortcut is **Save the selected tabs or their selected contents**. To change it, open `chrome://extensions/shortcuts` in Chrome or the gear menu under `about:addons` in Firefox. In Firefox, choose **Manage Extension Shortcuts**.

| Address on `chatgpt.com` or the legacy `chat.openai.com` host | Recognition |
| --- | --- |
| `/c/<id>` | Saved conversation |
| `/uc/<id>` | Signed-out conversation |
| `/g/<id>/c/<id>` | Conversation inside a project or custom GPT |
| `/share/<id>` | Shared conversation as displayed to the viewer |
| `/` or `/g/<id>` | Only when the page contains visible conversation messages, including a temporary chat at the home address |

Recognition requires HTTPS. Query parameters and fragments can accompany these paths. A particular page must still render a recognized conversation layout.

The small script the browser loads when you open a tab can display the conversation panel before the main capture script arrives. The capture script takes over the same panel, including a pause you requested during preparation. A failed start or cancellation closes the panel. When the shortcut saves selected text, the extension skips the conversation panel.

The conversation's progress panel is independent of SingleFile's ordinary log and page overlay settings. It announces the current phase to assistive technology and keeps collection controls available during a normal toolbar save. An explicitly silent programmatic capture suppresses the panel and still includes lasting warnings in the archive.

### How the scroll capture works

1. The content script finds the active conversation and its scrollable container. It recognizes the current ordered transcript list, paired prompt-and-reply units in the ChatGPT timeline, and older numbered conversation turns. Browsers can report negative scroll positions in a reverse-direction timeline.
2. The collector copies the starting window, records the reading position, scrolls to the oldest rendered history, and gives older batches time to appear. It advances in overlapping steps, stopping to bring incoming replies and graphics into view. It tracks the areas already examined within each reply, including replies taller than the viewport.
3. It copies a message into a separate document while the live elements still exist. A mutation observer detects text and media arriving later. The collector matches individual message identifiers first, then the keys that ChatGPT assigns to searchable sections of the page. A turn can contain several messages from the same speaker. The collector gives each row in the same view a distinct place, even if the labels and text are identical. When an identifier is missing, the collector checks the row’s position and its identified neighbors. A completed message replaces its earlier provisional copy. If the visual copy fails, the collector can keep a readable plain-text version and add a note.
4. It checks for missing turn numbers, compares the order of neighboring messages across views and checks the messages visible before scrolling. It revisits disputed sections before reporting an unresolved gap or conflicting order. If a message stays empty, the collector retries and moves past it. It keeps readable parts of busy messages and reports gaps. If the scroll stalls or an in-page navigation replaces the conversation, it can finish with the messages already collected from the original chat. Canceling discards the in-progress save. The collector disconnects its observers and returns the tab to its reading position when possible.
5. SingleFile embeds the assembled document's resources and applies the active filename and download settings. The default output is plain HTML. It opens without ChatGPT running.

The collector recognizes several English, Spanish and Catalan notices about missing history. It looks for a single Retry control associated with the error outside messages and action bars. It locates the control again during the four-second countdown and checks that ChatGPT is ready for another request. A disabled or missing button does not count as a click. After five clicks for the same failure, the collector stops retrying. It checks for a lower turn number or a message before the former first message, even if the banner has disappeared. Only evidence of earlier messages resets the count for a new failure. A changed label or a notice in another language can escape detection. Debug mode records the first failure before the extension tries again.

When a batch opens a conversation, the collector allows 45 seconds of active time for readable messages to appear. It checks the conversation identifier, message list, scrolling area and first visible message every 200 milliseconds. They must remain consistent for 600 milliseconds. A switch between the project and regular addresses of the same chat is safe during startup. If the list disappears before the collector copies a message, the collector tries again within the same time limit. If the conversation changes after copying begins, the collector keeps only messages from the original chat and adds a warning.

An unnumbered starting edge must remain stable for 8.5 seconds to allow older history to arrive. At a numbered start, 0.4 seconds is sufficient. An empty viewport gets 1.8 seconds to refill during scrolling. Message-readiness and stalled-scroll checks generally allow 15 seconds. After confirming one empty turn among readable messages, the collector allows 4.5 seconds for subsequent empty turns. A turn explicitly marked busy still gets 15 seconds. A settled end generally gets 8.5 seconds, or one second when capture started at the bottom or the page fits the viewport. The one-hour safeguard measures active time since the last new message or forward progress. Time spent collecting a slow graphic is excluded from the separate 15-second stalled-scroll check. ChatGPT does not always publish a total count or end-of-history marker. A batch that arrives after the edge has appeared stable can therefore escape detection.

### Formatting, media, and privacy

The browser supplies the computed styles of each mounted message. The collector saves the colors, font sizes and line spacing, bubble shape and alignment, column widths and padding, and rich-text layout that give the conversation its appearance. Identical sets of declarations share one generated CSS rule. The document keeps responsive column constraints and wraps text as the reader resizes the window. It takes its theme from the open chat at capture time. Layouts that ChatGPT chooses only at particular window sizes can differ when a saved file is reopened at another size.

ChatGPT can put a plain-text table in a code element inside a scrolling container without using an HTML `pre` element. The collector preserves spaces during HTML compression and supplies a fixed-width font for offline reading. The block’s label, toolbar and surrounding paragraphs keep their own type.

Some scrollable ChatGPT tables use a wider area than the surrounding paragraphs. The collector measures that area before removing the app shell and preserves the table's column constraints. In some tables, ChatGPT draws an empty layer over the area that scrolls. Its dimensions can match the entire table. The collector recognizes that layer by its place in the table and keeps looking for real graphics inside the cells and elsewhere in the reply. It also retains styled list markers, text from CSS-generated decorations, SVG drawing styles and the proportions of images that shrink to fit a smaller window.

Headings written in a message remain visible. Each message is an HTML `article` whose accessible name identifies the speaker. The page title appears in the browser tab. ChatGPT can display an entire prompt as a button. The collector copies the button’s text, icons and appearance without its command or private destination. It also collects controls that ChatGPT places beside a message. The collector checks the message body separately so the presence of a toolbar alone cannot make an empty reply appear complete. The sidebar and the box for composing a new message stay outside the archive.

When the browser lets the extension read a font's `@font-face` rules, the collector passes the font sources used in the chat to SingleFile for embedding. If the source stylesheet or font file is inaccessible, the saved page can use the next available typeface in the original font list. A different font can change where a line wraps.

The collector reads the rendered conversation in the open tab. It needs no separate API key or session token and makes no private conversation API request. It does not submit prompts, edit messages or read other conversations. The downloaded file can contain the conversation's source address along with everything displayed in the active branch.

The collector groups uploaded images with the user message that owns them. Each available picture appears once, before the message text. An image-only message keeps its own place in the exchange. Images within replies stay at their original positions. The browser supplies the selected image source, which can be a preview. Temporary blob images are copied while their URLs are valid when the browser permits it. The collector also attempts to preserve readable canvases and rendered math. SingleFile embeds ordinary accessible resources according to the active profile. Media that never renders, expired or inaccessible downloads, playable applications, and hidden reply branches cannot be reconstructed from their preview alone. Ordinary links in replies keep their destinations. The collector removes the destinations of links in prompt text and preserves their visible contents, including literal URLs.

The collector classifies a picture by its role and format. The artwork inside a reference button is always an icon, including a website’s PNG logo. Elsewhere, an SVG counts as a visualization when its longer side measures at least 96 CSS pixels and its shorter side at least 36. A smaller SVG is an icon. If an SVG fails to load, the extension uses the dimensions specified by the page when available. An ordinary PNG, JPEG or other bitmap is an image at any size. When the address gives no clue to the format, the extension checks the response from the server. If the request fails before the format is known, the warning counts the picture as an image. The extension can also save a still of an embedded application. When the application hides its contents, a warning can identify the missing item only as an embedded graphic.

ChatGPT can display a reply before inserting a drawing. An explicit loading marker can start a wait. Blank space alone cannot. Some drawings use a frame mounted elsewhere on the page. The collector matches the frame to its position in the reply. The extension follows nested frames and copies rendered HTML, SVG, images and canvas pixels into a PNG. If the drawing cannot be read directly, the collector can capture visible bands from the tab and join them for a tall figure.

Each image or drawing gets up to 20 seconds of active waiting across all visits to its message. A picture queued behind other pictures keeps its full allowance until a request can start. The first three seconds can cover a missing image address. When an address arrives, the download can use the time left on the same clock. A replacement page element inherits the original deadline. Pausing the save suspends the timer.

ChatGPT can replace an empty image box with the title of the illustration. The collector once counted the box as a picture and preferred the earlier copy of the reply because it seemed to contain more pictures. The collector now excludes empty boxes from that comparison and drops obsolete waits. A title alone tells us nothing about whether someone deleted the file.

The collector keeps a usable still while it waits for a fade to finish. Intentional transparency and pastel colors remain part of the artwork. An icon can load in the background while collection continues. When collection ends, the extension uses the available icons and cancels outstanding requests. If an address has expired, the extension can often keep the small icon the browser already displays.

The panel counts only detected SVG visualizations. ChatGPT does not supply a reliable total. A graphic that ChatGPT never inserts or signals while its message is visible can escape detection.

ChatGPT can stretch an invisible button over a picture so you can click anywhere to open it. A photo credit may cover only one corner. The collector measures each of these elements separately while the photo is visible. It discards empty controls and positions the credit over the same corner. The photo sets the size of its frame. Captions keep their own space below it.

ChatGPT can insert a source badge into a paragraph after the browser has loaded the page. A block element inside the badge can cause the browser to end the paragraph early when it reads the saved HTML. The extension uses inline elements for these boxes and copies their visual styles. Long source names can wrap so you can read them without opening a preview.

The extension stores the shapes of repeated, identical SVG icons once when doing so saves space. Each visible icon keeps its size, colors and accessible label. Its drawing comes from the same HTML document, so the browser can display it offline. The collector leaves formulas, visualizations and drawings with their own labels or complex effects intact.

An explicit deletion label or a failed generated thumbnail is saved as text. The extension can preserve available generated images from the same gallery while it is still mounted. Image load and error events cause the affected message to be read again, even if its text and HTML attributes stayed the same.

For an upload, the collector prefers a readable image file linked by the attachment. If that file is unavailable, it tries the displayed preview. Pictures retain their proportions and shrink to fit the archive window. The collector reuses downloaded data and can retry a temporary failure within the same 20 seconds. If it cannot recover either the image or its preview, it keeps the available name or file link and includes the omission in **Capture notes**.

The extension downloads pages to your computer by default. You can choose a different destination, such as a WebDAV server, in the active profile. The fork omits SingleFile’s Google Drive and Dropbox clients because the original extension’s application registrations belong to SingleFile. The fork no longer requests the browser’s `identity` permission. [Privacy and optional services](privacy.md) · [SingleFile documentation](https://github.com/gildas-lormeau/SingleFile#readme).

### Build, verification, and maintenance

Version **1.51.1.1** uses [SingleFile 1.51.1](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.51.1) and [SingleFile-MV3 1.51.1](https://github.com/gildas-lormeau/SingleFile-MV3/releases/tag/v1.51.1) with **single-file-core 1.37.1**. The [revision record](upstream-revisions.json) identifies the exact commit from each project. [The installation lists](tools/installation-files.json) identify the files each browser loads and the licenses and notices included with them. Both packages contain the same conversation collector. When a message contains many pictures, the collector fetches, checks and converts up to three at a time. It releases each temporary image as soon as the browser finishes checking it. The saved page keeps the original image bytes. The browser controls when memory becomes available again.

The build uses the browser-specific sources in [chrome/](chrome/) for features such as script injection and background downloads.

The Firefox manifest uses version 2 of the extension format and the add-on ID `llaquetian-get-single-file@extensions.thecrumbs.org`. The Firefox download is unsigned. A persistent installation in standard Firefox requires a Mozilla-signed build. [Mozilla’s installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/).

Chrome uses Manifest V3. Its service worker handles commands and coordinates downloads. The open tab holds the messages and the position in the conversation while you save. When Chrome cannot copy a drawing directly, the extension can capture the visible tab and crop the image to the drawing. It discards the screenshot if the active tab changes. Keep the tab visible until the save ends.

#### Loading an extracted checkout

The GitHub project ZIP includes the built Firefox extension inside a top-level folder. For Chrome, use the [Chrome package][chrome-download] or build it from source. The repository’s `chrome/` directory contains only the parts that differ from Firefox. After extracting it, use **Load Temporary Add-on** in `about:debugging#/runtime/this-firefox` and select that folder’s `manifest.json`. When updating the same folder in place, click **Reload** on the extension’s entry. When switching to a new folder, select its `manifest.json` with **Load Temporary Add-on**. Refresh open ChatGPT tabs after updating. To check the installed version, open **Extensions** in `about:addons` and select **Llaquet Single File**.

#### Building from source

The corresponding source ZIP includes the capture engine, build scripts, dependency lockfile, tests, and license notices. [Download the corresponding source](https://raw.githubusercontent.com/AlfredoLlaquet/Llaquet-Single-File/main/downloads/Llaquet-Single-File-Source-1.50.0.2.zip).

Install Node.js 26 with npm, Bash and the `zip` command. Extract the source ZIP, open a terminal in the folder containing `build-extension.sh`, and run these commands.

```sh
./build-extension.sh --keyless
npm test
npx eslint .
```

The build uses the dependency lockfile and Rollup. It produces `singlefile-extension-firefox.zip` for the Firefox loader, `singlefile-extension-chrome.zip` to extract for **Load unpacked**, and `singlefile-extension-source.zip` with corresponding source, build inputs, tests, and notices. The keyless build needs no publisher credentials. [Full build instructions](README-BUILD.md).

#### Running the Chrome tests

The [Chrome tests](test/check-chrome.sh) unpack the Chrome ZIP, install it in a fresh Chrome profile and save synthetic conversations. The tests use a private Linux display for the toolbar, keyboard and clipboard checks. They reopen the saved conversations offline. See [the build guide](README-BUILD.md#test-in-chrome) for the required tools and commands.

#### Running the Firefox tests

The end-to-end tests use Firefox’s toolbar, keyboard shortcuts and right-click menu, then open the downloaded HTML. **Use a separate test session.** The [debug tests](test/firefox-chatgpt-debug.py), [history tests](test/firefox-chatgpt-history.py) and [icon tests](test/firefox-chatgpt-tab-icon.py) can replace the contents of the system clipboard with test reports. They require Python, Selenium 4.54 or later, OpenSSL, Firefox and geckodriver 0.37.1 or later. They serve synthetic conversations on the loopback interface in a disposable profile. The scroll suite includes an `attachments` case that checks which message owns each uploaded picture, its order, and its offline display. The appearance suite compares live and offline colors, type and element positions in both themes and at two window widths. [Scroll and recovery tests](test/firefox-chatgpt.py) · [Appearance tests](test/firefox-chatgpt-appearance.py).

```sh
python3 test/firefox-chatgpt-history.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-fixed-width.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-order.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-debug.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-controls.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-references.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-shared-icons.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-startup.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-media.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-placeholders.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-image-layout.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-tab-icon.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt.py singlefile-extension-firefox.zip
python3 test/firefox-chatgpt-appearance.py singlefile-extension-firefox.zip
```

#### Version 1.51.1.1

If a picture or another resource keeps a page loading, automatic saving can proceed after 30 seconds, as soon as the browser has finished reading the page’s HTML. The extension reports failed automatic saves. If you use proof of existence, canceling a download, skipping an existing file or having an upload refused no longer sends the page’s fingerprint to the proof service.

If you put `/` in the first column of the character replacement table, the extension also replaces the slashes between folders in your file name template. For example, replacing `/` with `-` turns `Articles/Today.html` into `Articles-Today.html`. Leave `/` out of the table to keep the folders.

The extension’s help is also available in Italian.

#### Version 1.50.0.2

**Batch progress** shows the current operation, results and a log with the time of each event. Elapsed time includes pauses. Active time counts periods when the extension was working on at least one page, counting simultaneous saves only once. The estimate uses the average active time per processed page and leaves out pages skipped by a profile rule. A long conversation can take considerably more time than a short one.

When a conversation contains many pictures, the extension limits downloads as well as conversions. Waiting for a place in the queue does not use up a picture’s loading time. The Firefox and Chrome ZIPs now include only the installed files and license notices.

#### Version 1.50.0.1

When you save a page that someone has put back online, the extension records the address you visited and the date of your save. It recognizes the original SingleFile information when you open a local copy from disk or a server on your own computer.

The capture engine checks the contents or type of images, fonts, audio, video and captions before including them. It also removes scripts inside HTML templates when script removal is on. The [privacy guide](privacy.md) describes when background requests omit cookies and how that can affect pictures that require a sign-in.

The editor accepts messages only from its own frame, and the frame accepts messages only from its parent. If a compressed page replaces the document just as the editor opens, the extension reopens the editor with the original archive. Both browsers keep the same ChatGPT conversation collector, batch controls and separate settings.

#### Version 1.48.0.13

Both browsers use the active tab’s address for **Add current project**. Only Firefox registers **Add project to batch** and listens for right-clicks on project rows. The [Chrome build](chrome/assemble.mjs) leaves ChatGPT’s sidebar controls alone.

#### Version 1.48.0.12

The [project commands](src/core/content/chatgpt-project.js) identify a project from its home address or, in Firefox, the sidebar row you right-clicked. The [extension](src/core/bg/chatgpt-request.js) requests the list from ChatGPT’s internal `/backend-api/gizmos/{project_id}/conversations` endpoint. It starts with `cursor=0` and uses the cursor in each response to request the next page. OpenAI may change this endpoint. The [batch list](src/core/bg/batch-urls.js) compares conversation IDs so a chat already listed under a project address keeps its original entry and save history.

#### Version 1.48.0.11

The [side panel](src/ui/bg/panel-deletion.js) keeps the identifiers of batches it starts in memory. Switching between views leaves the panel open. A new panel starts with no batch identifiers, even when the browser still has the full list of saved pages. The [background process](src/core/bg/batch-urls.js) records the results. It cannot issue a deletion request.

The [deletion queue](src/core/bg/batch-deletion.js) groups regular and project addresses by conversation identifier. The [API client](src/core/bg/chatgpt-request.js) obtains the signed-in session and sends a single HTTP DELETE for each selected conversation. It omits both file deletion options. A successful response completes the operation for that chat. No request reads the conversation before or after deletion.

The [queue tests](test/chatgpt-recovery.test.js) cover cancellation, lost replies and closure during sign-in. The [browser tests](test/chat-deletion.py) use invented chats and a local HTTPS server.

#### Version 1.48.0.10

This version stopped requesting a second copy of the conversation after ChatGPT accepted a deletion. It still supported the website’s menus. Version 1.48.0.11 removed that method.

#### Version 1.48.0.9

ChatGPT places the Edit and Share controls in a separate layer over a generated picture. This version keeps that layer and its gradient inside the picture’s lower edge. The controls remain inactive in the saved copy.

When saving ordinary HTML, the extension converts up to three large downloaded pictures at a time. It encodes each picture in blocks of 384 KiB and compares equal-sized results in blocks of 256 KiB. Identical images can share storage during capture. Each occurrence in the final HTML retains its own full-resolution source so you can save the image separately. In Chrome, the extension can send the browser the original file address in memory after checking the length, without reading a second copy into the background process.

This version introduced deletion through ChatGPT’s API. It checked the download and the last message before sending the request and read the conversation again afterward.

#### Version 1.48.0.8

A Chromium batch produced a 730-byte file with a conversation address and no messages. A separate manual attempt crashed the tab. Neither result identifies the exact failure inside Chromium. Earlier versions converted the entire conversation, including embedded pictures, into one JavaScript string. A browser can refuse to create a string that long.

For ordinary HTML downloads, the extension now sets large embedded pictures and long text blocks aside while SingleFile processes the layout. It checks each message’s identity, author, order and text, ignoring whitespace that HTML compression can change. It checks that each large picture still has a place in the document. The browser then assembles one file from the verified HTML and the original pieces without recompressing the pictures. Chrome’s backup transfer also keeps the pieces separate.

Verification compares the finished document with what the browser displayed during collection. ChatGPT can still omit part of the history or fail to supply a picture. Check **Capture notes** for reported gaps. The editor, clipboard and compressed archives use different formats and do not benefit from the same size reduction.

#### Version 1.48.0.7

The background process assigns each batch a group identifier and each attempt a separate identifier. This lets both views control the same work and prevents a late download from completing a later retry. The scheduler checks for a paused group before starting the next task. A conversation error pauses its own group immediately. Ordinary page failures leave other saves running.

Version 1.48.0.7 introduced optional chat deletion through ChatGPT’s menus.

#### Version 1.48.0.6

ChatGPT centers the conversation by letting the browser divide the spare space equally between the left and right margins. In a narrow pane, both margins can measure zero. Earlier versions sometimes saved those zeros for one reply, leaving it against the left edge when the other messages moved to the center of a wider window. The extension now preserves ChatGPT’s centering rule each time it copies the conversation column. The text inside each message keeps its own alignment.

#### Version 1.48.0.5

The three download links now point directly to the ZIP files. Version 1.48.0.5 includes the batch fixes from the 1.48.0.4 test build and a correction for slow-loading icons. If the browser finishes loading a small icon after the extension copies the message, the extension can still use the displayed image. It checks that the image still belongs to the original address and respects the profile’s image settings. Saving the conversation never waits for an icon.

The [batch test](test/batch-save.py) opens a simulated project chat that replaces its initial layout twice after the browser reports that the page has loaded. The test checks the saved messages offline, distinguishes tabs with identical titles and verifies which tabs remain open after a successful save, a redirect to another chat and a cancellation.

#### Version 1.48.0.3

Llaquetian Get Single File is now **Llaquet Single File**. The Firefox add-on keeps its identifier. Both browsers keep their existing save shortcuts. The project moved to [Llaquet-Single-File](https://github.com/AlfredoLlaquet/Llaquet-Single-File). The previous unversioned download links still provide current packages.

The [batch test](test/batch-save.py) adds two conversations and a regular page, hides the first conversation, waits for the extension to report the pause and reopens the three saved pages offline. The [queue tests](test/batch-urls.test.js) cover concurrent additions, retries, restarts and the interaction between automatic and manual pauses.

In the [release checks](https://github.com/AlfredoLlaquet/Llaquet-Single-File/actions/runs/51169910988), Firefox 162.0.2 and Chrome 159.0.8154.58 each saved both 24-message test conversations and the ordinary page in one batch. Separate tests in each browser saved all 500 messages in order with each of two scrolling layouts. The tests used simulated conversations on a local server.

#### Version 1.48.0.2

This is the first version with a [Chrome download][chrome-download]. The Firefox download keeps its existing add-on ID and keyboard shortcut. Both browsers use the same code to find earlier messages, put replies in order, wait for pictures and show the capture controls. You can update either browser independently. Each browser stores its own settings.

#### Version 1.48.0.1

SingleFile can keep a separate record that helps establish when a particular copy of a page existed. To use OpenTimestamps, open the extension’s settings, select **OpenTimestamps** under **proof method** and enable **add proof of existence**. Firefox asks you to confirm before sending a number derived from the saved file to public timestamp servers. The servers receive no page contents. [What Firefox stores and sends](privacy.md).

When Firefox saves the page to disk in the background, the extension also downloads a proof with `.ots` added to the filename. Keep both files together. Even a small edit changes which file the proof matches. In a regular window, **View the proofs of existence...** opens the list of proofs the extension keeps. Use **Check now** to check pending proofs. **Export all** saves a copy of the list’s proof files. Export them before removing the extension. A private window leaves no copy in the list.

When ChatGPT shortens a source name to a single line, the saved conversation shows the full name. Firefox now uses the font’s normal line spacing so the extra lines fit inside the label.

The [upgrade test](test/firefox-upgrade.py) installs the preceding version alongside SingleFile, gives each extension its own settings and updates just the fork. It checks the profiles, keyboard shortcuts and saved pages. The [build guide](README-BUILD.md) explains how to repeat the checks.

#### Version 1.47.0.10

The [shortcut test](test/firefox-chatgpt-startup.py) holds back the main capture script in a temporary Firefox profile. It presses the keyboard shortcut and checks that the panel is already visible. It then lets the script run and checks the same panel during a pause, a wait and a change of window contents. It also checks cancellation, a failed start, selected text and an ordinary website.

The [image placeholder tests](test/firefox-chatgpt-placeholders.py) reproduce two completed replies that replace an empty box with an illustration title. They measure how long **Skip** stays visible and reopen the saved conversation offline to check the text, links and working pictures. Separate cases cover a box that never receives an image address and a real download that takes longer than three seconds. The [media tests](test/firefox-chatgpt-media.py) keep two image requests and one SVG drawing pending at the same time and check the 20-second limit. They also check the size and color of a small icon after its address stops working. The [debug test](test/firefox-chatgpt-debug.py) checks that the second missing picture keeps its report number if the first turns out to be an icon.

#### Version 1.47.0.9

The tests use local conversations and open the downloaded HTML in Firefox with networking disabled. They compare the same pages in light and dark themes at window widths of 500, 900 and 1,366 pixels.

- The [picture tests](test/firefox-chatgpt-image-layout.py) reproduce a 360-pixel photograph in a 774-pixel frame and a 457-pixel landscape in a 520-pixel frame. They measure all four edges, the position of a linked credit and the space available when a picture is missing.
- The [website icon tests](test/firefox-chatgpt-tab-icon.py) check ten compact sources with one available icon. The nine missing icons must leave their names in place without delaying the save.
- The [reference tests](test/firefox-chatgpt-references.py) check 52 link destinations, 88 source badges and a long source name. They also check that the reader’s own web addresses remain ordinary text.
- The [icon tests](test/firefox-chatgpt-shared-icons.py) save 1,003 icons drawn from 18 designs. They check the space saved, the names and dimensions of the icons and the colors Firefox actually paints.

#### Version 1.47.0.8

The [picture layout test](test/firefox-chatgpt-image-layout.py) saves a conversation in Firefox and reopens the HTML offline at two window widths. In one example, version 1.47.0.7 left 576 extra pixels below a 288-pixel picture. In another, a missing thumbnail left just 20 pixels for a heading and list in a 488-pixel column. The test checks the distance to each caption, the position of visible labels and the width available to the text. A thumbnail that loaded successfully must stay beside its credit.

The [panel tests](test/firefox-chatgpt-media.py) measure the position and size of each button as the panel grows and shrinks. They also pause a save, resume with the keyboard and skip a slow picture or drawing.

#### Version 1.47.0.7

The [media tests](test/firefox-chatgpt-media.py) time the wait inside the progress panel. One example replaces three slow items after ten seconds. All three must reach their original deadlines together. Another replaces a skipped picture and lets the picture beside it finish. The tests open the saved conversation offline to check the contents, the missing pictures’ labels and the absence of broken icons.

The [reference tests](test/firefox-chatgpt-tab-icon.py) cover a website icon inside a source button, including an oversized image. The [control tests](test/firefox-chatgpt-controls.py) check literal URLs and named links. The [history tests](test/firefox-chatgpt-history.py) count clicks received by the page, check the timing and verify which messages made it into the saved file.

#### Version 1.47.0.6

ChatGPT displayed a completed table with an empty layer over it. The extension waited 7.5 seconds for a graphic to appear in that layer. In debug mode, the wait ended in a false alarm. The [Firefox debug tests](test/firefox-chatgpt-debug.py) put a separate empty area after the table. They check that the extension waits only for that area and that every table cell survives the save.

During a debug pause, the extension records changes in the displayed size of a picture separately from changes such as a new image loading. A change in size alone no longer triggers the message that a graphic changed. The [report tests](test/chatgpt-debug.test.js) also check a picture that finishes loading inside a frame while the frame changes size.

The collector checks where each image appears in the reply. A small icon beside a source name can be missing while the citation itself is complete. By default the collector tries each distinct citation icon address once per save. It reads up to four at a time and allows 1.5 seconds per address, including time spent waiting for a turn. Firefox must be able to display the image, and the image must fit the size limit you set. If you choose to load blocked images from the original websites, the archive keeps their addresses instead. Those icons need an internet connection when you open the saved conversation.

The collector removes failed citation icons before SingleFile processes the rest of the images. The [Firefox icon tests](test/firefox-chatgpt-tab-icon.py) cover working icons, missing icons and images that Firefox cannot decode. A missing illustration in a reply still pauses a debug save, even when the illustration uses the same address as a citation icon.

#### Version 1.47.0.5

The history tests check what happens when ChatGPT reports a loading error at the top of a conversation. They cover successful recovery, persistent errors and controls that the extension must leave alone. The [fixed-width tests](test/firefox-chatgpt-fixed-width.py) reopen a saved conversation offline, compare the text character by character and measure the three vertical borders of a 75-line table.

#### Version 1.47.0.4

ChatGPT sometimes uses the identifier of the first prompt as the key for an entire group of messages. Earlier versions could match a later prompt to that group key and overwrite the first prompt. A reply between the two prompts then appeared to come both before and after the same message.

The collector now reserves a separate record for every message in a view. It checks which messages appeared together and in what order. When that evidence is incomplete or contradictory, the collector can return to as many as 12 nearby scroll positions. It discards a contrary observation only when at least two different positions agree on the new order and no return visit contradicts them. Debug reports preserve the individual identifiers and the original message HTML when labels overlap.

The [Firefox regression test](test/firefox-chatgpt-order.py) reproduces the problem with 119 prompts and 98 replies. It checks the speaker, identifier, text, formatting and location of each message after reopening the saved page offline. It also checks what happens when two views disagree or have no messages in common.

#### Version 1.47.0.3

Earlier versions built the archive with no tab icon and asked SingleFile to find one. SingleFile tried the conventional address `/favicon.ico`. When ChatGPT returned HTTP 404 (file not found), debug mode paused even if every message had already been collected. The extension now reads the tab icons the page declares for the current display. It embeds the first one Firefox can read, subject to your image and size settings. An unavailable tab icon no longer interrupts the conversation save. A failed request for an image in a message still triggers debugging, even if the image has the same address. Ordinary websites keep SingleFile’s usual icon behavior.

#### Version 1.47.0.2

The extension used to discard buttons before deciding whether a message had finished loading. A prompt containing only a reference could disappear, and a longer prompt could lose words without triggering a warning. The extension now saves visible message controls as inactive copies. The [Firefox test](test/firefox-chatgpt-controls.py) reopens a saved conversation offline, compares text, icons, dimensions and colors with the original, then clicks the copies to check that they have no effect.

#### Version 1.47.0.1

This update includes SingleFile 1.45.0 through 1.47.0. Firefox can now save a page automatically when you leave it before it finishes loading. SingleFile handles more selections inside web components, keeps the fonts used by a saved frame and cleans up selection marks even when you cancel a save. Other fixes cover SVG graphics, stylesheets, annotation placement and self-extracting archives. Arabic is available in the extension, including the conversation and debug controls.

Profiles from earlier versions keep their names and settings. The extension removes obsolete Google Drive and Dropbox settings and sign-in records during the upgrade.

The ChatGPT collector still handles whole conversations. During a debug pause, **Copy report** checks the graphic at the instant you click. If the drawing changed since the last automatic check, the new details appear after the original snapshot. [Firefox verification](BETTER_AGENTS.md#singlefile-1470-integration-and-tests-of-version-14701-december-11-2026).

#### Version 1.44.1.8

The page menu starts a single debug capture. Each report includes the step that failed, the live document, readable frames and open shadow roots, the messages seen while scrolling, and the archive entries collected so far. A message identity conflict includes the current and previously recorded identifiers and the elements that supplied them. An uncertain ordering includes the possible next messages and the proposed reading order. Media failures include the affected reply, timing, capture attempts and available picture or drawing state. When two pictures fail together, the extension records both failures immediately and shows the reports one at a time. Firefox can remove messages from the live document as you scroll. A report can include an earlier view only when the extension observed it. [Firefox debug tests](BETTER_AGENTS.md#debug-mode-verification-for-version-14418-december-11-2026).

#### Version 1.44.1.7

ChatGPT sometimes draws a one-pixel divider with eight pixels of clear space above and below it. Earlier saves filled the entire 17-pixel strip with gray. The extension now keeps the background inside the area ChatGPT paints. It also preserves decorative dividers on shared pages. [Firefox divider tests](BETTER_AGENTS.md#horizontal-divider-verification-for-version-14417-december-8-2026).

#### Version 1.44.1.6

Some ChatGPT charts draw each bar as a colored rectangle on the page. Version 1.44.1.5 could save the labels and numbers but give every rectangle a height of zero. Version 1.44.1.6 preserves the dimensions ChatGPT assigns to the bars and their labels, including percentage widths. [Firefox bar chart tests](BETTER_AGENTS.md#bar-chart-verification-for-version-14416-december-8-2026).

#### Version 1.44.1.5

In a Firefox 160 test with 30 illustrations, version 1.44.1.4 saved every PNG but displayed eight pictures as blank and eleven as faded. The HTML had preserved each picture’s opacity at the instant ChatGPT was revealing it. With 1.44.1.5, all 30 displayed at their original colors offline. The test also checks transparency inside the artwork and the appearance of captions and citation icons. [Test details](BETTER_AGENTS.md#reply-image-verification-for-version-14415-december-8-2026).

#### Version 1.44.1.4

In a Firefox 160 test using the artwork from Crumb 3910, a persistent white cover made 1.44.1.3 save a faded picture. In 1.44.1.4, all 780 × 512 pixels matched the supplied original in both the embedded PNG and the reopened offline file. A separate copy with deliberate transparency retained its original pale appearance. The automated tests also compare HTML, SVG and canvas colors, check that each picture stays between its own paragraphs, and check how the archive identifies a frame that never draws.

#### Version 1.44.1.3

In a Firefox reproduction using the artwork from Crumb 3910, version 1.44.1.2 saved a purple pixel (27, 21, 46) as a pale gray (225, 224, 228). With 1.44.1.3, the embedded PNG and the picture displayed in the offline file matched the full 780 × 512 reference, including the intentionally muted lower timeline. The same artwork held at low opacity on purpose stayed pale. [Test details](BETTER_AGENTS.md#visualization-color-verification-for-version-14413-december-8-2026).

#### Version 1.44.1.2

The packaged Firefox regression uses 30 graphics in 24 virtualized messages. With 1.44.1.1, only the first two and the last were recognizable offline. Version 1.44.1.2 saved all 30 exactly once and in the right positions in 180 seconds. The file reopened offline with the expected colors, including the bottom row of each bitmap. A second conversation saved all six graphics with shared frame titles, delayed sandbox startup, and a native chart. [Test details](BETTER_AGENTS.md#deferred-visualization-verification-for-version-14412-december-7-2026).

#### Version 1.44.1.1 on Firefox 161.0.1

[SingleFile 1.44.1](https://github.com/gildas-lormeau/SingleFile/releases/tag/v1.44.1) removed the Firefox `contextualIdentities` permission, which could re-enable Container Tabs at startup. Auto-save lists open containers by their Firefox identifiers and retains previously checked containers. SingleFile’s tab menu can also save several pages in a self-extracting archive or add pages to an archive in progress.

The offline graphic test checked nine pictures in 24 messages, including two diagrams in one reply and a 900-pixel-tall frame in a 420-pixel viewport. It compared pixel colors at the top, middle and bottom. When one diagram stayed on its loading screen, the archive kept all 24 messages and identified the missing diagram. A separate gallery test kept every message, the deletion labels and a surviving image beside an expired one. [Verification details](BETTER_AGENTS.md#visualization-and-deleted-image-verification-for-version-14411-december-7-2026).

#### Version 1.44.0.1 on Firefox 161.0.1

The packaged extension passed all 31 capture scenarios, including both 500-message conversations and the offline attachment checks. With upstream SingleFile 1.44.0 installed alongside it, updating the fork from 1.43.0.3 preserved each add-on’s own settings. The fork used **Ctrl+Alt+E** and upstream kept its shortcuts. [Verification details](BETTER_AGENTS.md#upstream-synchronization-verification-for-version-14401-december-3-2026).

#### Version 1.43.0.3 on Firefox 160.0

The attachment test saved all 24 messages in a conversation that mounted at most six at once. With Firefox offline, the file showed all 11 available uploads above their nine prompts, in order, at window widths of 1,050 and 480 pixels. The two unavailable images kept their labels or links and appeared in the capture notes. Images inside replies and an ordinary link to a PNG kept their original positions.

#### Version 1.43.0.2 on Firefox 160.0

| What was tested | Result |
| --- | --- |
| Shared ChatGPT conversation where the previous version failed to save | In 66 seconds the fork saved all 167 displayed messages in order, 84 from the reader and 83 from ChatGPT. All 71 visible disclosure summaries survived and all 161 images opened from embedded data in offline Firefox. One capture note records a gap in ChatGPT's own numbering. |
| Appearance of the same shared conversation | All 1,333 rich-text blocks matched in ten measured visual properties, including width. All 84 prompt placements, 75 reply-paragraph horizontal positions and 47 offsets within tables matched. All 87 sampled blocks matched the live width, height and vertical position within their reply. The geometry comparisons allowed one CSS pixel. |
| All 28 Firefox regression scenarios, including long and incomplete conversations | The forward and reverse tests each recovered 500/500 messages with at most six and eight mounted at once, respectively. A mixed fixture with 72 numbered positions saved all 63 readable messages and reported eight empty messages and one absent number. |
| Live and offline appearance of a controlled 38-message chat in light and dark themes, at 1,100 and 540 pixels wide | Across 28 elements, all 112 measured values for position and size matched at each width and theme to the displayed precision of 0.01 CSS pixels. All 71 style checks, the background and both table scroll ranges matched. The inline citation and the paragraph beneath it retained their height and placement. The external test font worked in a fresh offline browser after the source server was closed. |
| Progress and controls with ordinary SingleFile logs and the page overlay turned off | The chat panel still showed upward scrolling, waiting at the top and the paused state. The pause/resume and cancel runs both restored the reading position. |
| Collector source tested directly with missing IDs, repeated text and a forced formatting failure | All 24 messages without IDs stayed in order, including seven identical prompts. In a separate run, the formatting failure produced one plain-text message and one note while preserving all 24 messages. |
| Update from 1.43.0.1 with original SingleFile 1.43.0 enabled | Updating from a Firefox ZIP, selecting a newly extracted folder and reloading the same folder each left one active fork, kept its named settings profile and displayed 1.43.0.2 in the Add-ons Manager. The original kept its separate settings. |
| Original and updated fork enabled together on the same tab, in both installation and save orders | The original's button saved the five messages mounted at capture time. The fork's button recovered all 24. The original kept its default shortcuts and the fork's remained available for assignment. |
| Build and existing regressions | Node.js 26.14.0 passed all 36 npm tests. Repository-wide ESLint and both package integrity checks passed. A clean rebuild from the corresponding source ZIP reproduced all 185 manifest, locale, source and compiled runtime files byte for byte. |

In two ordinary Firefox 160 runs on the shared conversation, the previous version stopped at the numbering gap. Delaying the loading of non-content icons by 26 seconds on that same page reproduced the exact reported empty/busy timeout. The older extension had mistaken an action button's loading icons for an unfinished reply even though its text was visible. With the identical delay, **1.43.0.2** saved all 167 messages and all 161 images in 113 seconds. Its only warning was the gap already present in ChatGPT's numbering.

#### Baseline measurements for version 1.43.0.1

These earlier checks used desktop Firefox **161.0** on December 1, 2026. [Verification record and complete file map](BETTER_AGENTS.md#verification).

| What was tested | What Firefox saved |
| --- | --- |
| Live, signed-out ChatGPT conversation | All four messages with the correct speakers when reopened offline. A second live check retained all 40 numbered lines of a reply's code block and its final line marker. |
| Controlled conversation with 24 messages that disappeared as the page scrolled | Upstream SingleFile saved messages 9–13. The fork saved all 24 in order, including two identically worded prompts. |
| Delayed text, empty shells, a reverse-scrolling timeline that added two older batches, and an ordered transcript list | All 24 messages from each layout, including code, a table, a resolved link, and embedded HTTPS and temporary blob images |
| Longer controlled conversations | All 120 messages in the first stress test. A 240-message chat with 1,701 paragraphs and 12 multi-screen replies took 68 seconds and returned to the exact position inside message 138. |
| 500 messages, scrolling forward | 500/500 in order in 85 seconds, with at most six mounted at once |
| 500 messages, reverse-scrolling timeline | 500/500 in order in 122 seconds, with at most eight mounted at once. Nine batches of 50 earlier messages arrived during capture. |
| Missing numbered turn, reply still streaming, canceled save, and navigation to another conversation | The first fork build stopped these saves. Version 1.43.0.2 recovers readable content from incomplete chats and reports omissions. |
| Route recognition | A guest conversation at `/uc/<id>` retained all 24 test messages. An empty ChatGPT homepage saved as an ordinary page. |
| Standard SingleFile commands | The ordinary page retained its nested frame and embedded image. The selection and frame commands each saved the requested content. |

Both 500-message downloads preserved seven 60-paragraph replies and four identically worded prompts in their correct positions. The tests compared every message and paragraph after reopening the HTML and verified that the tab returned to its original position. Times are observations on those fixtures. Actual duration depends on reply length, window size, and how quickly ChatGPT reveals earlier history.

#### Source and maintenance

| Source | Responsibility |
| --- | --- |
| [Diagnostic reports](src/core/content/chatgpt-debug.js) | Preserves the live page and earlier message history at each problem during a debug capture. |
| [Conversation recognition](src/core/content/chatgpt-page.js) | Identifies supported addresses and finds the messages in the open tab |
| [Conversation collector](src/core/content/chatgpt-conversation.js) | Scrolls through messages and revisits disputed sections |
| [Message identity and order](src/core/content/chatgpt-order.js) | Matches rows across views, locates gaps and contradictions, and checks evidence from return visits |
| [Archive appearance](src/core/content/chatgpt-appearance.js) | Copies the mounted conversation, its presentation and available media into the offline document |
| [Earlier messages](src/core/content/chatgpt-history.js) | Identifies a history warning, locates its Retry button and checks whether earlier messages arrived |
| [Message controls](src/core/content/chatgpt-controls.js) | Preserves reference labels and literal URLs in prompts and removes the actions from saved controls |
| [Media waits](src/core/content/chatgpt-media.js) | Checks SVG size, tracks each deadline and groups warning counts |
| [Icons](src/core/content/chatgpt-icons.js) | Reads icons in the background and removes unavailable ones from the copy |
| [Batch progress](src/ui/bg/ui-batch-progress.js) | Shows results and controls for one batch. The [background script](src/core/bg/batch-progress.js) manages its tab. |
| [Image attachments and illustrations](src/core/content/chatgpt-attachments.js) | Reads pictures and previews, keeps uploads with their prompts and supplies labels for missing pictures |
| [Inline visualizations](src/core/content/chatgpt-visualizations.js) | Waits for visible graphics to paint and assembles their offline images |
| [Generated images](src/core/content/chatgpt-generated-images.js) | Distinguishes deleted image labels, broken thumbnails and images still loading |
| [Content save path](src/core/content/content.js) | Selects the capture mode and passes the result to SingleFile |
| [ChatGPT progress panel](src/ui/content/chatgpt-progress.js) | Reports the current phase, counts messages, offers Pause, Resume, Skip and Cancel, and displays warnings |
| [Extension manifest](manifest.json) | Declares the Firefox identity, permissions, browser actions, and entry points |
| [Maintenance guide](BETTER_AGENTS.md) | Documents architecture, file ownership by function, decisions, directives, and test evidence |

This is an independent fork. All commits and pull requests stay in Alfredo Llaquet-Alsina's repository. **We never send commits upstream.** The parent remains the source of SingleFile and can be consulted or fetched for changes.

### License and credits

SingleFile and this fork use the GNU Affero General Public License, version 3 or later. This fork added Firefox ChatGPT conversation capture on December 1, 2026. Gildas Lormeau and the upstream contributors retain their credits. [Project license](LICENSE) · [Upstream contributors](contributors.md).

Bundled components retain their own terms, including MIT notices for parsing libraries, the BSD 3-Clause terms for zip.js, and Apache License 2.0 for Mozilla Readability. The upstream icon is by Kiranshastry via Flaticon and is licensed under Creative Commons Attribution 3.0. [Third-party notices](THIRD_PARTY_NOTICES.txt) · [Readability license](src/lib/readability/LICENSE-2.0.txt) · [Icon creator](https://www.flaticon.com/authors/kiranshastry) · [Icon license](https://creativecommons.org/licenses/by/3.0/).
