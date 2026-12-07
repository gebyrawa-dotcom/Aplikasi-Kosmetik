let products = [], myOrders = [], user = null, profile = null, isAdmin = false, signUp = false;
let cart = [];
try { cart = JSON.parse(localStorage.getItem("cart") || "[]"); } catch (e) { cart = []; }
const save = () => { try { localStorage.setItem("cart", JSON.stringify(cart)); } catch (e) {} renderCart(); };
const VIEWS = ["beranda", "keranjang", "pesanan", "akun"];

function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "beranda";
  VIEWS.forEach(x => $("#v-" + x).hidden = x !== v);
  document.querySelectorAll("[data-nav]").forEach(a => {
    const on = a.dataset.nav === v; a.classList.toggle("on", on);
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  });
  if (v === "pesanan") loadOrders();
  scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

async function loadProducts() {
  const { data, error } = await db.from("products").select("*").order("created_at", { ascending: false });
  if (error) { $("#grid").innerHTML = `<p class="empty">Gagal memuat produk. Periksa js/config.js dan skema database.</p>`; return; }
  products = data;
  const cats = [...new Set(products.map(p => p.category))].sort();
  $("#cat").innerHTML = `<option value="">Semua kategori</option>` + cats.map(c => `<option>${esc(c)}</option>`).join("");
  renderGrid(); renderCart();
}

function renderGrid() {
  const q = $("#q").value.toLowerCase(), c = $("#cat").value;
  const list = products.filter(p => (!c || p.category === c) && p.name.toLowerCase().includes(q));
  $("#grid").innerHTML = list.length ? list.map(p => `
    <article class="prod">
      <div class="img">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : "💄"}</div>
      <div class="body">
        <small>${esc(p.category)}</small><h3>${esc(p.name)}</h3>
        <small>${esc(p.description)}</small>
        <span class="price">${rp(p.price)}</span>
        <small>${p.stock > 0 ? "Stok " + p.stock : "Stok habis"}</small>
        <button class="btn" data-add="${p.id}" ${p.stock < 1 ? "disabled" : ""}>Tambah ke keranjang</button>
      </div>
    </article>`).join("") : `<p class="empty">Produk tidak ditemukan. Coba kata kunci atau kategori lain.</p>`;
}

function renderCart() {
  if (products.length) cart = cart.filter(i => products.some(p => p.id === i.id));
  document.querySelectorAll(".cnt").forEach(e => e.textContent = cart.reduce((s, i) => s + i.qty, 0));
  let total = 0;
  $("#cartList").innerHTML = cart.length ? cart.map(i => {
    const p = products.find(x => x.id === i.id); if (!p) return ""; total += p.price * i.qty;
    return `<div class="row"><div><b>${esc(p.name)}</b><br><small>${rp(p.price)}</small></div>
      <div class="qty"><button data-dec="${p.id}" aria-label="Kurangi">−</button><span>${i.qty}</span><button data-inc="${p.id}" aria-label="Tambah">+</button></div></div>`;
  }).join("") : `<p class="empty">Keranjang kosong. <a href="#beranda">Pilih produk dulu</a></p>`;
  $("#total").textContent = rp(total);
  $("#needLogin").hidden = !!user || !cart.length;
  $("#checkoutForm").hidden = !user || !cart.length;
}

function change(id, d) {
  const p = products.find(x => x.id === id); let it = cart.find(i => i.id === id);
  if (!it) { if (d < 0) return; it = { id, qty: 0 }; cart.push(it); }
  it.qty = Math.min(p.stock, it.qty + d);
  if (it.qty <= 0) cart = cart.filter(i => i !== it);
  save();
}
document.addEventListener("click", e => {
  const t = e.target;
  if (t.dataset.add) { change(t.dataset.add, 1); toast("Ditambahkan ke keranjang"); }
  if (t.dataset.inc) change(t.dataset.inc, 1);
  if (t.dataset.dec) change(t.dataset.dec, -1);
});
$("#q").oninput = renderGrid; $("#cat").onchange = renderGrid;

