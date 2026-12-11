(() => {
  const KEY = 'jammasjid.digital.v2.settings';
  const DB = 'JamMasjidMediaV2';
  const STORE = 'photos';
  const baseNames = ['Subuh', 'Syuruq', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya'];

  const defaults = {
    displayMode: 'background',
    infoSlideDuration: 12,
    mosque: 'Masjid Nurul Himmah',
    location: 'Surabaya, Jawa Timur',
    scheduleMode: 'auto', // 'auto' (koordinat) | 'manual'
    latitude: -7.2575,
    longitude: 112.7521,
    timezone: 7,
    locationAuto: true, // true = koordinat & zona waktu dideteksi otomatis dari perangkat
    locationSource: '',
    hijriOffset: 0,
    fridayMode: 'auto',
    times: ['04:05', '05:23', '11:44', '15:07', '17:57', '19:11'],
    iq: ['15', '0', '10', '10', '5', '10'],
    offsets: ['2', '0', '2', '2', '2', '2'], // ihtiyat +2 menit
    kasAwal: 12500000,
    kasMasuk: 2350000,
    kasKeluar: 850000,
    kasNote: 'Infaq Jumat & Kotak Amal Masjid',
    jumatKhatib: 'Ustadz H. Ahmad Fauzi, Lc.',
    jumatImam: 'Ustadz Muhammad Ridwan',
    jumatMuadzin: 'Bapak Sutrisno',
    jumatTema: 'Memakmurkan Masjid sebagai Pusat Peradaban Umat',
    announcement: '1. Kajian Rutin Ahad Ba\'da Subuh bersama Ustadz Ahmad.\n2. Mari jaga kebersihan dan ketertiban lingkungan masjid.',
    report: 'Program Santunan Anak Yatim & Dhuafa akan dilaksanakan pada hari Ahad pekan depan pukul 09.00 WIB.',
    message: 'Selamat datang di masjid kami • Harap matikan atau senyapkan nada dering ponsel saat memasuki area salat • Luruskan dan rapatkan shaf.',
    youtube: '',
    backgroundUrl: '',
    slideDuration: 15,
    photoIds: [],
    serverPhotos: [],
    logo: '',
    barangTinggal: '',
    barangInfo: '',
    kehilanganList: '',
    kehilanganInfo: '',
    pengajianTanggal: '',
    pengajianJam: '',
    pengajianPenceramah: '',
    pengajianTema: '',
    pengajianFoto: '',
    updatedAt: 0
  };

  const getSettings = () => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    } catch (e) {
      return { ...defaults };
    }
  };

  let cfg = getSettings();
  let photoUrls = [];
  let bgSlide = 0;
  let bgTimer = null;
  let infoSlide = 0;
  let infoTimer = null;
  let autoCycleStep = 0;
  let autoTimer = null;
  let iqomahEndTimestamp = 0;
  let iqomahPrayerName = '';
  let lastTriggeredMinute = '';
  let lastSyncedUpdatedAt = -1;

  const el = (id) => document.getElementById(id);
  const rupiah = (n) => 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const defaultLogoHtml = document.querySelector('.mosque-logo')?.innerHTML || '';
  // Helper anti-kedip: hanya sentuh DOM bila isinya benar-benar berubah
  const setText = (id, v) => { const n = el(id); if (n && n.textContent !== v) n.textContent = v; };
  const setHtml = (id, v) => { const n = el(id); if (n && n.__html !== v) { n.__html = v; n.innerHTML = v; } };
  const stableSig = (o) => { try { return JSON.stringify(o); } catch (e) { return String(Math.random()); } };
  let lastDisplaySig = '';
  let lastPhotoSig = '';
  let lastTimesSig = '';
  let lastBgUrl = null;
  let locTimer = null;
  let locBusy = false;
  let lastLocTry = 0;

  // "Sekarang" menurut zona waktu masjid (WIB/WITA/WIT), walau jam zona perangkat TV salah
  function zoneNow() {
    const real = new Date();
    const tz = Number(cfg.timezone);
    if (!isFinite(tz)) return real;
    const shiftMin = tz * 60 + real.getTimezoneOffset(); // 0 bila zona perangkat sudah sama
    return shiftMin === 0 ? real : new Date(real.getTime() + shiftMin * 60000);
  }

  // Perubahan logo / foto penceramah yang belum disimpan (undefined = tidak diubah, '' = dihapus)
  let pendingLogo;
  let pendingFoto;

  function fileToDataUrl(file, maxSize, mime, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL(mime, quality));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function todayStr() {
    const d = zoneNow();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatTanggalPengajian(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
    if (!m) return '';
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
  }

  // --- SINKRONISASI DENGAN SERVER LOKAL NANOHTTPD ---
  function getPairingPin() {
    return localStorage.getItem('jammasjid.pairing.pin') || new URLSearchParams(location.search).get('pin') || '';
  }

  function apiHeaders() {
    const h = { 'Content-Type': 'application/json' };
    const pin = getPairingPin();
    if (pin) h['X-Pairing-Pin'] = pin;
    return h;
  }

  async function refreshNetworkPairingInfo() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.getNetworkInfo === 'function') {
        const info = JSON.parse(window.AndroidBridge.getNetworkInfo());
        if (info.pin) localStorage.setItem('jammasjid.pairing.pin', info.pin);
        if (el('pairingUrlDisplay')) {
          const urls = info.allRemoteUrls && info.allRemoteUrls.length ? info.allRemoteUrls.join('  atau  ') : info.remoteUrl;
          el('pairingUrlDisplay').textContent = urls || 'Hubungkan TV/HP ke Wi-Fi';
        }
        if (el('pairingPinDisplay')) {
          el('pairingPinDisplay').textContent = info.pin || '----';
        }
        return;
      }
    } catch (e) {}

    try {
      const res = await fetch('/api/config', { headers: apiHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (data.pairingPin) localStorage.setItem('jammasjid.pairing.pin', data.pairingPin);
        if (el('pairingPinDisplay')) el('pairingPinDisplay').textContent = data.pairingPin || '----';
        if (el('pairingUrlDisplay')) el('pairingUrlDisplay').textContent = `${location.origin}/remote`;
      }
    } catch (e) {}
  }

  async function pushSettingsToServer(payload) {
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const json = await res.json();
        if (json.config) {
          cfg = { ...cfg, ...json.config };
          lastSyncedUpdatedAt = cfg.updatedAt || Date.now();
          localStorage.setItem(KEY, JSON.stringify(cfg));
        }
      }
    } catch (e) {
      console.warn('Sync ke server lokal dilewati:', e);
    }
  }

  window.syncFromServer = async function(force = false) {
    try {
      const res = await fetch('/api/config?t=' + Date.now(), { headers: apiHeaders() });
      if (!res.ok) return;
      const remoteCfg = await res.json();
      if (remoteCfg.pairingPin) {
        localStorage.setItem('jammasjid.pairing.pin', remoteCfg.pairingPin);
      }
      const remoteUpdated = Number(remoteCfg.updatedAt || 0);
      if (force || remoteUpdated > lastSyncedUpdatedAt) {
        lastSyncedUpdatedAt = remoteUpdated;
        cfg = { ...cfg, ...remoteCfg };
        localStorage.setItem(KEY, JSON.stringify(cfg));
        renderSettings();
        await loadPhotos();
        // Panel admin yang sedang dibuka tidak dibuka ulang (menghindari layar berkedip / isian terhapus)
        if (force && !el('admin').hidden) {
          openAdminPanel(false);
        }
        if (cfg.locationAuto !== false) scheduleLocationDetect(3000);
      }
    } catch (e) {}
  };

  // --- PERHITUNGAN HISAB WAKTU SALAT OTOMATIS (KEMENAG RI: SUBUH 20°, ISYA 18°) ---
  function calculatePrayerTimes(dateObj, lat, lng, tz) {
    const D2R = Math.PI / 180;
    const R2D = 180 / Math.PI;
    const fixAngle = (a) => a - 360 * Math.floor(a / 360);
    const fixHour = (a) => a - 24 * Math.floor(a / 24);

    let year = dateObj.getFullYear();
    let month = dateObj.getMonth() + 1;
    const day = dateObj.getDate();
    if (month <= 2) {
      year -= 1;
      month += 12;
    }
    const A = Math.floor(year / 100);
    const B = 2 - A + Math.floor(A / 4);
    const jd = Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;

    const sunPosition = (jdVal) => {
      const D = jdVal - 2451545.0;
      const g = fixAngle(357.529 + 0.98560028 * D);
      const q = fixAngle(280.459 + 0.98564736 * D);
      const L = fixAngle(q + 1.915 * Math.sin(g * D2R) + 0.020 * Math.sin(2 * g * D2R));
      const e = 23.439 - 0.00000036 * D;
      const RA = fixAngle(Math.atan2(Math.cos(e * D2R) * Math.sin(L * D2R), Math.cos(L * D2R)) * R2D) / 15;
      const eqt = q / 15 - RA;
      const decl = Math.asin(Math.sin(e * D2R) * Math.sin(L * D2R)) * R2D;
      return { decl, eqt };
    };

    const midDay = (time) => {
      const eqt = sunPosition(jd + time).eqt;
      return fixHour(12 - eqt);
    };

    const sunAngleTime = (angle, time, isCCW) => {
      const decl = sunPosition(jd + time).decl;
      const noon = midDay(time);
      const num = -Math.sin(angle * D2R) - Math.sin(decl * D2R) * Math.sin(lat * D2R);
      const den = Math.cos(decl * D2R) * Math.cos(lat * D2R);
      const cosVal = Math.max(-1, Math.min(1, num / den));
      const t = (1 / 15) * (Math.acos(cosVal) * R2D);
      return noon + (isCCW ? -t : t);
    };

    const asrTime = (factor, time) => {
      const decl = sunPosition(jd + time).decl;
      const angle = -Math.atan(1 / (factor + Math.tan(Math.abs(lat - decl) * D2R))) * R2D;
      return sunAngleTime(angle, time, false);
    };

    const fajr = sunAngleTime(20, 5 / 24, true);
    const sunrise = sunAngleTime(0.833, 6 / 24, true);
    const dhuhr = midDay(12 / 24);
    const asr = asrTime(1, 13 / 24);
    const maghrib = sunAngleTime(0.833, 18 / 24, false);
    const isha = sunAngleTime(18, 18 / 24, false);

    const raw = [fajr, sunrise, dhuhr, asr, maghrib, isha];
    return raw.map((t) => {
      const local = fixHour(t + tz - lng / 15);
      const totalMins = Math.round(local * 60);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    });
  }

  // --- PENYIMPANAN & UPLOAD FOTO (SERVER LOKAL + INDEXEDDB CADANGAN) ---
  function dbOpen() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  function compressImageToDataUrl(file, maxWidth = 1280, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function saveGalleryFiles(files) {
    let savedCount = 0;
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      try {
        const dataUrl = await compressImageToDataUrl(f);
        // 1. Upload ke server NanoHTTPD agar tersimpan permanen di internal storage APK
        let uploadedToServer = false;
        try {
          const res = await fetch('/api/photos/upload', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ name: f.name, dataUrl })
          });
          if (res.ok) {
            const json = await res.json();
            if (json.photos) cfg.serverPhotos = json.photos;
            uploadedToServer = true;
          }
        } catch (e) {}

        // 2. Cadangan ke IndexedDB jika server belum merespons
        if (!uploadedToServer) {
          const db = await dbOpen();
          const id = 'p' + Date.now() + Math.random().toString(16).slice(2);
          await new Promise((res, rej) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put({ id, dataUrl });
            tx.oncomplete = res;
            tx.onerror = () => rej(tx.error);
          });
          db.close();
          cfg.photoIds.push(id);
        }
        savedCount++;
      } catch (err) {
        console.error('Gagal menyimpan gambar:', err);
      }
    }
    localStorage.setItem(KEY, JSON.stringify(cfg));
    await loadPhotos();
    return savedCount;
  }

  async function photoGet(id) {
    const db = await dbOpen();
    const item = await new Promise((res, rej) => {
      const r = db.transaction(STORE).objectStore(STORE).get(id);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    db.close();
    if (!item) return null;
    if (item.dataUrl) return item.dataUrl;
    if (item.blob) return URL.createObjectURL(item.blob);
    return null;
  }

  async function clearAllPhotos() {
    try {
      await fetch('/api/photos/delete', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ id: 'ALL' })
      });
    } catch (e) {}

    try {
      const db = await dbOpen();
      await new Promise((res) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = res;
        tx.onerror = res;
      });
      db.close();
    } catch (e) {}
    cfg.photoIds = [];
    cfg.serverPhotos = [];
    localStorage.setItem(KEY, JSON.stringify(cfg));
    await loadPhotos();
  }

  // --- DETEKSI LOKASI OTOMATIS (lintang, bujur, zona waktu) ---
  function guessTimezone(lat, lng) {
    // Indonesia (perkiraan batas bujur): WIB < 114,5°BT, WITA 114,5–126,5°BT, WIT >= 126,5°BT
    if (lat >= -11.5 && lat <= 6.5 && lng >= 94 && lng <= 141.5) {
      return lng < 114.5 ? 7 : lng < 126.5 ? 8 : 9;
    }
    const dev = -new Date().getTimezoneOffset() / 60;
    return dev ? dev : Math.max(-12, Math.min(14, Math.round(lng / 15)));
  }

  function withTimeout(promise, ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), ms);
      promise.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
    });
  }

  function validCoord(lat, lng) {
    return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  }

  async function locFromAndroid() {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.getLocation === 'function') {
        const r = JSON.parse(window.AndroidBridge.getLocation());
        if (r && r.ok && validCoord(r.lat, r.lng)) return { lat: r.lat, lng: r.lng, source: 'GPS/jaringan perangkat' };
      }
    } catch (e) {}
    return null;
  }

  function locFromBrowser() {
    if (!navigator.geolocation) return Promise.resolve(null);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve(validCoord(pos.coords.latitude, pos.coords.longitude)
          ? { lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'GPS' } : null),
        () => resolve(null),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 3600000 }
      );
    });
  }

  async function locFromIp() {
    const tryFetch = async (url, pick) => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = setTimeout(() => ctrl && ctrl.abort(), 7000);
      try {
        const res = await fetch(url, ctrl ? { signal: ctrl.signal } : {});
        const j = await res.json();
        const r = pick(j);
        return r && validCoord(r.lat, r.lng) ? { ...r, source: 'IP internet (perkiraan)' } : null;
      } catch (e) { return null; } finally { clearTimeout(t); }
    };
    return (
      (await tryFetch('https://ipwho.is/', (j) => j && j.success !== false ? { lat: Number(j.latitude), lng: Number(j.longitude) } : null)) ||
      (await tryFetch('https://ipapi.co/json/', (j) => j ? { lat: Number(j.latitude), lng: Number(j.longitude) } : null))
    );
  }

  // Urutan: GPS/jaringan Android -> GPS browser -> IP internet (hanya bila belum pernah dapat GPS)
  async function findLocation(allowIp) {
    let r = await locFromAndroid();
    if (!r) r = await withTimeout(locFromBrowser(), 9000);
    if (!r && (allowIp || !cfg.locationSource)) r = await locFromIp();
    if (!r) return null;
    return {
      lat: Number(r.lat.toFixed(5)),
      lng: Number(r.lng.toFixed(5)),
      tz: guessTimezone(r.lat, r.lng),
      source: r.source
    };
  }

  async function detectLocation(manual) {
    if (locBusy) return;
    if (cfg.locationAuto === false || cfg.scheduleMode === 'manual') return;
    if (!manual && Date.now() - lastLocTry < 60000) return;
    lastLocTry = Date.now();
    locBusy = true;
    try {
      // IP hanya dipakai jika belum pernah ada fix GPS; jangan menimpa lokasi GPS yang akurat
      const found = await findLocation(!cfg.locationSource || cfg.locationSource.indexOf('IP') === 0);
      if (!found) return;
      if (found.source.indexOf('IP') === 0 && cfg.locationSource && cfg.locationSource.indexOf('IP') !== 0) return;
      const moved = Math.abs(found.lat - Number(cfg.latitude)) > 0.02 || Math.abs(found.lng - Number(cfg.longitude)) > 0.02;
      const tzChanged = Number(cfg.timezone) !== found.tz;
      const srcChanged = cfg.locationSource !== found.source;
      if (!moved && !tzChanged && !srcChanged) return;
      cfg = { ...cfg, latitude: found.lat, longitude: found.lng, timezone: found.tz, locationSource: found.source };
      localStorage.setItem(KEY, JSON.stringify(cfg));
      renderTimes();
      tick();
      await pushSettingsToServer({ latitude: found.lat, longitude: found.lng, timezone: found.tz, locationSource: found.source });
    } finally {
      locBusy = false;
    }
  }

  function scheduleLocationDetect(delay) {
    if (locTimer) clearTimeout(locTimer);
    locTimer = setTimeout(() => detectLocation(false), delay || 0);
  }
  window.detectLocation = (manual) => detectLocation(manual !== false ? true : false);

  // --- JAM ANALOG ---
  function buildAnalogDial() {
    const ticksWrap = el('dialTicks');
    const numsWrap = el('dialNumbers');
    if (!ticksWrap || !numsWrap) return;

    let ticksHtml = '';
    for (let i = 0; i < 60; i++) {
      const isMajor = i % 5 === 0;
      ticksHtml += `<div class="dial-tick ${isMajor ? 'major' : ''}" style="transform: rotate(${i * 6}deg)"></div>`;
    }
    ticksWrap.innerHTML = ticksHtml;

    let numsHtml = '';
    for (let n = 1; n <= 12; n++) {
      const angle = (n * 30 - 90) * (Math.PI / 180);
      const r = 36;
      const x = 50 + r * Math.cos(angle);
      const y = 50 + r * Math.sin(angle);
      numsHtml += `<span class="dial-num" style="left:${x}%;top:${y}%">${n}</span>`;
    }
    numsWrap.innerHTML = numsHtml;
  }

  // --- KALENDER HIJRIAH ---
  function getHijriDate(dateObj, offsetDays = 0) {
    try {
      const shifted = new Date(dateObj.getTime() + Number(offsetDays || 0) * 86400000);
      const formatted = new Intl.DateTimeFormat('id-ID-u-ca-islamic-umalqura', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }).format(shifted);
      return formatted.replace('AH', 'H');
    } catch (e) {
      return '';
    }
  }

  // --- WAKTU SALAT AKTIF ---
  function getPrayerLabels(now = zoneNow()) {
    const isFriday = now.getDay() === 5;
    return baseNames.map((name, idx) => {
      if (idx === 2) {
        if (cfg.fridayMode === 'always_jumuah') return "Jumu'ah";
        if (cfg.fridayMode === 'always_dzuhur') return 'Dzuhur';
        return isFriday ? "Jumu'ah" : 'Dzuhur';
      }
      return name;
    });
  }

  function timeToMinutes(t) {
    const [h, m] = (t || '00:00').split(':').map(Number);
    return h * 60 + m;
  }

  function adjust(t, offset) {
    const n = (timeToMinutes(t) + Number(offset || 0) + 1440) % 1440;
    return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  }

  function effectiveTimes(now = zoneNow()) {
    let base = cfg.times;
    if (cfg.scheduleMode === 'auto' && !isNaN(Number(cfg.latitude)) && !isNaN(Number(cfg.longitude))) {
      base = calculatePrayerTimes(now, Number(cfg.latitude), Number(cfg.longitude), Number(cfg.timezone || 7));
    }
    return base.map((t, i) => adjust(t, cfg.offsets?.[i] || 0));
  }

  function renderTimes(now = zoneNow()) {
    const times = effectiveTimes(now);
    const labels = getPrayerLabels(now);
    const sig = stableSig([labels, times]);
    if (el('times') && (sig !== lastTimesSig || !el('times').children.length)) {
      lastTimesSig = sig;
      el('times').innerHTML = labels
        .map(
          (n, i) =>
            `<div class="prayer-card" data-prayer="${i}">
              <div class="name">${n}</div>
              <div class="time">${times[i]}</div>
            </div>`
        )
        .join('');
    }
  }

  // --- SLIDE INFORMASI ---
  function getInfoSlides() {
    const slides = [];
    const saldoAkhir = (Number(cfg.kasAwal) || 0) + (Number(cfg.kasMasuk) || 0) - (Number(cfg.kasKeluar) || 0);

    slides.push({
      badge: 'LAPORAN KEUANGAN / KAS MASJID',
      html: `
        <div class="kas-grid">
          <div class="kas-item"><span class="lbl">Saldo Awal</span><span class="val">${rupiah(cfg.kasAwal)}</span></div>
          <div class="kas-item"><span class="lbl">Pemasukan Pekan Ini</span><span class="val" style="color:#7ef59b">+ ${rupiah(cfg.kasMasuk)}</span></div>
          <div class="kas-item"><span class="lbl">Pengeluaran Pekan Ini</span><span class="val" style="color:#ff9494">- ${rupiah(cfg.kasKeluar)}</span></div>
          <div class="kas-item saldo"><span class="lbl">Saldo Akhir Kas Masjid</span><span class="val">${rupiah(saldoAkhir)}</span></div>
        </div>
        ${cfg.kasNote ? `<p style="margin-top:14px;font-size:0.8em;color:#d6e9ff;">Keterangan: ${cfg.kasNote}</p>` : ''}
      `
    });

    slides.push({
      badge: 'PETUGAS SALAT JUMAT PEKAN INI',
      html: `
        <div class="jumat-list">
          <div class="jumat-box"><small>Khatib</small><strong>${cfg.jumatKhatib || '-'}</strong></div>
          <div class="jumat-box"><small>Imam</small><strong>${cfg.jumatImam || '-'}</strong></div>
          <div class="jumat-box"><small>Muadzin / Bilal</small><strong>${cfg.jumatMuadzin || '-'}</strong></div>
        </div>
        ${cfg.jumatTema ? `<div class="jumat-box" style="margin-top:8px"><small>Tema Khutbah</small><strong>${cfg.jumatTema}</strong></div>` : ''}
      `
    });

    // Slide Pengajian: otomatis disembunyikan jika tanggalnya sudah lewat
    const pjExpired = cfg.pengajianTanggal && cfg.pengajianTanggal < todayStr();
    if ((cfg.pengajianPenceramah || cfg.pengajianTema) && !pjExpired) {
      const tgl = formatTanggalPengajian(cfg.pengajianTanggal);
      const meta = [tgl ? `📅 ${esc(tgl)}` : '', cfg.pengajianJam ? `🕒 ${esc(cfg.pengajianJam)}` : ''].filter(Boolean).join(' &nbsp;•&nbsp; ');
      slides.push({
        badge: 'JADWAL PENGAJIAN',
        html: `
          <div class="pengajian-wrap">
            <div class="pengajian-foto">${cfg.pengajianFoto ? `<img src="${esc(cfg.pengajianFoto)}" alt="Penceramah">` : '<span>👤</span>'}</div>
            <div class="pengajian-info">
              <small>Penceramah</small>
              <strong>${esc(cfg.pengajianPenceramah) || '-'}</strong>
              ${meta ? `<div class="pj-meta">${meta}</div>` : ''}
              ${cfg.pengajianTema ? `<div class="pj-tema"><small>Tema</small>${esc(cfg.pengajianTema)}</div>` : ''}
            </div>
          </div>
        `
      });
    }

    // Slide Barang Ketinggalan
    const barangList = String(cfg.barangTinggal || '').split('\n').map((x) => x.trim()).filter(Boolean);
    if (barangList.length) {
      slides.push({
        badge: 'BARANG KETINGGALAN',
        html: `
          <div class="barang-wrap">
            <ul class="barang-list">${barangList.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
            ${cfg.barangInfo ? `<div class="barang-info">ℹ️ ${esc(cfg.barangInfo)}</div>` : ''}
          </div>
        `
      });
    }

    // Slide Barang Kehilangan (jamaah mencari barang)
    const kehilanganItems = String(cfg.kehilanganList || '').split('\n').map((x) => x.trim()).filter(Boolean);
    if (kehilanganItems.length) {
      slides.push({
        badge: 'BARANG KEHILANGAN',
        html: `
          <div class="barang-wrap kehilangan">
            <div class="barang-info">Jamaah kehilangan barang berikut. Mohon info jika menemukan.</div>
            <ul class="barang-list">${kehilanganItems.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
            ${cfg.kehilanganInfo ? `<div class="barang-info">📞 ${esc(cfg.kehilanganInfo)}</div>` : ''}
          </div>
        `
      });
    }

    if (cfg.announcement && cfg.announcement.trim()) {
      slides.push({
        badge: 'PENGUMUMAN MASJID',
        html: `<div style="white-space:pre-wrap">${cfg.announcement}</div>`
      });
    }

    if (cfg.report && cfg.report.trim()) {
      slides.push({
        badge: 'LAPORAN & AGENDA KEGIATAN',
        html: `<div style="white-space:pre-wrap">${cfg.report}</div>`
      });
    }

    return slides;
  }

  function renderCurrentInfoSlide() {
    const slides = getInfoSlides();
    if (!slides.length) return;
    infoSlide = infoSlide % slides.length;
    const current = slides[infoSlide];

    setText('slideBadge', current.badge);
    setHtml('slideContent', current.html);
    setHtml('slideDots', slides
      .map((_, idx) => `<span class="${idx === infoSlide ? 'active' : ''}"></span>`)
      .join(''));
  }

  function startInfoSlider() {
    if (infoTimer) clearInterval(infoTimer);
    renderCurrentInfoSlide();
    const dur = Math.max(5, Number(cfg.infoSlideDuration) || 12) * 1000;
    infoTimer = setInterval(() => {
      infoSlide++;
      renderCurrentInfoSlide();
    }, dur);
  }

  // --- YOUTUBE EMBED ---
  function youtubeEmbed(url) {
    try {
      const u = new URL(url);
      let id = '';
      if (u.hostname.includes('youtu.be')) {
        id = u.pathname.slice(1);
      } else if (u.hostname.includes('youtube.com')) {
        id = u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop();
      }
      if (!id) return '';
      return `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&mute=0&rel=0`;
    } catch (e) {
      return '';
    }
  }

  function isYoutubeLink(url) {
    return /youtube\.com|youtu\.be/i.test(url || '');
  }

  function applyStageMode(modeOverride) {
    const mode = modeOverride || cfg.displayMode || 'background';
    const infoStage = el('infoStage');
    const ytStage = el('youtubeStage');
    const ytFrame = el('youtube');

    const setHidden = (node, v) => { if (node.hidden !== v) node.hidden = v; };
    const clearYt = () => { if (ytFrame.getAttribute('src')) ytFrame.removeAttribute('src'); };
    if (mode === 'youtube' && (cfg.youtube || '').trim()) {
      setHidden(infoStage, true);
      setHidden(ytStage, false);
      const embedUrl = youtubeEmbed(cfg.youtube);
      if (ytFrame.getAttribute('src') !== embedUrl) ytFrame.src = embedUrl;
    } else if (mode === 'info') {
      setHidden(ytStage, true);
      clearYt();
      setHidden(infoStage, false);
      startInfoSlider();
    } else {
      setHidden(infoStage, true);
      setHidden(ytStage, true);
      clearYt();
    }
  }

  function setupDisplayMode() {
    const sig = stableSig([cfg.displayMode, cfg.youtube, cfg.slideDuration, cfg.infoSlideDuration]);
    if (sig === lastDisplaySig) {
      // Konfigurasi tampilan sama: cukup segarkan isi slide, tanpa mengulang siklus
      if (!el('infoStage').hidden) renderCurrentInfoSlide();
      return;
    }
    lastDisplaySig = sig;
    if (autoTimer) clearInterval(autoTimer);
    if (cfg.displayMode === 'auto') {
      const modes = ['background', 'info'];
      if (cfg.youtube && cfg.youtube.trim()) modes.push('youtube');
      autoCycleStep = 0;
      applyStageMode(modes[0]);
      autoTimer = setInterval(() => {
        autoCycleStep = (autoCycleStep + 1) % modes.length;
        applyStageMode(modes[autoCycleStep]);
      }, Math.max(15, Number(cfg.slideDuration) || 15) * 1000);
    } else {
      applyStageMode(cfg.displayMode);
    }
  }

  // --- SLIDESHOW BACKGROUND ---
  function setBg(url) {
    if (!el('background')) return;
    if (url === lastBgUrl) return; // foto sama: jangan disentuh (anti kedip)
    const apply = () => {
      lastBgUrl = url;
      el('background').style.backgroundImage = url
        ? `url("${url.replaceAll('"', '')}")`
        : 'linear-gradient(135deg, #0d3b66 0%, #1d5b96 50%, #092642 100%)';
    };
    if (!url) { apply(); return; }
    // Muat gambar dulu di memori, baru dipasang -> tidak ada layar kosong saat ganti foto
    const img = new Image();
    img.onload = apply;
    img.onerror = apply;
    img.src = url;
  }

  async function loadPhotos() {
    photoUrls = [];
    // 1. Foto dari server lokal NanoHTTPD (termasuk yang diupload dari HP remote)
    if (Array.isArray(cfg.serverPhotos)) {
      for (const p of cfg.serverPhotos) {
        if (p && p.url) photoUrls.push(p.url);
      }
    }
    // 2. Foto dari IndexedDB lokal WebView
    for (const id of cfg.photoIds || []) {
      const src = await photoGet(id);
      if (src) photoUrls.push(src);
    }
    const sig = stableSig([photoUrls.map((u) => u.split('?')[0]), cfg.backgroundUrl, cfg.slideDuration]);
    if (sig !== lastPhotoSig) {
      lastPhotoSig = sig;
      startBgSlide();
    }
  }

  function startBgSlide() {
    if (bgTimer) clearInterval(bgTimer);
    const sources = [...(photoUrls || [])];
    if (cfg.backgroundUrl && !isYoutubeLink(cfg.backgroundUrl)) {
      sources.push(cfg.backgroundUrl);
    }
    if (!sources.length) {
      setBg('');
      return;
    }
    bgSlide = bgSlide % sources.length;
    setBg(sources[bgSlide]);
    if (sources.length > 1) {
      bgTimer = setInterval(() => {
        bgSlide = (bgSlide + 1) % sources.length;
        setBg(sources[bgSlide]);
      }, Math.max(5, Number(cfg.slideDuration) || 15) * 1000);
    }
  }

  // --- DETAK JAM REAL-TIME ---
  function tick() {
    const now = zoneNow();

    const sec = now.getSeconds();
    const min = now.getMinutes();
    const hr = now.getHours() % 12;
    if (el('secondHand')) el('secondHand').style.transform = `rotate(${sec * 6}deg)`;
    if (el('minuteHand')) el('minuteHand').style.transform = `rotate(${min * 6 + sec * 0.1}deg)`;
    if (el('hourHand')) el('hourHand').style.transform = `rotate(${hr * 30 + min * 0.5}deg)`;

    const masehi = now.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const hijri = getHijriDate(now, cfg.hijriOffset);
    setText('dateBar', hijri ? `${masehi} / ${hijri}` : masehi);

    const times = effectiveTimes(now);
    const labels = getPrayerLabels(now);
    const currentMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let target = -1;
    let delta = Infinity;

    for (let i = 0; i < times.length; i++) {
      if (times[i] === currentHHMM && lastTriggeredMinute !== currentHHMM) {
        lastTriggeredMinute = currentHHMM;
        const iqMins = Number(cfg.iq?.[i] || 0);
        if (iqMins > 0 && i !== 1) {
          iqomahEndTimestamp = Date.now() + iqMins * 60 * 1000;
          iqomahPrayerName = labels[i];
        }
      }

      const m = timeToMinutes(times[i]);
      let d = m - currentMinutes;
      if (d < 0) d += 1440;
      if (d < delta) {
        delta = d;
        target = i;
      }
    }

    if (target >= 0) {
      setText('nextLabel', labels[target]);
      const totalSec = Math.floor(delta * 60);
      const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
      const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      setText('count', `-${hh}:${mm}:${ss}`);

      document.querySelectorAll('.prayer-card').forEach((card, idx) => {
        const nameEl = card.querySelector('.name');
        const timeEl = card.querySelector('.time');
        if (nameEl && nameEl.textContent !== labels[idx]) nameEl.textContent = labels[idx];
        if (timeEl && timeEl.textContent !== times[idx]) timeEl.textContent = times[idx];
        const shouldActive = idx === target;
        if (card.classList.contains('active') !== shouldActive) card.classList.toggle('active', shouldActive);
      });
    }

    const iqOverlay = el('iqomahOverlay');
    if (iqOverlay) {
      const remMs = iqomahEndTimestamp - Date.now();
      if (remMs > 0) {
        if (iqOverlay.hidden) iqOverlay.hidden = false;
        const remSec = Math.ceil(remMs / 1000);
        const im = String(Math.floor(remSec / 60)).padStart(2, '0');
        const is = String(remSec % 60).padStart(2, '0');
        setText('iqomahTitle', `MENUJU IQOMAH ${iqomahPrayerName.toUpperCase()}`);
        setText('iqomahTimer', `${im}:${is}`);
      } else {
        if (!iqOverlay.hidden) iqOverlay.hidden = true;
      }
    }
  }

  function renderSettings() {
    cfg = getSettings();
    setText('mosque', cfg.mosque);
    setText('locationText', cfg.location);
    setText('tickerText', cfg.message); // teks sama -> animasi berjalan tidak diulang
    const logoBox = document.querySelector('.mosque-logo');
    if (logoBox) {
      const logoHtml = cfg.logo ? `<img src="${esc(cfg.logo)}" alt="Logo">` : defaultLogoHtml;
      if (logoBox.__html !== logoHtml) { logoBox.__html = logoHtml; logoBox.innerHTML = logoHtml; }
    }
    renderTimes();
    setupDisplayMode();
  }

  function refreshAdminTimePreview() {
    const isAuto = el('scheduleMode').value === 'auto';
    const lat = Number(el('latitudeInput').value);
    const lng = Number(el('longitudeInput').value);
    const tz = Number(el('timezoneInput').value || 7);

    const calculated = isAuto && !isNaN(lat) && !isNaN(lng)
      ? calculatePrayerTimes(new Date(), lat, lng, tz)
      : cfg.times;

    baseNames.forEach((_, i) => {
      const inp = el(`time${i}`);
      if (!inp) return;
      if (isAuto) {
        inp.value = calculated[i] || '00:00';
        inp.readOnly = true;
        inp.style.background = '#eef3f8';
      } else {
        inp.readOnly = false;
        inp.style.background = '#fbfdff';
      }
    });
  }

  function totalSavedPhotoCount() {
    return (cfg.serverPhotos?.length || 0) + (cfg.photoIds?.length || 0);
  }

  // --- PANEL ADMIN ---
  function openAdminPanel(refreshNet = true) {
    el('screen').hidden = true;
    el('admin').hidden = false;
    if (refreshNet) refreshNetworkPairingInfo();

    el('displayMode').value = cfg.displayMode || 'background';
    el('infoSlideDuration').value = cfg.infoSlideDuration || 12;
    el('mosqueInput').value = cfg.mosque;
    el('location').value = cfg.location;
    el('scheduleMode').value = cfg.scheduleMode || 'auto';
    el('latitudeInput').value = cfg.latitude ?? -7.2575;
    el('longitudeInput').value = cfg.longitude ?? 112.7521;
    el('timezoneInput').value = cfg.timezone ?? 7;
    if (el('locationAuto')) el('locationAuto').checked = cfg.locationAuto !== false;
    el('hijriOffset').value = cfg.hijriOffset || 0;
    el('fridayMode').value = cfg.fridayMode || 'auto';
    el('backgroundUrl').value = cfg.backgroundUrl;
    el('slideDuration').value = cfg.slideDuration;
    el('youtubeUrl').value = cfg.youtube;

    el('kasAwal').value = cfg.kasAwal ?? 0;
    el('kasMasuk').value = cfg.kasMasuk ?? 0;
    el('kasKeluar').value = cfg.kasKeluar ?? 0;
    el('kasNote').value = cfg.kasNote || '';

    el('jumatKhatib').value = cfg.jumatKhatib || '';
    el('jumatImam').value = cfg.jumatImam || '';
    el('jumatMuadzin').value = cfg.jumatMuadzin || '';
    el('jumatTema').value = cfg.jumatTema || '';

    el('announcementInput').value = cfg.announcement;
    el('reportInput').value = cfg.report;
    el('message').value = cfg.message;

    pendingLogo = undefined;
    pendingFoto = undefined;
    el('pengajianTanggal').value = cfg.pengajianTanggal || '';
    el('pengajianJam').value = cfg.pengajianJam || '';
    el('pengajianPenceramah').value = cfg.pengajianPenceramah || '';
    el('pengajianTema').value = cfg.pengajianTema || '';
    el('barangTinggal').value = cfg.barangTinggal || '';
    el('barangInfo').value = cfg.barangInfo || '';
    el('kehilanganList').value = cfg.kehilanganList || '';
    el('kehilanganInfo').value = cfg.kehilanganInfo || '';
    updateLogoFotoPreview();

    const count = totalSavedPhotoCount();
    el('imageStatus').textContent = count
      ? `${count} foto lokal tersimpan di perangkat.`
      : 'Belum ada foto lokal tersimpan.';

    el('timeFields').innerHTML = baseNames
      .map((n, i) => `<label>${n}<input type="time" id="time${i}" value="${cfg.times[i] || '00:00'}"></label>`)
      .join('');

    el('iqFields').innerHTML = baseNames
      .map((n, i) => `<label>${n}<input type="number" min="0" max="60" id="iq${i}" value="${cfg.iq[i] || 0}" ${i === 1 ? 'disabled' : ''}></label>`)
      .join('');

    el('offFields').innerHTML = baseNames
      .map((n, i) => `<label>${n}<input type="number" min="-30" max="30" id="off${i}" value="${cfg.offsets[i] || 0}"></label>`)
      .join('');

    refreshAdminTimePreview();
  }

  function updateLogoFotoPreview() {
    const logo = pendingLogo !== undefined ? pendingLogo : cfg.logo;
    const foto = pendingFoto !== undefined ? pendingFoto : cfg.pengajianFoto;
    const lp = el('logoPreview');
    const fp = el('fotoPreview');
    if (lp) lp.innerHTML = logo ? `<img src="${esc(logo)}" alt="Logo">` : defaultLogoHtml;
    if (fp) fp.innerHTML = foto ? `<img src="${esc(foto)}" alt="Foto penceramah">` : '<span>Belum ada foto</span>';
  }

  function closeAdminPanel() {
    el('admin').hidden = true;
    el('screen').hidden = false;
    renderSettings();
  }

  function initAdminEvents() {
    if (!el('admin')) return;

    const isAdminUrl =
      location.pathname.endsWith('/admin') ||
      location.pathname.endsWith('/admin/') ||
      new URLSearchParams(location.search).has('admin');

    if (isAdminUrl) openAdminPanel();

    el('openAdminBtn')?.addEventListener('click', () => openAdminPanel(true));
    el('backToScreenBtn')?.addEventListener('click', closeAdminPanel);

    el('updatePinBtn')?.addEventListener('click', async () => {
      const rawPin = (el('newPairingPinInput')?.value || '').trim().replace(/\D/g, '');
      if (rawPin.length < 4) {
        el('pinUpdateStatus').textContent = 'Minimal 4 digit angka.';
        return;
      }
      await pushSettingsToServer({ newPairingPin: rawPin });
      localStorage.setItem('jammasjid.pairing.pin', rawPin);
      if (el('pairingPinDisplay')) el('pairingPinDisplay').textContent = rawPin;
      if (el('newPairingPinInput')) el('newPairingPinInput').value = '';
      el('pinUpdateStatus').textContent = 'PIN berhasil diubah!';
      setTimeout(() => { el('pinUpdateStatus').textContent = ''; }, 3000);
    });

    el('pickPhotoBtn')?.addEventListener('click', () => {
      const fileInp = el('backgroundFile');
      if (fileInp) {
        fileInp.value = '';
        fileInp.click();
      }
    });

    el('cityPreset')?.addEventListener('change', (e) => {
      if (!e.target.value) return;
      const [lat, lng, tz] = e.target.value.split(',');
      el('latitudeInput').value = lat;
      el('longitudeInput').value = lng;
      el('timezoneInput').value = tz;
      el('scheduleMode').value = 'auto';
      if (el('locationAuto')) el('locationAuto').checked = false;
      const cityName = e.target.options[e.target.selectedIndex].text.split(' (')[0];
      if (!el('location').value.trim()) el('location').value = cityName;
      el('gpsStatus').textContent = `Wilayah diatur ke ${cityName} (${lat}, ${lng})`;
      refreshAdminTimePreview();
    });

    el('scheduleMode')?.addEventListener('change', refreshAdminTimePreview);
    const manualCoord = () => { if (el('locationAuto')) el('locationAuto').checked = false; refreshAdminTimePreview(); };
    el('latitudeInput')?.addEventListener('input', manualCoord);
    el('longitudeInput')?.addEventListener('input', manualCoord);
    el('timezoneInput')?.addEventListener('change', refreshAdminTimePreview);

    el('detectGpsBtn')?.addEventListener('click', async () => {
      el('gpsStatus').textContent = 'Mencari lokasi perangkat...';
      const found = await findLocation(true);
      if (found) {
        el('latitudeInput').value = found.lat;
        el('longitudeInput').value = found.lng;
        el('timezoneInput').value = found.tz;
        el('scheduleMode').value = 'auto';
        if (el('locationAuto')) el('locationAuto').checked = true;
        el('gpsStatus').textContent = `Berhasil (${found.source})! Lat: ${found.lat}, Lng: ${found.lng}, UTC+${found.tz}`;
        refreshAdminTimePreview();
        return;
      }
      if (!navigator.geolocation) {
        el('gpsStatus').textContent = 'Browser/perangkat tidak mendukung GPS.';
        return;
      }
      el('gpsStatus').textContent = 'Mencari koordinat GPS perangkat...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(5));
          const lng = Number(pos.coords.longitude.toFixed(5));
          const tz = Math.round(lng / 15);
          el('latitudeInput').value = lat;
          el('longitudeInput').value = lng;
          if ([7, 8, 9].includes(tz)) el('timezoneInput').value = tz;
          el('scheduleMode').value = 'auto';
          el('gpsStatus').textContent = `Berhasil! Lat: ${lat}, Lng: ${lng}`;
          refreshAdminTimePreview();
        },
        (err) => {
          el('gpsStatus').textContent = `Gagal GPS (${err.message}). Silakan pilih kota atau isi koordinat manual.`;
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });

    el('pickLogoBtn')?.addEventListener('click', () => {
      const f = el('logoFile');
      if (f) { f.value = ''; f.click(); }
    });
    el('logoFile')?.addEventListener('change', async (e) => {
      const file = (e.target.files || [])[0];
      if (!file) return;
      try {
        pendingLogo = await fileToDataUrl(file, 256, 'image/png');
        updateLogoFotoPreview();
        el('logoStatus').textContent = 'Logo dipilih. Tekan SIMPAN PENGATURAN untuk menerapkan.';
      } catch (err) {
        el('logoStatus').textContent = 'Gagal membaca gambar logo.';
      }
    });
    el('resetLogoBtn')?.addEventListener('click', () => {
      pendingLogo = '';
      updateLogoFotoPreview();
      el('logoStatus').textContent = 'Logo dikembalikan ke bawaan. Tekan SIMPAN PENGATURAN.';
    });

    el('pickFotoBtn')?.addEventListener('click', () => {
      const f = el('fotoFile');
      if (f) { f.value = ''; f.click(); }
    });
    el('fotoFile')?.addEventListener('change', async (e) => {
      const file = (e.target.files || [])[0];
      if (!file) return;
      try {
        pendingFoto = await fileToDataUrl(file, 600, 'image/jpeg', 0.85);
        updateLogoFotoPreview();
        el('fotoStatus').textContent = 'Foto dipilih. Tekan SIMPAN PENGATURAN untuk menerapkan.';
      } catch (err) {
        el('fotoStatus').textContent = 'Gagal membaca foto.';
      }
    });
    el('removeFotoBtn')?.addEventListener('click', () => {
      pendingFoto = '';
      updateLogoFotoPreview();
      el('fotoStatus').textContent = 'Foto dihapus. Tekan SIMPAN PENGATURAN.';
    });

    el('clearPhotosBtn')?.addEventListener('click', async () => {
      await clearAllPhotos();
      el('imageStatus').textContent = 'Semua foto lokal telah dihapus.';
    });

    el('backgroundFile')?.addEventListener('change', async (e) => {
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      el('imageStatus').textContent = 'Mengunggah & menyimpan foto ke perangkat...';
      await saveGalleryFiles(files);
      el('imageStatus').textContent = `${totalSavedPhotoCount()} foto lokal tersimpan.`;
    });

    el('form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const bgUrlVal = el('backgroundUrl').value.trim();
      let ytUrlVal = el('youtubeUrl').value.trim();

      let cleanBgUrl = bgUrlVal;
      if (isYoutubeLink(bgUrlVal)) {
        if (!ytUrlVal) ytUrlVal = bgUrlVal;
        cleanBgUrl = '';
        el('backgroundUrl').value = '';
        el('youtubeUrl').value = ytUrlVal;
      }

      cfg = {
        ...cfg,
        displayMode: el('displayMode').value,
        infoSlideDuration: Math.max(5, Number(el('infoSlideDuration').value) || 12),
        mosque: el('mosqueInput').value.trim() || defaults.mosque,
        location: el('location').value.trim(),
        scheduleMode: el('scheduleMode').value,
        latitude: Number(el('latitudeInput').value) || -7.2575,
        longitude: Number(el('longitudeInput').value) || 112.7521,
        timezone: Number(el('timezoneInput').value) || 7,
        locationAuto: el('locationAuto') ? el('locationAuto').checked : cfg.locationAuto !== false,
        hijriOffset: Number(el('hijriOffset').value) || 0,
        fridayMode: el('fridayMode').value,
        backgroundUrl: cleanBgUrl,
        slideDuration: Math.max(5, Number(el('slideDuration').value) || 15),
        youtube: ytUrlVal,
        kasAwal: Number(el('kasAwal').value) || 0,
        kasMasuk: Number(el('kasMasuk').value) || 0,
        kasKeluar: Number(el('kasKeluar').value) || 0,
        kasNote: el('kasNote').value.trim(),
        jumatKhatib: el('jumatKhatib').value.trim(),
        jumatImam: el('jumatImam').value.trim(),
        jumatMuadzin: el('jumatMuadzin').value.trim(),
        jumatTema: el('jumatTema').value.trim(),
        announcement: el('announcementInput').value,
        report: el('reportInput').value,
        message: el('message').value,
        logo: pendingLogo !== undefined ? pendingLogo : (cfg.logo || ''),
        barangTinggal: el('barangTinggal').value,
        barangInfo: el('barangInfo').value.trim(),
        kehilanganList: el('kehilanganList').value,
        kehilanganInfo: el('kehilanganInfo').value.trim(),
        pengajianTanggal: el('pengajianTanggal').value,
        pengajianJam: el('pengajianJam').value.trim(),
        pengajianPenceramah: el('pengajianPenceramah').value.trim(),
        pengajianTema: el('pengajianTema').value.trim(),
        pengajianFoto: pendingFoto !== undefined ? pendingFoto : (cfg.pengajianFoto || ''),
        times: baseNames.map((_, i) => el(`time${i}`).value || '00:00'),
        iq: baseNames.map((_, i) => el(`iq${i}`)?.value || '0'),
        offsets: baseNames.map((_, i) => el(`off${i}`).value || '0')
      };
      pendingLogo = undefined;
      pendingFoto = undefined;
      localStorage.setItem(KEY, JSON.stringify(cfg));
      await pushSettingsToServer(cfg);
      renderSettings();
      el('saved').textContent = 'Pengaturan berhasil disimpan & disinkronkan!';
      setTimeout(() => {
        el('saved').textContent = '';
      }, 4000);
    });
  }

  buildAnalogDial();
  renderSettings();
  initAdminEvents();
  refreshNetworkPairingInfo().then(() => window.syncFromServer(true));
  loadPhotos().catch(() => {});
  tick();
  setInterval(tick, 1000);
  // Deteksi lokasi otomatis saat start, lalu cek ulang tiap 6 jam (bila TV dipindah lokasi)
  scheduleLocationDetect(2500);
  setInterval(() => detectLocation(false), 6 * 3600 * 1000);
  // Polling ringan tiap 4 detik untuk menangkap update dari HP remote
  setInterval(() => window.syncFromServer(false), 4000);
})();
