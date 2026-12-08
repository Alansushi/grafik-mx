// Visor de imágenes de /coroplast/. Sin JS el enlace abre el JPG completo.
(function () {
  'use strict';
  var dlg = document.getElementById('cp-zoom');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  var img = dlg.querySelector('img');
  var cap = dlg.querySelector('p');
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-zoom]');
    if (!a) return;
    e.preventDefault();
    var size = (a.getAttribute('data-zoom') || '').split('x');
    var thumb = a.querySelector('img');
    img.src = a.getAttribute('href');
    img.alt = thumb ? thumb.alt : '';
    if (size.length === 2) { img.width = +size[0]; img.height = +size[1]; }
    cap.textContent = thumb ? thumb.alt : '';
    dlg.showModal();
  });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
})();
