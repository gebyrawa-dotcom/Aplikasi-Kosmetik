-- Jalankan di Supabase: SQL Editor > New query > Run (aman dijalankan ulang)
create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null, category text not null default 'Lainnya',
  price integer not null check (price >= 0), stock integer not null default 0 check (stock >= 0),
  image_url text, description text, created_at timestamptz default now()
);
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null, phone text not null, address text not null,
  total integer not null, status text not null default 'baru', created_at timestamptz default now()
);
alter table orders add column if not exists user_id uuid references auth.users(id);
create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  product_name text not null, price integer not null, qty integer not null check (qty > 0)
);
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text, phone text, address text
);
-- Staf toko: role 'admin' (akses penuh) atau 'pegawai' (kelola pesanan, lihat stok)
alter table if exists admins rename to staff;
create table if not exists staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','pegawai'))
);

create or replace function staff_role() returns text
language sql security definer stable set search_path = public
as $$ select role from staff where user_id = auth.uid() $$;
create or replace function is_admin() returns boolean
language sql security definer stable set search_path = public
as $$ select coalesce((select role = 'admin' from staff where user_id = auth.uid()), false) $$;
create or replace function is_staff() returns boolean
language sql security definer stable set search_path = public
as $$ select exists(select 1 from staff where user_id = auth.uid()) $$;
grant execute on function staff_role, is_admin, is_staff to anon, authenticated;

-- Kelola pegawai (khusus admin)
create or replace function list_staff() returns table(user_id uuid, email text, role text)
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Khusus admin'; end if;
  return query select s.user_id, u.email::text, s.role from staff s join auth.users u on u.id = s.user_id order by s.role, u.email;
end $$;
create or replace function add_staff(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_admin() then raise exception 'Khusus admin'; end if;
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'Email belum terdaftar. Minta orangnya daftar lewat menu Akun dulu'; end if;
  if v_id = auth.uid() and p_role <> 'admin' then raise exception 'Tidak bisa mengubah peran sendiri'; end if;
  insert into staff(user_id, role) values (v_id, p_role) on conflict (user_id) do update set role = excluded.role;
end $$;
create or replace function remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Khusus admin'; end if;
  if p_user = auth.uid() then raise exception 'Tidak bisa menghapus akun sendiri'; end if;
  delete from staff where user_id = p_user;
end $$;
grant execute on function list_staff, add_staff, remove_staff to authenticated;

alter table products enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table profiles enable row level security;
alter table staff enable row level security;

drop policy if exists "produk dilihat semua" on products;
drop policy if exists "admin kelola produk" on products;
drop policy if exists "admin lihat pesanan" on orders;
drop policy if exists "admin lihat item" on order_items;
drop policy if exists "admin kelola pesanan" on orders;
drop policy if exists "pelanggan lihat pesanan sendiri" on orders;
drop policy if exists "admin kelola item" on order_items;
drop policy if exists "pelanggan lihat item sendiri" on order_items;
drop policy if exists "profil sendiri" on profiles;
drop policy if exists "staf lihat pesanan" on orders;
drop policy if exists "staf ubah pesanan" on orders;
drop policy if exists "admin hapus pesanan" on orders;
drop policy if exists "staf lihat item" on order_items;

create policy "produk dilihat semua" on products for select using (true);
create policy "admin kelola produk" on products for all to authenticated using (is_admin()) with check (is_admin());
create policy "staf lihat pesanan" on orders for select to authenticated using (is_staff());
create policy "staf ubah pesanan" on orders for update to authenticated using (is_staff()) with check (is_staff());
create policy "admin hapus pesanan" on orders for delete to authenticated using (is_admin());
create policy "pelanggan lihat pesanan sendiri" on orders for select to authenticated using (user_id = auth.uid());
create policy "staf lihat item" on order_items for select to authenticated using (is_staff());
create policy "pelanggan lihat item sendiri" on order_items for select to authenticated
  using (exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "profil sendiri" on profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Checkout (wajib login): harga & stok dihitung di server
drop function if exists place_order(text, text, text, jsonb);
create function place_order(p_name text, p_phone text, p_address text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_oid uuid; it jsonb; p products; v_total int := 0;
begin
  if auth.uid() is null then raise exception 'Silakan masuk dulu'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'Keranjang kosong'; end if;
  insert into orders(customer_name, phone, address, total, user_id)
    values (p_name, p_phone, p_address, 0, auth.uid()) returning id into v_oid;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into p from products where id = (it->>'id')::uuid for update;
    if p.id is null or (it->>'qty')::int < 1 or p.stock < (it->>'qty')::int then
      raise exception 'Stok % tidak cukup', coalesce(p.name, 'produk');
    end if;
    update products set stock = stock - (it->>'qty')::int where id = p.id;
    insert into order_items(order_id, product_id, product_name, price, qty)
      values (v_oid, p.id, p.name, p.price, (it->>'qty')::int);
    v_total := v_total + p.price * (it->>'qty')::int;
  end loop;
  update orders set total = v_total where id = v_oid;
  return v_oid;
end $$;
grant execute on function place_order to authenticated;

-- Contoh produk (hanya jika tabel masih kosong)
insert into products(name, category, price, stock, description)
select * from (values
('Velvet Matte Lipstick','Bibir',89000,40,'Warna tahan lama, hasil matte lembut.'),
('Glow Serum Vitamin C','Perawatan Kulit',129000,25,'Mencerahkan dan meratakan warna kulit.'),
('Cushion Foundation SPF 30','Wajah',149000,30,'Coverage ringan dengan hasil natural.'),
('Waterproof Mascara','Mata',69000,50,'Bulu mata lentik, tahan air.'),
('Gentle Foam Cleanser','Perawatan Kulit',59000,60,'Pembersih wajah lembut untuk harian.'),
('Blush On Peach','Wajah',75000,35,'Semburat pipi segar dan natural.')
) v where not exists (select 1 from products);

-- JADIKAN AKUN ADMIN PERTAMA (ganti email, jalankan baris ini sendiri setelah akun terdaftar):
-- insert into staff(user_id, role) select id, 'admin' from auth.users where email = 'emailadmin@contoh.com'
--   on conflict (user_id) do update set role = 'admin';
-- Pegawai ditambahkan oleh admin lewat menu "Pegawai" di panel admin.

-- Muat ulang cache skema API Supabase (agar tabel baru langsung terbaca)
notify pgrst, 'reload schema';
