let barberId = null, channel = null;

db.auth.onAuthStateChange((event, session) => setTimeout(() => startBarber(session), 0));

async function startBarber(session) {
  const id = session ? session.user.id : null;
  if (id === barberId) return;
  barberId = id;
  if (channel) { db.removeChannel(channel); channel = null; }
  if ($("barber")) $("barber").remove();
  if (!id) return;

  const { data: me } = await db.from("profiles").select("role, username").eq("id", id).single();
  if (!me || me.role !== "barber" || barberId !== id || $("barber")) return;

  $("hello").insertAdjacentHTML("afterend", `
    <div id="barber">
      <p>اسم المستخدم للزبائن: <b id="uname"></b></p>
      <h3 id="count"></h3>
      <h2 id="current"></h2>
      <button id="finish">إنهاء الدور</button>
      <ol id="list"></ol>
      <button id="toggle"></button>
    </div>`);
  $("uname").textContent = me.username;

  channel = db.channel("barber-" + id)
    .on("postgres_changes",
      { event: "UPDATE", schema: "public", table: "barbers", filter: "id=eq." + id },
      loadQueue)
    .subscribe(loadQueue);
  loadQueue();
}

async function loadQueue() {
  const id = barberId;
  if (!id) return;
  const shop = await db.from("barbers").select("accepting").eq("id", id).single();
  const queue = await db.from("bookings")
    .select("id, customer_id, profiles!customer_id(display_name, avatar_url)")
    .eq("barber_id", id).eq("status", "waiting").order("id");
  if (id !== barberId || !$("barber")) return;
  if (shop.error || queue.error)
    return $("msg").textContent = "خطأ: " + (shop.error || queue.error).message;

  const phones = await db.from("phones").select("id, phone")
    .in("id", queue.data.map(b => b.customer_id));
  if (id !== barberId || !$("barber")) return;
  const byId = Object.fromEntries((phones.data || []).map(p => [p.id, p.phone]));

  // اسم الزبون وتحته رقمه بخط صغير (اضغط عليه للاتصال)
  const person = (b, label) => {
    const box = document.createElement("div");
    box.textContent = label + b.profiles.display_name;
    const phone = byId[b.customer_id];
    if (phone) {
      const a = document.createElement("a");
      a.href = "tel:" + phone;
      a.textContent = "📞 " + phone;
      a.dir = "ltr";
      a.style.cssText = "display:block;font-size:14px;color:#d9b26a;text-decoration:none";
      box.append(a);
    }
    return box;
  };

  const [first, ...rest] = queue.data;
  $("count").textContent = "عدد المنتظرين: " + rest.length;
  $("current").replaceChildren(first ? person(first, "الحالي: ") : "ما في زبائن");
  $("list").replaceChildren(...rest.map(b => {
    const li = document.createElement("li");
    li.append(avatar(b.profiles.avatar_url), person(b, ""));
    return li;
  }));
  $("finish").disabled = !first;
  $("finish").onclick = () => act("finish_turn", { p_booking: first.id });
  $("toggle").textContent = shop.data.accepting ? "إيقاف استقبال الحجوزات" : "فتح استقبال الحجوزات";
  $("toggle").onclick = () => act("set_accepting", { p_value: !shop.data.accepting });
}

async function act(name, args) {
  $("finish").disabled = $("toggle").disabled = true;
  const { error } = await db.rpc(name, args);
  $("msg").textContent = error ? error.message : "";
  $("toggle").disabled = false;
  loadQueue();
}
