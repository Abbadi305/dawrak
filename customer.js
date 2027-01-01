let custId = null, shopId = null, shopChannel = null, loadNo = 0;

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadShop(); });
db.auth.onAuthStateChange((event, session) => setTimeout(() => startCustomer(session), 0));

async function startCustomer(session) {
  const id = session ? session.user.id : null;
  if (id === custId) return;
  custId = id;
  shopId = null;
  if (shopChannel) { db.removeChannel(shopChannel); shopChannel = null; }
  if ($("customer")) $("customer").remove();
  if (!id) return;

  const { data: me } = await db.from("profiles").select("role").eq("id", id).single();
  if (!me || me.role !== "customer" || custId !== id || $("customer")) return;

  $("hello").insertAdjacentHTML("afterend", `
    <div id="customer">
      <div id="needphone" hidden>
        <p>أضف رقم هاتفك عشان تقدر تحجز (بيشوفه الحلاق بس)</p>
        <input id="ph" type="tel" dir="ltr" placeholder="رقم الهاتف">
        <button id="savePh">حفظ الرقم</button>
      </div>
      <input id="q" placeholder="اسم مستخدم الحلاق" autocapitalize="none" dir="auto">
      <button id="search">بحث</button>
      <div id="shop" hidden>
        <h2 id="sname"></h2>
        <button id="fav" class="dark"></button>
        <p id="state"></p>
        <h3 id="scount"></h3>
        <ol id="slist"></ol>
        <h2 id="mine"></h2>
        <button id="book">احجز دوري</button>
        <button id="cancel">إلغاء الحجز</button>
        <button id="bell" class="dark">🔔 فعّل الإشعارات</button>
      </div>
    </div>`);

  $("bell").onclick = askPermission;
  $("savePh").onclick = async () => {
    const phone = cleanPhone($("ph").value);
    if (!phone) return $("msg").textContent = "اكتب رقم هاتف صحيح";
    const { error } = await db.rpc("set_phone", { p_phone: phone });
    $("msg").textContent = error ? error.message : "تم حفظ الرقم";
    if (!error) $("needphone").hidden = true;
  };
  db.from("phones").select("id").eq("id", id).maybeSingle().then(({ data, error }) => {
    if (!data && !error && $("needphone")) $("needphone").hidden = false;
  });
  $("search").onclick = async () => {
    const u = $("q").value.trim().toLowerCase();
    const { data } = await db.from("profiles").select("id, display_name")
      .eq("username", u).eq("role", "barber").maybeSingle();
    if (!data) return $("msg").textContent = "ما لقينا حلاق بهذا الاسم";
    openShop(data.id, data.display_name);
  };

  const { data: active } = await db.from("bookings").select("barber_id")
    .eq("customer_id", id).eq("status", "waiting").maybeSingle();
  if (active) {
    const { data: b } = await db.from("profiles").select("display_name")
      .eq("id", active.barber_id).single();
    if (b) openShop(active.barber_id, b.display_name);
  }
}

function openShop(id, name) {
  shopId = id;
  paintFav(id);
  $("msg").textContent = "";
  $("sname").textContent = "الحلاق: " + name;
  if (shopChannel) db.removeChannel(shopChannel);
  shopChannel = db.channel("shop-" + id)
    .on("postgres_changes",
      { event: "UPDATE", schema: "public", table: "barbers", filter: "id=eq." + id },
      loadShop)
    .subscribe(loadShop);
  loadShop();
}

async function loadShop() {
  const no = ++loadNo, id = shopId;
  if (!id) return;
  const [shop, queue, mine] = await Promise.all([
    db.from("barbers").select("accepting").eq("id", id).single(),
    db.from("bookings").select("id, customer_id, guest_name, profiles!customer_id(display_name, avatar_url)")
      .eq("barber_id", id).eq("status", "waiting").order("id"),
    db.from("bookings").select("barber_id")
      .eq("customer_id", custId).eq("status", "waiting").maybeSingle()
  ]);
  if (no !== loadNo || !$("customer")) return;
  const error = shop.error || queue.error || mine.error;
  if (error) return $("msg").textContent = "خطأ: " + error.message;

  const list = queue.data;
  const pos = list.findIndex(b => b.customer_id === custId);
  $("shop").hidden = false;
  $("state").textContent = shop.data.accepting ? "🟢 يستقبل حجوزات" : "🔴 الحجز متوقف";
  $("scount").textContent = "عدد المنتظرين: " + Math.max(list.length - 1, 0);
  $("slist").replaceChildren(...list.map((b, i) => {
    const li = document.createElement("li");
    li.textContent = (b.profiles?.display_name || b.guest_name) +
      (i === 0 ? " (على الكرسي)" : "") + (i === pos ? " ← أنت" : "");
    li.prepend(avatar(b.profiles?.avatar_url));
    return li;
  }));
  $("mine").textContent =
    pos === 0 ? "هلأ دورك! ✂️" :
    pos === 1 ? "جهّز حالك، إنت التالي!" :
    pos > 0 ? "قبلك " + pos :
    mine.data ? "عندك حجز عند حلاق ثاني" : "";
  $("book").hidden = !!mine.data || !shop.data.accepting;
  $("cancel").hidden = !mine.data;
  $("bell").hidden = !mine.data || !("Notification" in window) || Notification.permission !== "default";
  $("book").onclick = () => { askPermission(); custAct("book_turn", { p_barber: id }); };
  $("cancel").onclick = () => custAct("cancel_booking");
  if (pos === 1) alertNext(list[pos].id);
}

async function askPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    await Notification.requestPermission();
    loadShop();
  }
}

// إشعار مرة واحدة لكل حجز
async function alertNext(booking) {
  if (localStorage.getItem("alerted") === String(booking)) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  localStorage.setItem("alerted", String(booking));
  const reg = await navigator.serviceWorker.ready;
  reg.showNotification("دورك قرّب! ✂️", {
    body: "ضايل شخص واحد على الكرسي، إنت التالي.",
    icon: "icon-192.png", vibrate: [300, 150, 300], dir: "rtl", tag: "turn"
  });
}

async function custAct(name, args) {
  $("book").disabled = $("cancel").disabled = true;
  const { error } = await db.rpc(name, args);
  $("msg").textContent = error ? error.message : "";
  $("book").disabled = $("cancel").disabled = false;
  loadShop();
}
document.addEventListener("click", () => { if (custId) askPermission(); });
