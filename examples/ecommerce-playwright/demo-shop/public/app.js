// Client-side parts of the demo shop: the deal countdown, the reviews widget
// (a third-party service) and analytics events (another third-party service).
(function () {
  var cfg = window.SHOP || {};

  // Deal countdown: changes every second, so visual tests mask it.
  var countdown = document.querySelector('[data-testid="deal-countdown"]');
  if (countdown) {
    var ends = new Date(countdown.getAttribute('data-ends')).getTime();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var tick = function () {
      var s = Math.max(0, Math.floor((ends - Date.now()) / 1000));
      countdown.textContent = 'Ends in ' + pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
    };
    tick();
    setInterval(tick, 1000);
  }

  // Reviews come from a third-party service. When it fails, the page says so.
  var box = document.querySelector('[data-testid="reviews"]');
  if (box && cfg.reviewsUrl) {
    var unavailable = function () {
      box.textContent = '';
      var p = document.createElement('p');
      p.textContent = 'Reviews are unavailable right now.';
      box.appendChild(p);
    };
    fetch(cfg.reviewsUrl + encodeURIComponent(box.getAttribute('data-product')))
      .then(function (r) { if (!r.ok) throw new Error('reviews ' + r.status); return r.json(); })
      .then(function (data) {
        box.textContent = '';
        var summary = document.createElement('p');
        summary.setAttribute('data-testid', 'reviews-summary');
        summary.textContent = data.count
          ? 'Rated ' + Number(data.average).toFixed(1) + ' out of 5 from ' + data.count + ' reviews'
          : 'No reviews yet.';
        box.appendChild(summary);
        var list = document.createElement('ul');
        (data.reviews || []).slice(0, 3).forEach(function (r) {
          var li = document.createElement('li');
          li.textContent = r.text + ' (' + r.author + ', ' + r.rating + ' of 5)';
          list.appendChild(li);
        });
        if (list.children.length) box.appendChild(list);
      })
      .catch(unavailable);
  }

  // Analytics: one event per marked page. A failure never breaks the shop.
  document.querySelectorAll('[data-analytics]').forEach(function (el) {
    if (!cfg.analyticsUrl) return;
    fetch(cfg.analyticsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: el.getAttribute('data-analytics'),
      keepalive: true,
    }).catch(function () {});
  });
})();
