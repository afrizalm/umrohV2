/* Aplikasi Umroh Pasangan — versi SPACE: state bersama tersimpan di server (SQLite) dan tersinkron antar perangkat; localStorage hanya cache saat offline. Suara doa memakai Web Speech API (TTS perangkat), bukan rekaman manusia. */
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const STORE = 'umrohPasanganV1';
let state = JSON.parse(localStorage.getItem(STORE) || 'null') || {version:0,updated_at:null,names:{suami:'',istri:''},progress:{suami:{},istri:{}},counters:{tawaf:0,sai:0,tasbih:0},checklist:{},journal:[],trHistory:[]};
if (typeof state.version !== 'number') state.version = 0;
/* ---------- Sinkronisasi ke server (state bersama) ---------- */
let syncTimer = null, syncing = false, lastSyncOk = null, lastSyncText = 'belum tersinkron';
function updateSyncUI(){
  const el = $('#syncStatus'); if(!el) return;
  el.textContent = '● ' + (navigator.onLine ? (lastSyncOk === false ? 'Offline — perubahan tersimpan di perangkat ini dan akan disinkronkan saat online' : 'Tersinkron ke server bersama · ' + lastSyncText) : 'Offline — perubahan tersimpan di perangkat ini dan akan disinkronkan saat online');
  el.style.background = navigator.onLine && lastSyncOk !== false ? 'rgba(255,255,255,.16)' : '#b9975b';
}
async function pushState(){
  if (syncing || !navigator.onLine) return;
  syncing = true;
  try {
    const res = await fetch('/api/state', {method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(state)});
    if (!res.ok) throw new Error('PUT /api/state ' + res.status);
    const saved = await res.json();
    state.version = saved.version; state.updated_at = saved.updated_at;
    localStorage.setItem(STORE, JSON.stringify(state));
    lastSyncOk = true; lastSyncText = 'terakhir ' + new Date().toLocaleTimeString('id-ID');
  } catch(e) {
    lastSyncOk = false;
  } finally { syncing = false; updateSyncUI(); }
}
function scheduleSync(){ clearTimeout(syncTimer); syncTimer = setTimeout(pushState, 500); }
async function loadServerState(){
  if (!navigator.onLine) { lastSyncOk = false; return false; }
  try {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('GET /api/state ' + res.status);
    const server = await res.json();
    state = server; // data server adalah sumber kebenaran bersama
    localStorage.setItem(STORE, JSON.stringify(state));
    lastSyncOk = true; lastSyncText = 'dimuat dari server';
    return true;
  } catch(e) { lastSyncOk = false; return false; }
}
async function pollServer(){
  if (!navigator.onLine || syncing) return;
  // Jangan menimpa saat pengguna sedang mengetik di kolom apa pun.
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  try {
    const res = await fetch('/api/state');
    if (!res.ok) return;
    const server = await res.json();
    if (typeof server.version === 'number' && server.version > (state.version || 0)) {
      // Konflik: data server terbaru yang dipakai.
      state = server;
      localStorage.setItem(STORE, JSON.stringify(state));
      renderNames(); renderProgress(); renderStages(); renderDoa(); renderChecklist(); renderJournal(); renderHistory();
      document.querySelector('#c-tawaf').textContent = state.counters.tawaf+' / 7';
      document.querySelector('#c-sai').textContent = state.counters.sai+' / 7';
      document.querySelector('#c-tasbih').textContent = state.counters.tasbih;
      lastSyncOk = true; lastSyncText = 'diperbarui dari perangkat lain';
    } else { lastSyncOk = true; }
  } catch(e) { lastSyncOk = false; }
  updateSyncUI();
}
function save(){ localStorage.setItem(STORE, JSON.stringify(state)); renderNames(); renderProgress(); scheduleSync(); }

