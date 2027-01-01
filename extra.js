// رسالة زجاجية وسط الشاشة
function popup(html) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;z-index:20;display:grid;place-items:center;padding:24px;background:#000b;backdrop-filter:blur(8px)";
  box.innerHTML = `<div style="width:100%;max-width:360px;text-align:center;padding:24px;border-radius:28px;border:1px solid #d9b26a;background:#1a140a">${html}<button>حسناً</button></div>`;
  box.querySelector("button").onclick = () => box.remove();
  document.body.append(box);
  return box;
}

const baseRpc = db.rpc.bind(db);
db.rpc = async (name, args) => {
  const result = await baseRpc(name, args);
  if (result.error) return result;
  // شكر أو اعتذار بعد التقييم
  if (name === "rate_barber") {
    if (args.p_stars >= 3) popup("<h2>شكراً لتقييمك 🙏</h2><p>منتشرف فيك دايماً</p>");
    else popup(`<h2>منعتذر منك 😔</h2><p>حقك علينا، تواصل مع الحلاق:</p>${result.data ?
      `<a href="tel:${encodeURI(result.data)}" dir="ltr" style="display:block;color:#f0d093;font-size:22px">📞 ${encodeURI(result.data)}</a>` : "<p>ما أضاف رقمه لسه</p>"}`);
  }
  // حفظ رقم الحلاق من الإعدادات
  if (name === "update_profile" && me?.role === "barber") {
    const phone = cleanPhone($("sPhone").value);
    if (phone) return baseRpc("set_phone", { p_phone: phone });
  }
  return result;
};

let phoneChecked = null;
async function requireBarberPhone() {
  if (me?.role !== "barber") return;
  const { data, error } = await db.from("phones").select("phone").eq("id", me.id).maybeSingle();
  if (error) return;
  $("sPhone").hidden = false;
  if (data) { $("sPhone").value = data.phone; return; }
  const box = popup('<h2>أضف رقم هاتفك</h2><p>إجباري للحلاق</p><input type="tel" dir="ltr" placeholder="رقم الهاتف">');
  box.querySelector("button").textContent = "حفظ";
  box.querySelector("button").onclick = async () => {
    const phone = cleanPhone(box.querySelector("input").value);
    if (!phone) return box.querySelector("p").textContent = "رقم غير صحيح";
    const r = await baseRpc("set_phone", { p_phone: phone });
    if (r.error) return box.querySelector("p").textContent = r.error.message;
    $("sPhone").value = phone;
    box.remove();
  };
}

// طلب التقييم بعد إنهاء الدور
async function checkRate() {
  if (me?.role !== "customer") return;
  const { data } = await db.from("bookings").select("id").eq("customer_id", me.id)
    .eq("status", "done").order("id", { ascending: false }).limit(1);
  const last = data?.[0]?.id, key = "asked-" + me.id;
  if (!last || localStorage.getItem(key) === String(last)) return;
  localStorage.setItem(key, String(last));
  if ("Notification" in window && Notification.permission === "granted") {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification("نعيماً! ✂️", { body: "اضغط هون وقيّم حلاقك ⭐", icon: "icon-192.png", tag: "rate", dir: "rtl", vibrate: [200, 100, 200] });
  } else go("rates");
}

navigator.serviceWorker?.addEventListener("message", e => { if (e.data === "rate") go("rates"); });
setInterval(() => {
  if (me && me.id !== phoneChecked) {
    phoneChecked = me.id;
    requireBarberPhone();
    if (location.hash === "#rate") { go("rates"); history.replaceState(null, "", "./"); }
  }
}, 500);
setInterval(checkRate, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkRate(); });
// تسجيل التلفون للإشعارات والتطبيق مسكّر
let pushFor = null;
async function registerPush() {
  if (me?.role !== "customer" || pushFor === me.id) return;
  if (!("PushManager" in window) || Notification.permission !== "granted") return;
  pushFor = me.id;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const r = await fetch("https://cavxoomcddbzwrykorge.supabase.co/functions/v1/push");
      const { key } = await r.json();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const { error } = await db.rpc("save_push", { p_sub: sub.toJSON() });
    if (error) throw error;
  } catch (e) {
    $("msg").textContent = "تعذّر تفعيل الإشعارات: " + e.message;
  }
}
setInterval(registerPush, 3000);
