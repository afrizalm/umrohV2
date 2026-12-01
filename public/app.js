/* Aplikasi Umroh Pasangan — port TypeScript dari versi SPACE: state bersama
 * tersimpan di server (SQLite) dan tersinkron antar perangkat; localStorage
 * hanya cache saat offline. Suara doa memakai Web Speech API (TTS perangkat),
 * bukan rekaman manusia. */
'use strict';
function defaultState() {
    return {
        version: 0,
        updated_at: null,
        names: { suami: '', istri: '' },
        progress: { suami: {}, istri: {} },
        counters: { tawaf: 0, sai: 0, tasbih: 0 },
        checklist: {},
        journal: [],
        trHistory: [],
        theme: 'light',
    };
}
/* ---------- Helper DOM ---------- */
function $(s) {
    const el = document.querySelector(s);
    if (!el)
        throw new Error('elemen tidak ditemukan: ' + s);
    return el;
}
function $$(s) {
    return Array.from(document.querySelectorAll(s));
}
function inputEl(s) {
    return $(s);
}
function textEl(s) {
    return $(s);
}
function selectEl(s) {
    return $(s);
}
const STORE = 'umrohPasanganV1';
let state = defaultState();
try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
        const parsed = JSON.parse(raw);
        state = { ...defaultState(), ...parsed };
        if (typeof state.version !== 'number')
            state.version = 0;
        if (state.theme !== 'dark' && state.theme !== 'light')
            state.theme = 'light';
    }
}
catch {
    state = defaultState();
}
/* ---------- Tema gelap / terang ---------- */
function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    const btn = document.querySelector('#themeToggle');
    if (btn) {
        btn.textContent = state.theme === 'dark' ? '☀️ Mode Terang' : '🌙 Mode Gelap';
        btn.setAttribute('aria-label', state.theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
        meta.setAttribute('content', state.theme === 'dark' ? '#0a4a36' : '#0e6b4f');
    applySceneTheme();
}
function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    save();
}
/* ---------- Sinkronisasi ke server (state bersama) ---------- */
let syncTimer = null;
let syncing = false;
let lastSyncOk = null;
let lastSyncText = 'belum tersinkron';
function updateSyncUI() {
    const el = $('#syncStatus');
    el.textContent =
        '● ' +
            (navigator.onLine
                ? lastSyncOk === false
                    ? 'Offline — perubahan tersimpan di perangkat ini dan akan disinkronkan saat online'
                    : 'Tersinkron ke server bersama · ' + lastSyncText
                : 'Offline — perubahan tersimpan di perangkat ini dan akan disinkronkan saat online');
    el.style.background = navigator.onLine && lastSyncOk !== false ? 'rgba(255,255,255,.16)' : '#b9975b';
}
async function pushState() {
    if (syncing || !navigator.onLine)
        return;
    syncing = true;
    try {
        const res = await fetch('/api/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state),
        });
        if (!res.ok)
            throw new Error('PUT /api/state ' + res.status);
        const saved = (await res.json());
        state.version = saved.version;
        state.updated_at = saved.updated_at;
        localStorage.setItem(STORE, JSON.stringify(state));
        lastSyncOk = true;
        lastSyncText = 'terakhir ' + new Date().toLocaleTimeString('id-ID');
    }
    catch {
        lastSyncOk = false;
    }
    finally {
        syncing = false;
        updateSyncUI();
    }
}
function scheduleSync() {
    if (syncTimer)
        clearTimeout(syncTimer);
    syncTimer = setTimeout(() => void pushState(), 500);
}
async function loadServerState() {
    if (!navigator.onLine) {
        lastSyncOk = false;
        return false;
    }
    try {
        const res = await fetch('/api/state');
        if (!res.ok)
            throw new Error('GET /api/state ' + res.status);
        const server = (await res.json());
        state = server; // data server adalah sumber kebenaran bersama
        localStorage.setItem(STORE, JSON.stringify(state));
        lastSyncOk = true;
        lastSyncText = 'dimuat dari server';
        return true;
    }
    catch {
        lastSyncOk = false;
        return false;
    }
}
function renderAll() {
    applyTheme();
    renderNames();
    renderProgress();
    renderStages();
    renderDoa();
    renderChecklist();
    renderJournal();
    renderHistory();
    updateCounterUI();
}
/* ---------- Penghitung: cincin progres + titik putaran ---------- */
const RING_C = 326.7; // 2πr, r=52
function updateCounterUI() {
    const set = (key, max, doneText) => {
        const v = state.counters[key];
        const num = $('#c-' + key);
        num.textContent = String(v);
        const ring = document.querySelector('#ring-' + key);
        if (ring) {
            const frac = key === 'tasbih' ? (v % 33 === 0 && v > 0 ? 1 : (v % 33) / 33) : Math.min(1, v / max);
            ring.style.strokeDashoffset = String(RING_C * (1 - frac));
        }
        const dots = document.querySelector('#dots-' + key);
        if (dots) {
            const n = key === 'tasbih' ? 11 : max;
            const filled = key === 'tasbih' ? Math.min(11, Math.floor(v / 3)) : v;
            if (dots.childElementCount !== n) {
                dots.innerHTML = '';
                for (let i = 0; i < n; i++) {
                    const d = document.createElement('span');
                    d.className = 'dot';
                    dots.appendChild(d);
                }
            }
            Array.from(dots.children).forEach((d, i) => d.classList.toggle('on', i < filled));
        }
        const done = document.querySelector('#done-' + key);
        if (done)
            done.textContent = key === 'tasbih' ? '' : v >= max ? doneText : '';
    };
    set('tawaf', 7, '✓ Tawaf selesai — 7 putaran, alhamdulillah');
    set('sai', 7, '✓ Sa\'i selesai — 7 kali, alhamdulillah');
    set('tasbih', 33, '');
}
async function pollServer() {
    if (!navigator.onLine || syncing)
        return;
    // Jangan menimpa saat pengguna sedang mengetik di kolom apa pun.
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA'))
        return;
    try {
        const res = await fetch('/api/state');
        if (!res.ok)
            return;
        const server = (await res.json());
        if (typeof server.version === 'number' && server.version > (state.version || 0)) {
            // Konflik: data server terbaru yang dipakai.
            state = server;
            localStorage.setItem(STORE, JSON.stringify(state));
            renderAll();
            lastSyncOk = true;
            lastSyncText = 'diperbarui dari perangkat lain';
        }
        else {
            lastSyncOk = true;
        }
    }
    catch {
        lastSyncOk = false;
    }
    updateSyncUI();
}
function save() {
    localStorage.setItem(STORE, JSON.stringify(state));
    renderNames();
    renderProgress();
    scheduleSync();
}
const STAGES = [
    { id: 'ihram', title: '1. Ihram', desc: "Mandi, berwudu, memakai pakaian ihram, lalu berniat dari miqat. Bagi jemaah Gelombang I dari Bi'r Ali; Gelombang II dari asrama embarkasi / pesawat / Jeddah.", arab: 'لَبَّيْكَ اللَّهُمَّ عُمْرَةً', latin: 'Labbaika Allāhumma ‘umratan', arti: 'Aku penuhi panggilan-Mu ya Allah untuk berumrah.', tip: 'Persiapkan bersama: saling ingatkan larangan ihram dan niat masing-masing.' },
    { id: 'talbiyah', title: '2. Niat & Talbiyah', desc: 'Setelah niat, perbanyak talbiyah dalam perjalanan ke Makkah. Laki-laki mengeraskan suara, perempuan dengan suara pelan.', arab: 'لَبَّيْكَ اللَّهُمَّ لَبَّيْكَ، لَبَّيْكَ لاَ شَرِيكَ لَكَ لَبَّيْكَ، إِنَّ الْحَمْدَ وَالنِّعْمَةَ لَكَ وَالْمُلْكَ، لاَ شَرِيكَ لَكَ', latin: 'Labbaikallāhumma labbaik, labbaika lā sharīka laka labbaik, innal-ḥamda wan-ni‘mata laka wal-mulk, lā sharīka lak', arti: 'Aku sambut panggilan-Mu, ya Allah, aku sambut panggilan-Mu. Aku sambut panggilan-Mu, tidak ada sekutu bagi-Mu, aku sambut panggilan-Mu. Sesungguhnya segala puji, kenikmatan dan kerajaan adalah milik-Mu, tidak ada sekutu bagi-Mu.', tip: 'Bacakan talbiyah bergantian suami-istri selama perjalanan.' },
    { id: 'tawaf', title: '3. Tawaf', desc: "Mengelilingi Baitullah 7 kali dengan Ka'bah di sebelah kiri, dimulai dan diakhiri di Hajar Aswad.", arab: 'بِسْمِ اللَّهِ وَاللَّهُ أَكْبَرُ', latin: 'Bismillāhi wallāhu akbar', arti: 'Dengan nama Allah, dan Allah Maha Besar.', tip: 'Gunakan penghitung Tawaf di bawah — 7 putaran, saling jaga agar tidak terpisah.' },
    { id: 'maqam', title: '4. Maqam Ibrahim & Zamzam', desc: 'Setelah tawaf, salat 2 rakaat di belakang Maqam Ibrahim bila memungkinkan, lalu minum air Zamzam dan berdoa.', arab: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا وَرِزْقًا وَاسِعًا وَشِفَاءً مِنْ كُلِّ دَاءٍ', latin: 'Allāhumma innī as’aluka ‘ilman nāfi‘an wa rizqan wāsi‘an wa shifā’an min kulli dā’', arti: 'Ya Allah, aku memohon kepada-Mu ilmu yang bermanfaat, rezeki yang luas, dan kesembuhan dari segala penyakit.', tip: 'Minum Zamzam bersama, lalu berdoa untuk keluarga.' },
    { id: 'sai', title: "5. Sa'i", desc: 'Berjalan / berlari kecil antara Bukit Safa dan Marwah sebanyak 7 kali, dimulai dari Safa dan berakhir di Marwah.', arab: 'إِنَّ الصَّفَا وَالْمَرْوَةَ مِنْ شَعَائِرِ اللَّهِ', latin: 'Innaṣ-ṣafā wal-marwata min sha‘ā’irillāh', arti: 'Sesungguhnya Safa dan Marwah termasuk syiar-syiar Allah.', tip: "Hitung dengan penghitung Sa'i — 7 kali, saling tunggu di setiap ujung." },
    { id: 'tahalul', title: '6. Tahalul', desc: 'Bercukur / memotong rambut sebagai tanda tahalul. Setelah seluruh rukun selesai, hal-hal yang dilarang saat ihram kembali menjadi boleh.', arab: 'الْحَمْدُ لِلَّهِ الَّذِي بِنِعْمَتِهِ تَتِمُّ الصَّالِحَاتُ', latin: 'Al-ḥamdu lillāhilladhī bini‘matihi tatimmuṣ-ṣāliḥāt', arti: 'Segala puji bagi Allah, yang dengan nikmat-Nya menjadi sempurna segala kebaikan.', tip: 'Selesaikan bersama, lalu syukuri umroh pertama kalian berdua.' },
];
const EXTRA_DOA = [
    { t: 'Doa di Multazam', arab: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ', latin: 'Allāhumma innī as’aluka min faḍlik', arti: 'Ya Allah, aku memohon kepada-Mu dari karunia-Mu.' },
    { t: 'Doa setelah tawaf', arab: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ', latin: 'Rabbanā ātinā fid-dunyā ḥasanah, wa fil-ākhirati ḥasanah, wa qinā ‘adhāban-nār', arti: 'Ya Tuhan kami, berilah kami kebaikan di dunia dan kebaikan di akhirat, dan lindungilah kami dari azab neraka.' },
    { t: 'Doa masuk Masjidil Haram', arab: 'اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ', latin: 'Allāhummaftaḥ lī abwāba raḥmatik', arti: 'Ya Allah, bukakanlah untukku pintu-pintu rahmat-Mu.' },
];
const GATES = [
    { no: '1', n: 'Bab Malik Abdul Aziz', ar: 'باب الملك عبد العزيز', l: 'Sisi selatan — pintu utama, menghadap Menara Jam (Abraj Al Bait), langsung ke Mataf.' },
    { no: '45', n: 'Bab al-Fath', ar: 'باب الفتح', l: 'Sisi utara — dekat Marwah.' },
    { no: '62', n: 'Bab al-Umrah', ar: 'باب العمرة', l: 'Sisi barat / barat laut — jalur langsung ke Mataf, populer untuk jemaah umrah (beberapa panduan menulis 62–63).' },
    { no: '79', n: 'Bab Malik Fahd', ar: 'باب الملك فهد', l: 'Sisi barat / barat daya — dekat Jabal Omar, langsung ke Mataf.' },
    { no: '100', n: 'Bab Malik Abdullah', ar: 'باب الملك عبد الله', l: 'Sisi utara — pintu perluasan Raja Abdullah.' },
    { no: '', n: 'Bab as-Salam', ar: 'باب السلام', l: 'Sisi timur — dekat Mas\u2019a / Marwah; pintu bersejarah, tidak bernomor resmi.' },
    { no: '', n: 'Bab Ali bin Abi Thalib', ar: 'باب علي بن أبي طالب', l: 'Sisi timur — dekat Bukit Safa.' },
];
const PHRASES = [
    { id: 'Di mana pintu masuk Masjidil Haram?', ar: 'أَيْنَ مَدْخَلُ الْمَسْجِدِ الْحَرَامِ؟', la: 'Ayna madkhal al-Masjid al-Haram?' },
    { id: 'Di mana toilet?', ar: 'أَيْنَ دَوْرَةُ الْمِيَاهِ؟', la: 'Ayna dawrat al-miyah?' },
    { id: 'Berapa harganya?', ar: 'كَمْ سِعْرُهُ؟', la: 'Kam si‘ruh?' },
    { id: 'Tolong, saya tersesat.', ar: 'مِنْ فَضْلِكَ، أَنَا ضَائِعٌ', la: 'Min fadlik, ana da’i‘' },
    { id: 'Terima kasih.', ar: 'شُكْرًا', la: 'Syukran' },
    { id: 'Di mana hotel saya?', ar: 'أَيْنَ فُنْدُقِي؟', la: 'Ayna funduqi?' },
    { id: 'Saya butuh air Zamzam.', ar: 'أَحْتَاجُ إِلَى مَاءِ زَمْزَمَ', la: 'Ahtaju ila ma’ Zamzam' },
    { id: 'Di mana pintu masuk perempuan?', ar: 'أَيْنَ مَدْخَلُ النِّسَاءِ؟', la: 'Ayna madkhal an-nisa’?' },
    { id: 'Bisakah Anda membantu saya?', ar: 'هَلْ يُمْكِنُكَ مُسَاعَدَتِي؟', la: 'Hal yumkinuka musa‘adati?' },
    { id: 'Saya dari Indonesia.', ar: 'أَنَا مِنْ إِنْدُونِيسِيَا', la: 'Ana min Indonesia' },
    { id: 'Maaf, permisi.', ar: 'عَفْوًا، لَوْ سَمَحْتَ', la: '‘Afwan, law samahta' },
    { id: 'Di mana tempat wudu?', ar: 'أَيْنَ مَكَانُ الْوُضُوءِ؟', la: 'Ayna makan al-wudu’?' },
    { id: 'Saya mau ke Masjidil Haram.', ar: 'أُرِيدُ الذَّهَابَ إِلَى الْمَسْجِدِ الْحَرَامِ', la: 'Urīd adh-dhahāb ilā al-Masjid al-Ḥarām' },
    { id: 'Saya tersesat, tolong bantu saya.', ar: 'أَنَا ضَائِعٌ، مِنْ فَضْلِكَ سَاعِدْنِي', la: 'Anā ḍā’i‘, min faḍlik sā‘idnī' },
    { id: 'Berapa harga makanan ini?', ar: 'كَمْ سِعْرُ هَذَا الطَّعَامِ؟', la: 'Kam si‘r hādhā aṭ-ṭa‘ām?' },
    { id: 'Saya mau ke hotel.', ar: 'أُرِيدُ الذَّهَابَ إِلَى الْفُنْدُقِ', la: 'Urīd adh-dhahāb ilā al-funduq' },
    { id: 'Saya butuh dokter.', ar: 'أَحْتَاجُ إِلَى طَبِيبٍ', la: 'Aḥtāju ilā ṭabīb' },
    { id: 'Di mana saya bisa salat?', ar: 'أَيْنَ يُمْكِنُنِي أَنْ أُصَلِّيَ؟', la: 'Ayna yumkinunī an uṣallī?' },
    { id: 'Saya lapar.', ar: 'أَنَا جَائِعٌ', la: 'Anā jā’i‘' },
    { id: 'Saya haus.', ar: 'أَنَا عَطْشَانُ', la: 'Anā ‘aṭshān' },
    { id: 'Saya mau makan.', ar: 'أُرِيدُ أَنْ آكُلَ', la: 'Urīdu an ākula' },
    { id: 'Saya mau minum air.', ar: 'أُرِيدُ أَنْ أَشْرَبَ الْمَاءَ', la: 'Urīdu an asyraba al-mā’' },
    { id: 'Saya mau istirahat.', ar: 'أُرِيدُ أَنْ أَسْتَرِيحَ', la: 'Urīdu an astarīḥa' },
    { id: 'Saya capek.', ar: 'أَنَا مُتْعَبٌ', la: 'Anā mut‘ab' },
    { id: 'Saya mau pulang ke hotel.', ar: 'أُرِيدُ الْعَوْدَةَ إِلَى الْفُنْدُقِ', la: 'Urīd al-‘awdata ilā al-funduq' },
    { id: 'Tolong antar saya ke hotel.', ar: 'مِنْ فَضْلِكَ، أَوْصِلْنِي إِلَى الْفُنْدُقِ', la: 'Min faḍlik, awṣilnī ilā al-funduq' },
    { id: 'Di mana kamar mandi?', ar: 'أَيْنَ الْحَمَّامُ؟', la: 'Ayna al-ḥammām?' },
    { id: 'Saya mau beli oleh-oleh.', ar: 'أُرِيدُ أَنْ أَشْتَرِيَ هَدَايَا', la: 'Urīdu an asytariya hadāyā' },
    { id: 'Terlalu mahal.', ar: 'غَالٍ جِدًّا', la: 'Ghālin jiddan' },
    { id: 'Boleh kurang?', ar: 'هَلْ يُمْكِنُ تَخْفِيضُ السِّعْرِ؟', la: 'Hal yumkinu takhfīḍ as-si‘r?' },
    { id: 'Saya mau salat di masjid.', ar: 'أُرِيدُ أَنْ أُصَلِّيَ فِي الْمَسْجِدِ', la: 'Urīdu an uṣalliya fī al-masjid' },
    { id: 'Kapan waktu salat?', ar: 'مَتَى وَقْتُ الصَّلَاةِ؟', la: 'Matā waqt aṣ-ṣalāh?' },
    { id: 'Saya sakit kepala.', ar: 'رَأْسِي يُؤْلِمُنِي', la: 'Ra’sī yu’limunī' },
    { id: 'Saya sakit perut.', ar: 'بَطْنِي يُؤْلِمُنِي', la: 'Baṭnī yu’limunī' },
    { id: 'Tolong panggil dokter.', ar: 'مِنْ فَضْلِكَ، اتَّصِلْ بِالطَّبِيبِ', la: 'Min faḍlik, ittaṣil biṭ-ṭabīb' },
    { id: 'Saya kehilangan paspor saya.', ar: 'أَضَعْتُ جَوَازَ سَفَرِي', la: 'Aḍa‘tu jawāza safarī' },
    { id: 'Di mana rombongan saya?', ar: 'أَيْنَ مَجْمُوعَتِي؟', la: 'Ayna majmū‘atī?' },
    { id: 'Jam berapa berangkat?', ar: 'فِي أَيِّ سَاعَةٍ نَنْطَلِقُ؟', la: 'Fī ayyi sā‘atin nanṭaliqu?' },
    { id: 'Saya mau tukar uang.', ar: 'أُرِيدُ أَنْ أَصْرِفَ النُّقُودَ', la: 'Urīdu an aṣrifa an-nuqūd' },
    { id: 'Di mana ATM terdekat?', ar: 'أَيْنَ أَقْرَبُ صَرَّافٍ آلِيٍّ؟', la: 'Ayna aqrabu ṣarrāfin āliyy?' },
    { id: 'Saya tidak mengerti.', ar: 'لَا أَفْهَمُ', la: 'Lā afham' },
    { id: 'Tolong bicara pelan-pelan.', ar: 'مِنْ فَضْلِكَ، تَحَدَّثْ بِبُطْءٍ', la: 'Min faḍlik, taḥaddath bibuṭ’' },
    { id: 'Saya mau naik bus.', ar: 'أُرِيدُ أَنْ أَرْكَبَ الْحَافِلَةَ', la: 'Urīdu an arkaba al-ḥāfilah' },
    { id: 'Di mana tempat parkir bus?', ar: 'أَيْنَ مَوْقِفُ الْحَافِلَاتِ؟', la: 'Ayna mawqif al-ḥāfilāt?' },
    { id: 'Saya mau makan nasi dan minum air Zamzam.', ar: 'أُرِيدُ أَنْ آكُلَ الْأَرُزَّ وَأَنْ أَشْرَبَ مَاءَ زَمْزَمَ', la: 'Urīdu an ākula al-aruzza wa an asyraba mā’a Zamzam' },
    { id: 'Tolong bantu saya, saya tersesat dan tidak tahu jalan ke hotel.', ar: 'مِنْ فَضْلِكَ سَاعِدْنِي، أَنَا ضَائِعٌ وَلَا أَعْرِفُ الطَّرِيقَ إِلَى الْفُنْدُقِ', la: 'Min faḍlik sā‘idnī, anā ḍā’i‘ wa lā a‘rifu aṭ-ṭarīq ilā al-funduq' },
    { id: 'Saya tidak bisa bicara bahasa Arab.', ar: 'لَا أَسْتَطِيعُ التَّحَدُّثَ بِالْعَرَبِيَّةِ', la: 'Lā astaṭī‘u at-taḥadduth bil-‘arabiyyah' },
    { id: 'Saya butuh bantuan.', ar: 'أَحْتَاجُ إِلَى مُسَاعَدَةٍ', la: 'Aḥtāju ilā musā‘adah' },
];
const CHECK_GROUPS = [
    { title: '📄 Dokumen & Administrasi', items: [
            { id: 'dok-pasport', label: 'Paspor (masa berlaku min. 6 bulan)', who: 'both' },
            { id: 'dok-visa', label: 'Visa umrah', who: 'both' },
            { id: 'dok-tiket', label: 'Tiket pesawat pergi–pulang', who: 'both' },
            { id: 'dok-hotel', label: 'Bukti booking hotel & paket travel', who: 'both' },
            { id: 'dok-ktp', label: 'KTP & Kartu Keluarga (asli + fotokopi)', who: 'both' },
            { id: 'dok-foto', label: 'Pas foto & fotokopi dokumen penting', who: 'both' },
            { id: 'dok-asuransi', label: 'Asuransi perjalanan', who: 'both' },
            { id: 'dok-uang', label: 'Uang tunai (Riyal) & kartu ATM/debit', who: 'both' },
            { id: 'dok-vaksin', label: 'Buku / sertifikat vaksin bila diperlukan', who: 'both' },
        ] },
    { title: '🕋 Pakaian Ihram — Suami', items: [
            { id: 'ihram-suami-kain', label: 'Kain ihram (2 set)', who: 'suami' },
            { id: 'ihram-suami-sabuk', label: 'Sabuk / ikat pinggang ihram', who: 'suami' },
            { id: 'ihram-suami-sandal', label: 'Sandal ihram (tidak menutup mata kaki)', who: 'suami' },
            { id: 'ihram-suami-harian', label: 'Pakaian harian & pakaian dalam', who: 'suami' },
            { id: 'ihram-suami-kaos', label: 'Kaos kaki', who: 'suami' },
        ] },
    { title: '🧕 Pakaian — Istri', items: [
            { id: 'ihram-istri-mukena', label: 'Mukena / abaya & hijab', who: 'istri' },
            { id: 'ihram-istri-gamis', label: 'Gamis & pakaian harian', who: 'istri' },
            { id: 'ihram-istri-dalam', label: 'Pakaian dalam', who: 'istri' },
            { id: 'ihram-istri-kaos', label: 'Kaos kaki', who: 'istri' },
            { id: 'ihram-istri-sandal', label: 'Sandal cadangan', who: 'istri' },
        ] },
    { title: '🤲 Perlengkapan Ibadah', items: [
            { id: 'ibadah-sajadah', label: 'Sajadah lipat', who: 'both' },
            { id: 'ibadah-tasbih', label: 'Tasbih / penghitung dzikir', who: 'both' },
            { id: 'ibadah-manasik', label: 'Buku manasik / aplikasi ini (offline)', who: 'both' },
            { id: 'ibadah-quran', label: "Al-Qur'an kecil / aplikasi mushaf", who: 'both' },
            { id: 'ibadah-tas', label: 'Tas kecil / selempang untuk barang berharga', who: 'both' },
        ] },
    { title: '💊 Obat & Kesehatan', items: [
            { id: 'sehat-obat', label: 'Obat pribadi & resep dokter', who: 'both' },
            { id: 'sehat-pusing', label: 'Obat pusing, masuk angin & diare', who: 'both' },
            { id: 'sehat-vitamin', label: 'Vitamin & suplemen', who: 'both' },
            { id: 'sehat-masker', label: 'Masker', who: 'both' },
            { id: 'sehat-sanitizer', label: 'Hand sanitizer & tisu basah/kering', who: 'both' },
            { id: 'sehat-pelembab', label: 'Pelembab kulit & lip balm', who: 'both' },
            { id: 'sehat-plester', label: 'Plester & obat luka ringan', who: 'both' },
        ] },
    { title: '🧴 Keperluan Pribadi', items: [
            { id: 'pribadi-mandi', label: 'Perlengkapan mandi (tanpa wewangian saat ihram)', who: 'both' },
            { id: 'pribadi-handuk', label: 'Handuk kecil', who: 'both' },
            { id: 'pribadi-gigi', label: 'Sikat & pasta gigi', who: 'both' },
            { id: 'pribadi-deo', label: 'Deodoran (tanpa wewangian saat ihram)', who: 'both' },
            { id: 'pribadi-gunting', label: 'Gunting kecil (untuk tahalul)', who: 'both' },
            { id: 'pribadi-kacamata', label: 'Kacamata hitam / topi', who: 'both' },
        ] },
    { title: '🎒 Barang di Kabin', items: [
            { id: 'kabin-powerbank', label: 'Power bank & charger HP', who: 'both' },
            { id: 'kabin-headset', label: 'Headset / earphone', who: 'both' },
            { id: 'kabin-camilan', label: 'Air minum & kurma / camilan', who: 'both' },
            { id: 'kabin-bantal', label: 'Bantal leher & selimut kecil', who: 'both' },
            { id: 'kabin-jaket', label: 'Jaket / pakaian hangat', who: 'both' },
        ] },
];
/* Migrasi checklist lama (10 item, kunci angka 0..9) ke id baru. */
const OLD_CHECKLIST_IDS = [
    'ihram-suami-kain', 'ihram-istri-mukena', 'dok-pasport', 'ibadah-manasik',
    'sehat-obat', 'ibadah-sajadah', 'kabin-camilan', 'ihram-suami-sandal',
    'dok-hotel', 'dok-uang',
];
function migrateChecklist() {
    const keys = Object.keys(state.checklist);
    if (!keys.some((k) => /^\d+$/.test(k)))
        return;
    const next = {};
    for (const [k, v] of Object.entries(state.checklist)) {
        if (/^\d+$/.test(k)) {
            const id = OLD_CHECKLIST_IDS[parseInt(k, 10)];
            if (!id)
                continue;
            const item = CHECK_GROUPS.flatMap((g) => g.items).find((it) => it.id === id);
            if (!item)
                continue;
            if (item.who === 'both') {
                next[id + ':suami'] = v;
                next[id + ':istri'] = v;
            }
            else {
                next[id + ':' + item.who] = v;
            }
        }
        else {
            next[k] = v;
        }
    }
    state.checklist = next;
}
/* Kamus kata-per-kata Indonesia → Arab untuk jemaah umrah.
 * Kunci bisa 1-3 kata; pencocokan memakai longest-match supaya frasa
 * seperti "masjidil haram" atau "saya mau" diterjemahkan utuh. */
const DICT = {
    /* kata ganti & kata tanya */
    'saya': 'أنا', 'aku': 'أنا', 'kamu': 'أنت', 'anda': 'أنت', 'dia': 'هو', 'kami': 'نحن', 'kita': 'نحن', 'mereka': 'هم',
    'ini': 'هذا', 'itu': 'ذلك', 'siapa': 'من', 'apa': 'ماذا', 'di mana': 'أين', 'ke mana': 'إلى أين', 'dari mana': 'من أين',
    'kapan': 'متى', 'kenapa': 'لماذا', 'bagaimana': 'كيف', 'berapa': 'كم', 'yang': 'الذي',
    /* kata kerja umum */
    'saya mau': 'أريد', 'mau': 'أريد', 'ingin': 'أريد', 'saya butuh': 'أحتاج إلى', 'butuh': 'أحتاج إلى',
    'pergi': 'أذهب', 'pulang': 'أعود', 'datang': 'آتي', 'cari': 'أبحث عن', 'mencari': 'أبحث عن',
    'beli': 'أشتري', 'membeli': 'أشتري', 'makan': 'آكل', 'minum': 'أشرب', 'tidur': 'أنام', 'bangun': 'أستيقظ',
    'duduk': 'أجلس', 'berdiri': 'أقف', 'jalan': 'أمشي', 'berjalan': 'أمشي', 'berlari': 'أركض',
    'berhenti': 'أتوقف', 'tunggu': 'انتظر', 'menunggu': 'انتظر', 'lihat': 'أرى', 'melihat': 'أرى',
    'dengar': 'أسمع', 'mendengar': 'أسمع', 'bicara': 'أتكلم', 'berbicara': 'أتكلم', 'tanya': 'أسأل', 'bertanya': 'أسأل',
    'jawab': 'أجيب', 'menjawab': 'أجيب', 'bantu': 'أساعد', 'membantu': 'أساعد', 'tolong': 'من فضلك',
    'ambil': 'آخذ', 'mengambil': 'آخذ', 'beri': 'أعطي', 'memberi': 'أعطي', 'bayar': 'أدفع', 'membayar': 'أدفع',
    'buka': 'أفتح', 'membuka': 'أفتح', 'tutup': 'أغلق', 'menutup': 'أغلق', 'masuk': 'أدخل', 'keluar': 'أخرج',
    'naik': 'أركب', 'turun': 'أنزل', 'naik ojek': 'أركب دراجة نارية', 'naik pesawat': 'أركب الطائرة',
    'naik kereta': 'أركب القطار', 'naik taksi': 'أركب سيارة أجرة', 'naik mobil': 'أركب السيارة',
    'naik kapal': 'أركب السفينة', 'naik tangga': 'أصعد الدرج', 'naik lift': 'أركب المصعد', 'lupa': 'نسيت', 'ingat': 'أتذكر', 'bisa': 'أستطيع', 'boleh': 'يمكن',
    'harus': 'يجب', 'jangan': 'لا', 'tersesat': 'ضائع', 'sakit': 'مريض',
    /* tempat */
    'masjid': 'مسجد', 'masjidil haram': 'المسجد الحرام', 'hotel': 'فندق', 'bandara': 'مطار', 'pasar': 'سوق',
    'restoran': 'مطعم', 'toilet': 'دورة المياه', 'rumah sakit': 'مستشفى', 'apotek': 'صيدلية', 'bank': 'بنك',
    'stasiun': 'محطة', 'pintu': 'باب', 'pintu masuk': 'مدخل', 'jalan raya': 'طريق', 'kamar': 'غرفة',
    'lift': 'مصعد', 'tangga': 'درج', 'kamar mandi': 'حمام', 'tempat wudu': 'مكان الوضوء',
    "ka'bah": 'الكعبة', 'kabab': 'الكعبة', 'safa': 'الصفا', 'marwah': 'المروة', 'mekah': 'مكة', 'mekkah': 'مكة',
    'madinah': 'المدينة', 'jeddah': 'جدة', 'indonesia': 'إندونيسيا', 'tempat': 'مكان',
    /* arah & posisi */
    'kiri': 'يسار', 'kanan': 'يمين', 'lurus': 'مستقيم', 'dekat': 'قريب', 'jauh': 'بعيد', 'depan': 'أمام',
    'belakang': 'خلف', 'atas': 'فوق', 'bawah': 'تحت', 'utara': 'شمال', 'selatan': 'جنوب', 'timur': 'شرق',
    'barat': 'غرب', 'di sini': 'هنا', 'di sana': 'هناك', 'sebelah': 'بجانب', 'di dalam': 'داخل', 'di atas': 'فوق',
    'di bawah': 'تحت', 'antara': 'بين', 'setelah': 'بعد', 'sebelum': 'قبل',
    /* angka */
    'satu': 'واحد', 'dua': 'اثنان', 'tiga': 'ثلاثة', 'empat': 'أربعة', 'lima': 'خمسة', 'enam': 'ستة',
    'tujuh': 'سبعة', 'delapan': 'ثمانية', 'sembilan': 'تسعة', 'sepuluh': 'عشرة',
    'dua puluh': 'عشرون', 'tiga puluh': 'ثلاثون', 'seratus': 'مائة', 'seribu': 'ألف',
    /* makanan & minuman */
    'makanan': 'طعام', 'nasi': 'أرز', 'roti': 'خبز', 'ayam': 'دجاج', 'daging': 'لحم', 'ikan': 'سمك',
    'air': 'ماء', 'teh': 'شاي', 'kopi': 'قهوة', 'buah': 'فاكهة', 'kurma': 'تمر', 'susu': 'حليب',
    'gula': 'سكر', 'garam': 'ملح', 'sarapan': 'فطور', 'makan siang': 'غداء', 'makan malam': 'عشاء',
    'pedas': 'حار', 'manis': 'حلو', 'halal': 'حلال',
    /* kesehatan & darurat */
    'kepala': 'رأس', 'perut': 'بطن', 'demam': 'حمى', 'batuk': 'سعال', 'pilek': 'زكام', 'obat': 'دواء',
    'dokter': 'طبيب', 'darurat': 'طوارئ', 'ambulans': 'إسعاف', 'sehat': 'بصحة جيدة', 'pusing': 'دوار',
    'mual': 'غثيان', 'luka': 'جرح', 'perban': 'ضمادة', 'masker': 'كمامة', 'vitamin': 'فيتامين',
    /* waktu */
    'hari ini': 'اليوم', 'besok': 'غدا', 'kemarin': 'أمس', 'pagi': 'صباح', 'siang': 'ظهر', 'sore': 'عصر',
    'malam': 'ليل', 'jam': 'ساعة', 'menit': 'دقيقة', 'sekarang': 'الآن', 'nanti': 'لاحقا',
    'cepat': 'سريع', 'lambat': 'بطيء',
    /* uang */
    'uang': 'مال', 'harga': 'سعر', 'harganya': 'سعره', 'berapa harga': 'كم سعر', 'berapa harganya': 'كم سعره',
    'murah': 'رخيص', 'mahal': 'غالي', 'kembalian': 'باقي', 'riyal': 'ريال', 'rupiah': 'روبية',
    'kartu': 'بطاقة', 'tunai': 'نقدا', 'gratis': 'مجاني',
    /* sapaan & umum */
    'ya': 'نعم', 'tidak': 'لا', 'terima kasih': 'شكرا', 'maaf': 'عفوا', 'permisi': 'لو سمحت',
    'halo': 'مرحبا', 'selamat pagi': 'صباح الخير', 'selamat malam': 'مساء الخير', 'sampai jumpa': 'إلى اللقاء',
    'nama': 'اسم', 'ada': 'يوجد', 'tidak ada': 'لا يوجد', 'besar': 'كبير', 'kecil': 'صغير', 'baru': 'جديد',
    'lama': 'قديم', 'panas': 'حار', 'dingin': 'بارد', 'bersih': 'نظيف', 'kotor': 'وسخ', 'baik': 'جيد',
    'buruk': 'سيئ', 'penting': 'مهم', 'aman': 'آمن', 'bahaya': 'خطر', 'banyak': 'كثير', 'sedikit': 'قليل',
    'semua': 'كل', 'sendiri': 'وحدي', 'bersama': 'معا', 'teman': 'صديق', 'keluarga': 'عائلة',
    'suami': 'زوج', 'istri': 'زوجة', 'anak': 'طفل', 'orang': 'شخص', 'jemaah': 'حاج', 'muslim': 'مسلم',
    'perempuan': 'نساء', 'laki-laki': 'رجال',
    /* ibadah */
    'doa': 'دعاء', 'dzikir': 'ذكر', 'shalat': 'صلاة', 'salat': 'صلاة', 'wudu': 'وضوء', 'wudhu': 'وضوء',
    'ihram': 'إحرام', 'tawaf': 'طواف', 'sai': 'سعي', "sa'i": 'سعي', 'umrah': 'عمرة', 'umroh': 'عمرة',
    'haji': 'حج', 'zamzam': 'زمزم', "al-qur'an": 'قرآن', 'quran': 'قرآن', 'rakaat': 'ركعة',
    /* barang */
    'tas': 'حقيبة', 'koper': 'حقيبة سفر', 'paspor': 'جواز سفر', 'visa': 'تأشيرة', 'tiket': 'تذكرة',
    'kunci': 'مفتاح', 'telepon': 'هاتف', 'handphone': 'جوال', 'charger': 'شاحن', 'kacamata': 'نظارة',
    'sepatu': 'حذاء', 'sandal': 'صندل', 'baju': 'ملابس', 'celana': 'بنطال', 'topi': 'قبعة',
    'payung': 'مظلة', 'buku': 'كتاب', 'pena': 'قلم', 'kursi': 'كرسي', 'meja': 'طاولة', 'lampu': 'مصباح',
    /* kata sambung */
    'ke': 'إلى', 'dari': 'من', 'di': 'في', 'dengan': 'مع', 'tanpa': 'بدون', 'untuk': 'ل', 'dan': 'و',
    'atau': 'أو', 'tapi': 'لكن', 'karena': 'لأن', 'jika': 'إذا',
    /* keadaan & kata kerja sehari-hari (yang bocor di uji 2026-12-01) */
    'lapar': 'جائع', 'haus': 'عطشان', 'istirahat': 'أستريح', 'waktu istirahat': 'وقت الراحة', 'capek': 'متعب',
    'lelah': 'متعب', 'mengerti': 'أفهم', 'tidak mengerti': 'لا أفهم', 'tahu': 'أعرف', 'tidak tahu': 'لا أعرف',
    'tidak tahu jalan': 'لا أعرف الطريق', 'bantu saya': 'ساعدني', 'tolong bantu saya': 'من فضلك ساعدني',
    'saya tersesat': 'أنا ضائع', 'sakit kepala': 'ألم في الرأس', 'kepala saya': 'رأسي', 'perut saya': 'بطني',
    'sakit perut': 'ألم في البطن', 'sakit gigi': 'ألم في الأسنان', 'sakit tenggorokan': 'ألم في الحلق',
    'tenggorokan': 'حلق', 'terdekat': 'الأقرب', 'atm': 'صراف آلي', 'bus': 'حافلة', 'naik bus': 'أركب الحافلة',
    'parkir': 'موقف', 'tempat parkir': 'موقف السيارات', 'tukar': 'أصرف', 'tukar uang': 'أصرف النقود',
    'berangkat': 'يغادر', 'keberangkatan': 'مغادرة', 'kedatangan': 'وصول', 'rombongan': 'مجموعة',
    'rombongan saya': 'مجموعتي', 'kelompok': 'مجموعة', 'kelompok saya': 'مجموعتي', 'paspor saya': 'جواز سفري',
    'hotel saya': 'فندقي', 'kamar saya': 'غرفتي', 'tas saya': 'حقيبتي', 'uang saya': 'نقودي', 'nama saya': 'اسمي',
    'nomor saya': 'رقمي', 'telepon saya': 'هاتفي', 'keluarga saya': 'عائلتي', 'anak saya': 'ابني',
    'suami saya': 'زوجي', 'istri saya': 'زوجتي', 'teman saya': 'صديقي', 'oleh-oleh': 'هدايا', 'oleh oleh': 'هدايا',
    'pelan-pelan': 'ببطء', 'pelan': 'ببطء', 'panggil dokter': 'اتصل بالطبيب', 'boleh kurang': 'هل يمكن التخفيض؟',
    'kurang': 'أقل', 'jam berapa': 'في أي ساعة', 'berapa jam': 'كم ساعة', 'bantuan': 'مساعدة',
    'saya punya': 'عندي', 'punya saya': 'لي', 'milik saya': 'لي', 'nomor telepon': 'رقم الهاتف',
    'nomor kamar': 'رقم الغرفة', 'nomor paspor': 'رقم الجواز', 'kamar kecil': 'حمام',
    /* kata kerja tambahan */
    'mandi': 'أستحم', 'ganti': 'أبدل', 'cuci': 'أغسل', 'baca': 'أقرأ', 'tulis': 'أكتب', 'kirim': 'أرسل',
    'terima': 'أستلم', 'pesan': 'أطلب', 'sewa': 'أستأجر', 'pinjam': 'أستعير', 'kembali': 'أعود',
    'tinggal': 'أبقى', 'memotret': 'أصور', 'berfoto': 'ألتقط صورة', 'video': 'فيديو', 'menelepon': 'أتصل',
    'panggil': 'اتصل بـ', 'hubungi': 'اتصل بـ', 'antar': 'أوصل', 'antar saya': 'أوصلني', 'jemput': 'أستقبل',
    'bawa': 'أحمل', 'membawa': 'أحمل', 'letakkan': 'أضع', 'taruh': 'أضع', 'temukan': 'أجد',
    'hilang': 'مفقود', 'kehilangan': 'أضعت', 'menemukan': 'أجد', 'masak': 'أطبخ', 'belajar': 'أتعلم',
    'kerja': 'أعمل', 'berdoa': 'أدعو', 'berdzikir': 'أذكر', 'berwudu': 'أتوضأ', 'berpuasa': 'أصوم',
    'berhaji': 'أحج', 'berumrah': 'أعتمر',
    /* makanan & minuman tambahan */
    'jus': 'عصير', 'teh manis': 'شاي حلو', 'air mineral': 'مياه معدنية', 'air panas': 'ماء ساخن',
    'air dingin': 'ماء بارد', 'es': 'ثلج', 'telur': 'بيض', 'sayur': 'خضار', 'sup': 'حساء', 'mie': 'معكرونة',
    'keju': 'جبن', 'coklat': 'شوكولاتة', 'rendang': 'رندانغ', 'bakso': 'باكسو', 'soto': 'سوتو',
    /* belanja */
    'tawar': 'أساوم', 'diskon': 'تخفيض', 'toko': 'متجر', 'kasir': 'أمين الصندوق', 'struk': 'إيصال',
    'kantong': 'كيس', 'plastik': 'بلاستيك', 'kios': 'كشك', 'hadiah': 'هدية', 'sajadah': 'سجادة',
    'tasbih': 'مسبحة', 'kerudung': 'حجاب', 'jilbab': 'حجاب', 'minyak wangi': 'عطر', 'parfum': 'عطر',
    'mainan': 'لعبة', 'kaos': 'قميص',
    /* transportasi */
    'pesawat': 'طائرة', 'kereta': 'قطار', 'taksi': 'سيارة أجرة', 'mobil': 'سيارة', 'motor': 'دراجة نارية',
    'sopir': 'سائق', 'supir': 'سائق', 'penumpang': 'راكب', 'bagasi': 'أمتعة', 'terminal': 'محطة', 'gerbang': 'بوابة',
    'ojek': 'دراجة أجرة', 'kapal': 'سفينة', 'nabawi': 'النبوي', 'masjid nabawi': 'المسجد النبوي',
    'haram': 'حرام', 'pergian': 'ذهاب', 'es teh': 'شاي مثلج', 'teh es': 'شاي مثلج',
    /* kesehatan tambahan */
    'muntah': 'أتقيأ', 'diare': 'إسهال', 'alergi': 'حساسية', 'asma': 'ربو', 'diabetes': 'سكري',
    'jantung': 'قلب', 'mata': 'عين', 'telinga': 'أذن', 'hidung': 'أنف', 'mulut': 'فم', 'gigi': 'سن',
    'leher': 'عنق', 'bahu': 'كتف', 'tangan': 'يد', 'kaki': 'قدم', 'punggung': 'ظهر', 'dada': 'صدر',
    'kulit': 'جلد', 'gatal': 'حكة', 'bengkak': 'تورم', 'jatuh': 'أسقط', 'patah': 'كسر', 'pendarahan': 'نزيف',
    'perawat': 'ممرض', 'klinik': 'عيادة', 'kursi roda': 'كرسي متحرك', 'tongkat': 'عصا',
    /* dokumen & barang tambahan */
    'ktp': 'بطاقة الهوية', 'sim': 'رخصة قيادة', 'surat': 'رسالة', 'dokumen': 'وثيقة', 'fotokopi': 'نسخة',
    'boarding pass': 'بطاقة الصعود', 'kartu boarding': 'بطاقة الصعود', 'ransel': 'حقيبة ظهر',
    'dompet': 'محفظة', 'kartu kredit': 'بطاقة ائتمان', 'kartu debit': 'بطاقة خصم',
    /* ibadah tambahan */
    'miqat': 'ميقات', 'niat': 'نية', 'talbiyah': 'تلبية', 'tahallul': 'تحلل', 'cukur': 'أحلق',
    'kain ihram': 'ملابس الإحرام', 'mukena': 'ثوب الصلاة', 'sujud': 'سجود', 'ruku': 'ركوع', 'azan': 'أذان',
    'iqamah': 'إقامة', 'imam': 'إمام', 'muazin': 'مؤذن', 'khutbah': 'خطبة', 'salat jamaah': 'صلاة الجماعة',
    'salat jumat': 'صلاة الجمعة', 'tayamum': 'تيمم', 'hajar aswad': 'الحجر الأسود',
    'maqam ibrahim': 'مقام إبراهيم', 'bukit safa': 'جبل الصفا', 'bukit marwah': 'جبل المروة',
    /* waktu tambahan & angka tambahan */
    'waktu': 'وقت', 'hari': 'يوم', 'minggu': 'أسبوع', 'bulan': 'شهر', 'tahun': 'سنة', 'detik': 'ثانية',
    'subuh': 'فجر', 'zuhur': 'ظهر', 'asar': 'عصر', 'magrib': 'مغرب', 'isya': 'عشاء', 'fajar': 'فجر',
    'tengah malam': 'منتصف الليل', 'besok pagi': 'صباح الغد', 'kemarin sore': 'عصر الأمس',
    'sebelas': 'أحد عشر', 'dua belas': 'اثنا عشر', 'tiga belas': 'ثلاثة عشر', 'lima belas': 'خمسة عشر',
    'dua puluh lima': 'خمسة وعشرون', 'lima puluh': 'خمسون',
    /* kata sifat */
    'mudah': 'سهل', 'sulit': 'صعب', 'gampang': 'سهل', 'susah': 'صعب', 'hangat': 'دافئ', 'sejuk': 'بارد',
    'terang': 'مضيء', 'gelap': 'مظلم', 'ramai': 'مزدحم', 'sepi': 'هادئ', 'penuh': 'ممتلئ', 'kosong': 'فارغ',
    'berat': 'ثقيل', 'ringan': 'خفيف', 'tinggi': 'مرتفع', 'rendah': 'منخفض', 'panjang': 'طويل',
    'pendek': 'قصير', 'lebar': 'واسع', 'sempit': 'ضيق', 'kuat': 'قوي', 'lemah': 'ضعيف', 'senang': 'سعيد',
    'sedih': 'حزين', 'marah': 'غاضب', 'takut': 'خائف', 'tenang': 'هادئ', 'ngantuk': 'نعسان',
    'kenyang': 'شبعان', 'basah': 'مبلل', 'kering': 'جاف', 'bagus': 'جميل', 'jelek': 'قبيح',
    'cantik': 'جميلة', 'pintar': 'ذكي', 'bodoh': 'غبي', 'biasa': 'عادي', 'istimewa': 'خاص',
    /* keterangan & kata tanya tambahan */
    'sangat': 'جدا', 'sekali': 'جدا', 'agak': 'قليلا', 'lumayan': 'مقبول', 'terlalu': 'جدا',
    'hampir': 'تقريبا', 'sudah': 'قد', 'belum': 'لم', 'masih': 'ما زال', 'lagi': 'مرة أخرى',
    'juga': 'أيضا', 'hanya': 'فقط', 'saja': 'فقط', 'setiap': 'كل', 'masing-masing': 'كل واحد',
    'beberapa': 'بعض', 'cukup': 'كاف', 'lebih': 'أكثر', 'paling': 'الأكثر', 'sama': 'نفس',
    'beda': 'مختلف', 'lain': 'آخر', 'mengapa': 'لماذا', 'yang mana': 'أي', 'apakah': 'هل',
    'bisakah': 'هل يمكن', 'bolehkah': 'هل يمكن',
};
let activePlayer = null;
function speak(text, lang, opts) {
    if (!('speechSynthesis' in window)) {
        alert('Perangkat ini tidak mendukung pembacaan suara.');
        opts?.onError?.();
        return;
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang || 'ar-SA';
    u.rate = 0.85;
    const v = speechSynthesis.getVoices().find((voice) => voice.lang && voice.lang.toLowerCase().startsWith((lang || 'ar').slice(0, 2)));
    if (v)
        u.voice = v;
    u.onstart = () => opts?.onStart?.();
    u.onend = () => opts?.onEnd?.();
    u.onerror = () => opts?.onError?.();
    speechSynthesis.speak(u);
}
function stopSpeaking() {
    if ('speechSynthesis' in window)
        speechSynthesis.cancel();
    if (activePlayer) {
        const btn = activePlayer.querySelector('.play-btn');
        const status = activePlayer.querySelector('.audio-status');
        if (btn) {
            btn.classList.remove('playing');
            btn.textContent = '▶';
            btn.setAttribute('aria-label', 'Putar');
        }
        if (status)
            status.textContent = 'Berhenti — ketuk ▶ untuk memutar lagi';
        activePlayer = null;
    }
}
/* Pemutar suara ala audio player: tombol play bulat, label, status, tombol stop. */
function makeAudioPlayer(text, lang, label) {
    const player = document.createElement('div');
    player.className = 'audio-player';
    player.innerHTML =
        '<button type="button" class="play-btn" aria-label="Putar">▶</button>' +
            '<div class="audio-meta"><b>' + label + '</b><span class="audio-status">Suara TTS perangkat — ketuk ▶ untuk mendengarkan</span></div>' +
            '<button type="button" class="audio-stop" hidden>■ Berhenti</button>';
    const playBtn = player.querySelector('.play-btn');
    const stopBtn = player.querySelector('.audio-stop');
    const status = player.querySelector('.audio-status');
    playBtn.addEventListener('click', () => {
        if (activePlayer === player) {
            stopSpeaking();
            return;
        }
        stopSpeaking();
        activePlayer = player;
        playBtn.classList.add('playing');
        playBtn.textContent = '⏸';
        playBtn.setAttribute('aria-label', 'Jeda');
        stopBtn.hidden = false;
        status.textContent = 'Memutar…';
        speak(text, lang, {
            onEnd: () => {
                playBtn.classList.remove('playing');
                playBtn.textContent = '▶';
                stopBtn.hidden = true;
                status.textContent = 'Selesai ✓ — ketuk ▶ untuk memutar lagi';
                if (activePlayer === player)
                    activePlayer = null;
            },
            onError: () => {
                playBtn.classList.remove('playing');
                playBtn.textContent = '▶';
                stopBtn.hidden = true;
                status.textContent = 'Tidak dapat memutar di perangkat ini';
                if (activePlayer === player)
                    activePlayer = null;
            },
        });
    });
    stopBtn.addEventListener('click', () => stopSpeaking());
    return player;
}
/* ---------- Nama pasangan ---------- */
function renderNames() {
    const s = state.names.suami || 'Suami';
    const i = state.names.istri || 'Istri';
    $('#coupleLine').textContent =
        state.names.suami || state.names.istri ? s + ' & ' + i + ' — perjalanan umroh berdua' : 'Suami & Istri — perjalanan umroh berdua';
    $('#profileSummary').textContent = 'Suami: ' + (state.names.suami || '—') + ' · Istri: ' + (state.names.istri || '—');
    const ns = inputEl('#namaSuami');
    const ni = inputEl('#namaIstri');
    if (document.activeElement !== ns)
        ns.value = state.names.suami || '';
    if (document.activeElement !== ni)
        ni.value = state.names.istri || '';
}
function renderProgress() {
    const done = (who) => STAGES.filter((st) => state.progress[who] && state.progress[who][st.id]).length;
    const a = done('suami');
    const b = done('istri');
    $('#progressText').textContent =
        (state.names.suami || 'Suami') + ': ' + a + '/6 tahapan · ' + (state.names.istri || 'Istri') + ': ' + b + '/6 tahapan';
    $('#progressBar').style.width = Math.round(((a + b) / 12) * 100) + '%';
}
/* ---------- Tab ---------- */
$$('#tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
        $$('#tabs button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        $$('main > section').forEach((s) => {
            s.hidden = true;
        });
        const tab = btn.dataset.tab ?? '';
        $('#tab-' + tab).hidden = false;
        if (tab === 'tigaD')
            setTimeout(init3D, 50);
    });
});
function doaCard(d) {
    const wrap = document.createElement('article');
    wrap.className = 'card';
    wrap.innerHTML =
        '<h3>' + d.title + '</h3><p>' + d.desc + '</p><p class="arab">' + d.arab + '</p><p class="latin">' + d.latin + '</p>' +
            '<details><summary>🇮🇩 Arti Bahasa Indonesia ▸ Lihat</summary><p>' + d.arti + '</p></details>' +
            (d.tip ? '<p class="small">💡 <b>Tips berdua:</b> ' + d.tip + '</p>' : '') +
            (d.id
                ? '<p><label><input type="checkbox" data-who="suami" data-stage="' + d.id + '"> ' + (state.names.suami || 'Suami') + ' selesai</label> &nbsp; <label><input type="checkbox" data-who="istri" data-stage="' + d.id + '"> ' + (state.names.istri || 'Istri') + ' selesai</label></p>'
                : '');
    wrap.appendChild(makeAudioPlayer(d.arab, 'ar-SA', 'Dengarkan doa'));
    const note = document.createElement('p');
    note.className = 'small';
    note.textContent = 'Suara: TTS perangkat (Web Speech API), bukan rekaman manusia.';
    wrap.appendChild(note);
    wrap.querySelectorAll('input[type=checkbox]').forEach((cb) => {
        const who = cb.dataset.who;
        const stageId = cb.dataset.stage ?? '';
        cb.checked = !!(state.progress[who] && state.progress[who][stageId]);
        cb.addEventListener('change', () => {
            state.progress[who][stageId] = cb.checked;
            save();
        });
    });
    return wrap;
}
function renderStages() {
    const el = $('#stageList');
    el.innerHTML = '';
    STAGES.forEach((s) => el.appendChild(doaCard(s)));
}
function renderDoa() {
    const el = $('#doaList');
    el.innerHTML = '';
    EXTRA_DOA.forEach((d) => el.appendChild(doaCard({ title: d.t, desc: '', arab: d.arab, latin: d.latin, arti: d.arti, tip: '' })));
}
$$('[data-count]').forEach((b) => {
    b.addEventListener('click', () => {
        const k = b.dataset.count;
        const d = parseInt(b.dataset.d ?? '0', 10);
        if (d === 0)
            state.counters[k] = 0;
        else
            state.counters[k] = Math.max(0, Math.min(k === 'tasbih' ? 99999 : 7, state.counters[k] + d));
        updateCounterUI();
        save();
    });
});
let renderer = null;
let scene = null;
let camera = null;
let sceneCanvas = null;
let threeReady = false;
let spin = false;
let theta = 0.45;
let phi = 1.12;
let dist = 18;
/* --- Referensi scene yang berubah mengikuti tema terang/gelap --- */
let sceneSun = null;
let sceneFill = null;
let sceneAmb = null;
let sceneHemi = null;
let skyDayTex = null;
let skyNightTex = null;
let sceneLamps = [];
let marbleTex = null;
let sceneLabels = [];
let plazaMat = null;
let matafMat = null;
let corridorMat = null;
let wallMat = null;
/* Tema 3D mengikuti state.theme; dipanggil dari applyTheme() dan akhir init3D(). */
function applySceneTheme() {
    if (!threeReady || !scene)
        return;
    const dark = state.theme === 'dark';
    scene.background = dark ? skyNightTex : skyDayTex;
    if (scene.fog)
        scene.fog.color.setHex(dark ? 0x0d1b33 : 0xc97a45);
    if (sceneSun) {
        sceneSun.intensity = dark ? 0.22 : 0.85;
        sceneSun.color.setHex(dark ? 0x9db8e8 : 0xffd9a0);
    }
    if (sceneFill)
        sceneFill.intensity = dark ? 0.1 : 0.25;
    if (sceneAmb)
        sceneAmb.intensity = dark ? 0.14 : 0.22;
    if (sceneHemi)
        sceneHemi.intensity = dark ? 0.2 : 0.4;
    sceneLamps.forEach((l) => {
        l.visible = dark;
    });
    if (plazaMat)
        plazaMat.color.setHex(dark ? 0x6b5f45 : 0xc4ab7c);
    if (matafMat)
        matafMat.color.setHex(dark ? 0x7a6a4d : 0xd9c49a);
    if (corridorMat)
        corridorMat.color.setHex(dark ? 0x5c6658 : 0xbfc9b4);
    if (wallMat)
        wallMat.color.setHex(dark ? 0x6e6752 : 0xd9d0b4);
}
const HOTSPOTS = [
    { id: 'kabab', x: 0, y: 2.2, z: 0, t: "Ka'bah", d: "Baitullah di tengah Mataf. Tawaf mengelilinginya 7 kali dengan Ka'bah di sebelah kiri, dimulai dan diakhiri di Hajar Aswad." },
    { id: 'mataf', x: 4.5, y: 0.6, z: 3, t: 'Mataf (area Tawaf)', d: 'Lantai marmer tempat tawaf. Jaga putaran kalian dengan penghitung Tawaf di tab Tahapan.' },
    { id: 'maqam', x: -4.3, y: 1.3, z: 3.0, t: 'Maqam Ibrahim', d: 'Setelah tawaf, salat 2 rakaat di belakang Maqam Ibrahim bila memungkinkan, lalu minum air Zamzam.' },
    { id: 'safa', x: -7, y: 1, z: -4, t: 'Bukit Safa', d: "Titik awal Sa'i. Sa'i dilakukan 7 kali antara Safa dan Marwah, berakhir di Marwah." },
    { id: 'marwah', x: 7, y: 1, z: -4, t: 'Bukit Marwah', d: "Titik akhir Sa'i (kali ke-7)." },
    { id: 'zamzam', x: 3, y: 0.8, z: -3, t: 'Air Zamzam', d: 'Minum air Zamzam setelah tawaf dan berdoa.' },
    /* Pintu masuk utama Masjidil Haram — posisi skematis di sekeliling Mataf
     * (depan = selatan, belakang = utara). Tanpa informasi pintu Ka'bah. */
    { id: 'gate1', x: -11, y: 0.8, z: 3, t: 'Pintu 1 — Bab Malik Abdul Aziz', s: 'Pintu 1', d: 'Pintu utama di sisi selatan, menghadap Menara Jam (Abraj Al Bait). Langsung ke Mataf. Nama Arab: باب الملك عبد العزيز.' },
    { id: 'gate45', x: 6, y: 0.8, z: -12, t: 'Pintu 45 — Bab al-Fath', s: 'Pintu 45', d: 'Sisi utara, dekat Marwah. Nama Arab: باب الفتح.' },
    { id: 'gate62', x: -11.5, y: 0.8, z: -4.5, t: 'Pintu 62 — Bab al-Umrah', s: 'Pintu 62', d: 'Sisi barat / barat laut — jalur langsung ke Mataf, populer untuk jemaah umrah (beberapa panduan menulis 62–63). Nama Arab: باب العمرة.' },
    { id: 'gate79', x: -12.5, y: 0.8, z: -0.5, t: 'Pintu 79 — Bab Malik Fahd', s: 'Pintu 79', d: 'Sisi barat / barat daya, dekat Jabal Omar. Langsung ke Mataf. Nama Arab: باب الملك فهد.' },
    { id: 'gate100', x: -6, y: 0.8, z: -12, t: 'Pintu 100 — Bab Malik Abdullah', s: 'Pintu 100', d: 'Sisi utara — pintu perluasan Raja Abdullah. Nama Arab: باب الملك عبد الله.' },
    { id: 'gatesalam', x: 12.5, y: 0.8, z: -4, t: 'Bab as-Salam (tanpa nomor)', s: 'Bab as-Salam', d: 'Sisi timur, dekat Mas\u2019a / Marwah. Pintu bersejarah, tidak bernomor resmi. Nama Arab: باب السلام.' },
];
/* Label informasi mengambang di dalam tampilan 3D (HTML overlay yang
 * mengikuti posisi 3D). Titik jangkar di atas objek supaya label tidak
 * menutupi Ka'bah. Klik label = tampilkan penjelasannya. */
