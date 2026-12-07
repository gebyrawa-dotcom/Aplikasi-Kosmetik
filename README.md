# Lumière Beauty – Aplikasi Penjualan Kosmetik Online
HTML + CSS + JavaScript, database Supabase, hosting GitHub Pages.

## 1. Database (Supabase)
1. Buat project di https://supabase.com
2. SQL Editor > New query > tempel `supabase-schema.sql` > Run
3. Buka halaman toko, daftar akun lewat menu **Akun**
   (untuk mudah dicoba: Authentication > Providers > Email > matikan "Confirm email")
4. Jadikan akun itu admin pertama: jalankan di SQL Editor
   `insert into staff(user_id, role) select id, 'admin' from auth.users where email = 'EMAIL_KAMU' on conflict (user_id) do update set role = 'admin';`
   Pegawai ditambahkan admin lewat menu **Pegawai** di panel (pegawai daftar dulu lewat menu Akun).
5. Project Settings > API: salin Project URL dan anon public key ke `js/config.js`

## 2. Hosting GitHub Pages
Upload isi folder ke repository (index.html di root) > Settings > Pages > branch main / root.

## Halaman
- `index.html` (menu: Beranda, Keranjang, Pesanan, Akun): belanja, checkout, riwayat pesanan, profil
- `admin.html`: login sebagai Admin atau Pegawai, tampilan berbeda
  - Admin: dashboard, kelola produk, pesanan, laporan penjualan (+CSV), kelola pegawai
  - Pegawai: dashboard antrean pesanan, pesanan (ubah status), stok produk (lihat saja)

## Pendaftaran akun & persetujuan admin
Halaman Akun punya 3 tab: Masuk, Daftar Pembeli, Daftar Admin.
Daftar Admin hanya membuat akun yang ditandai "ingin jadi admin". Akses panel baru aktif setelah pemilik menyetujui di Supabase (SQL Editor):

    -- lihat pendaftar admin yang belum disetujui
    select email from auth.users
    where raw_user_meta_data->>'daftar_sebagai' = 'admin' and id not in (select user_id from staff);

    -- setujui (role: 'admin' atau 'pegawai')
    insert into staff(user_id, role) select id, 'admin' from auth.users where email = 'EMAIL_PENDAFTAR'
    on conflict (user_id) do update set role = excluded.role;