/* ---------- Data: 6 tahapan ---------- */
const STAGES = [
 {id:'ihram',title:'1. Ihram',desc:'Mandi, berwudu, memakai pakaian ihram, lalu berniat dari miqat. Bagi jemaah Gelombang I dari Bi\'r Ali; Gelombang II dari asrama embarkasi / pesawat / Jeddah.',arab:'لَبَّيْكَ اللَّهُمَّ عُمْرَةً',latin:'Labbaika Allāhumma ‘umratan',arti:'Aku penuhi panggilan-Mu ya Allah untuk berumrah.',tip:'Persiapkan bersama: saling ingatkan larangan ihram dan niat masing-masing.'},
 {id:'talbiyah',title:'2. Niat & Talbiyah',desc:'Setelah niat, perbanyak talbiyah dalam perjalanan ke Makkah. Laki-laki mengeraskan suara, perempuan dengan suara pelan.',arab:'لَبَّيْكَ اللَّهُمَّ لَبَّيْكَ، لَبَّيْكَ لاَ شَرِيكَ لَكَ لَبَّيْكَ، إِنَّ الْحَمْدَ وَالنِّعْمَةَ لَكَ وَالْمُلْكَ، لاَ شَرِيكَ لَكَ',latin:'Labbaikallāhumma labbaik, labbaika lā sharīka laka labbaik, innal-ḥamda wan-ni‘mata laka wal-mulk, lā sharīka lak',arti:'Aku sambut panggilan-Mu, ya Allah, aku sambut panggilan-Mu. Aku sambut panggilan-Mu, tidak ada sekutu bagi-Mu, aku sambut panggilan-Mu. Sesungguhnya segala puji, kenikmatan dan kerajaan adalah milik-Mu, tidak ada sekutu bagi-Mu.',tip:'Bacakan talbiyah bergantian suami-istri selama perjalanan.'},
 {id:'tawaf',title:'3. Tawaf',desc:'Mengelilingi Baitullah 7 kali dengan Ka\'bah di sebelah kiri, dimulai dan diakhiri di Hajar Aswad.',arab:'بِسْمِ اللَّهِ وَاللَّهُ أَكْبَرُ',latin:'Bismillāhi wallāhu akbar',arti:'Dengan nama Allah, dan Allah Maha Besar.',tip:'Gunakan penghitung Tawaf di bawah — 7 putaran, saling jaga agar tidak terpisah.'},
 {id:'maqam',title:'4. Maqam Ibrahim & Zamzam',desc:'Setelah tawaf, salat 2 rakaat di belakang Maqam Ibrahim bila memungkinkan, lalu minum air Zamzam dan berdoa.',arab:'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا وَرِزْقًا وَاسِعًا وَشِفَاءً مِنْ كُلِّ دَاءٍ',latin:'Allāhumma innī as’aluka ‘ilman nāfi‘an wa rizqan wāsi‘an wa shifā’an min kulli dā’',arti:'Ya Allah, aku memohon kepada-Mu ilmu yang bermanfaat, rezeki yang luas, dan kesembuhan dari segala penyakit.',tip:'Minum Zamzam bersama, lalu berdoa untuk keluarga.'},
 {id:'sai',title:'5. Sa\'i',desc:'Berjalan / berlari kecil antara Bukit Safa dan Marwah sebanyak 7 kali, dimulai dari Safa dan berakhir di Marwah.',arab:'إِنَّ الصَّفَا وَالْمَرْوَةَ مِنْ شَعَائِرِ اللَّهِ',latin:'Innaṣ-ṣafā wal-marwata min sha‘ā’irillāh',arti:'Sesungguhnya Safa dan Marwah termasuk syiar-syiar Allah.',tip:'Hitung dengan penghitung Sa\'i — 7 kali, saling tunggu di setiap ujung.'},
 {id:'tahalul',title:'6. Tahalul',desc:'Bercukur / memotong rambut sebagai tanda tahalul. Setelah seluruh rukun selesai, hal-hal yang dilarang saat ihram kembali menjadi boleh.',arab:'الْحَمْدُ لِلَّهِ الَّذِي بِنِعْمَتِهِ تَتِمُّ الصَّالِحَاتُ',latin:'Al-ḥamdu lillāhilladhī bini‘matihi tatimmuṣ-ṣāliḥāt',arti:'Segala puji bagi Allah, yang dengan nikmat-Nya menjadi sempurna segala kebaikan.',tip:'Selesaikan bersama, lalu syukuri umroh pertama kalian berdua.'}
];
const EXTRA_DOA = [
 {t:'Doa di Multazam',arab:'اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ',latin:'Allāhumma innī as’aluka min faḍlik',arti:'Ya Allah, aku memohon kepada-Mu dari karunia-Mu.'},
 {t:'Doa setelah tawaf',arab:'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',latin:'Rabbanā ātinā fid-dunyā ḥasanah, wa fil-ākhirati ḥasanah, wa qinā ‘adhāban-nār',arti:'Ya Tuhan kami, berilah kami kebaikan di dunia dan kebaikan di akhirat, dan lindungilah kami dari azab neraka.'},
 {t:'Doa masuk Masjidil Haram',arab:'اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ',latin:'Allāhummaftaḥ lī abwāba raḥmatik',arti:'Ya Allah, bukakanlah untukku pintu-pintu rahmat-Mu.'}
];
const GATES = [
 {n:'Bab Raja Abdul Aziz',l:'Sisi selatan Masjidil Haram — pintu utama, dekat area perluasan selatan.'},
 {n:'Bab Raja Fahd',l:'Sisi barat laut Masjidil Haram, dekat area perluasan Raja Fahd.'},
 {n:'Bab Umrah',l:'Sisi utara Masjidil Haram.'},
 {n:'Bab as-Salam',l:'Sisi timur Masjidil Haram, dekat Bukit Safa — sering dipakai jemaah yang akan tawaf.'},
 {n:'Bab Ali bin Abi Thalib',l:'Sisi timur Masjidil Haram.'},
 {n:'Bab al-Fath',l:'Sisi utara Masjidil Haram.'}
];
const PHRASES = [
 {id:'Di mana pintu masuk Masjidil Haram?',ar:'أَيْنَ مَدْخَلُ الْمَسْجِدِ الْحَرَامِ؟',la:'Ayna madkhal al-Masjid al-Haram?'},
 {id:'Di mana toilet?',ar:'أَيْنَ دَوْرَةُ الْمِيَاهِ؟',la:'Ayna dawrat al-miyah?'},
 {id:'Berapa harganya?',ar:'كَمْ سِعْرُهُ؟',la:'Kam si‘ruh?'},
 {id:'Tolong, saya tersesat.',ar:'مِنْ فَضْلِكَ، أَنَا ضَائِعٌ',la:'Min fadlik, ana da’i‘'},
 {id:'Terima kasih.',ar:'شُكْرًا',la:'Syukran'},
 {id:'Di mana hotel saya?',ar:'أَيْنَ فُنْدُقِي؟',la:'Ayna funduqi?'},
 {id:'Saya butuh air Zamzam.',ar:'أَحْتَاجُ إِلَى مَاءِ زَمْزَمَ',la:'Ahtaju ila ma’ Zamzam'},
 {id:'Di mana pintu masuk perempuan?',ar:'أَيْنَ مَدْخَلُ النِّسَاءِ؟',la:'Ayna madkhal an-nisa’?'},
 {id:'Bisakah Anda membantu saya?',ar:'هَلْ يُمْكِنُكَ مُسَاعَدَتِي؟',la:'Hal yumkinuka musa‘adati?'},
 {id:'Saya dari Indonesia.',ar:'أَنَا مِنْ إِنْدُونِيسِيَا',la:'Ana min Indonesia'},
 {id:'Maaf, permisi.',ar:'عَفْوًا، لَوْ سَمَحْتَ',la:'‘Afwan, law samahta'},
 {id:'Di mana tempat wudu?',ar:'أَيْنَ مَكَانُ الْوُضُوءِ؟',la:'Ayna makan al-wudu’?'}
];
const CHECK_ITEMS = ['Pakaian ihram (suami)','Pakaian ihram (istri)','Paspor & visa','Buku manasik / aplikasi ini (offline)','Obat pribadi','Sajadah & tas kecil','Air minum & kurma','Sandal cadangan','Dokumen hotel & travel','Uang tunai / kartu'];
const DICT = {'di mana':'أين','pintu':'باب','masuk':'مدخل','masjidil haram':'المسجد الحرام','toilet':'دورة المياه','berapa':'كم','harganya':'سعره','harga':'سعر','tolong':'من فضلك','terima kasih':'شكرا','hotel':'فندق','saya':'أنا','air':'ماء','zamzam':'زمزم','perempuan':'نساء','bantu':'مساعدة','indonesia':'إندونيسيا','maaf':'عفوا','wudu':'وضوء','tempat':'مكان','berapa harganya':'كم سعره'};