const LABEL_ANCHOR = {
    kabab: [0, 4.5, 0],
    mataf: [4.5, 1.9, 3],
    maqam: [-4.3, 3.1, 3.0],
    safa: [-7, 2.9, -5.2],
    marwah: [7, 2.9, -5.2],
    zamzam: [3, 2.4, -3],
    gate1: [-11, 3.9, 3],
    gate45: [6, 2.8, -12],
    gate62: [-15.8, 3.6, -4.5],
    gate79: [-12.5, 2.0, -0.5],
    gate100: [-6, 3.4, -12],
    gatesalam: [12.5, 2.6, -4],
};
function buildSceneLabels() {
    const box = $('#sceneLabels');
    box.innerHTML = '';
    sceneLabels = [];
    HOTSPOTS.forEach((h) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'scene-label';
        b.textContent = h.s || h.t;
        b.addEventListener('click', () => {
            showHot(h);
            sceneLabels.forEach((l) => l.el.classList.toggle('active', l.hot === h));
        });
        box.appendChild(b);
        const a = LABEL_ANCHOR[h.id] || [h.x, h.y + 1, h.z];
        sceneLabels.push({ el: b, pos: new THREE.Vector3(a[0], a[1], a[2]), hot: h });
    });
}
function updateSceneLabels() {
    if (!sceneLabels.length || !camera || !sceneCanvas)
        return;
    const w = sceneCanvas.clientWidth;
    const h = sceneCanvas.clientHeight;
    const v = new THREE.Vector3();
    sceneLabels.forEach((l) => {
        v.copy(l.pos).project(camera);
        if (v.z > 1 || v.z < -1) {
            l.el.style.display = 'none';
            return;
        }
        l.el.style.display = '';
        /* Jepit posisi di dalam canvas supaya label tidak pernah terpotong
         * di tepi atas/bawah/kiri/kanan saat kamera diputar atau di-zoom. */
        const x = Math.max(70, Math.min(w - 70, (v.x * 0.5 + 0.5) * w));
        const y = Math.max(20, Math.min(h - 20, (-v.y * 0.5 + 0.5) * h));
        l.el.style.left = x.toFixed(1) + 'px';
        l.el.style.top = y.toFixed(1) + 'px';
    });
}
function showHot(h) {
    $('#infoPanel').innerHTML = '<b>' + h.t + '</b><br>' + h.d;
    sceneLabels.forEach((l) => l.el.classList.toggle('active', l.hot === h));
}
function init3D() {
    if (threeReady)
        return;
    const canvas = $('#scene');
    if (!window.THREE) {
        $('#infoPanel').innerHTML = '<b>3D tidak dapat dimuat.</b><br>File three.min.js tidak ditemukan — pastikan semua file aplikasi ada di folder yang sama.';
        return;
    }
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    sceneCanvas = canvas;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(canvas.clientWidth, 460, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding)
        renderer.outputEncoding = THREE.sRGBEncoding;
    /* Tone mapping filmik (ACES) supaya cahaya, emas, dan kiswah hitam
     * terlihat seperti foto — bukan seperti kartun yang terlalu terang. */
    if (THREE.ACESFilmicToneMapping) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
    }
    scene = new THREE.Scene();
    /* Environment map prosedural (langit + matahari + lantai hangat) supaya
     * emas dan marmer memantul natural. Dibangun sekali dari scene kecil. */
    try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envScene = new THREE.Scene();
        const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: 0x9db8d6 }));
        envScene.add(envSky);
        const envSun = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshBasicMaterial({ color: 0xffe9b0 }));
        envSun.position.set(12, 20, 6);
        envSun.lookAt(0, 0, 0);
        envScene.add(envSun);
        const envFloor = new THREE.Mesh(new THREE.CircleGeometry(48, 24), new THREE.MeshBasicMaterial({ color: 0x8a7a5c }));
        envFloor.rotation.x = -Math.PI / 2;
        envFloor.position.y = -2;
        envScene.add(envFloor);
        const envTex = pmrem.fromScene(envScene, 0.04);
        scene.environment = envTex.texture;
        pmrem.dispose();
    }
    catch {
        /* tanpa environment map pun scene tetap jalan */
    }
    /* Tekstur marmer prosedural resolusi tinggi (urat + bintik halus). */
    const makeMarbleTexture = (base, vein) => {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 1024;
        const g = c.getContext('2d');
        g.fillStyle = base;
        g.fillRect(0, 0, 1024, 1024);
        let seed = 7;
        const rnd = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        /* urat marmer: garis bergelombang tipis */
        for (let i = 0; i < 34; i++) {
            g.strokeStyle = vein;
            g.globalAlpha = 0.05 + rnd() * 0.1;
            g.lineWidth = 0.8 + rnd() * 2.2;
            g.beginPath();
            let x = rnd() * 1024;
            let y = rnd() * 1024;
            g.moveTo(x, y);
            for (let s = 0; s < 6; s++) {
                x += (rnd() - 0.5) * 320;
                y += (rnd() - 0.5) * 320;
                g.quadraticCurveTo(x + (rnd() - 0.5) * 120, y + (rnd() - 0.5) * 120, x, y);
            }
            g.stroke();
        }
        /* bintik halus */
        g.globalAlpha = 0.05;
        for (let i = 0; i < 2600; i++) {
            g.fillStyle = rnd() > 0.5 ? '#ffffff' : '#8a7a5c';
            g.fillRect(rnd() * 1024, rnd() * 1024, 1.6, 1.6);
        }
        g.globalAlpha = 1;
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding)
            tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return tex;
    };
    marbleTex = makeMarbleTexture('#f2ead6', '#b8a888');
    /* langit senja yang lebih dalam (tidak pucat): biru dalam di atas, jingga hangat di horizon */
    skyDayTex = (() => {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 512;
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 0, 512);
        grad.addColorStop(0, '#2f5d8a');
        grad.addColorStop(0.45, '#b97a45');
        grad.addColorStop(0.72, '#e07f3e');
        grad.addColorStop(1, '#c96a2e');
        g.fillStyle = grad;
        g.fillRect(0, 0, 4, 512);
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding)
            tex.encoding = THREE.sRGBEncoding;
        return tex;
    })();
    /* langit malam: biru gelap + bintang samar + bulan */
    skyNightTex = (() => {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 512;
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 0, 512);
        grad.addColorStop(0, '#04060f');
        grad.addColorStop(0.55, '#0d1b33');
        grad.addColorStop(1, '#1b2f52');
        g.fillStyle = grad;
        g.fillRect(0, 0, 1024, 512);
        /* bintang: pseudo-acak deterministik supaya stabil antar render */
        let seed = 42;
        const rnd = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        for (let i = 0; i < 220; i++) {
            const x = rnd() * 1024;
            const y = rnd() * 300;
            const r = 0.6 + rnd() * 1.4;
            g.fillStyle = 'rgba(255,255,255,' + (0.35 + rnd() * 0.6).toFixed(2) + ')';
            g.beginPath();
            g.arc(x, y, r, 0, Math.PI * 2);
            g.fill();
        }
        /* bulan */
        const mg = g.createRadialGradient(830, 110, 8, 830, 110, 70);
        mg.addColorStop(0, 'rgba(255,244,200,.95)');
        mg.addColorStop(0.25, 'rgba(255,244,200,.45)');
        mg.addColorStop(1, 'rgba(255,244,200,0)');
        g.fillStyle = mg;
        g.beginPath();
        g.arc(830, 110, 70, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#f7efc8';
        g.beginPath();
        g.arc(830, 110, 26, 0, Math.PI * 2);
        g.fill();
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding)
            tex.encoding = THREE.sRGBEncoding;
        return tex;
    })();
    scene.background = skyDayTex;
    scene.fog = new THREE.Fog(0xc97a45, 30, 60);
    camera = new THREE.PerspectiveCamera(44, canvas.clientWidth / 460, 0.1, 200);
    /* --- Pencahayaan: matahari sore yang lebih lembut supaya kiswah tetap hitam --- */
    sceneAmb = new THREE.AmbientLight(0xfff4dd, 0.22);
    scene.add(sceneAmb);
    sceneHemi = new THREE.HemisphereLight(0xffeec4, 0x8a6a4a, 0.4);
    scene.add(sceneHemi);
    sceneSun = new THREE.DirectionalLight(0xffd9a0, 0.85);
    sceneSun.position.set(10, 16, 8);
    sceneSun.castShadow = true;
    sceneSun.shadow.mapSize.set(2048, 2048);
    sceneSun.shadow.camera.left = -16;
    sceneSun.shadow.camera.right = 16;
    sceneSun.shadow.camera.top = 16;
    sceneSun.shadow.camera.bottom = -16;
    sceneSun.shadow.camera.far = 50;
    sceneSun.shadow.bias = -0.0005;
    scene.add(sceneSun);
    sceneFill = new THREE.DirectionalLight(0xbfd8ff, 0.25);
    sceneFill.position.set(-8, 6, -10);
    scene.add(sceneFill);
    /* lampu masjid untuk mode malam (hanya menyala di dark mode) */
    sceneLamps = [];
    [
        [4.5, 4.5, 0],
        [-4.5, 4.5, 0],
        [0, 5, -6],
    ].forEach((p) => {
        const lamp = new THREE.PointLight(0xffc46b, 0.9, 20, 1.5);
        lamp.position.set(p[0], p[1], p[2]);
        lamp.visible = false;
        scene.add(lamp);
        sceneLamps.push(lamp);
    });
    const gold = (rough) => new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.85, roughness: rough == null ? 0.3 : rough });
    const marble = (c) => new THREE.MeshStandardMaterial({ map: marbleTex || null, color: c || 0xe9e4d6, roughness: 0.85, metalness: 0.02 });
    const M = (geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        return m;
    };
    /* --- Lantai marmer Mataf krem hangat yang lebih dalam (tidak putih menyilaukan) --- */
    plazaMat = marble(0xc4ab7c);
    const plaza = M(new THREE.CylinderGeometry(15, 15, 0.3, 64), plazaMat, 0, -0.15, 0);
    plaza.receiveShadow = true;
    scene.add(plaza);
    matafMat = marble(0xd9c49a);
    const mataf = M(new THREE.CylinderGeometry(11.5, 11.5, 0.34, 64), matafMat, 0, -0.13, 0);
    mataf.receiveShadow = true;
    scene.add(mataf);
    [3.8, 5.2, 6.6, 8.0, 9.4, 10.6].forEach((r, i) => {
        const ring = M(new THREE.RingGeometry(r - 0.03, r + 0.03, 72), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x2e7d5b : 0xb08d3e, side: THREE.DoubleSide, transparent: true, opacity: 0.22 }), 0, 0.05, 0);
        ring.rotation.x = -Math.PI / 2;
        scene.add(ring);
    });
    /* garis radial samar dari Ka'bah ke tepi Mataf */
    for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const line = M(new THREE.PlaneGeometry(0.06, 6.4), new THREE.MeshBasicMaterial({ color: 0x0e6b4f, transparent: true, opacity: 0.08, side: THREE.DoubleSide }), Math.sin(a) * 7.2, 0.05, Math.cos(a) * 7.2);
        line.rotation.x = -Math.PI / 2;
        line.rotation.z = -a;
        scene.add(line);
    }
    /* --- Ka'bah: kiswah hitam berkilau halus --- */
    /* Sabuk emas (hizam) resolusi tinggi 2048×256 supaya kaligrafi tajam. */
    const kiswahTex = (() => {
        const c = document.createElement('canvas');
        c.width = 2048;
        c.height = 256;
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0, '#e8c85c');
        grad.addColorStop(0.25, '#c9a227');
        grad.addColorStop(0.75, '#a8821c');
        grad.addColorStop(1, '#d9b978');
        g.fillStyle = grad;
        g.fillRect(0, 0, 2048, 256);
        /* anyaman kain halus */
        g.strokeStyle = 'rgba(120,90,20,.12)';
        g.lineWidth = 1;
        for (let x = 0; x < 2048; x += 8) {
            g.beginPath();
            g.moveTo(x, 0);
            g.lineTo(x, 256);
            g.stroke();
        }
        g.strokeStyle = 'rgba(122,92,16,.85)';
        g.lineWidth = 8;
        g.strokeRect(12, 12, 2024, 232);
        g.strokeStyle = 'rgba(255,240,190,.6)';
        g.lineWidth = 4;
        g.strokeRect(28, 28, 1992, 200);
        g.fillStyle = '#6d5310';
        g.font = 'bold 108px "Traditional Arabic", serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (let i = 0; i < 4; i++)
            g.fillText('الله أكبر', 256 + i * 512, 132);
        const tex = new THREE.CanvasTexture(c);
        if (THREE.sRGBEncoding)
            tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return tex;
    })();
    const kabah = new THREE.Group();
    /* kiswah hitam pekat: kain kasar yang hampir tidak memantulkan cahaya,
       dipakai bersama untuk dinding dan atap supaya warnanya sama persis */
    const kiswahMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.95, metalness: 0.0 });
    const body = M(new THREE.BoxGeometry(3, 3.4, 3), kiswahMat, 0, 1.7, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    kabah.add(body);
    /* lis emas di dasar kiswah */
    kabah.add(M(new THREE.BoxGeometry(3.06, 0.09, 3.06), gold(0.35), 0, 0.2, 0));
    /* sabuk emas (hizam) dengan kaligrafi — lebih lebar supaya terlihat dari kamera */
    const band = M(new THREE.BoxGeometry(3.08, 0.72, 3.08), new THREE.MeshStandardMaterial({ map: kiswahTex, metalness: 0.7, roughness: 0.35 }), 0, 2.85, 0);
    band.castShadow = true;
    kabah.add(band);
    /* atap hitam pekat — material kiswah yang sama dengan dinding */
    kabah.add(M(new THREE.BoxGeometry(3.04, 0.1, 3.04), kiswahMat, 0, 3.44, 0));
    /* talang emas (mizab) di sisi utara atap */
    const mizab = M(new THREE.BoxGeometry(0.22, 0.14, 0.9), gold(0.25), 0.7, 3.42, -1.75);
    mizab.rotation.x = 0.12;
    kabah.add(mizab);
    /* Hajar Aswad — batu kecil keperakan di sudut timur */
    const hajar = M(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.85, roughness: 0.25 }), 1.52, 1.35, 0.9);
    hajar.scale.set(0.6, 1, 1);
    kabah.add(hajar);
    scene.add(kabah);
    /* --- Maqam Ibrahim: kaca jernih berbingkai emas dengan batu di dalamnya --- */
    const maqam = new THREE.Group();
    maqam.position.set(-4.3, 0, 3.0);
    const mBase = M(new THREE.CylinderGeometry(0.75, 0.88, 0.32, 24), marble(0xd8cfae), 0, 0.2, 0);
    mBase.castShadow = true;
    maqam.add(mBase);
    /* batu Maqam di dalam kaca */
    const stone = M(new THREE.BoxGeometry(0.42, 0.62, 0.42), new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 0.9, flatShading: true }), 0, 0.68, 0);
    stone.castShadow = true;
    maqam.add(stone);
    /* kaca yang lebih tinggi dan jernih supaya batu di dalamnya terlihat */
    const glass = M(new THREE.BoxGeometry(0.95, 1.35, 0.95), new THREE.MeshStandardMaterial({ color: 0xd8f0e8, transparent: true, opacity: 0.3, roughness: 0.05, metalness: 0.05 }), 0, 1.04, 0);
    maqam.add(glass);
    /* bingkai emas yang lebih tebal di keempat sisi kaca */
    [[0, 0, 0.5], [0, 0, -0.5]].forEach((p) => maqam.add(M(new THREE.BoxGeometry(1.05, 1.42, 0.1), gold(0.35), p[0], 1.04, p[2])));
    [[0.5, 0, 0], [-0.5, 0, 0]].forEach((p) => maqam.add(M(new THREE.BoxGeometry(0.1, 1.42, 1.05), gold(0.35), p[0], 1.04, p[2])));
    /* lis emas di atas dan bawah kaca */
    maqam.add(M(new THREE.BoxGeometry(1.06, 0.08, 1.06), gold(0.35), 0, 1.78, 0));
    maqam.add(M(new THREE.BoxGeometry(1.06, 0.08, 1.06), gold(0.35), 0, 0.36, 0));
    const dome = M(new THREE.SphereGeometry(0.58, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), gold(0.3), 0, 1.78, 0);
    dome.castShadow = true;
    maqam.add(dome);
    maqam.add(M(new THREE.SphereGeometry(0.09, 10, 8), gold(0.3), 0, 2.39, 0));
    scene.add(maqam);
    /* --- Koridor Sa'i dengan Bukit Safa & Marwah --- */
    corridorMat = marble(0xbfc9b4);
    const corridor = M(new THREE.BoxGeometry(15, 0.4, 2.4), corridorMat, 0, 0.2, -5.2);
    corridor.receiveShadow = true;
    scene.add(corridor);
    const hill = (x, z, c) => {
        /* alas batu */
        const base = M(new THREE.CylinderGeometry(1.7, 1.9, 0.4, 20), new THREE.MeshStandardMaterial({ color: 0x6b5f4c, roughness: 1 }), x, 0.55, z);
        base.castShadow = true;
        base.receiveShadow = true;
        scene.add(base);
        /* bukit berbatu: tumpukan bongkahan tak beraturan, bukan kerucut halus */
        const rockMat = (col) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.95, flatShading: true });
        const mound = [
            { geo: new THREE.DodecahedronGeometry(1.15, 0), px: 0, py: 1.15, pz: 0, col: c },
            { geo: new THREE.DodecahedronGeometry(0.85, 0), px: 0.55, py: 1.75, pz: 0.25, col: c },
            { geo: new THREE.DodecahedronGeometry(0.7, 0), px: -0.5, py: 1.6, pz: -0.3, col: c },
            { geo: new THREE.DodecahedronGeometry(0.55, 0), px: 0.05, py: 2.35, pz: -0.05, col: 0x9a8f78 },
        ];
        mound.forEach((r) => {
            const m = M(r.geo, rockMat(r.col), x + r.px, r.py, z + r.pz);
            m.rotation.set(r.px, r.py, r.pz);
            m.castShadow = true;
            m.receiveShadow = true;
            scene.add(m);
        });
        /* batu-batu kecil di lereng */
        for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 + 0.5;
            const rock = M(new THREE.DodecahedronGeometry(0.28, 0), new THREE.MeshStandardMaterial({ color: 0x5d5342, roughness: 1, flatShading: true }), x + Math.sin(a) * 0.95, 0.95, z + Math.cos(a) * 0.95);
            rock.castShadow = true;
            scene.add(rock);
        }
        /* penanda emas datar di puncak — bukan bola emas */
        const cap = M(new THREE.CylinderGeometry(0.34, 0.38, 0.08, 20), gold(0.35), x, 2.82, z);
        scene.add(cap);
    };
    hill(-6.8, -5.2, 0x8a7f6a);
    hill(6.8, -5.2, 0x7d7466);
    for (let x = -6; x <= 6; x += 2) {
        scene.add(M(new THREE.BoxGeometry(0.14, 0.5, 0.14), gold(0.4), x, 0.65, -4.1));
    }
    /* --- Menara Masjidil Haram --- */
    const minaret = (x, z) => {
        const grp = new THREE.Group();
        grp.position.set(x, 0, z);
        const base = M(new THREE.BoxGeometry(0.9, 1.2, 0.9), marble(0xf2ead8), 0, 0.6, 0);
        base.castShadow = true;
        grp.add(base);
        const shaft = M(new THREE.CylinderGeometry(0.26, 0.34, 4.6, 12), new THREE.MeshStandardMaterial({ color: 0xf5efdd, roughness: 0.7 }), 0, 3.5, 0);
        shaft.castShadow = true;
        grp.add(shaft);
        [2.7, 4.5].forEach((y) => {
            grp.add(M(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 12), gold(0.35), 0, y, 0));
            grp.add(M(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 12), marble(0xf2ead8), 0, y + 0.22, 0));
        });
        const cone = M(new THREE.ConeGeometry(0.34, 1.5, 12), new THREE.MeshStandardMaterial({ color: 0x0e6b4f, roughness: 0.5, metalness: 0.3 }), 0, 6.5, 0);
        cone.castShadow = true;
        grp.add(cone);
        grp.add(M(new THREE.SphereGeometry(0.09, 10, 8), gold(0.3), 0, 7.35, 0));
        scene.add(grp);
    };
    minaret(-9, -9);
    minaret(9, -9);
    minaret(-9, 9);
    minaret(9, 9);
    minaret(-9.2, 0);
    minaret(9.2, 0);
    /* --- Dinding rendah sekeliling Mataf (bayangan arsitektur masjid) --- */
    wallMat = new THREE.MeshStandardMaterial({ color: 0xd9d0b4, roughness: 0.9 });
    const wall = M(new THREE.TorusGeometry(13.2, 0.28, 10, 64), wallMat, 0, 0.4, 0);
    wall.rotation.x = Math.PI / 2;
    scene.add(wall);
    window._hot = [];
    HOTSPOTS.forEach((h) => {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 16), new THREE.MeshBasicMaterial({ color: 0xd9b978 }));
        s.position.set(h.x, h.y, h.z);
        s.userData.hot = h;
        scene.add(s);
        window._hot.push(s);
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24), new THREE.MeshBasicMaterial({ color: 0xd9b978, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
        halo.position.set(h.x, h.y, h.z);
        halo.lookAt(camera.position);
        scene.add(halo);
        s.userData.halo = halo;
    });
    buildSceneLabels();
    const ray = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let dragging = false;
    let lx = 0;
    let ly = 0;
    canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        lx = e.clientX;
        ly = e.clientY;
    });
    window.addEventListener('pointerup', () => {
        dragging = false;
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!dragging)
            return;
        theta -= (e.clientX - lx) * 0.008;
        phi = Math.max(0.25, Math.min(1.45, phi - (e.clientY - ly) * 0.005));
        lx = e.clientX;
        ly = e.clientY;
    });
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        dist = Math.max(7, Math.min(28, dist + e.deltaY * 0.02));
    }, { passive: false });
    canvas.addEventListener('click', (e) => {
        const r = canvas.getBoundingClientRect();
        mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        ray.setFromCamera(mouse, camera);
        const hit = ray.intersectObjects(window._hot);
        if (hit.length)
            showHot(hit[0].object.userData.hot);
    });
    $('#zoomIn').onclick = () => {
        dist = Math.max(7, dist - 2);
    };
    $('#zoomOut').onclick = () => {
        dist = Math.min(28, dist + 2);
    };
    $('#spinToggle').onclick = (e) => {
        spin = !spin;
        e.target.textContent = '⟳ Putar otomatis: ' + (spin ? 'menyala' : 'mati');
    };
    $$('[data-view]').forEach((b) => {
        b.addEventListener('click', () => {
            const view = b.dataset.view ?? '';
            if (view === 'sai') {
                theta = 0;
                phi = 1.12;
                dist = 18;
                showHot(HOTSPOTS[3]);
            }
            else if (view === 'maqam') {
                theta = -0.8;
                phi = 1.1;
                dist = 12;
                showHot(HOTSPOTS[2]);
            }
            else {
                theta = 0.45;
                phi = 1.12;
                dist = 18;
                showHot(HOTSPOTS[0]);
            }
        });
    });
    threeReady = true;
    applySceneTheme();
    const loop = () => {
        requestAnimationFrame(loop);
        if (spin)
            theta += 0.004;
        const t = performance.now() / 1000;
        window._hot.forEach((s, i) => {
            const p = 1 + 0.18 * Math.sin(t * 2.5 + i);
            s.scale.set(p, p, p);
            if (s.userData.halo)
                s.userData.halo.lookAt(camera.position);
        });
        camera.position.set(dist * Math.sin(phi) * Math.sin(theta), dist * Math.cos(phi), dist * Math.sin(phi) * Math.cos(theta));
        camera.lookAt(0, 2.0, 0);
        updateSceneLabels();
        renderer.render(scene, camera);
    };
    loop();
}
function renderGates() {
    document.querySelectorAll('#gateList, #gateListPanduan').forEach((el) => {
        el.innerHTML = '';
        GATES.forEach((g) => {
            const b = document.createElement('button');
            const title = g.no ? 'Pintu ' + g.no + ' — ' + g.n : g.n;
            b.innerHTML = '<b>' + title + '</b><br><span dir="rtl" lang="ar">' + g.ar + '</span><br><span class="small">' + g.l + '</span>';
            b.onclick = () => {
                $('#infoPanel').innerHTML = '<b>' + title + '</b><br>' + g.l;
            };
            el.appendChild(b);
        });
    });
}
/* Transliterasi kata Indonesia ke huruf Arab — dipakai HANYA untuk kata yang
 * tidak ada di kamus, supaya hasil terjemahan tetap murni huruf Arab dan
 * tidak ada kata Indonesia yang menyelinap ke dalam kalimat Arab. */
