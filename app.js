let me = null;

function avatar(url) {
  const img = document.createElement("img");
  img.className = "av";
  img.src = url || "icon-192.png";
  return img;
}
function el(tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
function go(view) {
  document.body.dataset.view = view;
  $("msg").textContent = "";
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.go === view));
  if (view === "favs") loadFavs();
  if (view === "rates") loadRates();
}
document.querySelectorAll("#nav button").forEach(b => b.onclick = () => go(b.dataset.go));
$("goSearch").onclick = () => go("search");
$("goFavs").onclick = () => go("favs");

db.auth.onAuthStateChange((event, session) => setTimeout(() => startApp(session), 0));

async function startApp(session) {
  $("nav").hidden = !session;
  if (!session) { me = null; delete document.body.dataset.role; return; }
  if (me && me.id === session.user.id) return;
  const { data, error } = await db.from("profiles")
    .select("id, display_name, username, role, avatar_url").eq("id", session.user.id).single();
  if (error) return $("msg").textContent = "خطأ: " + error.message;
  me = data;
  document.body.dataset.role = me.role;
  $("sName").value = me.display_name;
  $("sUser").value = me.username;
  $("preview").src = me.avatar_url || "icon-192.png";
  $("sPhone").hidden = me.role !== "customer";
  if (me.role === "customer") {
    const p = await db.from("phones").select("phone").eq("id", me.id).maybeSingle();
    $("sPhone").value = p.data ? p.data.phone : "";
  }
  go("home");
}

// تصغير الصورة ثم رفعها
async function uploadPhoto(file) {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const s = Math.min(bmp.width, bmp.height);
  canvas.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 256, 256);
  const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
  const path = me.id + "/avatar.jpg";
  const { error } = await db.storage.from("avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg" });
  if (error) throw error;
  return db.storage.from("avatars").getPublicUrl(path).data.publicUrl + "?t=" + Date.now();
}

$("save").onclick = async () => {
  const name = $("sName").value.trim(), user = $("sUser").value.trim().toLowerCase();
  if (!name || !/^[a-z0-9_]{3,20}$/.test(user))
    return $("msg").textContent = "تأكد من الاسم واسم المستخدم (إنجليزي)";
  const phone = cleanPhone($("sPhone").value);
  if (me.role === "customer" && !phone) return $("msg").textContent = "اكتب رقم هاتف صحيح";
  $("save").disabled = true;
  $("msg").textContent = "لحظة...";
  try {
    const file = $("photo").files[0];
    const url = file ? await uploadPhoto(file) : null;
    let r = await db.rpc("update_profile", { p_name: name, p_username: user, p_avatar: url });
    if (!r.error && phone && me.role === "customer") r = await db.rpc("set_phone", { p_phone: phone });
    if (r.error) throw r.error;
    location.reload();
  } catch (e) {
    $("msg").textContent = "خطأ: " + e.message;
    $("save").disabled = false;
  }
};

async function paintFav(id) {
  const { data } = await db.from("favorites").select("barber_id").eq("barber_id", id).maybeSingle();
  const btn = $("fav");
  if (!btn || shopId !== id) return;
  btn.textContent = data ? "♥ في المفضلين" : "♡ أضف للمفضلين";
  btn.onclick = async () => {
    const r = data ? await db.from("favorites").delete().eq("barber_id", id)
      : await db.from("favorites").insert({ barber_id: id });
    if (r.error) $("msg").textContent = r.error.message;
    paintFav(id);
  };
}

async function barbersByIds(ids) {
  const { data } = await db.from("profiles").select("id, display_name, avatar_url").in("id", ids);
  return data || [];
}

async function loadFavs() {
  const { data } = await db.from("favorites").select("barber_id");
  const list = await barbersByIds((data || []).map(f => f.barber_id));
  $("favs").replaceChildren(el("h2", list.length ? "المفضلين" : "ما أضفت حلاقين لسه"), ...list.map(b => {
    const btn = el("button", b.display_name);
    btn.className = "dark";
    btn.onclick = () => { go("search"); openShop(b.id, b.display_name); };
    return btn;
  }));
}

async function summary(id) {
  const { data } = await db.rpc("barber_rating", { p_barber: id });
  return data && data[0].total > 0 ? "⭐ " + data[0].average + " من " + data[0].total + " تقييم" : "ما في تقييمات لسه";
}

async function loadRates() {
  if (!me) return;
  if (me.role === "barber")
    return $("rates").replaceChildren(el("h2", "تقييمك"), el("h2", await summary(me.id)));
  const done = await db.from("bookings").select("barber_id").eq("customer_id", me.id).eq("status", "done");
  const list = await barbersByIds([...new Set((done.data || []).map(x => x.barber_id))]);
  const mine = await db.from("ratings").select("barber_id, stars").eq("customer_id", me.id);
  const rows = await Promise.all(list.map(async b => {
    const box = el("div", "");
    const stars = el("div", "");
    stars.className = "stars";
    const current = (mine.data || []).find(r => r.barber_id === b.id)?.stars || 0;
    for (let i = 1; i <= 5; i++) {
      const s = el("button", i <= current ? "★" : "☆");
      s.onclick = async () => {
        const { error } = await db.rpc("rate_barber", { p_barber: b.id, p_stars: i });
        if (error) $("msg").textContent = error.message; else loadRates();
      };
      stars.append(s);
    }
    box.append(el("h2", b.display_name), el("p", await summary(b.id)), stars);
    return box;
  }));
  $("rates").replaceChildren(el("h2", rows.length ? "قيّم حلاقك" : "بتقدر تقيّم بعد أول حلاقة"), ...rows);
}
$("out").insertAdjacentHTML("afterend", `
  <button id="delOpen" class="link">حذف الحساب</button>
  <div id="delBox" hidden>
    <p>الحذف نهائي وما بترجع بياناتك</p>
    <input id="delPass" type="password" placeholder="اكتب كلمة المرور">
    <button id="delGo">تأكيد حذف الحساب</button>
  </div>`);
$("delGo").style.cssText = "background:#a51d24;border-color:#ff8589;color:#fff";
$("delOpen").onclick = () => { $("delBox").hidden = !$("delBox").hidden; };

$("delGo").onclick = async () => {
  const password = $("delPass").value;
  if (!password) return $("msg").textContent = "اكتب كلمة المرور";
  $("delGo").disabled = true;
  let { error } = await db.auth.signInWithPassword({ email: me.username + "@dawrak.app", password });
  if (!error) {
    await db.storage.from("avatars").remove([me.id + "/avatar.jpg"]);
    ({ error } = await db.rpc("delete_account", { p_password: password }));
  }
  $("delGo").disabled = false;
  if (error) return $("msg").textContent =
    error.message.includes("Invalid login") ? "كلمة المرور غلط" : "خطأ: " + error.message;
  await db.auth.signOut({ scope: "local" });
  location.reload();
};
