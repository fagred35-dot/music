const { app, BrowserWindow, shell, dialog, ipcMain, protocol, net, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const fsp = require("fs/promises");
const { Readable } = require("stream");
const { pathToFileURL } = require("url");

const AUDIO_RE = /\.(mp3|flac|wav|ogg|oga|m4a|aac|opus|webm|wma)$/i;
const MIME = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
  ".wma": "audio/x-ms-wma",
};

/* Корневые папки, разрешённые для volna://local/ */
const roots = new Set();
/* Встроенные обложки: hash -> { data: Buffer, type: string } */
const coverMap = new Map();
const COVER_MAX = 600;

function rootsFile() {
  return path.join(app.getPath("userData"), "volna-roots.json");
}
function loadRoots() {
  try {
    const arr = JSON.parse(fs.readFileSync(rootsFile(), "utf8"));
    if (Array.isArray(arr)) arr.forEach((p) => typeof p === "string" && roots.add(p));
  } catch {
    /* первый запуск */
  }
}
function persistRoots() {
  try {
    fs.writeFileSync(rootsFile(), JSON.stringify([...roots]));
  } catch {
    /* некритично */
  }
}

function simpleHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

function isAllowed(p) {
  const resolved = path.resolve(p);
  return [...roots].some((r) => resolved === r || resolved.startsWith(r + path.sep));
}

/* Рекурсивный обход папки в поисках аудио */
async function walk(dir, base, depth = 0) {
  const out = [];
  if (depth > 12) return out;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (out.length >= 5000) break;
    if (ent.name.startsWith(".")) continue;
    if (ent.name === "node_modules" || ent.name === "$RECYCLE.BIN" || ent.name === "System Volume Information") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...(await walk(full, base, depth + 1)));
    } else if (AUDIO_RE.test(ent.name)) {
      try {
        const st = await fsp.stat(full);
        out.push({ rel: path.relative(base, full).split(path.sep).join("/"), size: st.size, mtimeMs: st.mtimeMs });
      } catch {
        /* пропускаем */
      }
    }
  }
  return out;
}

function coverExt(type) {
  const t = (type || "").toLowerCase();
  if (t.includes("png")) return ".png";
  if (t.includes("webp")) return ".webp";
  if (t.includes("gif")) return ".gif";
  return ".jpg";
}

/* Чтение тегов и встроенной обложки (music-metadata, опционально) */
async function getTagsFor(filePath) {
  let mm = null;
  try {
    mm = require("music-metadata");
  } catch {
    return null;
  }
  try {
    const meta = await mm.parseFile(filePath, { duration: true, skipCovers: false });
    const pic = (meta.common.picture || [])[0];
    let coverHash = null;
    if (pic && pic.data && pic.data.length) {
      const buf = pic.data.length > 3_000_000 ? pic.data.subarray(0, 3_000_000) : pic.data;
      const type = pic.format || "image/jpeg";
      coverHash = simpleHash(filePath);
      coverMap.set(coverHash, { data: buf, type });
      if (coverMap.size > COVER_MAX) {
        const firstKey = coverMap.keys().next().value;
        if (firstKey !== undefined) coverMap.delete(firstKey);
      }
      // пишем обложку на диск, чтобы она пережила перезапуск приложения
      const dir = path.join(app.getPath("userData"), "covers");
      fsp
        .mkdir(dir, { recursive: true })
        .then(() => fsp.writeFile(path.join(dir, coverHash + coverExt(type)), buf))
        .catch(() => {});
    }
    return {
      title: meta.common.title || null,
      artist: meta.common.artist || (meta.common.artists || [])[0] || null,
      album: meta.common.album || null,
      duration: Number.isFinite(meta.format.duration) ? meta.format.duration : 0,
      coverHash,
    };
  } catch {
    return null;
  }
}

