(function (root) {
  'use strict';

  // «Conectar móvil»: la app de Android manda y la TV solo reproduce y enseña la
  // canción actual. No usa la sesión de la TV ni su reproductor, así que aquí no se
  // registra ninguna escucha: eso lo hace el móvil. Las direcciones que envía llevan
  // sus credenciales y solo viven en memoria mientras dura la conexión.
  var URL = 'ws://127.0.0.1:8001/api/v2/channels/com.sonaris.kv.tele?name=Tele';
  var KEY = { ENTER: 13, BACK: 10009, ESCAPE: 27, PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19,
    STOP: 413, PREVIOUS: 10232, NEXT: 10233, REWIND: 412, FORWARD: 417 };
  var STATE_MS = 700;
  var VISIBLE_LINES = 7;

  var document = root.document;
  var byId = function (id) { return document.getElementById(id); };
  var view = byId('phone-mode');
  var audio = byId('phone-audio');
  var socket = null;
  var retry = null;
  var owner = null;
  var current = null;
  var following = null;
  var wantsPlaying = false;
  var seekAck = 0;
  var startAt = 0;
  var lastState = 0;
  var lyrics = [];
  var plain = '';
  var shownLine = -2;
  var lyricsTimer = null;
  var lyricsMissing = false;
  var opener = null;

  function isOpen() { return !view.hidden; }

  function setStatus(text) {
    byId('phone-status').textContent = text;
    byId('phone-wait-status').textContent = text;
  }

  function publish(event, data, to) {
    var target = to || owner;
    if (!socket || socket.readyState !== 1 || !target) return;
    socket.send(JSON.stringify({ method: 'ms.channel.emit',
      params: { event: event, data: data || {}, to: target } }));
  }

  // Los mismos avisos que da ExoPlayer en el móvil.
  function report(type, extra) {
    if (!current) return;
    var data = extra || {};
    data.type = type;
    data.seq = current.seq;
    publish('audio', data);
  }

  function reportState() {
    if (!current) return;
    lastState = Date.now();
    var ready = audio.readyState >= 3;
    var seconds = isFinite(audio.duration) ? audio.duration : 0;
    var ranges = audio.seekable;
    report('state', {
      position: Math.round((audio.currentTime || 0) * 1000),
      duration: Math.round(seconds * 1000),
      ready: ready,
      buffering: !ready && wantsPlaying,
      playing: wantsPlaying && !audio.paused && ready,
      playWhenReady: wantsPlaying,
      seekable: Boolean(seconds && ranges && ranges.length),
      seekAck: seekAck
    });
  }

  function setScreenSaver(off) {
    var common = root.webapis && root.webapis.appcommon;
    if (!common) return;
    var states = common.AppCommonScreenSaverState;
    try {
      common.setScreenSaver(off ? states.SCREEN_SAVER_OFF : states.SCREEN_SAVER_ON);
    } catch (error) { /* Sin salvapantallas controlable. */ }
  }

  function clock(seconds) {
    var total = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(total / 60) + ':' + (total % 60 < 10 ? '0' : '') + (total % 60);
  }

  function position() {
    return current ? (current.offsetMs || 0) / 1000 + (audio.currentTime || 0) : 0;
  }

  function paintProgress() {
    var total = current ? (current.durationMs || 0) / 1000 || (isFinite(audio.duration) ? audio.duration : 0) : 0;
    byId('phone-elapsed').textContent = clock(position());
    byId('phone-duration').textContent = clock(total);
    byId('phone-progress-fill').style.width = (total ? Math.min(100, position() / total * 100) : 0) + '%';
  }

  function lyricLine(text, active) {
    var row = document.createElement('div');
    row.className = active ? 'now-playing-lyric-line is-current' : 'now-playing-lyric-line';
    row.textContent = text || '♪';
    return row;
  }

  // Como «Canción actual»: unos versos alrededor del que suena.
  function paintLyrics(force) {
    var active = -1;
    var now = position();
    for (var i = 0; i < lyrics.length && lyrics[i].time <= now; i += 1) active = i;
    if (!force && active === shownLine) return;
    shownLine = active;
    var box = byId('phone-lyrics');
    var message = byId('phone-lyrics-message');
    box.textContent = '';
    box.hidden = !lyrics.length && !plain;
    message.hidden = !box.hidden;
    message.textContent = lyricsMissing ? 'No encontramos letras para esta canción.' : 'Buscando letras…';
    byId('phone-lyrics-status').textContent = lyrics.length ? 'SINCRONIZADAS' :
      plain ? 'SIN MARCAS DE TIEMPO' : lyricsMissing ? 'NO DISPONIBLES' : 'BUSCANDO…';
    var rows = [];
    var focus = 0;
    if (lyrics.length) {
      var from = Math.max(0, Math.min(active - 2, lyrics.length - VISIBLE_LINES));
      focus = Math.max(0, active - from);
      rows = lyrics.slice(from, from + VISIBLE_LINES).map(function (line, index) {
        return lyricLine(line.text, from + index === active);
      });
    } else if (plain) {
      rows = plain.split(/\r?\n/).slice(0, VISIBLE_LINES + 2).map(function (line) { return lyricLine(line, false); });
    }
    rows.forEach(function (row) { box.appendChild(row); });
    // Si los versos no caben (líneas largas), se quitan los últimos.
    var last = rows.length - 1;
    while (box.clientHeight > 0 && last > focus && box.scrollHeight > box.clientHeight + 1) {
      rows[last].hidden = true;
      last -= 1;
    }
  }

  function paintPlaying() {
    byId('phone-playing').classList.toggle('is-paused', !wantsPlaying);
  }

  function paintTrack() {
    var cover = byId('phone-cover');
    var title = byId('phone-title');
    var text = current ? current.title : '';
    view.classList.toggle('is-idle', !current);
    title.textContent = text;
    title.classList.toggle('is-very-long', text.length > 48);
    title.classList.toggle('is-long', text.length > 22 && text.length <= 48);
    byId('phone-artist').textContent = current ? current.artist : '';
    byId('phone-album').textContent = current ? current.album : '';
    cover.hidden = !(current && current.artwork);
    if (!cover.hidden) cover.src = current.artwork;
    else cover.removeAttribute('src');
    byId('phone-scene').style.setProperty('--now-playing-backdrop', cover.hidden ? 'none' :
      'url("' + String(current.artwork).replace(/["\\\n\r]/g, '\\$&') + '")');
    paintPlaying();
    paintProgress();
    paintLyrics(true);
  }

  function clearLyrics() {
    root.clearTimeout(lyricsTimer);
    lyricsTimer = null;
    lyricsMissing = false;
    lyrics = [];
    plain = '';
  }

  // El móvil vuelve a enviar la letra cuando la encuentra: si tarda, es que no hay.
  function waitForLyrics() {
    root.clearTimeout(lyricsTimer);
    if (lyrics.length || plain) return;
    lyricsTimer = root.setTimeout(function () {
      lyricsMissing = true;
      paintLyrics(true);
    }, 8000);
  }

  function start(item, autoplay, startMs) {
    current = item;
    following = null;
    wantsPlaying = Boolean(autoplay);
    startAt = (startMs || 0) / 1000;
    clearLyrics();
    audio.src = item.url;
    if (wantsPlaying) resume();
    else audio.load();
    paintTrack();
  }

  function resume() {
    wantsPlaying = true;
    paintPlaying();
    var started = audio.play();
    // Un fallo real llega además como evento «error».
    if (started && started.catch) started.catch(function () {});
  }

  function pause() {
    wantsPlaying = false;
    audio.pause();
    paintPlaying();
    reportState();
  }

  function unload() {
    current = null;
    following = null;
    wantsPlaying = false;
    clearLyrics();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    paintTrack();
  }

  function playable(item) {
    return Boolean(item && /^https?:\/\//i.test(String(item.url)));
  }

  function receive(message) {
    var packet;
    try { packet = JSON.parse(message.data); } catch (error) { return; }
    var data = packet.data || {};
    var event = packet.event;
    if (event === 'ms.channel.connect') {
      setStatus('Esperando al móvil. En la app: Más → Tele.');
    } else if (event === 'ms.channel.clientDisconnect') {
      if (data.id !== owner) return;
      owner = null;
      unload();
      setStatus('El móvil se ha desconectado. Esperando…');
    } else if (event === 'hola') {
      // Manda el último que se conecta.
      if (owner && owner !== packet.from) publish('relevo');
      owner = packet.from;
      seekAck = 0;
      unload();
      setStatus('Móvil conectado');
      publish('listo');
    } else if (!owner || packet.from !== owner) {
      return;
    } else if (event === 'cargar') {
      if (!playable(data)) return;
      seekAck = data.seekAck || 0;
      start(data, data.autoplay, data.startMs);
    } else if (event === 'siguiente') {
      following = playable(data.item) ? data.item : null;
    } else if (event === 'play') {
      if (current) resume();
    } else if (event === 'pause') {
      pause();
    } else if (event === 'seek') {
      seekAck = data.ack;
      if (audio.readyState > 0) audio.currentTime = data.positionMs / 1000;
      else startAt = data.positionMs / 1000;
      reportState();
    } else if (event === 'descargar') {
      unload();
    } else if (event === 'letra') {
      lyrics = data.lines || [];
      plain = data.plain || '';
      lyricsMissing = false;
      waitForLyrics();
      paintLyrics(true);
    } else if (event === 'adios') {
      owner = null;
      unload();
      setStatus('Esperando al móvil…');
    }
  }

  function connect() {
    root.clearTimeout(retry);
    socket = new root.WebSocket(URL);
    socket.onmessage = receive;
    socket.onclose = function () {
      socket = null;
      owner = null;
      unload();
      setStatus('No se puede usar Smart View en esta TV. Reintentando…');
      retry = root.setTimeout(connect, 4000);
    };
  }

  function open() {
    if (isOpen()) return;
    var player = root.SonarisKVPlayer;
    if (player && player.getPlaybackState().isPlaying) player.toggle();
    opener = document.activeElement;
    view.hidden = false;
    paintTrack();
    setStatus('Abriendo…');
    setScreenSaver(true);
    connect();
    byId('phone-exit').focus();
  }

  function close() {
    if (!isOpen()) return;
    publish('adios');
    owner = null;
    root.clearTimeout(retry);
    if (socket) {
      socket.onmessage = socket.onclose = null;
      socket.close();
      socket = null;
    }
    unload();
    view.hidden = true;
    setScreenSaver(false);
    if (opener && opener.focus) opener.focus();
  }

  // Teclas del mando: con esta pantalla abierta no se navega por el resto de la app.
  function order(name, value) { publish('orden', { name: name, value: value }); }

  function key(event) {
    if (!isOpen()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    var code = event.keyCode;
    if (code === KEY.BACK || code === KEY.ESCAPE || code === KEY.ENTER) close();
    else if (!current) return;
    else if (code === KEY.PLAY_PAUSE) order(wantsPlaying ? 'pause' : 'play');
    else if (code === KEY.PLAY) order('play');
    else if (code === KEY.PAUSE || code === KEY.STOP) order('pause');
    else if (code === KEY.PREVIOUS) order('previous');
    else if (code === KEY.NEXT) order('next');
    else if (code === KEY.REWIND) order('seek', Math.max(0, position() - 10));
    else if (code === KEY.FORWARD) order('seek', position() + 10);
  }

  audio.addEventListener('loadedmetadata', function () {
    if (startAt) audio.currentTime = startAt;
    startAt = 0;
    reportState();
  });
  ['canplay', 'playing', 'waiting', 'seeked', 'durationchange'].forEach(function (name) {
    audio.addEventListener(name, reportState);
  });
  audio.addEventListener('timeupdate', function () {
    paintProgress();
    paintLyrics(false);
    if (Date.now() - lastState >= STATE_MS) reportState();
  });
  audio.addEventListener('error', function () {
    if (current && audio.error) report('error', { code: audio.error.code });
  });
  audio.addEventListener('ended', function () {
    if (!current) return;
    var played = Math.round((audio.currentTime || 0) * 1000);
    if (!following) {
      report('ended', { position: played });
      wantsPlaying = false;
      return;
    }
    // La siguiente ya está aquí: se encadena aunque el móvil tarde en contestar.
    var from = current.seq;
    var item = following;
    start(item, true, 0);
    report('transition', { from: from, position: played });
  });

  document.addEventListener('visibilitychange', function () {
    if (!isOpen() || !document.hidden || !current || !wantsPlaying) return;
    // La TV no deja sonar una app web en segundo plano.
    report('interrupted');
    pause();
  });

  // Este script va antes que tv-nav.js, así que atiende las teclas primero.
  root.addEventListener('keydown', key, true);
  byId('phone-exit').addEventListener('click', close);
  Array.prototype.forEach.call(document.querySelectorAll('[data-phone-open]'), function (button) {
    button.addEventListener('click', open);
  });

  root.SonarisKVPhoneMode = { open: open, close: close, isOpen: isOpen };
})(typeof globalThis !== 'undefined' ? globalThis : this);
