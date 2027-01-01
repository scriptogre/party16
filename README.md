# Party16

Raise the player limit to 16 in **Doominate** and **Hear Say** from The Jackbox Party Pack 11.

Only the host needs this unofficial patch. It runs offline in desktop Chrome or Edge.

**Use only with permission.** [Jackbox’s terms](https://www.jackboxgames.com/terms-of-service) restrict unauthorized mods. You could lose access to the service.

1. Quit Jackbox. [Download Party16.html](https://github.com/scriptogre/party16/releases/latest/download/Party16.html) and open it in Chrome or Edge.
2. Select your game folder. In Steam, use **Manage → Browse local files** to find it.
3. Confirm Jackbox is closed. Select **Back up and install** and allow changes. Keep the tab open until verification finishes.
4. Open either game. Select **Settings → Max Players → 16** before creating a room.

### Restore

Keep `games/Party16 Backup 806`. Quit Jackbox, select the same folder and choose **Restore originals** before updating.
If the backup is missing, use your store’s file verification feature.

### Compatibility

- Requires your own matching **build 806**. The first check reads 14 files and rejects unknown versions.
- Tested with Chromium on Linux using Windows game files. Console versions are unsupported.
- The browser cannot check running apps. Never install while the game is open.
- Both games default to 8. Players above eight share avatar designs. The pack menu may still display 8.
- Test with nine players first. Live room and controller limits may vary. A full 16-player match is unverified.

### How it works

The patcher applies byte differences to local files. It checks SHA-256 hashes before installation and after each write.
It includes no game files, prompts, artwork, audio or executable. It sends no files anywhere.

Run `python3 tools/build.py` to bundle the offline page from `src`. Players do not need Python.
To run the browser tests, install `playwright-core`, set `CHROMIUM` to your browser executable and run:

```sh
node tools/test.cjs Party16.html /path/to/clean/games
```
