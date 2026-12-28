// Cada cambio de cuenta abre un documento limpio, sin la cola ni las vistas del anterior.
(function (root) {
  'use strict';
  var key = 'sonaris-kv.tv-accounts.v1';
  var route = 'sonaris-kv.tv-picker';
  var list = [];
  var layer = document.getElementById('accounts');
  var opener = document.getElementById('accounts-open');
  var back = document.getElementById('accounts-back');
  var actions = document.getElementById('account-actions');
  var note = document.getElementById('account-note');
  var active, login, digit, busy, onLeave;

  function server(url) {
    var parsed = new URL(url);
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  }
  function find(user) {
    return list.filter(function (item) {
      return server(item.serverUrl) === server(user.serverUrl) &&
        item.username.toLowerCase() === user.username.trim().toLowerCase();
    })[0];
  }
  function persist(next) {
    localStorage.setItem(key, JSON.stringify(next));
    list = next;
  }
  function save(user) {
    try {
      if (list.length && server(user.serverUrl) !== server(list[0].serverUrl)) throw new Error('Servidor distinto');
      var old = find(user);
      var entry = Object.assign({}, old, user);
      persist(old ? list.map(function (item) { return item === old ? entry : item; }) : list.concat(entry));
      return null;
    } catch (error) { return error; }
  }
  function screen(title, message, previous, keypad) {
    layer.hidden = false;
    digit = null;
    document.getElementById('account-title').textContent = title;
    note.textContent = message;
    actions.textContent = '';
    actions.className = keypad ? 'account-pad' : '';
    back.hidden = !previous;
    back.onclick = previous || null;
  }
  function button(text, click) {
    var item = document.createElement('button');
    item.type = 'button';
    item.textContent = text;
    item.onclick = click;
    actions.appendChild(item);
    if (actions.children.length === 1) item.focus();
    return item;
  }
  function hide() { layer.hidden = true; digit = null; opener.focus(); }
  function pin(title, previous, submit) {
    var value = '';
    screen(title, '○ ○ ○ ○', previous, true);
    function press(n) {
      if (busy) return;
      value = n === 'Borrar' ? value.slice(0, -1) : value + n;
      note.textContent = '● '.repeat(value.length) + '○ '.repeat(4 - value.length);
      if (value.length === 4) {
        var code = value;
        value = '';
        submit(code);
      }
    }
    digit = press;
    ['1','2','3','4','5','6','7','8','9','Borrar','0'].forEach(function (n) {
      button(n, function () { press(n); });
    });
  }
  root.addEventListener('keydown', function (e) {
    if (layer.hidden) return;
    if (busy || e.key === 'Tab' || (digit && e.keyCode >= 48 && e.keyCode <= 57)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!busy && digit && !e.repeat && e.key !== 'Tab') digit(String(e.keyCode - 48));
    }
  }, true);

  function digest(code, salt, done) {
    busy = true;
    // Protección local frente al uso del mando. No sustituye a la contraseña del servidor.
    Promise.resolve().then(function () {
      var crypto = root.crypto;
      var bytes = new TextEncoder();
      return crypto.subtle.importKey('raw', bytes.encode(code), 'PBKDF2', false, ['deriveBits']).then(function (secret) {
        return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100000,
          salt: bytes.encode(salt) }, secret, 256);
      });
    }).then(function (result) {
      busy = false;
      done(Array.prototype.join.call(new Uint8Array(result), '.'));
    }).catch(function () {
      busy = false;
      note.textContent = 'No se pudo procesar el PIN en esta TV.';
    });
  }
  function check(user, previous, done) {
    if (!user.pin) return done();
    pin('PIN de ' + user.username, previous, function (code) {
      if (Date.now() < user.until) { note.textContent = 'Espera unos segundos antes de reintentar.'; return; }
      digest(code, user.pin.salt, function (hash) {
        if (hash !== user.pin.hash) {
          user.fails = (user.fails || 0) + 1;
          if (user.fails >= 5) user.until = Date.now() + 30000;
          note.textContent = user.fails >= 5 ? 'PIN incorrecto. Espera 30 segundos.' : 'PIN incorrecto. Inténtalo otra vez.';
          persist(list);
          return;
        }
        user.fails = user.until = 0;
        persist(list);
        done();
      });
    });
  }
  function newPin() {
    pin('Elige cuatro cifras', manage, function (first) {
      pin('Repite el PIN', manage, function (again) {
        if (first !== again) { newPin(); note.textContent = 'No coinciden. Elige otro PIN.'; return; }
        var salt = Array.prototype.join.call(root.crypto.getRandomValues(new Uint32Array(4)), '-');
        digest(first, salt, function (hash) {
          if (save(Object.assign({}, find(active), { pin: { salt: salt, hash: hash } }))) {
            note.textContent = 'No se pudo guardar el PIN.';
            return;
          }
          manage();
          note.textContent = 'PIN guardado';
        });
      });
    });
  }
  function leave(mode) {
    sessionStorage.setItem(route, mode);
    screen('Cambiando de cuenta', 'Guardando las escuchas…');
    root.SonarisTVConnect.stop();
    root.SonarisKVPlayer.stop();
    root.SonarisListen.whenStored().then(function () {
      // Dar tiempo a cerrar presencia y sala sin esperar a una red caída.
      var closing = onLeave ? onLeave() : Promise.resolve();
      Promise.race([closing, new Promise(function (resolve) {
        root.setTimeout(resolve, 1500);
      })]).then(function () { root.location.reload(); });
    }, function () {
      note.textContent = 'No se pudo guardar la última escucha.';
      button('Volver', function () { sessionStorage.removeItem(route); hide(); root.SonarisTVConnect.start(active, document.getElementById('tv-connect')); });
    });
  }
  function manage() {
    var user = find(active);
    screen(active.username, server(active.serverUrl), hide);
    button('Cambiar de cuenta', function () { leave('pick'); });
    button('Añadir cuenta', function () { leave('add'); });
    if (user) {
      button('Cambiar avatar', function () { check(user, manage, function () { chooseAvatar(user, manage); }); });
      button(user.pin ? 'Cambiar PIN' : 'Crear PIN', function () { check(user, manage, newPin); });
      if (user.pin) button('Quitar PIN', function () {
        check(user, manage, function () {
          if (save(Object.assign({}, user, { pin: null }))) note.textContent = 'No se pudo quitar el PIN.';
          else manage();
        });
      });
      button('Olvidar cuenta', function () {
        check(user, manage, function () {
          screen('¿Olvidar a ' + user.username + '?', 'Solo se cerrará su sesión en esta TV.', manage);
          button('Cancelar', manage);
          button('Olvidar en esta TV', function () {
            persist(list.filter(function (item) { return item !== user; }));
            root.SonarisListen.forgetProfile();
            leave('pick');
          });
        });
      });
    } else note.textContent = 'Activa Guardar credenciales al iniciar sesión para poder crear un PIN.';

  }
  function add() {
    hide();
    login({ serverUrl: list.length ? list[0].serverUrl : '', username: '' });
  }
  var animals = ['Gato', 'Oso', 'Conejo', 'Panda', 'Zorro', 'Koala'];
  function face(item, index) {
    var badge = document.createElement('span');
    badge.className = 'face face-' + index;
    badge.setAttribute('aria-hidden', 'true');
    ['ears', 'head', 'eyes', 'nose'].forEach(function (part) {
      var shape = document.createElement('i');
      shape.className = part;
      badge.appendChild(shape);
    });
    item.appendChild(badge);
    item.className = 'account-tile';
  }
  function chooseAvatar(user, previous) {
    screen('Elige tu avatar', user.username, previous);
    actions.className = 'avatar-list';
    animals.forEach(function (name, i) {
      var item = button(name, function () {
        if (save(Object.assign({}, user, { avatar: i }))) {
          note.textContent = 'No se pudo guardar el avatar.';
          return;
        }
        previous();
        note.textContent = 'Avatar guardado para ' + user.username;
      });
      face(item, i);
      if (i === avatar(user)) {
        item.setAttribute('aria-pressed', 'true');
        item.focus();
      }
    });
  }
  function avatar(user) {
    return Number.isInteger(user.avatar) && animals[user.avatar] ? user.avatar : list.indexOf(user) % animals.length;
  }
  function pick(edit) {
    if (!list.length) return add();
    var editing = edit === true;
    screen(editing ? '¿Qué avatar quieres cambiar?' : '¿Quién escucha?', server(list[0].serverUrl),
      editing ? function () { pick(); } : null);
    actions.className = 'account-list';
    list.forEach(function (user) {
      var item = button(user.username + (user.pin ? ' · PIN' : ''), function () {
        if (!editing) return unlock(user);
        check(user, function () { pick(true); }, function () { chooseAvatar(user, pick); });
      });
      face(item, avatar(user));
    });
    if (!editing) {
      button('+ Añadir cuenta', add).className = 'account-tile account-add';
      button('Cambiar avatares', function () { pick(true); }).className = 'avatar-edit';
    }
  }
  function unlock(user) {
    check(user, pick, function () { hide(); login(user); });
  }
  function init(legacy, callback) {
    login = callback;
    var mode;
    try {
      list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(list) || list.some(function (item) {
        return !item || !item.username || !item.password || server(item.serverUrl) !== server(list[0].serverUrl);
      })) throw new Error('Cuentas no válidas');
      mode = sessionStorage.getItem(route);
      sessionStorage.removeItem(route);
      if (legacy && !list.length) {
        legacy.password = root.SonarisLoginStorage.readPassword(legacy);
        if (legacy.password && !save(legacy)) {
          root.SonarisListen.useProfile(legacy.serverUrl, legacy.username, true);
          root.SonarisLoginStorage.clear();
        }
      }
    } catch (error) {
      screen('No se pudieron leer las cuentas', 'Comprueba el almacenamiento de la TV.');
      return;
    }
    var choose = document.getElementById('accounts-choose');
    choose.hidden = !list.length;
    choose.onclick = function () { leave('pick'); };
    if (mode === 'add') add();
    else if (mode || list.length > 1) pick();
    else if (list.length) unlock(list[0]);
    else login(legacy || { serverUrl: '', username: '' });
  }
  root.TVAccounts = {
    init: init, save: save, leave: leave,
    connected: function (api, cleanup) {
      onLeave = cleanup;
      active = api;
      opener.textContent = 'Cuentas · ' + api.username;
      opener.onclick = manage;
    }
  };
})(window);