/* ---------- Suara (TTS perangkat) ---------- */
function speak(text, lang){
  if(!('speechSynthesis' in window)){ alert('Perangkat ini tidak mendukung pembacaan suara.'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang || 'ar-SA'; u.rate = 0.85;
  const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.toLowerCase().startsWith((lang||'ar').slice(0,2)));
  if(v) u.voice = v;
  speechSynthesis.speak(u);
}

/* ---------- Nama pasangan ---------- */
function renderNames(){
  const s = state.names.suami || 'Suami', i = state.names.istri || 'Istri';
  $('#coupleLine').textContent = state.names.suami || state.names.istri ? s + ' & ' + i + ' — perjalanan umroh berdua' : 'Suami & Istri — perjalanan umroh berdua';
  $('#profileSummary').textContent = 'Suami: ' + (state.names.suami||'—') + ' · Istri: ' + (state.names.istri||'—');
  const ns = $('#namaSuami'), ni = $('#namaIstri');
  if(ns && document.activeElement!==ns) ns.value = state.names.suami||'';
  if(ni && document.activeElement!==ni) ni.value = state.names.istri||'';
}
function renderProgress(){
  const done = who => STAGES.filter(st => state.progress[who] && state.progress[who][st.id]).length;
  const a = done('suami'), b = done('istri');
  $('#progressText').textContent = (state.names.suami||'Suami') + ': ' + a + '/6 tahapan · ' + (state.names.istri||'Istri') + ': ' + b + '/6 tahapan';
  $('#progressBar').style.width = Math.round(((a+b)/12)*100) + '%';
}

/* ---------- Tab ---------- */
$$('#tabs button').forEach(btn => btn.addEventListener('click', () => {
  $$('#tabs button').forEach(b => b.classList.remove('active')); btn.classList.add('active');
  $$('main > section').forEach(s => s.hidden = true);
  $('#tab-' + btn.dataset.tab).hidden = false;
  if(btn.dataset.tab === 'tigaD') setTimeout(init3D, 50);
}));

/* ---------- Tahapan & doa ---------- */
function doaCard(d, extra){
  const wrap = document.createElement('article'); wrap.className='card';
  wrap.innerHTML = '<h3>'+d.title+'</h3><p>'+d.desc+'</p><p class="arab">'+d.arab+'</p><p class="latin">'+d.latin+'</p>' +
    '<details><summary>🇮🇩 Arti Bahasa Indonesia ▸ Lihat</summary><p>'+d.arti+'</p></details>' +
    '<p><button class="btn small">🔊 Bacakan doa</button></p><p class="small">Suara: TTS perangkat (Web Speech API), bukan rekaman manusia.</p>' +
    (d.tip ? '<p class="small">💡 <b>Tips berdua:</b> '+d.tip+'</p>' : '') +
    (d.id ? '<p><label><input type="checkbox" data-who="suami" data-stage="'+d.id+'"> '+(state.names.suami||'Suami')+' selesai</label> &nbsp; <label><input type="checkbox" data-who="istri" data-stage="'+d.id+'"> '+(state.names.istri||'Istri')+' selesai</label></p>' : '');
  wrap.querySelector('.btn').addEventListener('click', () => speak(d.arab,'ar-SA'));
  wrap.querySelectorAll('input[type=checkbox]').forEach(cb => {
    cb.checked = !!(state.progress[cb.dataset.who] && state.progress[cb.dataset.who][cb.dataset.stage]);
    cb.addEventListener('change', () => { state.progress[cb.dataset.who][cb.dataset.stage] = cb.checked; save(); });
  });
  return wrap;
}
function renderStages(){ const el = $('#stageList'); el.innerHTML=''; STAGES.forEach(s => el.appendChild(doaCard(s))); }
function renderDoa(){ const el = $('#doaList'); el.innerHTML=''; EXTRA_DOA.forEach(d => el.appendChild(doaCard({title:d.t,desc:'',arab:d.arab,latin:d.latin,arti:d.arti,tip:''}))); }
$$('[data-count]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.count, d = parseInt(b.dataset.d,10);
  if(d===0) state.counters[k]=0; else state.counters[k] = Math.max(0, Math.min(k==='tasbih'?99999:7, state.counters[k]+d));
  $('#c-tawaf').textContent = state.counters.tawaf+' / 7'; $('#c-sai').textContent = state.counters.sai+' / 7'; $('#c-tasbih').textContent = state.counters.tasbih;
  save();
}));

