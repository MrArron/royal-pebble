'use strict';
// App updates. The installed app (the Setup exe) uses electron-updater: it
// reads latest.yml from the newest full release on GitHub that carries one
// (public, no sign-in), downloads a newer installer by itself and installs it when you
// restart the app (or the next time it quits). The portable exe can't replace
// itself, so it only says that a newer version is out and opens the release.
//
// The Windows files ride along with the main release (v1.x), attached by the
// Windows app workflow (.github/workflows/windows.yml). A release without a
// latest.yml (a watch-only release) is skipped, so the app keeps finding the
// newest Windows build. The Windows app's own version (0.1.x) is separate from
// the release's: only the version inside latest.yml is compared.

const REPO = 'MrArron/royal-pebble';
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const RELEASE_PAGE = `https://github.com/${REPO}/releases/latest`;
const DAY_MS = 24 * 3600 * 1000;

// "1.2.10" > "1.2.9"; anything after a "-" is ignored.
function newer(a, b) {
  const pa = String(a || '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) {
      return (pa[i] || 0) > (pb[i] || 0);
    }
  }
  return false;
}

// The newest full release (not a draft or pre-release) that has a latest.yml, from
// GitHub's releases list (newest first). Returns {tag, base, page} or null.
function pickFeed(releases) {
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft || r.prerelease || !/^[\w.\-]+$/.test(String(r.tag_name || ''))) {
      continue;
    }
    if ((r.assets || []).some((a) => a && a.name === 'latest.yml')) {
      return {
        tag: r.tag_name,
        base: `https://github.com/${REPO}/releases/download/${r.tag_name}`,
        page: `https://github.com/${REPO}/releases/tag/${r.tag_name}`
      };
    }
  }
  return null;
}

// The version in a latest.yml.
function versionOfYml(text) {
  const m = /^version:\s*['"]?([0-9][^\s'"]*)/m.exec(String(text || ''));
  return m ? m[1] : null;
}

// app: Electron's app; fetchText(url) -> Promise<{status, text}>; log(line);
// onChange(status); notify(title, body).
function createUpdater({app, fetchText, log, onChange, notify, portable}) {
  let status = {state: 'idle', version: '', percent: 0, message: '', checkedAt: null, portable: !!portable};
  let lastCheck = 0;
  let autoUpdater = null;

  function set(changes) {
    status = {...status, ...changes};
    onChange(status);
  }

  const installed = app.isPackaged && !portable;
  if (installed) {
    // Loaded only in the installed app: electron-updater does nothing useful elsewhere.
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = {
      info: (m) => log(`update  ${m}`),
      warn: (m) => log(`update  warning: ${m}`),
      error: (m) => log(`update  error: ${m}`),
      debug: () => {}
    };
    autoUpdater.on('checking-for-update', () => set({state: 'checking', message: ''}));
    autoUpdater.on('update-not-available', () => set({state: 'none', message: '', checkedAt: new Date().toISOString()}));
    autoUpdater.on('update-available', (info) => {
      set({state: 'downloading', version: info.version, percent: 0, checkedAt: new Date().toISOString()});
      log(`update  version ${info.version} found, downloading`);
    });
    autoUpdater.on('download-progress', (p) => set({state: 'downloading', percent: Math.round(p.percent || 0)}));
    autoUpdater.on('update-downloaded', (info) => {
      set({state: 'ready', version: info.version, percent: 100});
      log(`update  version ${info.version} downloaded; installs on restart`);
      notify('Update ready', `Royal Pebble Price Watch ${info.version} is downloaded. Restart the app to install it ` +
        '(Settings > App updates).');
    });
    autoUpdater.on('error', (e) => {
      set({state: 'error', message: (e && e.message ? e.message : String(e)).split('\n')[0].slice(0, 200)});
    });
  }

  // Where the newest Windows build is, or null when no release has one yet.
  async function findFeed() {
    const res = await fetchText(RELEASES_API);
    if (res.status >= 400) {
      throw new Error(`GitHub answered ${res.status}`);
    }
    let list;
    try {
      list = JSON.parse(res.text);
    } catch (e) {
      throw new Error('GitHub sent a list I could not read');
    }
    return pickFeed(list);
  }

  async function check(why) {
    lastCheck = Date.now();
    log(`update  check (${why}), this is ${app.getVersion()}`);
    if (installed) {
      try {
        set({state: 'checking', message: ''});
        const feed = await findFeed();
        if (!feed) {
          log('update  no release has a Windows build yet');
          set({state: 'none', message: '', checkedAt: new Date().toISOString()});
          return status;
        }
        log(`update  looking at release ${feed.tag}`);
        autoUpdater.setFeedURL({provider: 'generic', url: feed.base});
        await autoUpdater.checkForUpdates();
      } catch (e) {
        set({state: 'error', message: (e && e.message ? e.message : String(e)).split('\n')[0].slice(0, 200)});
      }
      return status;
    }
    if (!portable) {
      set({state: 'unsupported', message: 'Updates work in the installed app.'});
      return status;
    }
    // Portable: look, and point to the download.
    set({state: 'checking', message: ''});
    try {
      const feed = await findFeed();
      if (!feed) {
        log('update  no release has a Windows build yet');
        set({state: 'none', checkedAt: new Date().toISOString()});
        return status;
      }
      const res = await fetchText(`${feed.base}/latest.yml`);
      if (res.status >= 400) {
        throw new Error(`GitHub answered ${res.status}`);
      }
      const v = versionOfYml(res.text);
      if (!v) {
        throw new Error('the update file had no version');
      }
      const checkedAt = new Date().toISOString();
      if (newer(v, app.getVersion())) {
        log(`update  version ${v} is out (portable: download it from the release)`);
        set({state: 'available', version: v, checkedAt});
      } else {
        set({state: 'none', checkedAt});
      }
    } catch (e) {
      log(`update  check failed: ${e.message}`);
      set({state: 'error', message: `Couldn't check for updates (${e.message}).`});
    }
    return status;
  }

  return {
    status: () => status,
    check: () => check('manual'),
    // Once a day while the app runs, when automatic updates are on.
    tick(enabled) {
      if (enabled && Date.now() - lastCheck >= DAY_MS && status.state !== 'downloading' && status.state !== 'ready') {
        check('daily').catch(() => {});
      }
    },
    canInstall: () => installed && status.state === 'ready',
    install() {
      if (!installed || status.state !== 'ready') {
        throw new Error('No update is ready to install.');
      }
      log(`update  restarting to install ${status.version}`);
      autoUpdater.quitAndInstall(true, true);
    },
    RELEASE_PAGE
  };
}

module.exports = {createUpdater, newer, versionOfYml, pickFeed, RELEASES_API, RELEASE_PAGE};