function transliterateId(word) {
    const digraphs = {
        ng: 'نغ', ny: 'ني', sy: 'ش', kh: 'خ', ch: 'تش', th: 'ث', sh: 'ش', dh: 'ذ', gh: 'غ',
    };
    const singles = {
        a: 'ا', b: 'ب', c: 'تش', d: 'د', e: 'ي', f: 'ف', g: 'غ', h: 'ه', i: 'ي', j: 'ج', k: 'ك',
        l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب', q: 'ق', r: 'ر', s: 'س', t: 'ت', u: 'و', v: 'ف',
        w: 'و', x: 'كس', y: 'ي', z: 'ز', "'": 'ء',
    };
    let out = '';
    const w = word.toLowerCase();
    let i = 0;
    while (i < w.length) {
        const two = w.slice(i, i + 2);
        if (digraphs[two]) {
            out += digraphs[two];
            i += 2;
        }
        else {
            out += singles[w[i]] || '';
            i++;
        }
    }
    return out || word;
}
/* Transliterasi kata Arab ke huruf Latin — dipakai HANYA untuk kata yang tidak
 * ada di kamus saat arah Arab → Indonesia, supaya hasilnya tetap murni Latin. */
function transliterateAr(word) {
    const map = {
        ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'ts', ج: 'j', ح: 'h', خ: 'kh', د: 'd',
        ذ: 'dz', ر: 'r', ز: 'z', س: 's', ش: 'sy', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: "'", غ: 'gh',
        ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', ة: 'h', و: 'w', ي: 'y', ى: 'a',
        ؤ: 'u', ئ: 'i', ء: "'",
    };
    return word
        .replace(/[ً-ٰٟـ]/g, '')
        .split('')
        .map((ch) => map[ch] || '')
        .join('');
}
/* Terjemah kata-per-kata dengan longest-match (kunci DICT 1-3 kata).
 * Mengembalikan teks Arab dan daftar kata yang tidak ada di kamus.
 * Kata yang tidak dikenal DITRANSLITERASI ke huruf Arab (bukan dibiarkan
 * dalam huruf Latin), jadi kalimat hasil selalu murni huruf Arab. */
