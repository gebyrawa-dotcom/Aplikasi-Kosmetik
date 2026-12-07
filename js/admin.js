const STATUS = ["baru", "diproses", "dikirim", "selesai", "batal"];
const TABS = {
  admin: [["dash", "Ringkasan"], ["prod", "Kelola Produk"], ["ord", "Pesanan"], ["rep", "Laporan"], ["staff", "Pegawai"]],
  pegawai: [["dash", "Ringkasan"], ["ord", "Pesanan"], ["prod", "Stok Produk"]]
};
const ymd = d => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
let role = null, me = null, prods = [], orders = [], tab = "dash";
const now = new Date();
let rep = { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now), only: "aktif" };

async function init() {
  const { data: { session } } = await db.auth.getSession();
  role = null;
  if (session) {
    me = session.user.id;
    role = (await db.rpc("staff_role")).data;
    if (!role) { await db.auth.signOut(); toast("Akun ini bukan admin atau pegawai", true); }
  }
  $("#loginBox").hidden = !!role; $("#app").hidden = !role;
  if (!role) return;
  document.body.dataset.role = role; tab = "dash";
  $("#title").textContent = role === "admin" ? "Dashboard Admin" : "Dashboard Pegawai";
  $("#sub").textContent = role === "admin" ? "Kelola produk, pesanan, dan pantau penjualan toko." : "Proses pesanan dan pantau stok produk.";
  renderTabs(); refresh();
}

$("#loginBtn").onclick = async () => {
  const want = document.querySelector("input[name=want]:checked").value;
  const { error } = await db.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
  if (error) return toast("Login gagal: email atau password salah", true);
  const r = (await db.rpc("staff_role")).data;
  if (r !== want) { await db.auth.signOut(); return toast(`Akun ini bukan ${want}. Pilih peran yang sesuai`, true); }
  $("#pw").value = ""; init();
};
$("#logout").onclick = async () => { await db.auth.signOut(); init(); };

function renderTabs() {
  $("#tabs").innerHTML = TABS[role].map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("");
}
async function refresh() {
  const [p, o] = await Promise.all([
    db.from("products").select("*").order("created_at", { ascending: false }),
    db.from("orders").select("*, order_items(*)").order("created_at", { ascending: false })
  ]);
  if (p.error || o.error) return toast("Gagal memuat data", true);
  prods = p.data; orders = o.data; show(tab);
}
function show(t) {
  tab = t; renderTabs();
  ({ dash: rDash, prod: rProd, ord: rOrd, rep: rRep, staff: rStaff })[t]();
}

/* dashboard (beda untuk admin dan pegawai) */
function rDash() {
  const low = prods.filter(p => p.stock <= 5), cnt = s => orders.filter(o => o.status === s).length;
  const today = ymd(new Date()), isToday = o => ymd(o.created_at) === today, live = orders.filter(o => o.status !== "batal");
  const stats = role === "admin"
    ? [["Penjualan hari ini", rp(live.filter(isToday).reduce((s, o) => s + o.total, 0))], ["Pesanan hari ini", orders.filter(isToday).length], ["Perlu diproses", cnt("baru")], ["Stok menipis", low.length]]
    : [["Perlu diproses", cnt("baru")], ["Sedang diproses", cnt("diproses")], ["Dalam pengiriman", cnt("dikirim")], ["Stok menipis", low.length]];
  let extra = "";
  if (role === "admin") {
    const NM = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
    const week = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return { d: ymd(d), l: NM[d.getDay()], t: 0 }; });
    live.forEach(o => { const w = week.find(x => x.d === ymd(o.created_at)); if (w) w.t += o.total; });
    const max = Math.max(1, ...week.map(w => w.t));
    extra = `<div class="card sec"><h3>Penjualan 7 hari</h3><div class="bars">${week.map(w =>
      `<div class="col" title="${w.d}: ${rp(w.t)}"><div class="bw"><div class="bar2" style="height:${Math.max(2, w.t / max * 100)}%"></div></div><span>${w.l}</span></div>`).join("")}</div></div>
      <div class="card sec"><h3>Pesanan terbaru</h3>${orders.slice(0, 5).map(o => `<div class="row"><div><b>${esc(o.customer_name)}</b><br><small>${new Date(o.created_at).toLocaleString("id-ID")}</small></div>
      <div style="text-align:right">${rp(o.total)}<br><span class="badge ${esc(o.status)}">${esc(o.status)}</span></div></div>`).join("") || `<p class="hint">Belum ada pesanan.</p>`}</div>`;
  } else {
    extra = `<div class="card sec"><h3>Antrean pesanan baru</h3>` + (orders.filter(o => o.status === "baru").map(o => `<div class="order"><div class="row"><b>${esc(o.customer_name)}</b>
      <button class="btn sm" data-quick="${o.id}">Proses pesanan</button></div>
      ${o.order_items.map(i => `<div>${esc(i.product_name)} × ${i.qty}</div>`).join("")}
      <small>${esc(o.phone)} · ${esc(o.address)}</small></div>`).join("") || `<p class="hint">Tidak ada pesanan baru.</p>`) + `</div>`;
  }
  $("#content").innerHTML = `<div class="stats">${stats.map(([l, v]) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`).join("")}</div>
    ${extra}<div class="card sec"><h3>Stok menipis</h3>
    ${low.length ? low.map(p => `<div class="row"><span>${esc(p.name)}</span><b>sisa ${p.stock}</b></div>`).join("") : `<p class="hint">Semua stok aman.</p>`}</div>`;
}

/* produk: admin kelola, pegawai hanya lihat */
function rProd() {
  const adm = role === "admin";
  $("#content").innerHTML = `
    <div class="row" style="border:0"><h2>${adm ? "Kelola produk" : "Stok produk"}</h2>${adm ? `<button class="btn" id="addProd">Tambah produk</button>` : ""}</div>
    ${adm ? "" : `<p class="hint">Pegawai hanya dapat melihat stok. Perubahan produk dilakukan admin.</p>`}
    <div class="scroll"><table class="tbl"><thead><tr><th>Nama</th><th>Kategori</th><th>Harga</th><th>Stok</th>${adm ? "<th>Aksi</th>" : ""}</tr></thead><tbody>
    ${prods.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td>${rp(p.price)}</td><td>${p.stock}</td>
      ${adm ? `<td><button class="btn sm ghost" data-edit="${p.id}">Ubah</button> <button class="btn sm danger" data-del="${p.id}">Hapus</button></td>` : ""}</tr>`).join("")
      || `<tr><td colspan="5">Belum ada produk.</td></tr>`}</tbody></table></div>`;
}

