# MicroBook 2.5.3-rc.1

This candidate reduces idle memory for private libraries. The server keeps large arrays from stored documents and completed render maps compressed until needed. Opening an item restores the original mutable data. The on-disk format stays the same.

Chromium now closes after one idle minute. The next render waits for shutdown and starts a fresh browser, so its first page may take longer. Font hashing reads one file at a time. The container also releases temporary data once after loading the library.

Before installing, keep a restorable copy of uploads and generated files. Check a representative existing book, a new render after an idle minute, cancellation, editing and reopening after restart. The release compose file remains on the stable version.

# MicroBook 2.5.2

Rich layouts with fold lines turned off now leave a small gap around the text in each cell. Tight line spacing also leaves room for letters that extend beyond the line box so cell edges do not cut them off.

To regenerate an existing book, open it and click **Update layout**. Download the new PDF to see the change.
