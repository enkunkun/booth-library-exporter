// ==UserScript==
// @name         BOOTH Library Exporter (PNG/JPG fallback + multi-files)
// @namespace    https://github.com/enkunkun/booth-library-exporter
// @version      0.4.0
// @description  BOOTHのライブラリ＆ギフトを巡回収集しJSON出力。画像はPNG優先で存在確認し、404ならJPG/JPEG/元URLへ自動フォールバック。複数ファイル抽出対応。
// @match        https://accounts.booth.pm/library*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @connect      booth.pximg.net
// @run-at       document-idle
// @homepageURL  https://github.com/enkunkun/booth-library-exporter
// @supportURL   https://github.com/enkunkun/booth-library-exporter/issues
// @updateURL    https://raw.githubusercontent.com/enkunkun/booth-library-exporter/main/userscript/booth-library-exporter.user.js
// @downloadURL  https://raw.githubusercontent.com/enkunkun/booth-library-exporter/main/userscript/booth-library-exporter.user.js
// @license      MIT
// ==/UserScript==

(() => {
  const STORAGE_ITEMS      = "booth_items_v4";
  const STORAGE_RUNNING    = "booth_running_v4";
  const STORAGE_SECTION    = "booth_section_v4";
  const STORAGE_STARTED_AT = "booth_started_at_v4";

  const RESOLVE_CONCURRENCY = 6;

  function toBoothOriginalWithExt(input, ext) {
    if (!input) return input;
    try {
      const u = new URL(input);
      if (!/\.pximg\.net$/i.test(u.hostname)) return input;
      let parts = u.pathname.split("/").filter(Boolean);
      if (parts[0] === "c" && parts.length >= 2) parts = parts.slice(2);
      let last = parts[parts.length - 1] || "";
      last = last.replace(
        /(^[^/]+?)(?:_[^/.]+)?\.(?:jpe?g|png|gif|webp)(?:\?.*)?$/i,
        `$1.${ext}`
      );
      parts[parts.length - 1] = last;
      return `${u.protocol}//${u.host}/${parts.join("/")}`;
    } catch {
      return input;
    }
  }

  function buildImageCandidates(input) {
    const list = [
      toBoothOriginalWithExt(input, "png"),
      toBoothOriginalWithExt(input, "PNG"),
      toBoothOriginalWithExt(input, "jpg"),
      toBoothOriginalWithExt(input, "JPG"),
      toBoothOriginalWithExt(input, "jpeg"),
      toBoothOriginalWithExt(input, "JPEG"),
      input,
    ];
    const uniq = [];
    for (const u of list) if (u && !uniq.includes(u)) uniq.push(u);
    return uniq;
  }

  function urlExists(url, timeout = 9000) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "HEAD",
        url,
        timeout,
        onload: (res) => {
          if (res.status >= 200 && res.status < 300) return resolve(true);
          if (res.status === 404) return resolve(false);
          return getProbe();
        },
        onerror: () => getProbe(),
        ontimeout: () => getProbe(),
      });
      function getProbe() {
        GM_xmlhttpRequest({
          method: "GET",
          url,
          headers: { Range: "bytes=0-0" },
          timeout,
          onload: (res) => resolve(res.status >= 200 && res.status < 300),
          onerror: () => resolve(false),
          ontimeout: () => resolve(false),
        });
      }
    });
  }

  const resolveCache = new Map();
  async function resolveImageUrlPreferPng(inputUrl) {
    if (!inputUrl) return inputUrl;
    if (resolveCache.has(inputUrl)) return resolveCache.get(inputUrl);
    const p = (async () => {
      const candidates = buildImageCandidates(inputUrl);
      for (const u of candidates) {
        if (await urlExists(u)) return u;
      }
      return inputUrl;
    })();
    resolveCache.set(inputUrl, p);
    return p;
  }

  async function mapLimit(arr, limit, mapper) {
    const ret = new Array(arr.length);
    let i = 0;
    const workers = Array(Math.min(limit, arr.length)).fill(0).map(async () => {
      while (true) {
        const idx = i++;
        if (idx >= arr.length) break;
        ret[idx] = await mapper(arr[idx], idx);
      }
    });
    await Promise.all(workers);
    return ret;
  }

  const text = (el) => (el?.textContent || "").trim();
  const isGifts = location.pathname.includes("/library/gifts");
  const urlObj = new URL(location.href);
  const nowPage = Number(urlObj.searchParams.get("page") || 1);

  function uniqueMerge(prev, items) {
    const map = new Map((prev || []).map((x) => [x.url || `${x.title}|${x.booth_url}`, x]));
    for (const it of items) {
      const key = it.url || `${it.title}|${it.booth_url}`;
      map.set(key, it);
    }
    return Array.from(map.values());
  }

  function getStoredItems() {
    try { return JSON.parse(GM_getValue(STORAGE_ITEMS, "[]")); } catch { return []; }
  }
  function setStoredItems(arr) {
    GM_setValue(STORAGE_ITEMS, JSON.stringify(arr || []));
  }
  function appendItems(newOnes) {
    const merged = uniqueMerge(getStoredItems(), newOnes);
    setStoredItems(merged);
    console.log(`[BOOTH] +${newOnes.length} collected (total ${merged.length})`);
  }

  function getLastPageNumber() {
    const links = Array.from(document.querySelectorAll('a[href*="page="]'));
    const nums = links.map(a => {
      try { return Number(new URL(a.href, location.href).searchParams.get("page") || 0); }
      catch { return 0; }
    });
    const max = Math.max(0, ...nums);
    return max || 1;
  }

  function nextPageUrl() {
    const last = getLastPageNumber();
    if (nowPage < last) {
      const next = new URL(location.href);
      next.searchParams.set("page", String(nowPage + 1));
      return next.toString();
    }
    return null;
  }

  function jitterDelay(base = 500, spread = 500) {
    return base + Math.floor(Math.random() * spread);
  }

  function downloadJSON(filename, data) {
    const json = JSON.stringify(data, null, 2);
    if (typeof GM_download === "function") {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      GM_download({
        url,
        name: filename,
        saveAs: true,
        onload: () => URL.revokeObjectURL(url),
      });
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      URL.revokeObjectURL(a.href);
      a.remove();
    }
  }

  function collectFromPageRaw() {
    const out = [];
    const thumbs = document.querySelectorAll("img.l-library-item-thumbnail");
    const seen = new Set();

    thumbs.forEach((img) => {
      const wrapper = img.closest("div.mb-16.bg-white");
      if (!wrapper || seen.has(wrapper)) return;
      seen.add(wrapper);

      const header = wrapper.querySelector(
        'div.flex.gap-8.desktop\\:gap-16.border-b.border-border300.pb-16'
      );

      const anchorItem = header?.querySelector('a[href*="/items/"]');
      const url = anchorItem?.href || null;
      const cover_url_raw = img.src || null;

      const title =
        text(header?.querySelector(".text-text-default")) ||
        text(header?.querySelector(".typography-16")) || "";

      const boothAnchor = header?.querySelector(
        'a.no-underline[href^="https://"][href*=".booth.pm/"]:not([href*="/items/"]):not([href*="/downloadables/"])'
      );
      const booth_url = boothAnchor?.href || null;
      const booth_name =
        text(boothAnchor?.querySelector(".typography-14")) ||
        boothAnchor?.querySelector("img")?.alt || "";

      const booth_avatar_url_raw = boothAnchor?.querySelector("img")?.src || null;

      // 複数ファイル（全件）
      let files = Array.from(
        wrapper.querySelectorAll(".min-w-0.break-words.whitespace-pre-line .typography-14")
      ).map((n) => text(n)).filter(Boolean);

      if (files.length === 0) {
        const boxes = wrapper.querySelectorAll(
          '.min-w-0.break-words.whitespace-pre-line, div.min-w-0'
        );
        files = Array.from(boxes)
          .flatMap((box) => (box.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean));
      }

      out.push({
        title, url, booth_name, booth_url, files,
        cover_url: cover_url_raw,
        booth_avatar_url: booth_avatar_url_raw,
      });
    });

    return out;
  }

  async function resolveImagesForItems(items) {
    return mapLimit(items, RESOLVE_CONCURRENCY, async (it) => {
      const [cover, avatar] = await Promise.all([
        resolveImageUrlPreferPng(it.cover_url),
        resolveImageUrlPreferPng(it.booth_avatar_url),
      ]);
      return { ...it, cover_url: cover, booth_avatar_url: avatar };
    });
  }

  async function step() {
    if (!GM_getValue(STORAGE_RUNNING, false)) {
      console.log("[BOOTH] (idle) not running");
      return;
    }

    const raw = collectFromPageRaw();
    const resolved = await resolveImagesForItems(raw);
    appendItems(resolved);

    const next = nextPageUrl();
    if (next) {
      console.log(`[BOOTH] Next page → ${next}`);
      setTimeout(() => (location.href = next), jitterDelay());
      return;
    }

    if (!isGifts) {
      const giftsUrl = "https://accounts.booth.pm/library/gifts";
      GM_setValue(STORAGE_SECTION, "gifts");
      console.log("[BOOTH] Library done. Move to Gifts →", giftsUrl);
      setTimeout(() => (location.href = giftsUrl), jitterDelay());
      return;
    }

    const data = getStoredItems();
    const startedAt = GM_getValue(STORAGE_STARTED_AT, new Date().toISOString().slice(0,10));
    const filename = `booth_library_${startedAt}.json`;
    console.log(`[BOOTH] Done. Export ${data.length} items → ${filename}`);
    downloadJSON(filename, data);

    GM_setValue(STORAGE_RUNNING, false);
    GM_setValue(STORAGE_SECTION, "");
  }

  GM_registerMenuCommand("BOOTH: 収集開始（ここから）", () => {
    setStoredItems([]);
    GM_setValue(STORAGE_RUNNING, true);
    GM_setValue(STORAGE_SECTION, location.pathname.includes("/gifts") ? "gifts" : "library");
    GM_setValue(STORAGE_STARTED_AT, new Date().toISOString().slice(0,10));
    step();
  });

  GM_registerMenuCommand("BOOTH: 一時停止", () => {
    GM_setValue(STORAGE_RUNNING, false);
    console.log("[BOOTH] paused");
  });

  GM_registerMenuCommand("BOOTH: いまエクスポート", () => {
    const data = getStoredItems();
    const filename = `booth_library_${new Date().toISOString().slice(0,10)}.json`;
    downloadJSON(filename, data);
  });

  GM_registerMenuCommand("BOOTH: 収集データを消去", () => {
    setStoredItems([]);
    console.log("[BOOTH] cleared items");
  });

  if (GM_getValue(STORAGE_RUNNING, false)) {
    step();
  }
})();