/* pesanan */
function rOrd() {
  $("#content").innerHTML = `<h2 style="margin-bottom:10px">Pesanan</h2>
    <div class="scroll"><table class="tbl"><thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Barang</th><th>Total</th><th>Status</th></tr></thead><tbody>
    ${orders.map(o => `<tr><td>${new Date(o.created_at).toLocaleString("id-ID")}</td>
      <td>${esc(o.customer_name)}<br><small>${esc(o.phone)}<br>${esc(o.address)}</small></td>
      <td>${o.order_items.map(i => `${esc(i.product_name)} × ${i.qty}`).join("<br>")}</td><td>${rp(o.total)}</td>
      <td><select data-status="${o.id}" aria-label="Status pesanan">${STATUS.map(s => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")}</select></td></tr>`).join("")
      || `<tr><td colspan="5">Belum ada pesanan.</td></tr>`}</tbody></table></div>`;
}

/* laporan penjualan (admin) */
function repData() {
  const list = orders.filter(o => { const d = ymd(o.created_at);
    return d >= rep.from && d <= rep.to && (rep.only === "selesai" ? o.status === "selesai" : o.status !== "batal"); });
  const days = {}, items = {};
  list.forEach(o => {
    const d = ymd(o.created_at); days[d] = days[d] || { n: 0, t: 0 }; days[d].n++; days[d].t += o.total;
    o.order_items.forEach(i => { const x = items[i.product_name] = items[i.product_name] || { q: 0, r: 0 }; x.q += i.qty; x.r += i.qty * i.price; });
  });
  return { list, days: Object.entries(days).sort(), items: Object.entries(items).sort((a, b) => b[1].q - a[1].q).slice(0, 10) };
}
function rRep() {
  $("#content").innerHTML = `<div class="row" style="border:0"><h2>Laporan penjualan</h2><button class="btn sm" id="exportCsv">Unduh CSV</button></div>
    <div class="filters">
      <div><label for="rf">Dari tanggal</label><input id="rf" type="date" value="${rep.from}"></div>
      <div><label for="rt">Sampai tanggal</label><input id="rt" type="date" value="${rep.to}"></div>
      <div><label for="ro">Hitung pesanan</label><select id="ro"><option value="aktif" ${rep.only === "aktif" ? "selected" : ""}>Semua kecuali batal</option><option value="selesai" ${rep.only === "selesai" ? "selected" : ""}>Hanya selesai</option></select></div>
    </div><div id="repOut"></div>`;
  ["rf", "rt", "ro"].forEach(id => $("#" + id).onchange = () => { rep = { from: $("#rf").value, to: $("#rt").value, only: $("#ro").value }; fillRep(); });
  fillRep();
}
function fillRep() {
  const { list, days, items } = repData();
  const total = list.reduce((s, o) => s + o.total, 0), qty = list.reduce((s, o) => s + o.order_items.reduce((a, i) => a + i.qty, 0), 0);
  const max = Math.max(1, ...days.map(([, v]) => v.t));
  $("#repOut").innerHTML = `<div class="stats">
      <div class="stat"><small>Total penjualan</small><b>${rp(total)}</b></div>
      <div class="stat"><small>Jumlah pesanan</small><b>${list.length}</b></div>
      <div class="stat"><small>Barang terjual</small><b>${qty}</b></div>
      <div class="stat"><small>Rata-rata per pesanan</small><b>${rp(list.length ? Math.round(total / list.length) : 0)}</b></div></div>
    <h3 style="margin:24px 0 8px">Penjualan per hari</h3>
    ${days.map(([d, v]) => `<div class="brow"><span>${d}</span><i style="width:${v.t / max * 100}%"></i><span>${rp(v.t)}</span></div>`).join("") || `<p class="hint">Tidak ada penjualan pada rentang ini.</p>`}
    <h3 style="margin:24px 0 8px">Produk terlaris</h3>
    <div class="scroll"><table class="tbl"><thead><tr><th>Produk</th><th>Terjual</th><th>Pendapatan</th></tr></thead><tbody>
    ${items.map(([n, v]) => `<tr><td>${esc(n)}</td><td>${v.q}</td><td>${rp(v.r)}</td></tr>`).join("") || `<tr><td colspan="3">Belum ada data.</td></tr>`}</tbody></table></div>`;
}
function exportCsv() {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [["Tanggal", "Pelanggan", "Barang", "Total", "Status"], ...repData().list.map(o =>
    [ymd(o.created_at), o.customer_name, o.order_items.map(i => `${i.product_name} x${i.qty}`).join("; "), o.total, o.status])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\n")], { type: "text/csv" }));
  a.download = `laporan-${rep.from}_${rep.to}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

/* kelola pegawai (admin) */
async function rStaff() {
  const { data, error } = await db.rpc("list_staff");
  if (error) return toast(error.message, true);
  $("#content").innerHTML = `<h2 style="margin-bottom:6px">Pegawai</h2>
    <p class="hint">Orang yang ditambahkan harus sudah mendaftar lewat menu Akun di toko.</p>
    <div class="filters">
      <div style="flex:2 1 220px"><label for="se">Email akun</label><input id="se" type="email"></div>
      <div><label for="sr">Peran</label><select id="sr"><option value="pegawai">Pegawai</option><option value="admin">Admin</option></select></div>
      <button class="btn" id="saveStaff">Simpan</button></div>
    <div class="scroll"><table class="tbl"><thead><tr><th>Email</th><th>Peran</th><th>Aksi</th></tr></thead><tbody>
    ${data.map(s => `<tr><td>${esc(s.email)}</td><td>${esc(s.role)}</td><td>${s.user_id === me ? `<small>Akun kamu</small>` : `<button class="btn sm danger" data-rm="${s.user_id}">Hapus akses</button>`}</td></tr>`).join("")}</tbody></table></div>`;
}

/* dialog produk (admin) */
function openDlg(p) {
  $("#dlgTitle").textContent = p ? "Ubah produk" : "Tambah produk";
  $("#pid").value = p?.id || ""; $("#pn").value = p?.name || ""; $("#pc").value = p?.category || "";
  $("#pp").value = p?.price ?? ""; $("#ps").value = p?.stock ?? ""; $("#pi").value = p?.image_url || ""; $("#pd").value = p?.description || "";
  $("#dlg").showModal();
}
$("#dlgCancel").onclick = () => $("#dlg").close();
$("#dlgSave").onclick = async () => {
  const row = { name: $("#pn").value.trim(), category: $("#pc").value.trim() || "Lainnya", price: +$("#pp").value, stock: +$("#ps").value,
    image_url: $("#pi").value.trim() || null, description: $("#pd").value.trim() };
  if (!row.name || $("#pp").value === "" || $("#ps").value === "" || row.price < 0 || row.stock < 0) return toast("Nama, harga, dan stok wajib diisi dengan benar", true);
  const id = $("#pid").value;
  const { error } = id ? await db.from("products").update(row).eq("id", id) : await db.from("products").insert(row);
  if (error) return toast(error.message, true);
  $("#dlg").close(); toast("Produk disimpan"); refresh();
};

const act = async (q, ok) => { const { error } = await q; error ? toast(error.message, true) : (toast(ok), refresh()); };
document.addEventListener("click", async e => {
  const t = e.target, d = t.dataset || {};
  if (d.tab) show(d.tab);
  if (t.id === "addProd") openDlg();
  if (t.id === "exportCsv") exportCsv();
  if (d.edit) openDlg(prods.find(p => p.id === d.edit));
  if (d.del && confirm("Hapus produk ini?")) act(db.from("products").delete().eq("id", d.del), "Produk dihapus");
  if (d.quick) act(db.from("orders").update({ status: "diproses" }).eq("id", d.quick), "Pesanan diproses");
  if (t.id === "saveStaff") { const { error } = await db.rpc("add_staff", { p_email: $("#se").value, p_role: $("#sr").value }); error ? toast(error.message, true) : (toast("Pegawai disimpan"), rStaff()); }
  if (d.rm && confirm("Cabut akses akun ini?")) { const { error } = await db.rpc("remove_staff", { p_user: d.rm }); error ? toast(error.message, true) : (toast("Akses dicabut"), rStaff()); }
});
document.addEventListener("change", e => {
  if (e.target.dataset.status) act(db.from("orders").update({ status: e.target.value }).eq("id", e.target.dataset.status), "Status diperbarui");
});
init();