/* ---------- 3D (Three.js lokal) ---------- */
let renderer, scene, camera, threeReady=false, spin=false, theta=0.45, phi=1.12, dist=14;
const HOTSPOTS = [
 {id:'kabab',x:0,y:2.2,z:0,t:'Ka\'bah',d:'Baitullah di tengah Mataf. Tawaf mengelilinginya 7 kali dengan Ka\'bah di sebelah kiri, dimulai dan diakhiri di Hajar Aswad.'},
 {id:'mataf',x:4.5,y:0.6,z:3,t:'Mataf (area Tawaf)',d:'Lantai marmer tempat tawaf. Jaga putaran kalian dengan penghitung Tawaf di tab Tahapan.'},
 {id:'maqam',x:-4.3,y:1.3,z:3.0,t:'Maqam Ibrahim',d:'Setelah tawaf, salat 2 rakaat di belakang Maqam Ibrahim bila memungkinkan, lalu minum air Zamzam.'},
 {id:'safa',x:-7,y:1,z:-4,t:'Bukit Safa',d:'Titik awal Sa\'i. Sa\'i dilakukan 7 kali antara Safa dan Marwah, berakhir di Marwah.'},
 {id:'marwah',x:7,y:1,z:-4,t:'Bukit Marwah',d:'Titik akhir Sa\'i (kali ke-7).'},
 {id:'zamzam',x:3,y:0.8,z:-3,t:'Air Zamzam',d:'Minum air Zamzam setelah tawaf dan berdoa.'}
];
function init3D(){
  if(threeReady) return;
  const canvas = $('#scene');
  if(!window.THREE){ $('#infoPanel').innerHTML = '<b>3D tidak dapat dimuat.</b><br>File three.min.js tidak ditemukan — pastikan semua file aplikasi ada di folder yang sama.'; return; }
  renderer = new THREE.WebGLRenderer({canvas, antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
  renderer.setSize(canvas.clientWidth, 460, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if(THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
  scene = new THREE.Scene();
  /* langit senja bergradasi: biru lembut di atas, jingga hangat di horizon */
  const skyTex = (() => {
    const c = document.createElement('canvas'); c.width = 4; c.height = 512;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#6f9ec4'); grad.addColorStop(0.45, '#e9c08a');
    grad.addColorStop(0.72, '#f2b877'); grad.addColorStop(1, '#e59a5f');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 512);
    return new THREE.CanvasTexture(c);
  })();
  scene.background = skyTex;
  scene.fog = new THREE.Fog(0xe8a86a, 30, 60);
  camera = new THREE.PerspectiveCamera(44, canvas.clientWidth/460, 0.1, 200);

  /* --- Pencahayaan hangat ala Mataf sore hari --- */
  scene.add(new THREE.AmbientLight(0xfff4dd, 0.3));
  scene.add(new THREE.HemisphereLight(0xffeec4, 0x8a6a4a, 0.55));
  const sun = new THREE.DirectionalLight(0xffdf9e, 1.15);
  sun.position.set(10, 16, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -16; sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
  sun.shadow.camera.far = 50; sun.shadow.bias = -0.0005;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd8ff, 0.25); fill.position.set(-8, 6, -10); scene.add(fill);

  const gold = (rough) => new THREE.MeshStandardMaterial({color:0xc9a227, metalness:0.85, roughness:rough==null?0.3:rough});
  const marble = (c) => new THREE.MeshStandardMaterial({color:c||0xe9e4d6, roughness:0.85, metalness:0.02});
  const M = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };

  /* --- Lantai marmer Mataf krem hangat dengan cincin tawaf yang halus --- */
  const plaza = M(new THREE.CylinderGeometry(15, 15, 0.3, 64), marble(0xd8c9a4), 0, -0.15, 0);
  plaza.receiveShadow = true; scene.add(plaza);
  const mataf = M(new THREE.CylinderGeometry(11.5, 11.5, 0.34, 64), marble(0xe6d9b8), 0, -0.13, 0);
  mataf.receiveShadow = true; scene.add(mataf);
  [3.8, 5.2, 6.6, 8.0, 9.4, 10.6].forEach((r, i) => {
    const ring = M(new THREE.RingGeometry(r - 0.03, r + 0.03, 72),
      new THREE.MeshBasicMaterial({color: i % 2 ? 0x2e7d5b : 0xb08d3e, side:THREE.DoubleSide, transparent:true, opacity:0.28}),
      0, 0.05, 0);
    ring.rotation.x = -Math.PI/2; scene.add(ring);
  });
  /* garis radial samar dari Ka'bah ke tepi Mataf */
  for(let i = 0; i < 16; i++){
    const a = (i / 16) * Math.PI * 2;
    const line = M(new THREE.PlaneGeometry(0.06, 6.4),
      new THREE.MeshBasicMaterial({color:0x0e6b4f, transparent:true, opacity:0.08, side:THREE.DoubleSide}),
      Math.sin(a) * 7.2, 0.05, Math.cos(a) * 7.2);
    line.rotation.x = -Math.PI/2; line.rotation.z = -a; scene.add(line);
  }

  /* --- Ka'bah: kiswah hitam berkilau halus --- */
  const kiswahTex = (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#e8c85c'); grad.addColorStop(0.25, '#c9a227'); grad.addColorStop(0.75, '#a8821c'); grad.addColorStop(1, '#d9b978');
    g.fillStyle = grad; g.fillRect(0, 0, 1024, 128);
    g.strokeStyle = 'rgba(122,92,16,.85)'; g.lineWidth = 4;
    g.strokeRect(6, 6, 1012, 116);
    g.strokeStyle = 'rgba(255,240,190,.6)'; g.lineWidth = 2;
    g.strokeRect(14, 14, 996, 100);
    g.fillStyle = '#6d5310'; g.font = 'bold 54px "Traditional Arabic", serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for(let i = 0; i < 4; i++) g.fillText('الله أكبر', 128 + i * 256, 66);
    const t = new THREE.CanvasTexture(c); return t;
  })();
  const kabah = new THREE.Group();
  /* kiswah hitam pekat: kain (bukan logam) supaya tidak memantulkan cahaya jadi abu-abu */
  const body = M(new THREE.BoxGeometry(3, 3.4, 3),
    new THREE.MeshStandardMaterial({color:0x060606, roughness:0.62, metalness:0.05}), 0, 1.7, 0);
  body.castShadow = true; body.receiveShadow = true; kabah.add(body);
  /* lis emas di dasar kiswah */
  kabah.add(M(new THREE.BoxGeometry(3.06, 0.09, 3.06), gold(0.35), 0, 0.2, 0));
  /* sabuk emas (hizam) dengan kaligrafi — lebih lebar supaya terlihat dari kamera */
  const band = M(new THREE.BoxGeometry(3.08, 0.72, 3.08),
    new THREE.MeshStandardMaterial({map:kiswahTex, metalness:0.7, roughness:0.35}), 0, 2.85, 0);
  band.castShadow = true; kabah.add(band);
  /* atap hitam pekat */
  kabah.add(M(new THREE.BoxGeometry(3.04, 0.1, 3.04),
    new THREE.MeshStandardMaterial({color:0x050505, roughness:0.55, metalness:0.05}), 0, 3.44, 0));
  /* talang emas (mizab) di sisi utara atap */
  const mizab = M(new THREE.BoxGeometry(0.22, 0.14, 0.9), gold(0.25), 0.7, 3.42, -1.75);
  mizab.rotation.x = 0.12; kabah.add(mizab);
  /* Hajar Aswad — batu kecil keperakan di sudut timur */
  const hajar = M(new THREE.SphereGeometry(0.16, 16, 12),
    new THREE.MeshStandardMaterial({color:0x9aa0a8, metalness:0.85, roughness:0.25}), 1.52, 1.35, 0.9);
  hajar.scale.set(0.6, 1, 1); kabah.add(hajar);
  scene.add(kabah);

  /* --- Maqam Ibrahim: kubah kaca kecil berbingkai emas (diperbesar supaya dikenali) --- */
  const maqam = new THREE.Group(); maqam.position.set(-4.3, 0, 3.0);
  const mBase = M(new THREE.CylinderGeometry(0.75, 0.88, 0.32, 24), marble(0xd8cfae), 0, 0.2, 0); mBase.castShadow = true; maqam.add(mBase);
  const glass = M(new THREE.BoxGeometry(0.95, 1.1, 0.95),
    new THREE.MeshStandardMaterial({color:0xcfe8e0, transparent:true, opacity:0.38, roughness:0.1, metalness:0.1}), 0, 0.92, 0);
  maqam.add(glass);
  [[0, 0, 0.5], [0, 0, -0.5]].forEach(p => maqam.add(M(new THREE.BoxGeometry(1.03, 1.16, 0.07), gold(0.35), p[0], 0.92, p[2])));
  [[0.5, 0, 0], [-0.5, 0, 0]].forEach(p => maqam.add(M(new THREE.BoxGeometry(0.07, 1.16, 1.03), gold(0.35), p[0], 0.92, p[2])));
  const dome = M(new THREE.SphereGeometry(0.58, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), gold(0.3), 0, 1.47, 0);
  dome.castShadow = true; maqam.add(dome);
  maqam.add(M(new THREE.SphereGeometry(0.09, 10, 8), gold(0.3), 0, 2.08, 0));
  scene.add(maqam);

  /* --- Koridor Sa'i dengan Bukit Safa & Marwah --- */
  const corridor = M(new THREE.BoxGeometry(15, 0.4, 2.4), marble(0xcfd8c8), 0, 0.2, -5.2);
  corridor.receiveShadow = true; scene.add(corridor);
  const hill = (x, z, c) => {
    /* alas batu */
    const hbase = M(new THREE.CylinderGeometry(1.7, 1.9, 0.4, 20),
      new THREE.MeshStandardMaterial({color:0x6b5f4c, roughness:1}), x, 0.55, z);
    hbase.castShadow = true; hbase.receiveShadow = true; scene.add(hbase);
    /* bukit berbatu dengan shading datar supaya bentuknya tegas */
    const h = M(new THREE.ConeGeometry(1.5, 2.3, 20),
      new THREE.MeshStandardMaterial({color:c, roughness:0.95, flatShading:true}), x, 1.5, z);
    h.castShadow = true; h.receiveShadow = true; scene.add(h);
    /* batu-batu kecil di lereng */
    for(let i = 0; i < 5; i++){
      const a = (i / 5) * Math.PI * 2 + 0.5;
      const rock = M(new THREE.DodecahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({color:0x5d5342, roughness:1, flatShading:true}),
        x + Math.sin(a) * 0.95, 0.95, z + Math.cos(a) * 0.95);
      rock.castShadow = true; scene.add(rock);
    }
    const cap = M(new THREE.SphereGeometry(0.42, 12, 10), gold(0.35), x, 2.75, z); scene.add(cap);
  };
  hill(-6.8, -5.2, 0x8a7f6a); hill(6.8, -5.2, 0x7d7466);
  for(let x = -6; x <= 6; x += 2){
    scene.add(M(new THREE.BoxGeometry(0.14, 0.5, 0.14), gold(0.4), x, 0.65, -4.1));
  }

  /* --- Menara Masjidil Haram --- */
  const minaret = (x, z) => {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const base = M(new THREE.BoxGeometry(0.9, 1.2, 0.9), marble(0xf2ead8), 0, 0.6, 0); base.castShadow = true; g.add(base);
    const shaft = M(new THREE.CylinderGeometry(0.26, 0.34, 4.6, 12),
      new THREE.MeshStandardMaterial({color:0xf5efdd, roughness:0.7}), 0, 3.5, 0);
    shaft.castShadow = true; g.add(shaft);
    [2.7, 4.5].forEach(y => {
      g.add(M(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 12), gold(0.35), 0, y, 0));
      g.add(M(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 12), marble(0xf2ead8), 0, y + 0.22, 0));
    });
    const cone = M(new THREE.ConeGeometry(0.34, 1.5, 12),
      new THREE.MeshStandardMaterial({color:0x0e6b4f, roughness:0.5, metalness:0.3}), 0, 6.5, 0);
    cone.castShadow = true; g.add(cone);
    g.add(M(new THREE.SphereGeometry(0.09, 10, 8), gold(0.3), 0, 7.35, 0));
    scene.add(g);
  };
  minaret(-9, -9); minaret(9, -9); minaret(-9, 9); minaret(9, 9);
  minaret(-10, 0); minaret(10, 0);

  /* --- Dinding rendah sekeliling Mataf (bayangan arsitektur masjid) --- */
  const wall = M(new THREE.TorusGeometry(13.2, 0.28, 10, 64),
    new THREE.MeshStandardMaterial({color:0xe6dfca, roughness:0.9}), 0, 0.4, 0);
  wall.rotation.x = Math.PI / 2; scene.add(wall);

  window._hot = [];
  HOTSPOTS.forEach(h => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 16), new THREE.MeshBasicMaterial({color:0xd9b978}));
    s.position.set(h.x, h.y, h.z); s.userData.hot = h; s.userData.base = 1; scene.add(s); window._hot.push(s);
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24),
      new THREE.MeshBasicMaterial({color:0xd9b978, transparent:true, opacity:0.7, side:THREE.DoubleSide}));
    halo.position.set(h.x, h.y, h.z); halo.lookAt(camera.position); scene.add(halo); s.userData.halo = halo;
  });
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let dragging=false, lx=0, ly=0;
  canvas.addEventListener('pointerdown', e => { dragging=true; lx=e.clientX; ly=e.clientY; });
  window.addEventListener('pointerup', () => dragging=false);
  canvas.addEventListener('pointermove', e => { if(!dragging) return; theta -= (e.clientX-lx)*0.008; phi = Math.max(0.25, Math.min(1.45, phi - (e.clientY-ly)*0.005)); lx=e.clientX; ly=e.clientY; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); dist = Math.max(7, Math.min(28, dist + e.deltaY*0.02)); }, {passive:false});
  canvas.addEventListener('click', e => {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX-r.left)/r.width)*2-1; mouse.y = -((e.clientY-r.top)/r.height)*2+1;
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(window._hot);
    if(hit.length) showHot(hit[0].object.userData.hot);
  });
  $('#zoomIn').onclick = () => { dist = Math.max(7, dist-2); };
  $('#zoomOut').onclick = () => { dist = Math.min(28, dist+2); };
  $('#spinToggle').onclick = e => { spin = !spin; e.target.textContent = '⟳ Putar otomatis: ' + (spin?'menyala':'mati'); };
  $$('[data-view]').forEach(b => b.addEventListener('click', () => {
    if(b.dataset.view==='sai'){ theta=0; phi=1.12; dist=18; showHot(HOTSPOTS[3]); }
    else if(b.dataset.view==='maqam'){ theta=-0.8; phi=1.1; dist=12; showHot(HOTSPOTS[2]); }
    else { theta=0.45; phi=1.12; dist=14; showHot(HOTSPOTS[0]); }
  }));
  threeReady = true;
  (function loop(){
    requestAnimationFrame(loop);
    if(spin) theta += 0.004;
    const t = performance.now() / 1000;
    window._hot.forEach((s, i) => {
      const p = 1 + 0.18 * Math.sin(t * 2.5 + i);
      s.scale.set(p, p, p);
      if(s.userData.halo) s.userData.halo.lookAt(camera.position);
    });
    camera.position.set(dist*Math.sin(phi)*Math.sin(theta), dist*Math.cos(phi), dist*Math.sin(phi)*Math.cos(theta));
    camera.lookAt(0, 2.0, 0);
    renderer.render(scene, camera);
  })();
}
function showHot(h){ $('#infoPanel').innerHTML = '<b>'+h.t+'</b><br>'+h.d; }
function renderGates(){ const el = $('#gateList'); el.innerHTML=''; GATES.forEach(g => { const b = document.createElement('button'); b.innerHTML = '<b>'+g.n+'</b><br><span class="small">'+g.l+'</span>'; b.onclick = () => { $('#infoPanel').innerHTML = '<b>'+g.n+'</b><br>'+g.l; }; el.appendChild(b); }); }

