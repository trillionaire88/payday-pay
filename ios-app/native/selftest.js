// CI only: fills the app with made-up bills, checks the iPhone layer on a real
// simulator, and leaves the result in Preferences for the workflow to read.
// It is never part of a store build (see build-web.mjs).
(function () {
  var VIEW = 'home';
  var P = window.Capacitor.Plugins, PP = window.PP, out = {};
  function inDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return PP.localDate(d); }
  function bill(name, amount, frequency, days, category, usage) {
    return { name: name, amount: amount, frequency: frequency, due: inDays(days), category: category, url: '', notes: '', paid: false, usage: usage, id: 100 + days, priceHistory: [] };
  }
  var bills = [
    bill('Phone plan', 49, 'monthly', 2, 'utilities', 5), bill('Internet', 79, 'monthly', 5, 'utilities', 5),
    bill('Car insurance', 118.5, 'monthly', 9, 'insurance', 4), bill('Gym', 32, 'fortnightly', 11, 'fitness', 2),
    bill('Electricity', 312.4, 'quarterly', 24, 'utilities', 5), bill('Movie streaming', 18.99, 'monthly', 13, 'streaming', 3)
  ];
  bills[1].priceHistory = [{ amount: 74, date: '' }, { amount: 79, date: new Date().toISOString() }];
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function save(k, v) { localStorage.setItem(k, JSON.stringify(v)); }

  async function run() {
    save('pp_subs_v2', bills);
    save('pp_pd_v2', { freq: 'fortnightly', day: '4', last: inDays(-6), budget: 450 });
    save('pp_rem_v1', true);
    await wait(900);
    await PPNative.reschedule();
    var pending = (await P.LocalNotifications.getPending()).notifications;
    out.pending = pending.length;
    out.expected = PPNative.planReminders(PP, bills, new Date(), 12).length;
    out.first = pending.map(function (n) { return n.id; }).sort()[0];

    // Turning reminders off must clear everything that was scheduled.
    save('pp_rem_v1', false);
    await PPNative.reschedule();
    out.pendingWhenOff = (await P.LocalNotifications.getPending()).notifications.length;
    save('pp_rem_v1', true);
    await PPNative.reschedule();

    // The second copy brings the bills back if iOS clears web storage.
    var copy = localStorage.getItem('pp_subs_v2');
    localStorage.clear();
    out.cleared = localStorage.getItem('pp_subs_v2') === null;
    await PPNative.restore();
    out.restored = localStorage.getItem('pp_subs_v2') === copy;

    // The backup file can be written and read back.
    var w = await P.Filesystem.writeFile({ path: 'check.json', data: '{"a":1}', directory: 'CACHE', encoding: 'utf8' });
    var r = await P.Filesystem.readFile({ path: 'check.json', directory: 'CACHE', encoding: 'utf8' });
    out.file = /^file:/.test(w.uri) && r.data === '{"a":1}';
    out.shareAvailable = (await P.Share.canShare()).value === true;
  }
  run().then(function () { out.ok = true; }, function (e) { out.error = String(e && e.message || e); }).then(function () {
    out.view = VIEW;
    window.go(VIEW, true);
    PPNative.paint();
    return P.Preferences.set({ key: 'selftest', value: JSON.stringify(out) });
  });
})();
