// Mando de la TV Samsung: foco con las flechas, OK, Atrás, teclas multimedia,
// teclado en pantalla, salvapantallas y suspensión de la aplicación.
(function (root) {
  'use strict';

  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, ESCAPE: 27, BACK: 10009,
    PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FORWARD: 417, REWIND: 412,
    PREVIOUS: 10232, NEXT: 10233, IME_DONE: 65376, IME_CANCEL: 65385
  };
  var MEDIA_KEYS = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
    'MediaFastForward', 'MediaRewind', 'MediaTrackPrevious', 'MediaTrackNext'];
  var DIRECTIONS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
  var SEEK_SECONDS = 10;
  var EXIT_WINDOW_MS = 3000;
  var HOLD_MS = 600;
  var FIELDS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea';
  var FOCUSABLE = 'button, input, textarea, select, summary, [tabindex="0"]';
  // En orden: la primera abierta es la que está encima.
  var OVERLAYS = [
    ['accounts', 'accounts-back'],
    ['code-layer', 'code-close'],
    ['playlist-delete-confirm', 'playlist-delete-cancel'],
    ['playlist-editor', 'playlist-editor-cancel'],
    ['playlist-picker', 'playlist-picker-close'],
    ['queue-panel', 'queue-close'],
    ['full-player', 'full-player-close']
  ];

  // Distancia entre dos intervalos; 0 si se solapan.
  function gap(startA, endA, startB, endB) {
    return Math.max(0, startB - endA, startA - endB);
  }

  // Índice del mejor candidato en esa dirección, o -1. Los rectángulos son
  // { left, top, right, bottom }.
  function pick(from, rects, direction) {
    var horizontal = direction === 'left' || direction === 'right';
    var sign = direction === 'right' || direction === 'down' ? 1 : -1;
    var best = -1;
    var bestScore = Infinity;
    rects.forEach(function (rect, index) {
      var dx = (rect.left + rect.right - from.left - from.right) / 2;
      var dy = (rect.top + rect.bottom - from.top - from.bottom) / 2;
      if ((horizontal ? dx : dy) * sign <= 1) return;
      var across = horizontal
        ? gap(from.top, from.bottom, rect.top, rect.bottom)
        : gap(from.left, from.right, rect.left, rect.right);
      // Izquierda y derecha no saltan a otra fila.
      if (horizontal && across > 0) return;
      var along = horizontal
        ? gap(from.left, from.right, rect.left, rect.right)
        : gap(from.top, from.bottom, rect.top, rect.bottom);
      // Arriba y abajo: algo que ya se pisa en vertical está en la misma fila.
      if (!horizontal && Math.min(from.bottom, rect.bottom) - Math.max(from.top, rect.top) >
          Math.min(from.bottom - from.top, rect.bottom - rect.top) / 2) return;
      var score = horizontal
        ? along + Math.abs(dy) * 0.1 + Math.abs(dx) * 0.001
        : along * 4 + across + Math.abs(dx) * 0.05;
      if (score < bestScore) {
        best = index;
        bestScore = score;
      }
    });
    return best;
  }

  // El más cercano a donde estaba el foco antes de desaparecer su elemento.
  function nearest(from, rects) {
    var best = -1;
    var bestScore = Infinity;
    rects.forEach(function (rect, index) {
      var dx = (rect.left + rect.right - from.left - from.right) / 2;
      var dy = (rect.top + rect.bottom - from.top - from.bottom) / 2;
      var score = dx * dx + dy * dy;
      if (score < bestScore) {
        best = index;
        bestScore = score;
      }
    });
    return best;
  }

  var api = { pick: pick, nearest: nearest, isEditing: function () { return false; } };
  root.SonarisTv = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (!root.document) return;

  var document = root.document;
  var editing = null;
  var lastRect = null;
  var lastOutsideOverlay = null;
  var openOverlayId = null;
  var exitArmedAt = 0;
  var screenSaverOff = false;
  var resumeOnShow = false;

  function byId(id) { return document.getElementById(id); }
  function player() { return root.SonarisKVPlayer; }
  function storiesOpen() { return Boolean(document.querySelector('.wx')); }

  function openOverlay() {
    for (var i = 0; i < OVERLAYS.length; i += 1) {
      var panel = byId(OVERLAYS[i][0]);
      if (panel && !panel.hidden) return OVERLAYS[i];
    }
    return null;
  }

  function usable(element) {
    if (element.disabled || element.getAttribute('tabindex') === '-1') return false;
    // Las filas con desplazamiento se recorren por sus tarjetas, no como un control.
    if (element.classList.contains('home-row') || element.id === 'player-cover') return false;
    if (element.closest('[aria-hidden="true"], [inert]')) return false;
    // El contenido de un panel plegado conserva sus medidas pero no se ve.
    var folded = element.closest('details:not([open])');
    if (folded && element.tagName !== 'SUMMARY') return false;
    if (!element.getClientRects().length) return false;
    return root.getComputedStyle(element).visibility !== 'hidden';
  }

  function candidates() {
    var overlay = openOverlay();
    var scope = overlay ? byId(overlay[0]) : document.body;
    return Array.prototype.filter.call(scope.querySelectorAll(FOCUSABLE), usable);
  }

  // La cabecera y la barra de reproducción están fijas sobre el contenido: se
  // tratan como zonas aparte para no saltar a ellas a mitad de una lista.
  function region(element) {
    if (element.closest('#account-bar')) return 'nav';
    if (element.closest('.overlay-panel')) return 'overlay';
    if (element.closest('#player-bar')) return 'player';
    if (element.closest('#library-view')) {
      return element.closest('.library-content') ? 'content' : 'nav';
    }
    return 'page';
  }

  function rectOf(element) { return element.getBoundingClientRect(); }

  function reveal(element) {
    if (region(element) === 'nav') {
      root.scrollTo(0, 0);
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (region(element) !== 'content') return;
    var rect = rectOf(element);
    // Cerca del principio se vuelve arriba del todo para ver la cabecera.
    if (rect.bottom + root.pageYOffset < root.innerHeight * 0.6) {
      root.scrollTo(0, 0);
      return;
    }
    var bar = byId('player-bar');
    var below = bar && !bar.hidden ? root.innerHeight - rectOf(bar).top : 0;
    var top = 96;
    var bottom = root.innerHeight - below - 32;
    if (rect.bottom > bottom) root.scrollBy(0, Math.min(rect.bottom - bottom, rect.top - top));
    else if (rect.top < top) root.scrollBy(0, rect.top - top);
  }

  function focusElement(element) {
    if (!element) return false;
    element.focus({ preventScroll: true });
    reveal(element);
    lastRect = rectOf(element);
    return true;
  }

  function pickAmong(current, list, direction) {
    var index = pick(rectOf(current), list.map(rectOf), direction);
    return index < 0 ? null : list[index];
  }

  function closestTo(rect, list) {
    var index = nearest(rect, list.map(rectOf));
    return index < 0 ? null : list[index];
  }

  function visibleContent(list) {
    var bar = byId('player-bar');
    var limit = bar && !bar.hidden ? rectOf(bar).top : root.innerHeight;
    return list.filter(function (element) {
      var rect = rectOf(element);
      return region(element) === 'content' && rect.bottom > 0 && rect.top < limit;
    });
  }

  // En las listas de canciones y en la cola, arriba y abajo cambian de canción conservando
  // el control. Solo se mira la fila de al lado: repasar toda la lista en cada pulsación
  // frenaba el mando con cientos de canciones.
  function rowStep(current, direction) {
    if (direction !== 'up' && direction !== 'down') return null;
    var row = current && current.closest && current.closest('.track-row, .queue-row');
    if (!row) return null;
    var overlay = openOverlay();
    if (overlay && !byId(overlay[0]).contains(row)) return null;
    var next = direction === 'down' ? row.nextElementSibling : row.previousElementSibling;
    if (!next || next.className.indexOf(row.classList.contains('queue-row') ? 'queue-row' : 'track-row') < 0) return null;
    var controls = Array.prototype.filter.call(next.querySelectorAll(FOCUSABLE), usable);
    return controls.filter(function (element) { return element.className === current.className; })[0] ||
      closestTo(rectOf(current), controls);
  }

  // Izquierda y derecha recorren los controles de la fila.
  function trackRowTarget(current, direction) {
    var row = current.closest('.track-row, .queue-row');
    if (!row) return null;
    if (direction === 'left' || direction === 'right') {
      var all = Array.prototype.filter.call(row.querySelectorAll(FOCUSABLE), usable);
      return all[all.indexOf(current) + (direction === 'right' ? 1 : -1)] || null;
    }
    return null;
  }

  function move(direction) {
    var step = rowStep(document.activeElement, direction);
    if (step) return focusElement(step);
    var list = candidates();
    var current = document.activeElement;
    if (!current || list.indexOf(current) < 0) {
      return focusElement(lastRect ? closestTo(lastRect, list) : list[0]);
    }
    var zone = region(current);
    // En «Canción actual» no hay más controles que los de la barra: arriba y abajo
    // desplazan la página para ver lo que la barra tapa.
    if (zone === 'player' && document.querySelector('.library-items.is-now-playing')) {
      var down = direction === 'down';
      if (down && root.pageYOffset + root.innerHeight < document.documentElement.scrollHeight - 4) {
        root.scrollBy(0, 120);
        return true;
      }
      if (direction === 'up' && root.pageYOffset > 4) {
        root.scrollBy(0, -120);
        return true;
      }
    }
    var others = list.filter(function (element) { return element !== current; });
    var same = others.filter(function (element) { return region(element) === zone; });
    var target = trackRowTarget(current, direction) || pickAmong(current, same, direction);
    if (!target && zone === 'nav' && direction === 'down') {
      var content = others.filter(function (element) { return region(element) === 'content'; });
      // «Canción actual» no tiene controles en el contenido: se baja a la barra.
      var barControls = others.filter(function (element) { return region(element) === 'player'; });
      target = pickAmong(current, content, direction) || content[0] ||
        (barControls.indexOf(byId('play-toggle')) >= 0 ? byId('play-toggle') : barControls[0]);
    } else if (!target && zone === 'content' && direction === 'up') {
      target = document.querySelector('.tab.is-active') || byId('search-query');
    } else if (!target && zone === 'content' && direction === 'down') {
      var bar = others.filter(function (element) { return region(element) === 'player'; });
      target = byId('play-toggle') && bar.indexOf(byId('play-toggle')) >= 0
        ? byId('play-toggle') : bar[0];
    } else if (!target && zone === 'player' && direction === 'up') {
      target = closestTo(rectOf(current), visibleContent(others)) ||
        document.querySelector('.tab.is-active');
    }
    if (zone === 'content' && (direction === 'up' || direction === 'down') &&
        scrollTowards(direction, target)) return true;
    return focusElement(target);
  }

  // Hay contenido sin controles (estadísticas, historial): si el siguiente control
  // queda lejos o no existe, primero se desplaza la página.
  function scrollTowards(direction, target) {
    var down = direction === 'down';
    var height = root.innerHeight;
    var room = down
      ? document.documentElement.scrollHeight - height - root.pageYOffset
      : root.pageYOffset;
    if (room <= 4) return false;
    var inContent = target && region(target) === 'content';
    if (inContent) {
      var rect = rectOf(target);
      var distance = down ? rect.top - height : -rect.bottom;
      if (distance < height * 0.25) return false;
    }
    root.scrollBy(0, (down ? 1 : -1) * height * 0.5);
    return true;
  }

  // Los campos están en solo lectura hasta pulsar OK: así el teclado de la TV no
  // se abre cada vez que el foco pasa por encima.
  function isField(element) {
    return Boolean(element && element.matches && element.matches(FIELDS));
  }

  function lock(field) {
    if (field !== editing && !field.hasAttribute('data-tv-fixed')) {
      if (field.readOnly && !field.hasAttribute('data-tv-field')) {
        field.setAttribute('data-tv-fixed', '');
        return;
      }
      field.setAttribute('data-tv-field', '');
      field.readOnly = true;
    }
  }

  function lockFields(scope) {
    if (isField(scope)) lock(scope);
    if (scope.querySelectorAll) Array.prototype.forEach.call(scope.querySelectorAll(FIELDS), lock);
  }

  function beginEdit(field) {
    if (field.hasAttribute('data-tv-fixed')) return;
    editing = field;
    field.readOnly = false;
    // Al volver a enfocar un campo editable la TV abre su teclado.
    field.blur();
    field.focus();
    field.click();
  }

  function endEdit() {
    if (!editing) return null;
    var field = editing;
    editing = null;
    field.readOnly = true;
    field.dispatchEvent(new root.Event('change', { bubbles: true }));
    document.dispatchEvent(new root.CustomEvent('sonaris:field-closed'));
    return field;
  }

  function finishEdit() {
    var field = editing;
    var form = field && field.form;
    var single = form && form.querySelectorAll(FIELDS).length === 1;
    endEdit();
    if (single && document.documentElement.contains(form)) {
      if (form.requestSubmit) form.requestSubmit();
    } else if (document.activeElement === field) {
      move('down');
    }
  }

  api.isEditing = function () { return editing !== null; };
  api.focus = focusElement;

  function closeOverlay(overlay) {
    byId(overlay[1]).click();
    if (lastOutsideOverlay && document.documentElement.contains(lastOutsideOverlay) &&
        lastOutsideOverlay.getClientRects().length) focusElement(lastOutsideOverlay);
    else move('down');
  }

  function askExit() {
    var now = Date.now();
    if (now - exitArmedAt < EXIT_WINDOW_MS) {
      if (root.tizen && root.tizen.application) root.tizen.application.getCurrentApplication().exit();
      return;
    }
    exitArmedAt = now;
    var toast = byId('app-toast');
    toast.textContent = 'Pulsa Atrás otra vez para salir';
    toast.hidden = false;
    toast.classList.add('is-visible');
    root.setTimeout(function () {
      toast.classList.remove('is-visible');
      toast.hidden = true;
    }, EXIT_WINDOW_MS);
  }

  function back() {
    var overlay = openOverlay();
    if (overlay && overlay[0] === 'accounts') {
      var backButton = byId('accounts-back');
      if (backButton.hidden) return askExit();
      backButton.click();
      return true;
    }
    if (overlay) return closeOverlay(overlay);
    var profile = byId('social-profile-setup');
    if (profile && !profile.hidden) return byId('social-profile-back').click();
    var library = byId('library-view');
    if (library && !library.hidden) {
      var button = byId('back-button');
      if (button && !button.hidden && button.getClientRects().length) return button.click();
      var home = document.querySelector('.tab[data-section="home"]');
      var active = document.querySelector('.tab.is-active');
      if (active !== home) {
        home.click();
        return focusElement(home);
      }
      if (!document.activeElement || region(document.activeElement) !== 'nav') return focusElement(home);
    }
    return askExit();
  }

  function emitStep(target, direction) {
    return target.dispatchEvent(new root.CustomEvent('sonaris:step', { detail: direction, cancelable: true }));
  }

  // Mantener OK en una canción la pone a continuación; un toque corto la reproduce.
  var holdTimer = 0;
  var holdTarget = null;
  var holdFired = false;
  // La TV repite el keydown de OK sin marcar repeat: hasta soltar, solo cuenta el primero.
  var okDown = false;
  var okSeen = 0;

  function startHold(target) {
    holdTarget = target;
    holdFired = false;
    root.clearTimeout(holdTimer);
    holdTimer = root.setTimeout(function () {
      holdFired = true;
      target.dispatchEvent(new root.CustomEvent('sonaris:longpress'));
    }, HOLD_MS);
  }

  function endHold() {
    root.clearTimeout(holdTimer);
    var target = holdTarget;
    var fired = holdFired;
    holdTarget = null;
    holdFired = false;
    return target && !fired ? target : null;
  }

  function seekBy(seconds) {
    var state = player().getPlaybackState();
    player().seekToPosition(Math.max(0, state.positionSeconds + seconds));
  }

  function media(code) {
    if (!player() || !player().getCurrentTrack()) return false;
    var playing = player().getPlaybackState().isPlaying;
    if (code === KEY.PLAY_PAUSE) player().toggle();
    else if (code === KEY.PLAY) { if (!playing) player().toggle(); }
    else if (code === KEY.PAUSE || code === KEY.STOP) { if (playing) player().toggle(); }
    else if (code === KEY.FORWARD) seekBy(SEEK_SECONDS);
    else if (code === KEY.REWIND) seekBy(-SEEK_SECONDS);
    else if (code === KEY.NEXT) player().next();
    else if (code === KEY.PREVIOUS) player().previous();
    else return false;
    return true;
  }

  function handle(event) {
    var code = event.keyCode;
    var target = document.activeElement;
    if (code === KEY.ENTER) {
      var now = Date.now();
      // El plazo cubre una tecla soltada de la que no llegara aviso.
      var repeated = okDown && now - okSeen < 1500;
      okDown = true;
      okSeen = now;
      if (repeated) return true;
    }
    if (editing) {
      if (code === KEY.IME_DONE || (code === KEY.ENTER && editing.tagName !== 'TEXTAREA')) finishEdit();
      else if (code === KEY.IME_CANCEL || code === KEY.BACK || code === KEY.ESCAPE) endEdit();
      else if (code === KEY.UP || code === KEY.DOWN) {
        endEdit();
        move(DIRECTIONS[code]);
      } else return false;
      return true;
    }
    // Con una canción levantada en la cola, arriba y abajo la mueven y OK o Atrás la sueltan.
    if (target && target.hasAttribute('data-lifted')) {
      if (code === KEY.UP || code === KEY.DOWN) emitStep(target, DIRECTIONS[code]);
      else if (code === KEY.ENTER || code === KEY.BACK || code === KEY.ESCAPE) {
        target.dispatchEvent(new root.CustomEvent('sonaris:drop'));
      } else if (!DIRECTIONS[code]) return media(code);
      return true;
    }
    if (code === KEY.BACK || code === KEY.ESCAPE) {
      back();
      return true;
    }
    if (DIRECTIONS[code]) {
      var direction = DIRECTIONS[code];
      if (target && target.matches('.seek-bar, #full-seek') &&
          (direction === 'left' || direction === 'right')) {
        seekBy(direction === 'right' ? SEEK_SECONDS : -SEEK_SECONDS);
      } else if (target && target.hasAttribute('data-step') &&
          (direction === 'left' || direction === 'right') && !emitStep(target, direction)) {
        return true;
      } else {
        move(direction);
      }
      return true;
    }
    if (code === KEY.ENTER && target && target.hasAttribute('data-long-press')) {
      startHold(target);
      return true;
    }
    if (code === KEY.ENTER && target) {
      if (isField(target)) beginEdit(target);
      else if (target.tagName === 'BUTTON' || target.tagName === 'SUMMARY' || target.type === 'checkbox') target.click();
      else return false;
      return true;
    }
    return media(code);
  }

  root.addEventListener('keydown', function (event) {
    // Las historias del Wrapped tienen sus propios controles.
    if (storiesOpen() || !handle(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  root.addEventListener('keyup', function (event) {
    if (event.keyCode !== KEY.ENTER) return;
    okDown = false;
    if (!holdTarget) return;
    var target = endHold();
    event.preventDefault();
    event.stopPropagation();
    if (target) target.click();
  }, true);

  document.addEventListener('focusin', function (event) {
    var target = event.target;
    if (editing && target !== editing) endEdit();
    if (isField(target)) lock(target);
    if (target.getClientRects && target.getClientRects().length) lastRect = rectOf(target);
    if (!target.closest('.overlay-panel')) lastOutsideOverlay = target;
  });

  new root.MutationObserver(function (changes) {
    changes.forEach(function (change) {
      Array.prototype.forEach.call(change.addedNodes, function (node) {
        if (node.nodeType === 1) lockFields(node);
      });
    });
    // La barra de reproducción aparece sobre el contenido: el foco no debe quedar debajo.
    var barShown = changes.some(function (change) {
      return change.target.id === 'player-bar' && !change.target.hidden;
    });
    if (barShown && document.activeElement !== document.body) reveal(document.activeElement);
    var overlay = openOverlay();
    var id = overlay ? overlay[0] : null;
    if (id === openOverlayId) return;
    openOverlayId = id;
    // Si la ventana recién abierta no tomó el foco, se lleva a su primer control.
    if (id && !byId(id).contains(document.activeElement)) focusElement(candidates()[0]);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  lockFields(document.body);

  // Si la pantalla se redibuja y el foco se pierde, vuelve al control más cercano.
  var lostSince = 0;
  root.setInterval(function () {
    var lost = !document.activeElement || document.activeElement === document.body;
    if (!lost || editing || !lastRect || storiesOpen()) {
      lostSince = 0;
    } else if (!lostSince) {
      lostSince = Date.now();
    } else if (Date.now() - lostSince >= 600) {
      var target = closestTo(lastRect, candidates());
      if (target) target.focus({ preventScroll: true });
      lostSince = 0;
    }
  }, 300);

  function setScreenSaver(off) {
    var common = root.webapis && root.webapis.appcommon;
    if (!common || off === screenSaverOff) return;
    var states = common.AppCommonScreenSaverState;
    try {
      common.setScreenSaver(off ? states.SCREEN_SAVER_OFF : states.SCREEN_SAVER_ON);
      screenSaverOff = off;
    } catch (error) {
      if (root.console) root.console.warn('No se pudo cambiar el salvapantallas.', error);
    }
  }

  root.setInterval(function () {
    var playing = Boolean(player() && player().getPlaybackState().isPlaying);
    var bar = byId('player-bar');
    if (bar) bar.classList.toggle('is-playing', playing);
    setScreenSaver(playing || storiesOpen());
  }, 1000);

  // La TV no deja sonar una aplicación web en segundo plano: se pausa y se retoma.
  document.addEventListener('visibilitychange', function () {
    if (!player()) return;
    if (document.hidden) {
      resumeOnShow = player().getPlaybackState().isPlaying;
      if (resumeOnShow) player().toggle();
    } else if (resumeOnShow) {
      resumeOnShow = false;
      if (!player().getPlaybackState().isPlaying) player().toggle();
    }
  });

  if (root.tizen && root.tizen.tvinputdevice) {
    MEDIA_KEYS.forEach(function (name) {
      try {
        root.tizen.tvinputdevice.registerKey(name);
      } catch (error) {
        if (root.console) root.console.warn('No se pudo registrar la tecla ' + name + '.', error);
      }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
