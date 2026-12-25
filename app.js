/* Rafifi: η ψηφιακή σου βιβλιοθήκη
 * Όλα τα δεδομένα αποθηκεύονται τοπικά στον browser (localStorage).
 * Τα στοιχεία βιβλίων (τίτλος, εξώφυλλο κλπ.) έρχονται από το δωρεάν Google Books API.
 */
(() => {
  "use strict";

  // ---------------------------------------------------------------- State
  const STORE_KEY = "rafifi-v1";
  const LOAN_REMINDER_DAYS = 30;

  const defaultState = () => ({ name: "", books: [], friends: [], tab: "shelf" });

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      return { ...defaultState(), ...JSON.parse(raw) };
    } catch {
      return defaultState();
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch { toast("Δεν ήταν δυνατή η αποθήκευση στη συσκευή."); }
  }

  // ---------------------------------------------------------------- Helpers
  const $ = (s, el = document) => el.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s = "") => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s = "") => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ς/g, "σ").replace(/[^\p{L}\p{N}]+/gu, "");
  const today = () => new Date().toISOString().slice(0, 10);
  const daysSince = d => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  const fmtDate = d => d ? new Date(d).toLocaleDateString("el-GR", { day: "numeric", month: "short", year: "numeric" }) : "";
  const bookKey = b => norm(b.title);
  const authorsText = b => (b.authors || []).join(", ") || "Άγνωστος συγγραφέας";

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2600);
  }

  // Ψεύτικο εξώφυλλο με χρώμα που βγαίνει από τον τίτλο
  const PALETTE = [
    ["#24453a", "#3d6b59"], ["#7a2e2e", "#a5483d"], ["#2d3e63", "#4a5f8f"], ["#6b4a1f", "#9a6b2f"],
    ["#4b2a55", "#74467f"], ["#1f5560", "#2f7d8a"], ["#5a5a2a", "#83823f"], ["#3a3a3a", "#5d5d5d"]
  ];
  function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

  function coverHTML(b) {
    if (b.cover) {
      return `<div class="cover" data-t="${esc(b.title)}" data-a="${esc(authorsText(b))}"><img src="${esc(b.cover)}" alt="" loading="lazy" onerror="window.__coverFail(this)"></div>`;
    }
    return fakeCover(b.title, authorsText(b));
  }
  function fakeCover(title, author) {
    const [c1, c2] = PALETTE[hash(title || "") % PALETTE.length];
    return `<div class="cover fake" style="background:linear-gradient(160deg,${c1},${c2})"><span class="ct">${esc(title)}</span><span class="ca">${esc(author)}</span></div>`;
  }
  // Αν δεν φορτώσει η εικόνα, βάζουμε ψεύτικο εξώφυλλο
  window.__coverFail = img => { const d = img.parentElement; d.outerHTML = fakeCover(d.dataset.t, d.dataset.a); };

  const starsText = r => r ? "★".repeat(r) + "☆".repeat(5 - r) : "";

  // ---------------------------------------------------------------- Google Books
  async function searchBooks(q) {
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=15&printType=books`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return (data.items || []).map(item => {
      const v = item.volumeInfo || {};
      const ids = v.industryIdentifiers || [];
      const isbn = (ids.find(i => i.type === "ISBN_13") || ids.find(i => i.type === "ISBN_10") || {}).identifier || "";
      let cover = (v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)) || "";
      cover = cover.replace(/^http:/, "https:").replace("&edge=curl", "");
      return {
        title: v.title || "Χωρίς τίτλο",
        authors: v.authors || [],
        year: (v.publishedDate || "").slice(0, 4),
        pages: v.pageCount || "",
        isbn, cover
      };
    });
  }

  // Συμπληρώνει εξώφυλλο/στοιχεία σε βιβλία που προστέθηκαν χωρίς αυτά (π.χ. από τις λίστες)
  async function enrich(book) {
    try {
      const q = `intitle:${book.title}` + (book.authors && book.authors[0] ? ` inauthor:${book.authors[0].split(" ").pop()}` : "");
      const [hit] = await searchBooks(q);
      if (!hit) return;
      const b = state.books.find(x => x.id === book.id);
      if (!b) return;
      if (!b.cover && hit.cover) b.cover = hit.cover;
      if (!b.isbn && hit.isbn) b.isbn = hit.isbn;
      if (!b.year && hit.year) b.year = hit.year;
      if (!b.pages && hit.pages) b.pages = hit.pages;
      save(); render();
    } catch { /* χωρίς σύνδεση: μένει το ψεύτικο εξώφυλλο */ }
  }

  // ---------------------------------------------------------------- Book ops
  function findSame(data) {
    const k = norm(data.title);
    return state.books.find(b => (data.isbn && b.isbn === data.isbn) || bookKey(b) === k);
  }

  function addBook(data, flags, opts = {}) {
    const existing = findSame(data);
    if (existing) {
      Object.assign(existing, flags);
      if (!existing.cover && data.cover) existing.cover = data.cover;
      save(); render();
      return existing;
    }
    const book = {
      id: uid(), title: data.title, authors: data.authors || [], year: data.year || "", pages: data.pages || "",
      isbn: data.isbn || "", cover: data.cover || "",
      owned: false, read: false, wish: false, rating: 0, notes: "", readDate: "",
      loan: null, borrowed: null, addedAt: new Date().toISOString(),
      ...flags
    };
    if (book.read && !book.readDate) book.readDate = today();
    state.books.unshift(book);
    save(); render();
    if (!book.cover && !opts.skipEnrich) enrich(book);
    return book;
  }

  function updateBook(id, patch) {
    const b = state.books.find(x => x.id === id);
    if (!b) return;
    Object.assign(b, patch);
    if (patch.read && !b.readDate) b.readDate = today();
    // Αν το αγόρασες, φεύγει από τη λίστα «Θέλω»
    if (patch.owned) b.wish = false;
    save(); render();
  }

  function deleteBook(id) {
    state.books = state.books.filter(b => b.id !== id);
    save(); render();
  }

  // ---------------------------------------------------------------- Rendering
  const view = $("#view");

  function setTab(tab) {
    state.tab = tab; save();
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const ui = { q: "", sort: "recent" }; // φίλτρα που δεν αποθηκεύονται

  function render() {
    renderReminders();
    const r = { shelf: renderShelf, read: renderRead, wish: renderWish, loans: renderLoans, discover: renderDiscover, buddy: renderBuddy }[state.tab] || renderShelf;
    r();
  }

  function renderReminders() {
    const late = state.books.filter(b => b.loan && daysSince(b.loan.date) >= LOAN_REMINDER_DAYS);
    const borrowedLate = state.books.filter(b => b.borrowed && daysSince(b.borrowed.date) >= LOAN_REMINDER_DAYS);
    let html = late.map(b => `
      <div class="reminder">
        <span class="r-emoji">⏰</span>
        <div class="r-text">${esc(b.loan.to)} έχει το <b>«${esc(b.title)}»</b> εδώ και ${daysSince(b.loan.date)} μέρες.</div>
        <button class="btn small" data-action="nudge" data-id="${b.id}">Θύμισέ του</button>
      </div>`).join("");
    html += borrowedLate.map(b => `
      <div class="reminder">
        <span class="r-emoji">📖</span>
        <div class="r-text">Έχεις το <b>«${esc(b.title)}»</b> από ${esc(b.borrowed.from)} εδώ και ${daysSince(b.borrowed.date)} μέρες. Μήπως να το επιστρέψεις;</div>
      </div>`).join("");
    $("#reminders").innerHTML = state.tab === "loans" || state.tab === "shelf" ? html : "";
  }

  function filterSort(list) {
    let out = list;
    if (ui.q) {
      const q = norm(ui.q);
      out = out.filter(b => norm(b.title + " " + (b.authors || []).join(" ")).includes(q));
    }
    const by = {
      recent: (a, b) => b.addedAt.localeCompare(a.addedAt),
      title: (a, b) => a.title.localeCompare(b.title, "el"),
      author: (a, b) => authorsText(a).localeCompare(authorsText(b), "el"),
      rating: (a, b) => (b.rating || 0) - (a.rating || 0)
    }[ui.sort];
    return [...out].sort(by);
  }

  function toolbarHTML() {
    return `
      <div class="toolbar">
        <input class="search" id="q" type="search" placeholder="🔍 Αναζήτηση σε τίτλο ή συγγραφέα…" value="${esc(ui.q)}" />
        <select class="search" id="sort" aria-label="Ταξινόμηση">
          <option value="recent" ${ui.sort === "recent" ? "selected" : ""}>Πιο πρόσφατα</option>
          <option value="title" ${ui.sort === "title" ? "selected" : ""}>Τίτλος Α–Ω</option>
          <option value="author" ${ui.sort === "author" ? "selected" : ""}>Συγγραφέας</option>
          <option value="rating" ${ui.sort === "rating" ? "selected" : ""}>Βαθμολογία</option>
        </select>
      </div>`;
  }

  function gridHTML(list) {
    return `<div class="grid">${list.map(b => `
      <button class="book" data-action="open" data-id="${b.id}">
        <div style="position:relative">
          ${coverHTML(b)}
          <div class="badges">
            ${b.read ? `<span class="badge">✓ Διαβάστηκε</span>` : ""}
            ${b.loan ? `<span class="badge loan">🤝 ${esc(b.loan.to)}</span>` : ""}
            ${b.borrowed ? `<span class="badge loan">📖 από ${esc(b.borrowed.from)}</span>` : ""}
          </div>
        </div>
        <span class="book-title">${esc(b.title)}</span>
        <span class="book-author">${esc(authorsText(b))}</span>
        ${b.rating ? `<span class="stars-mini">${starsText(b.rating)}</span>` : ""}
      </button>`).join("")}</div>`;
  }

  function emptyHTML(emoji, title, text, withDemo) {
    return `<div class="empty">
      <div class="big">${emoji}</div>
      <h3>${title}</h3>
      <p>${text}</p>
      <div class="btn-row" style="justify-content:center">
        <button class="btn primary" data-action="add">＋ Πρόσθεσε βιβλίο</button>
        ${withDemo ? `<button class="btn" data-action="demo">✨ Δοκίμασε με δείγμα</button>` : ""}
      </div>
    </div>`;
  }

  function bindToolbar() {
    const q = $("#q"), s = $("#sort");
    if (q) q.addEventListener("input", e => {
      ui.q = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const nq = $("#q"); nq.focus(); nq.setSelectionRange(pos, pos);
    });
    if (s) s.addEventListener("change", e => { ui.sort = e.target.value; render(); });
  }

  function renderShelf() {
    const owned = state.books.filter(b => b.owned);
    const stats = {
      owned: owned.length,
      read: state.books.filter(b => b.read).length,
      wish: state.books.filter(b => b.wish).length,
      lent: state.books.filter(b => b.loan).length
    };
    const hello = state.name ? `Γεια σου, ${esc(state.name)} 👋` : "Το ράφι μου";
    view.innerHTML = `
      <div class="section-head"><div><h2>${hello}</h2><p>Τα βιβλία που έχεις στη βιβλιοθήκη σου</p></div></div>
      <div class="stats">
        <div class="stat"><b>${stats.owned}</b><span>στο ράφι</span></div>
        <div class="stat"><b>${stats.read}</b><span>διαβασμένα</span></div>
        <div class="stat"><b>${stats.wish}</b><span>θέλω να πάρω</span></div>
        <div class="stat"><b>${stats.lent}</b><span>δανεισμένα</span></div>
      </div>
      ${owned.length ? toolbarHTML() + gridHTML(filterSort(owned)) + noResults(filterSort(owned))
        : emptyHTML("📚", "Το ράφι σου είναι άδειο", "Πρόσθεσε τα βιβλία που έχεις στο σπίτι, ψάχνοντας τον τίτλο ή σκανάροντας το barcode στο οπισθόφυλλο.", !state.books.length)}`;
    bindToolbar();
  }

  function noResults(list) {
    return ui.q && !list.length ? `<p class="muted center">Δεν βρέθηκε κάτι για «${esc(ui.q)}».</p>` : "";
  }

  function renderRead() {
    const read = state.books.filter(b => b.read);
    const year = new Date().getFullYear();
    const thisYear = read.filter(b => (b.readDate || "").startsWith(String(year))).length;
    const pages = read.reduce((s, b) => s + (Number(b.pages) || 0), 0);
    view.innerHTML = `
      <div class="section-head"><div><h2>Διάβασα</h2><p>Όλα όσα έχεις διαβάσει, δικά σου ή δανεικά</p></div></div>
      ${read.length ? `
        <div class="stats">
          <div class="stat"><b>${read.length}</b><span>συνολικά</span></div>
          <div class="stat"><b>${thisYear}</b><span>το ${year}</span></div>
          <div class="stat"><b>${pages.toLocaleString("el-GR")}</b><span>σελίδες</span></div>
          <div class="stat"><b>${avgRating(read)}</b><span>μέση βαθμολογία</span></div>
        </div>
        ${toolbarHTML()}${gridHTML(filterSort(read))}${noResults(filterSort(read))}`
        : emptyHTML("✅", "Δεν έχεις σημειώσει διαβασμένα", "Όταν τελειώνεις ένα βιβλίο, βάλ' το εδώ με βαθμολογία και σημειώσεις, για να θυμάσαι τι σου άρεσε.", !state.books.length)}`;
    bindToolbar();
  }
  function avgRating(list) {
    const r = list.filter(b => b.rating);
    return r.length ? (r.reduce((s, b) => s + b.rating, 0) / r.length).toFixed(1) + "★" : "–";
  }

  function renderWish() {
    const wish = state.books.filter(b => b.wish);
    view.innerHTML = `
      <div class="section-head"><div><h2>Θέλω να πάρω</h2><p>Η λίστα σου για το βιβλιοπωλείο. Πάτα ένα βιβλίο και σημείωσέ το «Το αγόρασα».</p></div></div>
      ${wish.length ? toolbarHTML() + gridHTML(filterSort(wish)) + noResults(filterSort(wish))
        : emptyHTML("🛒", "Η λίστα σου είναι άδεια", "Βάλε εδώ τα βιβλία που θέλεις να αγοράσεις. Μπορείς να βρεις ιδέες στα Must-reads.", false)}`;
    bindToolbar();
  }

  function renderLoans() {
    const lent = state.books.filter(b => b.loan).sort((a, b) => a.loan.date.localeCompare(b.loan.date));
    const borrowed = state.books.filter(b => b.borrowed).sort((a, b) => a.borrowed.date.localeCompare(b.borrowed.date));
    const row = (b, who, date, actions) => {
      const d = daysSince(date);
      return `<div class="row">
        <div class="mini-cover">${coverHTML(b)}</div>
        <div class="info">
          <b>${esc(b.title)}</b>
          <small>${who} · από ${fmtDate(date)} · <span class="${d >= LOAN_REMINDER_DAYS ? "late" : ""}">${d === 0 ? "σήμερα" : d + (d === 1 ? " μέρα" : " μέρες")}</span></small>
        </div>
        <div class="btn-row">${actions}</div>
      </div>`;
    };
    view.innerHTML = `
      <div class="section-head"><div><h2>Δανεικά</h2><p>Για να μη χαθεί ποτέ ξανά βιβλίο. Μετά από ${LOAN_REMINDER_DAYS} μέρες σου στέλνουμε υπενθύμιση.</p></div></div>
      <div class="card">
        <h3 style="margin:0 0 6px;font-family:var(--serif)">🤝 Δάνεισα σε άλλους</h3>
        ${lent.length ? lent.map(b => row(b, `στην/στον ${esc(b.loan.to)}`, b.loan.date,
          `<button class="btn small" data-action="nudge" data-id="${b.id}">💬</button>
           <button class="btn small" data-action="returned" data-id="${b.id}">Επεστράφη</button>`)).join("")
          : `<p class="muted">Δεν έχεις δανείσει κανένα βιβλίο. Άνοιξε ένα βιβλίο από το ράφι σου και πάτα «Το δάνεισα».</p>`}
      </div>
      <div class="card">
        <h3 style="margin:0 0 6px;font-family:var(--serif)">📖 Δανείστηκα από άλλους</h3>
        ${borrowed.length ? borrowed.map(b => row(b, `από ${esc(b.borrowed.from)}`, b.borrowed.date,
          `<button class="btn small" data-action="gaveback" data-id="${b.id}">Το επέστρεψα</button>`)).join("")
          : `<p class="muted">Δεν έχεις δανεικά βιβλία από άλλους. Όταν προσθέτεις βιβλίο, διάλεξε «Δανεικό».</p>`}
      </div>`;
  }

  function statusOf(item) {
    const b = state.books.find(x => bookKey(x) === norm(item.title));
    return b || null;
  }

  function renderDiscover() {
    view.innerHTML = `
      <div class="section-head"><div><h2>Must-reads</h2><p>Επιμελημένες λίστες. Δες πόσα έχεις ήδη διαβάσει και βάλε τα υπόλοιπα στη λίστα σου.</p></div></div>
      ${MUST_READ_LISTS.map(list => {
        const done = list.books.filter(it => { const b = statusOf(it); return b && (b.read || b.owned); }).length;
        return `<div class="card">
          <div class="list-head"><span class="le">${list.emoji}</span><div><h3>${esc(list.title)}</h3><p>${esc(list.desc)}</p></div></div>
          <div class="progress"><div style="width:${Math.round(done / list.books.length * 100)}%"></div></div>
          <small class="muted">${done}/${list.books.length} τα έχεις ή τα διάβασες</small>
          ${list.books.map((it, i) => {
            const b = statusOf(it);
            let right;
            if (b && b.read) right = `<span class="pill ok">✓ Διαβάστηκε</span>`;
            else if (b && b.owned) right = `<span class="pill ok">📚 Στο ράφι</span>`;
            else if (b && b.wish) right = `<span class="pill">🛒 Στη λίστα</span>`;
            else right = `<button class="btn small" data-action="list-wish" data-list="${list.id}" data-i="${i}">＋ Θέλω</button>
                          <button class="btn small" data-action="list-read" data-list="${list.id}" data-i="${i}">✓ Το διάβασα</button>`;
            return `<div class="row">
              <div class="mini-cover">${b ? coverHTML(b) : fakeCover(it.title, it.author)}</div>
              <div class="info"><b>${esc(it.title)}</b><small>${esc(it.author)}</small></div>
              <div class="btn-row">${right}</div>
            </div>`;
          }).join("")}
        </div>`;
      }).join("")}`;
  }

  // ---------------------------------------------------------------- Buddy
  // Η «αναγνωστική κάρτα» είναι ένας σύνδεσμος που περιέχει (συμπιεσμένα) τα βιβλία σου.
  function bytesToB64url(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(str) {
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  }
  async function encodeCard(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if ("CompressionStream" in window) {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      return "z" + bytesToB64url(new Uint8Array(await new Response(stream).arrayBuffer()));
    }
    return "j" + bytesToB64url(bytes);
  }
  async function decodeCard(code) {
    const kind = code[0], bytes = b64urlToBytes(code.slice(1));
    let text;
    if (kind === "z") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      text = await new Response(stream).text();
    } else text = new TextDecoder().decode(bytes);
    const obj = JSON.parse(text);
    if (!obj || !Array.isArray(obj.b)) throw new Error("bad card");
    return obj;
  }
  function myCardData() {
    return {
      v: 1,
      n: state.name || "Αναγνώστης",
      b: state.books.map(b => [b.title, (b.authors || [])[0] || "", (b.owned ? 1 : 0) | (b.read ? 2 : 0) | (b.wish ? 4 : 0), b.rating || 0])
    };
  }
  function cardToBooks(card) {
    return card.b.map(([t, a, f, r]) => ({ title: t, authors: a ? [a] : [], owned: !!(f & 1), read: !!(f & 2), wish: !!(f & 4), rating: r || 0 }));
  }

  function compare(mine, theirs) {
    const map = list => new Map(list.map(b => [bookKey(b), b]));
    const M = map(mine), T = map(theirs);
    const engaged = m => new Set([...m].filter(([, b]) => b.read || b.owned).map(([k]) => k));
    const A = engaged(M), B = engaged(T);
    const common = [...A].filter(k => B.has(k));
    const bookSim = A.size && B.size ? common.length / Math.min(A.size, B.size) : 0;

    const authorSet = m => new Set([...m.values()].filter(b => b.read || b.owned).flatMap(b => (b.authors || []).map(a => norm(a.split(" ").pop()))).filter(Boolean));
    const AA = authorSet(M), BA = authorSet(T);
    const commonAuthors = [...AA].filter(a => BA.has(a));
    const authorSim = AA.size && BA.size ? commonAuthors.length / Math.min(AA.size, BA.size) : 0;

    const rated = common.filter(k => M.get(k).rating && T.get(k).rating);
    const ratingAgree = rated.length ? 1 - rated.reduce((s, k) => s + Math.abs(M.get(k).rating - T.get(k).rating), 0) / (rated.length * 4) : bookSim;

    const score = Math.round(100 * Math.min(1, 0.5 * bookSim + 0.3 * authorSim + 0.2 * ratingAgree));

    return {
      score,
      common: common.map(k => M.get(k)),
      canBorrow: [...T.values()].filter(b => b.owned && M.get(bookKey(b)) && M.get(bookKey(b)).wish),
      canLend: [...M.values()].filter(b => b.owned && T.get(bookKey(b)) && T.get(bookKey(b)).wish),
      recommends: [...T.values()].filter(b => b.read && b.rating >= 4 && !(M.get(bookKey(b)) && (M.get(bookKey(b)).read))).slice(0, 8),
      bothWant: [...M.values()].filter(b => b.wish && T.get(bookKey(b)) && T.get(bookKey(b)).wish)
    };
  }

  function scoreLabel(s) {
    if (s >= 80) return "Αναγνωστικές αδελφές ψυχές! 💞";
    if (s >= 60) return "Ταιριάζετε πολύ, ανταλλάξτε βιβλία!";
    if (s >= 35) return "Έχετε κοινά, αλλά και πολλά να ανακαλύψει ο ένας από τον άλλον.";
    return "Διαφορετικά γούστα, άρα τέλειος οδηγός για καινούργια βιβλία!";
  }

  let activeFriend = null;
  let activeRecs = [];

  function renderBuddy() {
    if (activeFriend) return renderCompare(activeFriend);
    view.innerHTML = `
      <div class="section-head"><div><h2>Book buddy</h2><p>Στείλε την αναγνωστική σου κάρτα σε φίλους και δες πόσο ταιριάζετε.</p></div></div>
      <div class="card">
        <h3 style="margin:0 0 4px;font-family:var(--serif)">🪪 Η αναγνωστική μου κάρτα</h3>
        <p class="muted" style="margin:0 0 12px">Ένας σύνδεσμος με τα βιβλία σου. Όποιος τον ανοίξει βλέπει πόσο ταιριάζετε, τι μπορείτε να δανειστείτε ο ένας από τον άλλον και τι του προτείνεις.</p>
        ${!state.name ? `<div class="field"><label for="buddyName">Πώς να σε λένε οι φίλοι σου;</label><input id="buddyName" placeholder="π.χ. Ελένη" /></div>` : ""}
        <div class="btn-row">
          <button class="btn primary" data-action="share-card" ${state.books.length ? "" : "disabled"}>📤 Μοιράσου την κάρτα μου</button>
        </div>
        ${!state.books.length ? `<p class="muted">Πρόσθεσε πρώτα μερικά βιβλία.</p>` : ""}
      </div>
      <div class="card">
        <h3 style="margin:0 0 4px;font-family:var(--serif)">🔗 Άνοιξε την κάρτα ενός φίλου</h3>
        <p class="muted" style="margin:0 0 10px">Επικόλλησε εδώ τον σύνδεσμο που σου έστειλε.</p>
        <div class="toolbar" style="margin:0">
          <input class="search" id="friendLink" placeholder="https://…#buddy=…" />
          <button class="btn primary" data-action="open-link">Σύγκρινε</button>
        </div>
        <p class="muted" style="margin:10px 0 0">Δεν έχεις ακόμα φίλο στο Rafifi; <a href="#" data-action="demo-friend">Δοκίμασε με μια φίλη-δείγμα</a>.</p>
      </div>
      ${state.friends.length ? `<div class="card">
        <h3 style="margin:0 0 6px;font-family:var(--serif)">👯 Οι buddies σου</h3>
        ${state.friends.map((f, i) => {
          const c = compare(state.books, cardToBooks(f.card));
          return `<div class="row">
            <div class="ring" style="--p:${c.score};width:48px;height:48px;flex-basis:48px"><div style="width:38px;height:38px;font-size:.8rem">${c.score}%</div></div>
            <div class="info"><b>${esc(f.card.n)}</b><small>${f.card.b.length} βιβλία · ${c.common.length} κοινά</small></div>
            <div class="btn-row"><button class="btn small" data-action="view-friend" data-i="${i}">Δες</button>
            <button class="btn small danger" data-action="remove-friend" data-i="${i}" aria-label="Αφαίρεση">✕</button></div>
          </div>`;
        }).join("")}
      </div>` : ""}`;
  }

  function chips(list, empty) {
    return list.length ? `<div class="chip-list">${list.map(b => `<span class="chip">${esc(b.title)}${b.authors && b.authors[0] ? ` · <span class="muted">${esc(b.authors[0])}</span>` : ""}</span>`).join("")}</div>`
      : `<p class="muted" style="margin:4px 0 0">${empty}</p>`;
  }

  function renderCompare(friend) {
    const c = compare(state.books, cardToBooks(friend.card));
    const name = esc(friend.card.n);
    view.innerHTML = `
      <div class="section-head"><div><h2>Εσύ & ${name}</h2><p>${friend.card.b.length} βιβλία στη βιβλιοθήκη της/του</p></div>
        <button class="btn small" data-action="back-buddy">← Πίσω</button></div>
      <div class="card">
        <div class="match-score">
          <div class="ring" style="--p:${c.score}"><div>${c.score}%</div></div>
          <div><h3 style="margin:0 0 4px;font-family:var(--serif)">${scoreLabel(c.score)}</h3>
          <p class="muted" style="margin:0">${c.common.length} κοινά βιβλία που έχετε διαβάσει ή έχετε στο ράφι.</p></div>
        </div>
      </div>
      <div class="card"><h3 style="margin:0;font-family:var(--serif)">🎁 Μπορείς να δανειστείς από ${name}</h3>
        <p class="muted" style="margin:2px 0 0">Τα έχει στο ράφι, κι εσύ τα έχεις στη λίστα «Θέλω».</p>${chips(c.canBorrow, "Τίποτα από τη λίστα σου, προς το παρόν.")}</div>
      <div class="card"><h3 style="margin:0;font-family:var(--serif)">🤝 Μπορείς να δανείσεις σε ${name}</h3>${chips(c.canLend, "Δεν έχεις κάτι από τη δική της/του λίστα.")}</div>
      <div class="card"><h3 style="margin:0;font-family:var(--serif)">⭐ ${name} σου προτείνει</h3>
        <p class="muted" style="margin:2px 0 0">Βιβλία που βαθμολόγησε με 4★ και πάνω και δεν έχεις διαβάσει.</p>${chips(c.recommends, "Δεν βρέθηκαν προτάσεις.")}
        ${c.recommends.length ? `<div class="btn-row" style="margin-top:10px"><button class="btn small" data-action="add-recs">＋ Βάλ' τα όλα στο «Θέλω»</button></div>` : ""}</div>
      <div class="card"><h3 style="margin:0;font-family:var(--serif)">📚 Κοινά βιβλία</h3>${chips(c.common, "Κανένα κοινό ακόμα.")}</div>
      ${c.bothWant.length ? `<div class="card"><h3 style="margin:0;font-family:var(--serif)">🛒 Τα θέλετε και οι δύο</h3>
        <p class="muted" style="margin:2px 0 0">Ιδέα: αγοράστε το ένας και ανταλλάξτε το!</p>${chips(c.bothWant, "")}</div>` : ""}`;
    activeRecs = c.recommends;
  }

  async function openFriendCode(code) {
    try {
      const card = await decodeCard(code);
      const idx = state.friends.findIndex(f => f.card.n === card.n);
      const entry = { card, addedAt: new Date().toISOString() };
      if (idx >= 0) state.friends[idx] = entry; else state.friends.unshift(entry);
      save();
      activeFriend = entry;
      setTab("buddy");
      toast(`Η κάρτα της/του ${card.n} άνοιξε!`);
    } catch {
      toast("Ο σύνδεσμος δεν είναι έγκυρη κάρτα Rafifi.");
    }
  }

  async function shareCard() {
    const nameInput = $("#buddyName");
    if (nameInput && nameInput.value.trim()) { state.name = nameInput.value.trim(); save(); }
    const code = await encodeCard(myCardData());
    const url = `${location.origin}${location.pathname}#buddy=${code}`;
    const text = `📚 Αυτή είναι η αναγνωστική μου κάρτα στο Rafifi! Άνοιξέ τη να δεις πόσο ταιριάζουμε:`;
    if (navigator.share) {
      try { await navigator.share({ title: "Rafifi", text, url }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast("Ο σύνδεσμος αντιγράφηκε! Στείλ' τον σε φίλους 💌"); }
    catch {
      openModal("Η κάρτα σου", `<p class="muted">Αντίγραψε τον σύνδεσμο και στείλ' τον:</p><textarea class="search" style="width:100%;min-height:120px" readonly>${esc(url)}</textarea>`);
    }
  }

  // ---------------------------------------------------------------- Modals
  const modal = $("#modal");
  let onModalClose = null;

  function openModal(title, html, onClose) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = html;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    onModalClose = onClose || null;
  }
  function closeModal() {
    modal.hidden = true;
    document.body.style.overflow = "";
    if (onModalClose) { const f = onModalClose; onModalClose = null; f(); }
  }
  modal.addEventListener("click", e => { if (e.target === modal || e.target.closest("[data-close]")) closeModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) closeModal(); });

  // --- Προσθήκη βιβλίου
  let searchResults = [];

  function openAdd() {
    openModal("Πρόσθεσε βιβλίο", `
      <div class="toolbar" style="margin-bottom:6px">
        <input class="search" id="bookQuery" type="search" placeholder="Τίτλος, συγγραφέας ή ISBN…" autocomplete="off" />
      </div>
      <div class="btn-row">
        <button class="btn small" data-action="scan">📷 Σκανάρισε barcode</button>
        <button class="btn small" data-action="manual">✍️ Χειροκίνητα</button>
      </div>
      <div id="results" class="results"><p class="muted">Γράψε για να ψάξεις σε εκατομμύρια βιβλία, και ελληνικά.</p></div>`);
    const input = $("#bookQuery");
    input.focus();
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      const q = input.value.trim();
      if (q.length < 2) { $("#results").innerHTML = `<p class="muted">Γράψε για να ψάξεις σε εκατομμύρια βιβλία, και ελληνικά.</p>`; return; }
      t = setTimeout(() => runSearch(/^[\d-]{10,17}$/.test(q) ? "isbn:" + q.replace(/-/g, "") : q), 400);
    });
  }

  async function runSearch(q) {
    const box = $("#results");
    if (!box) return;
    box.innerHTML = `<div class="spinner"></div>`;
    try {
      searchResults = await searchBooks(q);
      if (!$("#results")) return;
      box.innerHTML = searchResults.length ? searchResults.map((r, i) => `
        <button class="result" data-action="pick" data-i="${i}">
          <div class="mini-cover">${coverHTML(r)}</div>
          <div><b>${esc(r.title)}</b><small>${esc(authorsText(r))}${r.year ? " · " + r.year : ""}</small></div>
        </button>`).join("")
        : `<p class="muted">Δεν βρέθηκε τίποτα. <a href="#" data-action="manual">Πρόσθεσέ το χειροκίνητα</a>.</p>`;
    } catch {
      box.innerHTML = `<p class="muted">Η αναζήτηση δεν είναι διαθέσιμη αυτή τη στιγμή (έλεγξε τη σύνδεσή σου). <a href="#" data-action="manual">Πρόσθεσέ το χειροκίνητα</a>.</p>`;
    }
  }

  function openConfirm(data) {
    const existing = findSame(data);
    openModal("Πού να το βάλω;", `
      <div class="detail-top">
        <div class="cover-wrap">${coverHTML(data)}</div>
        <div><h3>${esc(data.title)}</h3><p>${esc(authorsText(data))}</p>
          <p>${[data.year, data.pages ? data.pages + " σελ." : ""].filter(Boolean).join(" · ")}</p>
          ${existing ? `<p class="pill">Υπάρχει ήδη στη βιβλιοθήκη σου</p>` : ""}</div>
      </div>
      <div class="checks">
        <label class="check"><input type="checkbox" id="fOwned" ${existing ? (existing.owned ? "checked" : "") : "checked"} /> 📚 Το έχω</label>
        <label class="check"><input type="checkbox" id="fRead" ${existing && existing.read ? "checked" : ""} /> ✅ Το διάβασα</label>
        <label class="check"><input type="checkbox" id="fWish" ${existing && existing.wish ? "checked" : ""} /> 🛒 Θέλω να το πάρω</label>
        <label class="check"><input type="checkbox" id="fBorrowed" /> 📖 Δανεικό</label>
      </div>
      <div class="field" id="borrowField" hidden><label for="fFrom">Από ποιον το δανείστηκες;</label><input id="fFrom" placeholder="π.χ. Νίκος" /></div>
      <button class="btn primary" style="width:100%" id="confirmAdd">Αποθήκευση</button>`);
    const owned = $("#fOwned"), wish = $("#fWish"), bor = $("#fBorrowed");
    owned.addEventListener("change", () => { if (owned.checked) { wish.checked = false; bor.checked = false; $("#borrowField").hidden = true; } });
    wish.addEventListener("change", () => { if (wish.checked) owned.checked = false; });
    bor.addEventListener("change", () => { $("#borrowField").hidden = !bor.checked; if (bor.checked) owned.checked = false; });
    $("#confirmAdd").addEventListener("click", () => {
      const flags = { owned: owned.checked, read: $("#fRead").checked, wish: wish.checked };
      if (bor.checked) {
        const from = $("#fFrom").value.trim();
        if (!from) { toast("Γράψε από ποιον το δανείστηκες."); return; }
        flags.borrowed = { from, date: today() };
      }
      if (!flags.owned && !flags.read && !flags.wish && !flags.borrowed) { toast("Διάλεξε τουλάχιστον μία επιλογή."); return; }
      addBook(data, flags);
      closeModal();
      toast(`«${data.title}» αποθηκεύτηκε 📚`);
      const target = flags.owned ? "shelf" : flags.borrowed ? "loans" : flags.wish ? "wish" : "read";
      setTab(target);
    });
  }

  function openManual() {
    openModal("Χειροκίνητη προσθήκη", `
      <div class="field"><label for="mTitle">Τίτλος *</label><input id="mTitle" /></div>
      <div class="field"><label for="mAuthor">Συγγραφέας</label><input id="mAuthor" /></div>
      <div class="two">
        <div class="field"><label for="mYear">Έτος</label><input id="mYear" inputmode="numeric" /></div>
        <div class="field"><label for="mPages">Σελίδες</label><input id="mPages" inputmode="numeric" /></div>
      </div>
      <button class="btn primary" style="width:100%" id="mNext">Συνέχεια</button>`);
    $("#mTitle").focus();
    $("#mNext").addEventListener("click", () => {
      const title = $("#mTitle").value.trim();
      if (!title) { toast("Ο τίτλος χρειάζεται."); return; }
      const a = $("#mAuthor").value.trim();
      openConfirm({ title, authors: a ? [a] : [], year: $("#mYear").value.trim(), pages: $("#mPages").value.trim() });
    });
  }

  // --- Σάρωση barcode (ISBN) με την κάμερα
  async function openScanner() {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices) {
      openModal("Σάρωση barcode", `
        <p>Ο browser σου δεν υποστηρίζει σάρωση. Δοκίμασε από κινητό Android με Chrome, ή γράψε το ISBN (τον αριθμό κάτω από το barcode):</p>
        <div class="toolbar"><input class="search" id="isbnIn" inputmode="numeric" placeholder="978…" /><button class="btn primary" id="isbnGo">Αναζήτηση</button></div>
        <div id="results" class="results"></div>`);
      $("#isbnGo").addEventListener("click", () => { const v = $("#isbnIn").value.replace(/\D/g, ""); if (v) runSearch("isbn:" + v); });
      return;
    }
    let stream, stopped = false;
    openModal("Σάρωση barcode", `
      <div class="scan-frame"><video class="scanner" id="scanVideo" playsinline muted></video></div>
      <p class="muted center">Στόχευσε το barcode στο οπισθόφυλλο του βιβλίου.</p>
      <div id="results" class="results"></div>`, () => { stopped = true; if (stream) stream.getTracks().forEach(t => t.stop()); });
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const video = $("#scanVideo");
      video.srcObject = stream;
      await video.play();
      const detector = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a"] });
      const tick = async () => {
        if (stopped) return;
        try {
          const codes = await detector.detect(video);
          const isbn = codes.map(c => c.rawValue).find(v => /^97[89]\d{10}$/.test(v)) || (codes[0] && codes[0].rawValue);
          if (isbn) {
            stopped = true;
            stream.getTracks().forEach(t => t.stop());
            if (navigator.vibrate) navigator.vibrate(80);
            $(".scan-frame").outerHTML = `<p class="center">Βρέθηκε: <b>${esc(isbn)}</b></p>`;
            runSearch("isbn:" + isbn);
            return;
          }
        } catch { /* συνέχισε */ }
        requestAnimationFrame(tick);
      };
      tick();
    } catch {
      $("#modalBody").innerHTML = `<p>Δεν δόθηκε πρόσβαση στην κάμερα. Μπορείς να <a href="#" data-action="add">ψάξεις με τίτλο</a>.</p>`;
    }
  }

  // --- Λεπτομέρειες βιβλίου
  function openBook(id) {
    const b = state.books.find(x => x.id === id);
    if (!b) return;
    openModal("Το βιβλίο", `
      <div class="detail-top">
        <div class="cover-wrap">${coverHTML(b)}</div>
        <div><h3>${esc(b.title)}</h3><p>${esc(authorsText(b))}</p>
          <p>${[b.year, b.pages ? b.pages + " σελ." : "", b.isbn ? "ISBN " + b.isbn : ""].filter(Boolean).join(" · ")}</p>
          <p>Προστέθηκε ${fmtDate(b.addedAt)}</p></div>
      </div>
      <div class="checks">
        <label class="check"><input type="checkbox" data-flag="owned" ${b.owned ? "checked" : ""} /> 📚 Το έχω</label>
        <label class="check"><input type="checkbox" data-flag="read" ${b.read ? "checked" : ""} /> ✅ Το διάβασα</label>
        <label class="check"><input type="checkbox" data-flag="wish" ${b.wish ? "checked" : ""} /> 🛒 Θέλω να το πάρω</label>
      </div>
      ${b.wish && !b.owned ? `<button class="btn primary small" data-action="bought" data-id="${b.id}" style="margin:-4px 0 12px">🎉 Το αγόρασα!</button>` : ""}
      <div class="field"><label>Η βαθμολογία μου</label>
        <div class="stars" id="stars">${[1, 2, 3, 4, 5].map(n => `<button data-star="${n}" class="${n <= b.rating ? "on" : ""}" aria-label="${n} αστέρια">★</button>`).join("")}</div>
      </div>
      ${b.read ? `<div class="field"><label for="dRead">Το τελείωσα στις</label><input type="date" id="dRead" value="${esc(b.readDate || "")}" /></div>` : ""}
      ${b.owned ? `<div class="loanbox">
        ${b.loan ? `<b>🤝 Το έχει ${esc(b.loan.to)}</b><p class="muted" style="margin:2px 0 8px">από ${fmtDate(b.loan.date)} (${daysSince(b.loan.date)} μέρες)</p>
          <div class="btn-row"><button class="btn small" data-action="nudge" data-id="${b.id}">💬 Θύμισέ του</button><button class="btn small" data-action="returned" data-id="${b.id}">✓ Επεστράφη</button></div>`
        : `<div class="field" style="margin:0"><label for="lendTo">Το δάνεισα σε…</label>
            <div class="toolbar" style="margin:0"><input class="search" id="lendTo" placeholder="Όνομα" /><button class="btn small primary" data-action="lend" data-id="${b.id}">Το δάνεισα</button></div></div>`}
      </div>` : ""}
      ${b.borrowed ? `<div class="loanbox"><b>📖 Δανεικό από ${esc(b.borrowed.from)}</b><p class="muted" style="margin:2px 0 8px">από ${fmtDate(b.borrowed.date)}</p>
        <button class="btn small" data-action="gaveback" data-id="${b.id}">✓ Το επέστρεψα</button></div>` : ""}
      <div class="field"><label for="dNotes">Σημειώσεις, αγαπημένη φράση…</label><textarea id="dNotes" placeholder="Τι σου έμεινε από αυτό το βιβλίο;">${esc(b.notes)}</textarea></div>
      <div class="btn-row" style="justify-content:space-between">
        <button class="btn danger small" data-action="delete" data-id="${b.id}">🗑️ Διαγραφή</button>
        <button class="btn primary" data-close>Έτοιμο</button>
      </div>`, () => {
      const notes = $("#dNotes"), dRead = $("#dRead");
      const patch = {};
      if (notes && notes.value !== b.notes) patch.notes = notes.value;
      if (dRead && dRead.value !== b.readDate) patch.readDate = dRead.value;
      if (Object.keys(patch).length) updateBook(b.id, patch);
    });
    // Αλλαγή κατάστασης
    document.querySelectorAll("[data-flag]").forEach(cb => cb.addEventListener("change", () => {
      const patch = { [cb.dataset.flag]: cb.checked };
      if (cb.dataset.flag === "owned" && !cb.checked && b.loan) patch.loan = null;
      if (cb.dataset.flag === "wish" && cb.checked) patch.owned = false;
      updateBook(b.id, patch);
      saveNotesThenReopen(b.id);
    }));
    $("#stars").addEventListener("click", e => {
      const n = Number(e.target.dataset.star);
      if (!n) return;
      const rating = b.rating === n ? 0 : n;
      updateBook(b.id, { rating, ...(rating && !b.read ? { read: true } : {}) });
      saveNotesThenReopen(b.id);
    });
  }
  function saveNotesThenReopen(id) {
    const notes = $("#dNotes");
    if (notes) { const b = state.books.find(x => x.id === id); if (b) { b.notes = notes.value; save(); } }
    onModalClose = null;
    openBook(id);
  }

  function nudge(id) {
    const b = state.books.find(x => x.id === id);
    if (!b || !b.loan) return;
    const msg = `Γεια ${b.loan.to}! 😊 Μήπως έχεις ακόμα το «${b.title}» που σου δάνεισα στις ${fmtDate(b.loan.date)}; Όταν το τελειώσεις, θα ήθελα να μου το επιστρέψεις 📚`;
    if (navigator.share) { navigator.share({ text: msg }).catch(() => {}); return; }
    navigator.clipboard.writeText(msg).then(() => toast("Το μήνυμα αντιγράφηκε, στείλ' το!"), () => toast(msg));
  }

  // --- Ρυθμίσεις
  function openSettings() {
    openModal("Ρυθμίσεις", `
      <div class="field"><label for="sName">Το όνομά μου</label><input id="sName" value="${esc(state.name)}" placeholder="Εμφανίζεται στην αναγνωστική σου κάρτα" /></div>
      <div class="card" style="box-shadow:none">
        <b>💾 Αντίγραφο ασφαλείας</b>
        <p class="muted" style="margin:4px 0 10px">Τα βιβλία σου αποθηκεύονται μόνο σε αυτή τη συσκευή. Κατέβασε ένα αντίγραφο για να τα μεταφέρεις αλλού.</p>
        <div class="btn-row">
          <button class="btn small" data-action="export">⬇️ Εξαγωγή</button>
          <label class="btn small">⬆️ Εισαγωγή<input type="file" id="importFile" accept="application/json" hidden /></label>
        </div>
      </div>
      <div class="btn-row" style="justify-content:space-between">
        <button class="btn small" data-action="demo">✨ Φόρτωσε δείγμα</button>
        <button class="btn small danger" data-action="wipe">🗑️ Διαγραφή όλων</button>
      </div>
      <p class="muted center" style="margin-top:18px">Rafifi · στοιχεία βιβλίων από Google Books</p>`, () => {
      const n = $("#sName");
      if (n && n.value.trim() !== state.name) { state.name = n.value.trim(); save(); render(); }
    });
    $("#importFile").addEventListener("change", async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.books)) throw new Error();
        state = { ...defaultState(), ...data };
        save(); onModalClose = null; closeModal(); render();
        toast(`Εισήχθησαν ${state.books.length} βιβλία`);
      } catch { toast("Το αρχείο δεν είναι αντίγραφο του Rafifi."); }
    });
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `rafifi-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // --- Δείγματα για δοκιμή
  function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); }

  function loadDemo() {
    const s = (title, author, flags) => ({ title, authors: [author], ...flags });
    const demo = [
      s("Βίος και πολιτεία του Αλέξη Ζορμπά", "Νίκος Καζαντζάκης", { owned: true, read: true, rating: 5, notes: "«Λίγη τρέλα χρειάζεται ο άνθρωπος…»" }),
      s("Ο Βυσσινόκηπος", "Άντον Τσέχοφ", { owned: true, read: true, rating: 5 }),
      s("Το τρίτο στεφάνι", "Κώστας Ταχτσής", { owned: true, read: true, rating: 4, loan: { to: "Ελένη", date: daysAgo(47) } }),
      s("1984", "Τζορτζ Όργουελ", { owned: true, read: true, rating: 4 }),
      s("Εκατό χρόνια μοναξιά", "Γκαμπριέλ Γκαρσία Μάρκες", { owned: true, read: false, loan: { to: "Νίκος", date: daysAgo(6) } }),
      s("Η Φόνισσα", "Αλέξανδρος Παπαδιαμάντης", { owned: true, read: true, rating: 3 }),
      s("Αντιγόνη", "Σοφοκλής", { owned: true, read: true, rating: 5 }),
      s("Ο ξένος", "Αλμπέρ Καμύ", { read: true, rating: 4, borrowed: { from: "Μαρία", date: daysAgo(12) } }),
      s("Άννα Καρένινα", "Λέων Τολστόι", { wish: true }),
      s("Το σπίτι της Μπερνάρντα Άλμπα", "Φεδερίκο Γκαρσία Λόρκα", { wish: true }),
      s("Η κυρία Νταλογουέι", "Βιρτζίνια Γουλφ", { wish: true })
    ];
    demo.reverse().forEach(d => { const { title, authors, ...flags } = d; addBook({ title, authors }, flags, { skipEnrich: true }); });
    if (!state.name) state.name = "";
    save();
    // Συμπλήρωση εξωφύλλων σιγά σιγά, για να μη μπλοκάρει το API
    state.books.filter(b => !b.cover).forEach((b, i) => setTimeout(() => enrich(b), i * 350));
    toast("Φορτώθηκαν βιβλία-δείγμα ✨");
    setTab("shelf");
  }

  function demoFriend() {
    const card = {
      v: 1, n: "Μαρία (δείγμα)",
      b: [
        ["Βίος και πολιτεία του Αλέξη Ζορμπά", "Νίκος Καζαντζάκης", 3, 4],
        ["Ο Βυσσινόκηπος", "Άντον Τσέχοφ", 3, 5],
        ["Αντιγόνη", "Σοφοκλής", 2, 5],
        ["Άννα Καρένινα", "Λέων Τολστόι", 3, 5],
        ["Το σπίτι της Μπερνάρντα Άλμπα", "Φεδερίκο Γκαρσία Λόρκα", 1, 0],
        ["Ο ξένος", "Αλμπέρ Καμύ", 3, 4],
        ["Περιμένοντας τον Γκοντό", "Σάμιουελ Μπέκετ", 3, 5],
        ["Η μεταμόρφωση", "Φραντς Κάφκα", 3, 4],
        ["Το κουκλόσπιτο", "Χένρικ Ίψεν", 3, 4],
        ["Εκατό χρόνια μοναξιά", "Γκαμπριέλ Γκαρσία Μάρκες", 2, 5],
        ["Ο Καπετάν Μιχάλης", "Νίκος Καζαντζάκης", 4, 0],
        ["Το τρίτο στεφάνι", "Κώστας Ταχτσής", 4, 0]
      ]
    };
    const idx = state.friends.findIndex(f => f.card.n === card.n);
    const entry = { card, addedAt: new Date().toISOString() };
    if (idx >= 0) state.friends[idx] = entry; else state.friends.unshift(entry);
    save();
    activeFriend = entry;
    render();
  }

  // ---------------------------------------------------------------- Events
  $("#tabs").addEventListener("click", e => {
    const btn = e.target.closest("button[data-tab]");
    if (btn) { activeFriend = null; ui.q = ""; setTab(btn.dataset.tab); }
  });
  $("#addBtn").addEventListener("click", openAdd);
  $("#settingsBtn").addEventListener("click", openSettings);

  document.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const { action, id } = el.dataset;
    if (el.tagName === "A") e.preventDefault();
    switch (action) {
      case "add": openAdd(); break;
      case "manual": openManual(); break;
      case "scan": openScanner(); break;
      case "pick": openConfirm(searchResults[Number(el.dataset.i)]); break;
      case "open": openBook(id); break;
      case "bought": updateBook(id, { owned: true, wish: false }); onModalClose = null; openBook(id); toast("Καλή ανάγνωση! 🎉"); break;
      case "lend": {
        const to = $("#lendTo").value.trim();
        if (!to) { toast("Γράψε σε ποιον το δάνεισες."); return; }
        updateBook(id, { loan: { to, date: today() } });
        saveNotesThenReopen(id);
        toast(`Θα σου θυμίσουμε σε ${LOAN_REMINDER_DAYS} μέρες 🤝`);
        break;
      }
      case "returned": updateBook(id, { loan: null }); if (!modal.hidden) saveNotesThenReopen(id); toast("Το βιβλίο γύρισε σπίτι! 🏠"); break;
      case "gaveback": updateBook(id, { borrowed: null }); if (!modal.hidden) { onModalClose = null; closeModal(); } toast("Σημειώθηκε ότι το επέστρεψες ✓"); break;
      case "nudge": nudge(id); break;
      case "delete":
        if (confirmInline(el)) { onModalClose = null; deleteBook(id); closeModal(); toast("Διαγράφηκε"); }
        break;
      case "list-wish":
      case "list-read": {
        const list = MUST_READ_LISTS.find(l => l.id === el.dataset.list);
        const it = list.books[Number(el.dataset.i)];
        addBook({ title: it.title, authors: [it.author] }, action === "list-wish" ? { wish: true } : { read: true });
        toast(action === "list-wish" ? "Μπήκε στη λίστα «Θέλω» 🛒" : "Σημειώθηκε ως διαβασμένο ✅");
        break;
      }
      case "share-card": shareCard(); break;
      case "open-link": {
        const v = $("#friendLink").value.trim();
        const m = v.match(/buddy=([A-Za-z0-9_-]+)/);
        if (!m) { toast("Επικόλλησε έναν σύνδεσμο κάρτας Rafifi."); return; }
        openFriendCode(m[1]);
        break;
      }
      case "demo-friend": demoFriend(); break;
      case "view-friend": activeFriend = state.friends[Number(el.dataset.i)]; render(); break;
      case "remove-friend": state.friends.splice(Number(el.dataset.i), 1); save(); render(); break;
      case "back-buddy": activeFriend = null; render(); break;
      case "add-recs":
        activeRecs.forEach(b => addBook({ title: b.title, authors: b.authors }, { wish: true }));
        toast("Οι προτάσεις μπήκαν στη λίστα «Θέλω» ⭐");
        break;
      case "export": exportData(); break;
      case "demo": onModalClose = null; if (!modal.hidden) closeModal(); loadDemo(); break;
      case "wipe":
        if (confirmInline(el)) { state = defaultState(); save(); onModalClose = null; closeModal(); activeFriend = null; render(); toast("Όλα διαγράφηκαν"); }
        break;
    }
  });

  // Επιβεβαίωση με δεύτερο πάτημα (χωρίς παράθυρα confirm του browser)
  function confirmInline(el) {
    if (el.dataset.armed) return true;
    el.dataset.armed = "1";
    const old = el.textContent;
    el.textContent = "Σίγουρα; Πάτα ξανά";
    setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = old; } }, 3000);
    return false;
  }

  // ---------------------------------------------------------------- Start
  function handleHash() {
    const m = location.hash.match(/buddy=([A-Za-z0-9_-]+)/);
    if (m) {
      history.replaceState(null, "", location.pathname + location.search);
      openFriendCode(m[1]);
      return true;
    }
    return false;
  }
  window.addEventListener("hashchange", handleHash);

  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === state.tab));
  if (!handleHash()) render();
})();