/* akun */
async function loadSession() {
  const { data: { session } } = await db.auth.getSession();
  user = session?.user || null; profile = null; isAdmin = false;
  if (user) {
    const [p, a] = await Promise.all([db.from("profiles").select("*").eq("id", user.id).maybeSingle(), db.rpc("staff_role")]);
    profile = p.data; isAdmin = !!a.data;
  }
  $("#authBox").hidden = !!user; $("#profBox").hidden = !user;
  if (user) {
    $("#mail").textContent = user.email; $("#adminLink").hidden = !isAdmin;
    $("#pending").hidden = !(user.user_metadata?.daftar_sebagai === "admin" && !isAdmin);
    $("#pn").value = profile?.name || ""; $("#pph").value = profile?.phone || ""; $("#pa").value = profile?.address || "";
    $("#nm").value ||= profile?.name || ""; $("#hp").value ||= profile?.phone || ""; $("#al").value ||= profile?.address || "";
  }
  renderCart(); loadOrders();
}
let mode = "in";
function setMode(m) {
  mode = m;
  [["in", "mIn", "Masuk"], ["buyer", "mBuyer", "Daftar"], ["admin", "mAdmin", "Daftar sebagai admin"]].forEach(([k, id, label]) => {
    $("#" + id).classList.toggle("on", k === m); if (k === m) $("#authBtn").textContent = label;
  });
}
$("#mIn").onclick = () => setMode("in"); $("#mBuyer").onclick = () => setMode("buyer"); $("#mAdmin").onclick = () => setMode("admin");
function authError(msg) {
  const m = String(msg || "");
  if (/rate limit/i.test(m)) return "Terlalu banyak email pendaftaran dalam waktu singkat. Tunggu sekitar 1 jam, atau matikan 'Confirm email' di Supabase (Authentication > Providers > Email).";
  if (/already|registered/i.test(m)) return "Email ini sudah terdaftar. Gunakan tab Masuk.";
  if (/not allowed|disabled|signups/i.test(m)) return "Pendaftaran dimatikan di Supabase. Aktifkan 'Allow new users to sign up' (Authentication > Sign In / Providers).";
  if (/api key|apikey|jwt/i.test(m)) return "Anon key salah. Salin ulang dari Project Settings > API ke js/config.js.";
  if (/fetch|network|load failed/i.test(m)) return "Tidak bisa terhubung ke Supabase. Periksa SUPABASE_URL dan SUPABASE_ANON_KEY di js/config.js.";
  if (/email/i.test(m) && /invalid/i.test(m)) return "Alamat email ditolak. Pakai email asli (misalnya Gmail).";
  if (/password/i.test(m)) return "Kata sandi terlalu lemah atau kurang dari 6 karakter.";
  return "Gagal: " + m;
}
$("#authBtn").onclick = async () => {
  const box = $("#authMsg"), fail = t => { box.textContent = t; box.hidden = false; toast(t, true); };
  box.hidden = true;
  const email = $("#em").value.trim(), password = $("#pw").value, up = mode !== "in", adm = mode === "admin";
  if (CONFIG.SUPABASE_URL.includes("XXXX") || CONFIG.SUPABASE_ANON_KEY.startsWith("ISI_")) return fail("js/config.js belum diisi dengan URL dan anon key Supabase.");
  if (!email || password.length < 6) return fail("Isi email dan kata sandi minimal 6 karakter.");
  const btn = $("#authBtn"); btn.disabled = true;
  try {
    const { data, error } = up
      ? await db.auth.signUp({ email, password, options: { data: { daftar_sebagai: adm ? "admin" : "pembeli" } } })
      : await db.auth.signInWithPassword({ email, password });
    if (error) return fail(up ? authError(error.message) : /confirm/i.test(error.message) ? "Email belum dikonfirmasi. Cek kotak masuk emailmu." : "Email atau kata sandi salah.");
    const tunggu = adm ? " Akses admin menunggu persetujuan pemilik." : "";
    if (up && !data.session) { box.textContent = "Pendaftaran berhasil. Cek email untuk konfirmasi, lalu masuk." + tunggu; box.hidden = false; return; }
    toast(up ? "Akun dibuat." + tunggu : "Berhasil masuk"); $("#pw").value = ""; await loadSession();
  } catch (e) { fail(authError(e.message)); }
  finally { btn.disabled = false; }
};
$("#saveProf").onclick = async () => {
  const { error } = await db.from("profiles").upsert({ id: user.id, name: $("#pn").value.trim(), phone: $("#pph").value.trim(), address: $("#pa").value.trim() });
  error ? toast(error.message, true) : (toast("Profil disimpan"), loadSession());
};
$("#logoutBtn").onclick = async () => { await db.auth.signOut(); myOrders = []; await loadSession(); location.hash = "#beranda"; };

/* pesanan */
async function loadOrders() {
  if (!user) { $("#orderList").innerHTML = `<div class="note">Masuk dulu untuk melihat pesananmu. <a href="#akun">Buka halaman Akun</a></div>`; return; }
  const { data, error } = await db.from("orders").select("*, order_items(*)").eq("user_id", user.id).order("created_at", { ascending: false });
  if (error) { $("#orderList").innerHTML = `<p class="empty">Gagal memuat pesanan.</p>`; return; }
  myOrders = data;
  $("#orderList").innerHTML = myOrders.length ? myOrders.map(o => `
    <article class="order">
      <div class="row"><small>${new Date(o.created_at).toLocaleString("id-ID")}</small><span class="badge ${esc(o.status)}">${esc(o.status)}</span></div>
      ${o.order_items.map(i => `<div>${esc(i.product_name)} × ${i.qty}</div>`).join("")}
      <div class="row" style="border:0;padding-top:8px"><span>Total</span><b class="price">${rp(o.total)}</b></div>
    </article>`).join("") : `<p class="empty">Belum ada pesanan. <a href="#beranda">Mulai belanja</a></p>`;
}

/* checkout */
$("#checkout").onclick = async () => {
  const name = $("#nm").value.trim(), phone = $("#hp").value.trim(), addr = $("#al").value.trim();
  if (!cart.length) return toast("Keranjang masih kosong", true);
  if (!name || !phone || !addr) return toast("Lengkapi nama, WhatsApp, dan alamat", true);
  const btn = $("#checkout"); btn.disabled = true; btn.textContent = "Memproses…";
  const { data, error } = await db.rpc("place_order", { p_name: name, p_phone: phone, p_address: addr, p_items: cart });
  btn.disabled = false; btn.textContent = "Pesan sekarang";
  if (error) return toast(error.message, true);
  if (CONFIG.WHATSAPP_ADMIN) {
    const lines = cart.map(i => { const p = products.find(x => x.id === i.id); return `- ${p.name} x${i.qty}`; }).join("\n");
    window.open(`https://wa.me/${CONFIG.WHATSAPP_ADMIN}?text=${encodeURIComponent(`Pesanan baru (${String(data).slice(0, 8)})\nNama: ${name}\n${lines}\nTotal: ${$("#total").textContent}`)}`, "_blank");
  }
  cart = []; save(); toast("Pesanan berhasil dibuat"); await loadProducts(); location.hash = "#pesanan";
};

route(); loadProducts().then(loadSession);
