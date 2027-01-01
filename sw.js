self.addEventListener("notificationclick", e => {
  e.notification.close();
  const rate = e.notification.tag === "rate";
  e.waitUntil(clients.matchAll({ type: "window" }).then(list => {
    if (!list.length) return clients.openWindow(rate ? "./#rate" : "./");
    if (rate) list[0].postMessage("rate");
    return list[0].focus();
  }));
});
self.addEventListener("push", e => {
  const m = e.data.json();
  e.waitUntil(self.registration.showNotification(m.title, {
    body: m.body, tag: m.tag, icon: "icon-192.png",
    dir: "rtl", vibrate: [300, 150, 300]
  }));
});
