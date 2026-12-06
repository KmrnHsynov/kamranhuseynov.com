// Light / dark theme. Follows the system until the user picks one.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('bolt-theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.setAttribute('data-theme', dark ? 'dark' : 'light');

  document.addEventListener('DOMContentLoaded', function () {
    var host = document.getElementById('topbar') || document.querySelector('header');
    if (!host) return;
    var btn = document.createElement('button');
    btn.id = 'theme-btn';
    btn.type = 'button';
    function label() { btn.textContent = root.getAttribute('data-theme') === 'dark' ? 'Light' : 'Dark'; }
    btn.onclick = function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('bolt-theme', next); } catch (e) {}
      label();
    };
    label();
    host.appendChild(btn);
  });
})();