function translateWords(text) {
    const clean = text
        .trim()
        .toLowerCase()
        .replace(/[؟?!.,;:،()"]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean)
        return { ar: '', unknown: [] };
    const words = clean.split(' ');
    const out = [];
    const unknown = [];
    let i = 0;
    while (i < words.length) {
        let matched = false;
        for (let len = 3; len >= 1; len--) {
            if (i + len > words.length)
                continue;
            const key = words.slice(i, i + len).join(' ');
            const hit = DICT[key];
            if (hit) {
                out.push(hit);
                i += len;
                matched = true;
                break;
            }
        }
        if (!matched) {
            out.push(transliterateId(words[i]));
            unknown.push(words[i]);
            i++;
        }
    }
    return { ar: out.join(' '), unknown };
}
/* Frasa terdekat dari buku frasa untuk disarankan bila ada kata yang hilang. */
function nearestPhrase(text) {
    const words = text.toLowerCase().split(/\s+/);
    let best = null;
    let bestScore = 0;
    PHRASES.forEach((p) => {
        const idWords = p.id.toLowerCase().split(/\s+/);
        const score = words.filter((w) => w.length > 2 && idWords.some((iw) => iw.indexOf(w) === 0 || w.indexOf(iw.replace(/[?.]/g, '')) === 0)).length;
        if (score > bestScore) {
            bestScore = score;
            best = p;
        }
    });
    return best ? 'Coba frasa terdekat: "' + best.id + '" — ' + best.ar : '';
}
function translateFree(text, dir) {
    const key = text.trim().toLowerCase().replace(/[?.!]+$/, '');
    /* Frasa: hanya cocok persis. (Pencocokan "awalan frasa" dihapus karena
     * pernah salah: "Saya mau makan bakso..." malah mengambil terjemahan
     * frasa pendek "Saya mau makan." dan membuang sisa kalimatnya.) */
    const strip = (s) => s.toLowerCase().replace(/[?.!]+$/, '');
    const hit = PHRASES.find((p) => strip(p.id) === key);
    if (hit) {
        return dir === 'id-ar'
            ? { ar: hit.ar, la: hit.la, note: 'Ditemukan di buku frasa bawaan (offline).' }
            : { ar: hit.id, la: '', note: 'Ditemukan di buku frasa bawaan (offline).' };
    }
    if (dir === 'id-ar') {
        /* Kata kerja yang kalau didahului "mau/ingin" memakai "أن" (mis. "saya
         * mau makan" → "أريد أن آكل"), bukan sekadar "أريد آكل". */
        const WANT_VERBS = new Set([
            'makan', 'minum', 'tidur', 'istirahat', 'pergi', 'pulang', 'duduk', 'berdiri', 'jalan',
            'berjalan', 'berlari', 'bangun', 'mandi', 'beli', 'membeli', 'cari', 'mencari', 'naik',
            'turun', 'baca', 'tulis', 'memotret', 'berfoto', 'sewa', 'pinjam', 'kirim', 'pesan',
            'ganti', 'cuci', 'masak', 'belajar', 'kerja', 'berdoa', 'berwudu', 'berpuasa',
        ]);
        /* Pola kalimat umum jemaah — dicek sebelum kata-per-kata. */
        const patterns = [
            [/^(?:saya |aku )?(?:mau|ingin) ke (.+)$/, (t) => 'أريد الذهاب إلى ' + t.ar],
            [/^(?:saya |aku )?butuh (.+)$/, (t) => 'أحتاج إلى ' + t.ar],
            [/^di mana (.+)$/, (t) => 'أين ' + t.ar + '؟'],
            [/^berapa (?:harga|harganya) (.+)$/, (t) => 'كم سعر ' + t.ar + '؟'],
            [/^tolong (.+)$/, (t) => 'من فضلك ' + t.ar],
            [/^(?:saya |aku )?tersesat/, () => 'أنا ضائع، من فضلك ساعدني'],
            [
                /^(?:saya |aku )?(?:mau|ingin) (.+)$/,
                (t, slot) => (WANT_VERBS.has(slot.split(' ')[0]) ? 'أريد أن ' + t.ar : 'أريد ' + t.ar),
            ],
        ];
        for (const [re, build] of patterns) {
            const m = key.match(re);
            if (m) {
                const slot = m[1] === undefined ? '' : m[1];
                const t = slot ? translateWords(slot) : { ar: '', unknown: [] };
                const note = t.unknown.length === 0
                    ? 'Terjemahan offline dari kamus bawaan (pola kalimat umum).'
                    : 'Kata yang belum ada di kamus (ditulis dengan huruf Arab di atas): ' +
                        t.unknown.join(', ') +
                        '. ' +
                        nearestPhrase(text);
                return { ar: build(t, slot), la: '', note };
            }
        }
        const t = translateWords(key);
        const note = t.unknown.length === 0
            ? 'Terjemahan offline dari kamus bawaan.'
            : 'Kata yang belum ada di kamus (ditulis dengan huruf Arab di atas): ' +
                t.unknown.join(', ') +
                '. ' +
                nearestPhrase(text);
        return { ar: t.ar, la: '', note };
    }
    /* Arab → Indonesia: balikkan kamus kata-per-kata untuk kata yang dikenal;
     * kata yang tidak dikenal ditransliterasi ke huruf Latin supaya hasilnya
     * tetap murni huruf Latin. Pencocokan longest-match (3→1 kata) supaya
     * frasa Arab seperti "المسجد الحرام" dikenali utuh, dan awalan "ال"
     * dilepas saat mencari (mis. "الفندق" → "فندق"). */
    const rev = {};
    Object.keys(DICT).forEach((k) => {
        if (!rev[DICT[k]])
            rev[DICT[k]] = k;
    });
    rev['ذهاب'] = 'pergi'; /* "أريد الذهاب" = "saya mau pergi", bukan "pergian" */
    const words = text.trim().split(/\s+/);
    const bare = words.map((w) => w.replace(/[؟?!.,;:،]+/g, ''));
    const stripAl = (w) => (w.startsWith('ال') ? w.slice(2) : w);
    const out = [];
    const unknown = [];
    let i = 0;
    while (i < bare.length) {
        let matched = false;
        for (let len = 3; len >= 1; len--) {
            if (i + len > bare.length)
                continue;
            const raw = bare.slice(i, i + len).join(' ');
            const stripped = bare
                .slice(i, i + len)
                .map(stripAl)
                .join(' ');
            const found = rev[raw] || rev[stripped];
            if (found) {
                out.push(found);
                i += len;
                matched = true;
                break;
            }
        }
        if (!matched) {
            out.push(transliterateAr(bare[i]));
            unknown.push(words[i]);
            i++;
        }
    }
    return {
        ar: out.join(' '),
        la: '',
        note: unknown.length === 0
            ? 'Terjemahan offline dari kamus bawaan.'
            : 'Kata yang belum ada di kamus (ditulis dengan huruf Latin di atas): ' +
                unknown.join(', ') +
                '. Coba frasa di bawah, atau gunakan layanan online bila ada internet.',
    };
}
function renderPhrases() {
    const el = $('#phraseList');
    el.innerHTML = '';
    PHRASES.forEach((p) => {
        const d = document.createElement('details');
        d.innerHTML =
            '<summary>' + p.id + '</summary><p class="arab">' + p.ar + '</p><p class="latin">' + p.la + '</p>';
        d.appendChild(makeAudioPlayer(p.ar, 'ar-SA', 'Dengarkan frasa'));
        el.appendChild(d);
    });
}
function renderHistory() {
    $('#trHistory').innerHTML = state.trHistory.length ? state.trHistory.map((h) => '• ' + h).join('<br>') : 'Belum ada riwayat.';
}
$('#trBtn').addEventListener('click', () => {
    const text = textEl('#trInput').value.trim();
    if (!text)
        return;
    const dir = selectEl('#trDir').value;
    const r = translateFree(text, dir);
    const resultEl = $('#trResult');
    resultEl.innerHTML = '<p class="arab">' + r.ar + '</p>' + (r.la ? '<p class="latin">' + r.la + '</p>' : '') + '<p class="small">' + r.note + '</p>';
    resultEl.dataset.last = r.ar;
    resultEl.dataset.lang = dir === 'id-ar' ? 'ar-SA' : 'id-ID';
    state.trHistory.unshift(text + ' → ' + r.ar);
    state.trHistory = state.trHistory.slice(0, 10);
    save();
    renderHistory();
});
$('#trSpeak').addEventListener('click', () => {
    const r = $('#trResult');
    if (r.dataset.last)
        speak(r.dataset.last, r.dataset.lang || 'ar-SA');
});
$('#micBtn').addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
        alert('Pengenalan suara tidak didukung di browser ini. Silakan ketik saja.');
        return;
    }
    const rec = new SR();
    rec.lang = selectEl('#trDir').value === 'id-ar' ? 'id-ID' : 'ar-SA';
    rec.onresult = (e) => {
        const t = e.results[0]?.[0]?.transcript;
        if (t) {
            textEl('#trInput').value = t;
            $('#trBtn').click();
        }
    };
    rec.onerror = () => alert('Mikrofon tidak dapat digunakan. Silakan ketik saja.');
    rec.start();
});
/* ---------- Checklist & jurnal ---------- */
function renderChecklist() {
    const el = $('#checkList');
    el.innerHTML = '';
    let total = 0;
    let done = 0;
    const whoLabel = (who) => (who === 'suami' ? state.names.suami || 'Suami' : state.names.istri || 'Istri');
    CHECK_GROUPS.forEach((g) => {
        const groupEl = document.createElement('div');
        groupEl.className = 'check-group';
        const groupTotal = g.items.reduce((n, it) => n + (it.who === 'both' ? 2 : 1), 0);
        const groupDone = g.items.reduce((n, it) => n +
            (it.who === 'both'
                ? (state.checklist[it.id + ':suami'] ? 1 : 0) + (state.checklist[it.id + ':istri'] ? 1 : 0)
                : state.checklist[it.id + ':' + it.who]
                    ? 1
                    : 0), 0);
        total += groupTotal;
        done += groupDone;
        const h = document.createElement('h3');
        h.innerHTML = g.title + ' <span class="group-count">' + groupDone + '/' + groupTotal + '</span>';
        groupEl.appendChild(h);
        g.items.forEach((it) => {
            const row = document.createElement('div');
            row.className = 'check-row';
            const label = document.createElement('span');
            label.className = 'item-label';
            label.textContent = it.label;
            row.appendChild(label);
            const checks = document.createElement('div');
            checks.className = 'person-checks';
            const whos = it.who === 'both' ? ['suami', 'istri'] : [it.who];
            whos.forEach((who) => {
                const key = it.id + ':' + who;
                const lab = document.createElement('label');
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = !!state.checklist[key];
                cb.setAttribute('aria-label', it.label + ' — ' + whoLabel(who));
                cb.addEventListener('change', () => {
                    state.checklist[key] = cb.checked;
                    save();
                    renderChecklist();
                });
                lab.appendChild(cb);
                lab.appendChild(document.createTextNode(whoLabel(who)));
                checks.appendChild(lab);
            });
            row.appendChild(checks);
            const allDone = it.who === 'both'
                ? !!(state.checklist[it.id + ':suami'] && state.checklist[it.id + ':istri'])
                : !!state.checklist[it.id + ':' + it.who];
            if (allDone)
                row.classList.add('done');
            groupEl.appendChild(row);
        });
        el.appendChild(groupEl);
    });
    $('#checkSummary').textContent =
        done + ' dari ' + total + ' selesai — ' + (state.names.suami || 'Suami') + ' & ' + (state.names.istri || 'Istri');
    const bar = document.querySelector('#checkBar');
    if (bar)
        bar.style.width = (total ? Math.round((done / total) * 100) : 0) + '%';
}
function renderJournal() {
    const el = $('#journalList');
    el.innerHTML = state.journal.length ? '' : '<p class="small">Belum ada catatan.</p>';
    state.journal.forEach((j, i) => {
        const d = document.createElement('article');
        d.className = 'card';
        d.innerHTML = '<p class="small">' + j.date + '</p><p>' + j.text.replace(/</g, '&lt;') + '</p><button class="btn ghost small">Hapus</button>';
        const btn = d.querySelector('button');
        btn.onclick = () => {
            void (async () => {
                const id = j.id;
                if (navigator.onLine && id && !String(id).startsWith('local-')) {
                    try {
                        const res = await fetch('/api/journal/' + encodeURIComponent(id), { method: 'DELETE' });
                        if (res.ok) {
                            const s = (await res.json());
                            state = s;
                            localStorage.setItem(STORE, JSON.stringify(state));
                            lastSyncOk = true;
                            renderJournal();
                            updateSyncUI();
                            return;
                        }
                    }
                    catch {
                        /* jatuh ke penghapusan lokal, disinkronkan saat online */
                    }
                }
                state.journal.splice(i, 1);
                save();
                renderJournal();
            })();
        };
        el.appendChild(d);
    });
}
$('#journalSave').addEventListener('click', () => {
    void (async () => {
        const t = textEl('#journalText').value.trim();
        if (!t)
            return;
        textEl('#journalText').value = '';
        if (navigator.onLine) {
            try {
                const res = await fetch('/api/journal', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: t }),
                });
                if (res.ok) {
                    const d = (await res.json());
                    state = d.state;
                    localStorage.setItem(STORE, JSON.stringify(state));
                    lastSyncOk = true;
                    renderJournal();
                    updateSyncUI();
                    return;
                }
            }
            catch {
                /* jatuh ke penyimpanan lokal, disinkronkan saat online */
            }
        }
        state.journal.unshift({ id: 'local-' + Date.now(), date: new Date().toLocaleString('id-ID'), text: t });
        save();
        renderJournal();
    })();
});
$('#saveNames').addEventListener('click', () => {
    state.names.suami = inputEl('#namaSuami').value.trim();
    state.names.istri = inputEl('#namaIstri').value.trim();
    save();
    alert('Nama tersimpan: ' + (state.names.suami || '—') + ' & ' + (state.names.istri || '—'));
});
/* ---------- Online/offline & PWA ---------- */
function net() {
    const el = $('#netStatus');
    const on = navigator.onLine;
    el.textContent = on ? '● Online' : '● Offline — mode offline aktif, konten tersimpan tetap bisa dibuka';
    el.style.background = on ? 'rgba(255,255,255,.16)' : '#b9975b';
    updateSyncUI();
}
window.addEventListener('online', () => {
    net();
    void loadServerState().then(() => {
        renderAll();
        net();
    });
    void pushState();
});
window.addEventListener('online', net);
window.addEventListener('offline', net);
if ('serviceWorker' in navigator && navigator.serviceWorker && navigator.serviceWorker.register) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    });
}
/* ---------- Init ---------- */
(async function init() {
    applyTheme();
    const toggle = document.querySelector('#themeToggle');
    if (toggle)
        toggle.addEventListener('click', () => toggleTheme());
    await loadServerState();
    if (state.theme !== 'dark' && state.theme !== 'light')
        state.theme = 'light';
    migrateChecklist();
    applyTheme();
    renderAll();
    renderGates();
    renderPhrases();
    net();
    setInterval(() => void pollServer(), 5000); // tarik perubahan dari perangkat lain tiap 5 detik saat online
})();