/* Протокол volna:// — файлы из разрешённых папок и обложки */
protocol.registerSchemesAsPrivileged([
  { scheme: "volna", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

function registerProtocol() {
  protocol.handle("volna", async (request) => {
    const u = new URL(request.url);

    // обложка: volna://cover/<hash>
    if (u.host === "cover") {
      const hash = decodeURIComponent(u.pathname.slice(1));
      const pic = coverMap.get(hash);
      if (pic) {
        return new Response(pic.data, {
          status: 200,
          headers: { "Content-Type": pic.type, "Cache-Control": "public, max-age=86400" },
        });
      }
      // обложка могла остаться с прошлого запуска — читаем с диска
      const dir = path.join(app.getPath("userData"), "covers");
      for (const ext of [".jpg", ".png", ".webp", ".gif"]) {
        const p = path.join(dir, hash + ext);
        if (fs.existsSync(p)) {
          try {
            const data = await fsp.readFile(p);
            const mime =
              ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg";
            return new Response(data, {
              status: 200,
              headers: { "Content-Type": mime, "Cache-Control": "public, max-age=86400" },
            });
          } catch {
            /* пробуем дальше */
          }
        }
      }
      return new Response(null, { status: 404 });
    }

    // файл: volna://local/<абсолютный путь>
    if (u.host === "local") {
      const filePath = decodeURIComponent(u.pathname.slice(1));
      if (!isAllowed(filePath)) return new Response(null, { status: 403 });
      let size;
      try {
        size = (await fsp.stat(filePath)).size;
      } catch {
        return new Response(null, { status: 404 });
      }
      const ext = path.extname(filePath).toLowerCase();
      const ct = MIME[ext] || "application/octet-stream";
      const range = request.headers.get("Range");
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (m) {
          let start = m[1] ? parseInt(m[1], 10) : 0;
          let end = m[2] ? parseInt(m[2], 10) : size - 1;
          if (start > end || start >= size) {
            return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
          }
          end = Math.min(end, size - 1);
          const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
          return new Response(stream, {
            status: 206,
            headers: {
              "Content-Type": ct,
              "Content-Length": String(end - start + 1),
              "Content-Range": `bytes ${start}-${end}/${size}`,
              "Accept-Ranges": "bytes",
              "Cache-Control": "no-store",
            },
          });
        }
      }
      return new Response(Readable.toWeb(fs.createReadStream(filePath)), {
        status: 200,
        headers: {
          "Content-Type": ct,
          "Content-Length": String(size),
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
        },
      });
    }

    return new Response(null, { status: 404 });
  });
}

/* ---------- IPC ---------- */
function registerIpc() {
  ipcMain.handle("pick-folder", async () => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"], title: "Выберите папку с музыкой" });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    roots.add(p);
    persistRoots();
    const files = await walk(p, p);
    return { path: p, name: path.basename(p), files };
  });

  ipcMain.handle("scan-folder", async (_e, p) => {
    if (typeof p !== "string" || !roots.has(path.resolve(p))) return null;
    const files = await walk(p, p);
    return { path: p, name: path.basename(p), files };
  });

  ipcMain.handle("get-tags", async (_e, paths) => {
    const out = {};
    if (!Array.isArray(paths)) return out;
    for (const p of paths.slice(0, 3000)) {
      if (typeof p !== "string" || !isAllowed(p)) continue;
      const tags = await getTagsFor(p);
      if (tags) out[p] = tags;
    }
    return out;
  });

  ipcMain.handle("open-folder", async (_e, p) => {
    if (typeof p !== "string") return;
    shell.openPath(path.dirname(p));
  });

  /* ---- мини-плеер ---- */
  ipcMain.handle("mini-open", () => {
    createMini();
    const m = getMainWindow();
    if (m && !m.isDestroyed()) m.hide();
  });

  ipcMain.on("mini-command", (_e, cmd) => {
    if (cmd === "open-full") {
      if (miniWin && !miniWin.isDestroyed()) miniWin.close();
      const m = getMainWindow();
      if (m && !m.isDestroyed()) {
        m.show();
        m.focus();
      }
      return;
    }
    const m = getMainWindow();
    if (m && !m.isDestroyed()) m.webContents.send("renderer-command", cmd);
  });

  ipcMain.on("mini-state", (_e, state) => {
    if (miniWin && !miniWin.isDestroyed()) miniWin.webContents.send("mini-state", state);
  });

  /* ---- кастомный titlebar ---- */
  ipcMain.on("window-control", (_e, action) => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    if (!win || win === miniWin) return;
    if (action === "minimize") win.minimize();
    else if (action === "maximize") {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === "close") win.close();
  });

  ipcMain.handle("window-is-maximized", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return win ? win.isMaximized() : false;
  });
}

/* ---------- мини-плеер ---------- */
let miniWin = null;

function getMainWindow() {
  return BrowserWindow.getAllWindows().find((w) => w !== miniWin) || BrowserWindow.getAllWindows()[0];
}

function createMini() {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.show();
    return miniWin;
  }
  miniWin = new BrowserWindow({
    width: 400,
    height: 150,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#0a0d14",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const wa = screen.getPrimaryDisplay().workArea;
  miniWin.setPosition(wa.x + wa.width - 420, wa.y + wa.height - 170);

  const distIndex = path.join(__dirname, "dist", "index.html");
  miniWin.loadFile(distIndex, { query: { mini: "1" } }).catch(() => {
    miniWin.loadURL("http://localhost:5173/?mini=1");
  });
  miniWin.once("ready-to-show", () => miniWin.show());
  miniWin.on("closed", () => {
    miniWin = null;
    // если главное окно скрыто — вернуть его, иначе приложение «потеряется»
    const m = getMainWindow();
    if (m && !m.isDestroyed() && !m.isVisible()) m.show();
  });
  return miniWin;
}

function createWindow() {
  // Размеры адаптируем к рабочей области монитора:
  // при системном масштабе Windows (125%/150%) окно не должно вылезать за экран
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1280, Math.max(940, wa.width - 40));
  const height = Math.min(840, Math.max(600, wa.height - 40));

  const win = new BrowserWindow({
    width,
    height,
    minWidth: 720,
    minHeight: 540,
    frame: false, // свой titlebar в стиле приложения
    backgroundColor: "#0a0d14",
    autoHideMenuBar: true,
    title: "Волна",
    icon: path.join(__dirname, "dist", "favicon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.on("maximize", () => win.webContents.send("window-state", true));
  win.on("unmaximize", () => win.webContents.send("window-state", false));

  const distIndex = path.join(__dirname, "dist", "index.html");
  const devUrl = process.env.VITE_DEV_SERVER_URL || "http://localhost:5173";
  win.loadFile(distIndex).catch(() => win.loadURL(devUrl));

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  loadRoots();
  registerProtocol();
  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
