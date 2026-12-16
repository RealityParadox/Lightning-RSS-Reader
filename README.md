# Lightning RSS Reader

A fast, mobile-first reader for [FreshRSS](https://freshrss.org), built as a single HTML file.
It talks to your FreshRSS instance through its Google Reader (GReader) API and installs as a PWA on Android or desktop.

No build step, no framework, no dependencies: `index.html` holds all the HTML, CSS and JavaScript (plus a tiny `sw.js` service worker for notifications).

**[Try the demo](https://realityparadox.github.io/Lightning-RSS-Reader/)** in your browser, on a phone or a computer: the real app with sample articles, nothing to install.

## Features

**Reading**
- Three views: unread (with a count badge), read and starred.
- Article cards with thumbnail, title, excerpt, source and date; full article view with the original link.
- More articles load automatically as you reach the end of the list.
- Optional *mark as read while scrolling*, plus a button at the end of the list to mark everything seen and refresh.
- Read marks are queued and synced in the background. When you come back to the app, it refreshes if you were at the top of the list ("No new articles" confirms it when nothing changed); otherwise it greys out articles read on another device and offers a tappable "N new articles" toast instead of reshuffling the list.
- Navigation panel (☰ button): all articles, categories (with their feeds) and labels with their unread counts; tapping one shows only its articles, loaded from the server. Once it is all read, refreshing moves on to the next feed, category or label with unread articles. On wide screens, the pin button keeps the panel open as a resizable column next to the list.
- Search and filter: text search on loaded articles (accent and case insensitive), plus categories, individual feeds and labels.
- Two-column layout on wide screens, with a resizable splitter.
- Unread count in the page title (Vivaldi shows it as a tab badge) and on the installed app icon where the browser supports it (Windows, macOS, ChromeOS).

**Touch gestures**, each one configurable (or turned off) in the options:

| Gesture | Default action | Other actions |
|---|---|---|
| Swipe a card right / left in the list | Star / Labels | Read / unread, Open in browser, Share |
| Long press a card in the list | Read / unread | Star, Labels, Open in browser, Share |
| Pull up at the end of the list | Mark all as read and refresh | Refresh |
| Pull down at the top of the list | Refresh | Mark all as read and refresh |
| Swipe left / right on an article | Next / Previous article | Close, Read / unread, Star, Labels, Open, Share |
| Pull up at the end / down at the top of an article | Close | Next, Previous, Read / unread, Star, Labels, Open, Share |

Gestures give visual feedback (the content follows the finger, progress bar) and a short vibration at the threshold.

**Swipe and hold**: every gesture except the long press can have a second action. Keep your finger still past the threshold: after a moment (0.5 s by default, adjustable) a double vibration and a label confirm the second action, and releasing runs it. Set it in the "Then hold" row under each gesture (nothing by default).

**Options**, grouped in categories:
- *Interface*: language (English or French, from the browser by default; articles are never translated); theme (system, light, dark or sepia); font of the interface and of articles (system, serif, monospace or OpenDyslexic, for dyslexic readers); list toolbar and article toolbar at the top or bottom; text size of the interface and of articles; toolbar icon size; accent color; thumbnails (and their size), feed icons and excerpts shown or hidden; embedded videos shown or replaced by a link; list toolbar and article toolbar buttons turned on or off and reordered (the article toolbar has an optional read / unread button) (including where the space between left and right buttons goes).
- *Behaviour*: mark as read while scrolling; list order (newest or oldest first); what to do when returning to the app (refresh, only check for read and new articles, or nothing).
- *Gestures*: vibrations on or off, and the action of each gesture.
- *Keyboard*: shortcuts for a physical keyboard, all customisable: J / K next and previous article, Space open in the browser, M read / unread, S star, L labels, Shift+S share, Esc close, R refresh, Shift+A mark all as read, / search, N categories and feeds, 1 / 2 / 3 views, comma options.
- *Feeds*: add a feed (from its address or a website address), rename it, move it to another category, mark it as read, unsubscribe, open its articles directly in the browser (per device); rename or delete categories. Sharing a page or feed link to the installed app (Android share menu, Chrome only: Vivaldi does not register it) opens this form with the address filled in. Other feed settings stay in FreshRSS.
- *Notifications*: push notifications for new unread articles, checked by the server every 5 minutes to 3 hours, even when the app is closed (Docker container only).
- *Backup*: export the options to a JSON file and import them on another device or browser. With the Docker container, the options can also be saved on the server in two profiles, desktop and mobile (each device picks its profile), and loaded back on any device signed in with the same FreshRSS user. Notification settings stay on each device.
- *Privacy*: share usage statistics or not, and the privacy and cookie policy (see [Usage statistics](#usage-statistics)).
- *Account*: the signed-in user and server, and sign out.
- *About*: the version, and links to the source code, release notes, issues and license.

## Requirements

- A FreshRSS instance with the API enabled (*Settings → Authentication → Allow API access*).
- An **API password** set in your FreshRSS profile (*Settings → Profile → API management*). The reader logs in with your username and this API password, not your account password.
- A Chromium-based browser is the main target (Chrome, Edge, Vivaldi, Samsung Internet...).

## Installation

The reader calls the FreshRSS API on its own site (`/api/greader.php`), so it must be served from the same origin as that API. Two ways to do that:

### Option 1: Docker container (recommended)

A single container (Node.js, no dependencies) serves the app, proxies `/api/` to FreshRSS and sends the push notifications. It can live on its own (sub)domain and is independent of your FreshRSS install.

The image is published on GitHub Container Registry: `ghcr.io/realityparadox/lightning-rss-reader` (`latest` follows the main branch, version tags are also published), for amd64 and arm64.

```bash
docker run -d --name lightning-rss-reader -p 8095:3000 \
  -e FRESHRSS_URL=http://192.168.1.10:8080 \
  -v /path/to/data:/data \
  ghcr.io/realityparadox/lightning-rss-reader:latest
```

Set `FRESHRSS_URL` to your FreshRSS address as seen from the container, without a trailing slash (for example `http://192.168.1.10:8080`, or FreshRSS's public URL). The reader then listens on port `8095`: point your reverse proxy (with HTTPS) at it. HTTPS is required for the PWA to install and for notifications.

To build the image yourself instead, clone this repository, copy `.env.example` to `.env`, set `FRESHRSS_URL` and run `docker compose up -d --build`.

| Variable | Default | |
|---|---|---|
| `FRESHRSS_URL` | (required) | FreshRSS base URL as seen from the container |
| `NOTIFICATIONS` | `true` | Set to `false` to disable push notifications |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | Contact address sent to push services |
| `PORT` | `3000` | Port inside the container |

The container keeps its VAPID keys and the push subscriptions in `/data` (`./data` with the compose file). Subscriptions include the FreshRSS API token of each subscribed device, so keep that folder private. Give each container its own data folder: if two share one, only one of them sends notifications. It must be writable by the container user (uid 1000 by default, configurable with `user:` in the compose file).

#### Unraid

`unraid/lightning-rss-reader.xml` is a Docker template for Unraid's web UI:

1. Copy it to the server:
   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-lightning-rss-reader.xml \
     https://raw.githubusercontent.com/RealityParadox/Lightning-RSS-Reader/main/unraid/lightning-rss-reader.xml
   ```
2. In *Docker → Add Container*, pick `lightning-rss-reader` in the *Template* list, set *FreshRSS URL*, then *Apply*.
3. The data folder (`/mnt/user/appdata/lightning-rss-reader` by default) must be writable by `nobody:users`: `chown -R 99:100 /mnt/user/appdata/lightning-rss-reader`.

Updates: *Check for updates*, then *Update*, in the Docker tab. Turn on *Autostart* so the container starts with the server.

### Option 2: inside FreshRSS

Copy `index.html`, `sw.js`, `app.webmanifest`, `icon-192.png`, `icon-512.png` and the `fonts` folder into a folder under FreshRSS's public `p/` directory, for example `p/reader/`, and open `https://your-freshrss/reader/`.

With the LinuxServer.io FreshRSS image, you can bind-mount a folder to `/app/www/p/reader`.

Notifications and the server backup of the options are not available with this option (exporting and importing a file still works).

### Deploying from a development machine

`deploy.sh` copies the sources to a Docker host over SSH, then rebuilds and restarts the container:

1. Copy `deploy.env.example` to `deploy.env` and set `HOST` (SSH target, key login) and `BASE` (folder on the host).
2. Create `.env` locally (it is copied too), then run `./deploy.sh`.

The version badge in the top bar shows which build a device has loaded: `vNN` (build number) for local builds, `vX.Y.Z` or `vX.Y.Z+NN` (release, plus the build number after it) for the published images.

## Usage statistics

On first launch, a small banner asks whether the app may send usage statistics to its developer through Google Analytics. **Nothing is sent unless you accept** (using the app without answering counts as a refusal), the app works the same if you refuse, and the choice can be changed at any time in *Options → Privacy* (per device).

- Sent: which features are used (app opened, refresh, views, search popup, navigation panel, article actions, options pages and option changes), the app version, a random number identifying the browser and a session counter. Like any web request, it also exposes your IP address and browser type to Google.
- Never sent: your FreshRSS account or token, the address of your server, your feeds, categories and labels, the articles you read or act on, your searches.
- No Google script is loaded and no cookie is set: the app sends each event itself (`track()` in `index.html`).

The full policy is in the app. To remove the statistics and the banner from your own build, set `GA=''` in `index.html`.

## How AI was used

The code, the documentation and the French translation were written with Claude (Anthropic), first in claude.ai, then in Claude Code; the commits credit it. The features and design decisions come from the maintainer, who tries each version on a test server before it is released.

Claude also did a security audit of the app and its container: the issues it found are fixed and listed in the [v1.10.3 release notes](https://github.com/RealityParadox/Lightning-RSS-Reader/releases/tag/v1.10.3). There has been no independent human audit. Bug reports are welcome in the [issues](https://github.com/RealityParadox/Lightning-RSS-Reader/issues).

## Notes and limitations

- Search only covers articles already loaded in the list: the GReader API has no text search.
- The login token is stored in the browser's `localStorage`.
- Each device signs in separately; options are stored per browser (see *Backup* to copy them between devices).
- Notifications go through the browser vendor's push service (Firebase Cloud Messaging for Chrome-based browsers). The message is end-to-end encrypted and only contains the number of new articles and up to five titles.
- Article HTML is sanitized before display (scripts, forms, inline styles and event handlers are removed). Embedded videos and players (iframes) are kept when they load over https, sandboxed so they cannot reach the app; YouTube videos use its no-cookie domain.

## License

[MIT](LICENSE). The bundled [OpenDyslexic](https://opendyslexic.org) font (`fonts/`) is under the [SIL Open Font License](fonts/OFL.txt).