/* ---------- Terjemah ---------- */
function translateFree(text, dir){
  const key = text.trim().toLowerCase();
  const hit = PHRASES.find(p => p.id.toLowerCase() === key || p.id.toLowerCase().includes(key) || key.includes(p.id.toLowerCase().replace(/[?.]/g,'')));
  if(hit) return dir==='id-ar' ? {ar:hit.ar, la:hit.la, note:'Ditemukan di buku frasa bawaan (offline).'} : {ar:hit.id, la:'', note:'Ditemukan di buku frasa bawaan (offline).'};
  if(dir==='id-ar'){
    const words = key.split(/\s+/).map(w => DICT[w] || '['+w+']');
    return {ar:words.join(' '), la:'', note:'Terjemahan kata-per-kata dari kamus bawaan. Kata dalam [ ] belum ada di kamus — coba frasa di bawah, atau gunakan layanan online bila ada internet.'};
  }
  return {ar:text, la:'', note:'Terjemahan Arab → Indonesia memakai kamus bawaan yang terbatas. Coba frasa di bawah, atau gunakan layanan online bila ada internet.'};
}
function renderPhrases(){
  const el = $('#phraseList'); el.innerHTML='';
  PHRASES.forEach(p => {
    const d = document.createElement('details');
    d.innerHTML = '<summary>'+p.id+'</summary><p class="arab">'+p.ar+'</p><p class="latin">'+p.la+'</p><p><button class="btn small">🔊 Bacakan (Arab)</button></p>';
    d.querySelector('button').onclick = () => speak(p.ar,'ar-SA');
    el.appendChild(d);
  });
}
function renderHistory(){
  $('#trHistory').innerHTML = state.trHistory.length ? state.trHistory.map(h => '• ' + h).join('<br>') : 'Belum ada riwayat.';
}
$('#trBtn').addEventListener('click', () => {
  const text = $('#trInput').value.trim(); if(!text) return;
  const dir = $('#trDir').value; const r = translateFree(text, dir);
  $('#trResult').innerHTML = '<p class="arab">'+r.ar+'</p>' + (r.la?'<p class="latin">'+r.la+'</p>':'') + '<p class="small">'+r.note+'</p>';
  $('#trResult').dataset.last = r.ar; $('#trResult').dataset.lang = dir==='id-ar' ? 'ar-SA' : 'id-ID';
  state.trHistory.unshift(text + ' → ' + r.ar); state.trHistory = state.trHistory.slice(0,10); save(); renderHistory();
});
$('#trSpeak').addEventListener('click', () => { const r = $('#trResult'); if(r.dataset.last) speak(r.dataset.last, r.dataset.lang||'ar-SA'); });
$('#micBtn').addEventListener('click', () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){ alert('Pengenalan suara tidak didukung di browser ini. Silakan ketik saja.'); return; }
  const rec = new SR(); rec.lang = $('#trDir').value==='id-ar' ? 'id-ID' : 'ar-SA';
  rec.onresult = e => { $('#trInput').value = e.results[0][0].transcript; $('#trBtn').click(); };
  rec.onerror = () => alert('Mikrofon tidak dapat digunakan. Silakan ketik saja.');
  rec.start();
});

/* ---------- Checklist & jurnal ---------- */
function renderChecklist(){
  const el = $('#checkList'); el.innerHTML='';
  CHECK_ITEMS.forEach((it,i) => {
    const d = document.createElement('label'); d.className='check';
    d.innerHTML = '<input type="checkbox"> <span>'+it+'</span>';
    const cb = d.querySelector('input'); cb.checked = !!state.checklist[i];
    cb.addEventListener('change', () => { state.checklist[i]=cb.checked; save(); renderChecklist(); });
    el.appendChild(d);
  });
  const done = CHECK_ITEMS.filter((_,i)=>state.checklist[i]).length;
  $('#checkSummary').textContent = done + ' dari ' + CHECK_ITEMS.length + ' selesai — ' + (state.names.suami||'Suami') + ' & ' + (state.names.istri||'Istri');
}
function renderJournal(){
  const el = $('#journalList'); el.innerHTML = state.journal.length ? '' : '<p class="small">Belum ada catatan.</p>';
  state.journal.forEach((j,i) => {
    const d = document.createElement('article'); d.className='card';
    d.innerHTML = '<p class="small">'+j.date+'</p><p>'+j.text.replace(/</g,'&lt;')+'</p><button class="btn ghost small">Hapus</button>';
    d.querySelector('button').onclick = async () => {
      const id = j.id;
      if (navigator.onLine && id && !String(id).startsWith('local-')) {
        try { const res = await fetch('/api/journal/' + encodeURIComponent(id), {method:'DELETE'}); if (res.ok) { const s = await res.json(); state = s; localStorage.setItem(STORE, JSON.stringify(state)); lastSyncOk = true; renderJournal(); updateSyncUI(); return; } } catch(e) {}
      }
      state.journal.splice(i,1); save(); renderJournal();
    };
    el.appendChild(d);
  });
}
$('#journalSave').addEventListener('click', async () => {
  const t = $('#journalText').value.trim(); if(!t) return;
  $('#journalText').value='';
  if (navigator.onLine) {
    try {
      const res = await fetch('/api/journal', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({text:t})});
      if (res.ok) { const d = await res.json(); state = d.state; localStorage.setItem(STORE, JSON.stringify(state)); lastSyncOk = true; renderJournal(); updateSyncUI(); return; }
    } catch(e) { /* jatuh ke penyimpanan lokal, disinkronkan saat online */ }
  }
  state.journal.unshift({id:'local-'+Date.now(), date:new Date().toLocaleString('id-ID'), text:t}); save(); renderJournal();
});
$('#saveNames').addEventListener('click', () => {
  state.names.suami = $('#namaSuami').value.trim(); state.names.istri = $('#namaIstri').value.trim(); save();
  alert('Nama tersimpan: ' + (state.names.suami||'—') + ' & ' + (state.names.istri||'—'));
});

/* ---------- Online/offline & PWA ---------- */
function net(){ const el = $('#netStatus'); const on = navigator.onLine; el.textContent = on ? '● Online' : '● Offline — mode offline aktif, konten tersimpan tetap bisa dibuka'; el.style.background = on ? 'rgba(255,255,255,.16)' : '#b9975b'; updateSyncUI(); }
window.addEventListener('online', () => { net(); loadServerState().then(() => { renderNames(); renderProgress(); renderStages(); renderDoa(); renderChecklist(); renderJournal(); renderHistory(); net(); }); pushState(); });
window.addEventListener('online', net); window.addEventListener('offline', net);
if('serviceWorker' in navigator && navigator.serviceWorker && navigator.serviceWorker.register){ window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(()=>{})); }

/* ---------- Init ---------- */
(async function init(){
  await loadServerState();
  renderNames(); renderProgress(); renderStages(); renderDoa(); renderGates(); renderPhrases(); renderHistory(); renderChecklist(); renderJournal();
  $('#c-tawaf').textContent = state.counters.tawaf+' / 7'; $('#c-sai').textContent = state.counters.sai+' / 7'; $('#c-tasbih').textContent = state.counters.tasbih;
  net();
  setInterval(pollServer, 5000); // tarik perubahan dari perangkat lain tiap 5 detik saat online
})();
