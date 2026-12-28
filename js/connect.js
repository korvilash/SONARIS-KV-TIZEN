// Receptor de TV. La cola, el audio y las letras pertenecen al reproductor local.
(function (root) {
  'use strict';
  var stop = function () {};

  function start(api, status) {
    stop();
    var listen = root.SonarisListen;
    var player = root.SonarisKVPlayer;
    var id = 'tv-' + Array.prototype.join.call(root.crypto.getRandomValues(new Uint32Array(4)), '-');
    var timer, closed, move, pending, received, starting, offset;
    var valid = listen.connectSession();
    var receipts = [];
    var failures = 0;

    stop = function () { closed = true; clearTimeout(timer); };
    function schedule(delay, text) {
      if (closed) return;
      if (text && status.textContent !== text) status.textContent = text;
      timer = setTimeout(poll, delay);
    }
    function locked() { return player.isPlaybackLocked() || Boolean(document.hidden); }
    function apply(command) {
      if (locked()) return;
      var action = command.action;
      if (action === 'queue') {
        var order = JSON.parse(command.data);
        if (!Array.isArray(order.tracks) || !Number.isInteger(order.index) || !order.tracks[order.index] ||
            order.tracks.some(function (t) { return !t || typeof t.id !== 'string' || !t.id; })) return;
        var tracks = order.tracks.map(player.connectTrack);
        if (order.random === true) player.playShuffledQueue(tracks, api);
        else player.playQueue(tracks, api, order.index);
        received = { key: order.key, event: player.connectEvent() };
      } else if (action === 'edit') {
        var edit = JSON.parse(command.data);
        if (!edit || typeof edit.key !== 'string' || edit.key.length > 95) return;
        receipts.push((player.editQueue(edit, api) ? '' : '!') + edit.key);
        receipts = receipts.slice(-16);
      } else if (action === 'volume') player.connectLevel(command.position);
      else if (action === 'mute') player.connectMute(Boolean(command.position));
      else if (command.event && command.event === player.connectEvent()) {
        if (action === 'next') player.next();
        if (action === 'previous') player.previous();
        if (action === 'seek') player.seekToPosition(command.position);
        if (action === 'shuffle') player.setShuffle(Boolean(command.position));
        if (action === 'repeat') player.cycleRepeat();
        if ((action === 'play' || action === 'pause') &&
            player.getPlaybackState().isPlaying !== (action === 'play')) player.toggle();
      }
    }

    function transfer(response) {
      var last = move;
      move = response.move;
      function source(key) { return response.devices.filter(function (d) { return d.id === key; })[0]; }
      if (last && (!move || last.id !== move.id) && starting) {
        if (!last.accepted) apply({ action: 'pause', event: last.event });
        player.connectFinish(last.event, last.accepted ? source(last.source) : null);
        starting = null;
      }
      if (!move || locked()) return;
      function send(action) { pending = { action: action, move: move.id }; }
      if (move.source === id) {
        if (move.accepted) {
          apply({ action: 'pause', event: move.event });
          if (!player.connectProgress().pending) send('cancel');
        } else if (!move.ready) {
          var snapshot = player.connectSnapshot();
          var data = JSON.stringify(snapshot);
          if (!snapshot || snapshot.event !== move.event || data.length > 512000 ||
              new Blob([JSON.stringify(data)]).size > 1000000) return send('cancel');
          send('offer');
          pending.data = data;
        }
      } else if (!move.accepted && move.target === id) {
        if (starting) {
          if (player.connectEvent() !== move.event || Date.now() - starting > 12000) send('cancel');
          else if (player.connectProgress().audible) send('accept');
        } else if (response.data) {
          var origin = source(move.source);
          var offer = JSON.parse(response.data);
          if (!origin || offer.event !== move.event || origin.event !== move.event) return send('cancel');
          var at = origin.position + (origin.playing ? Math.min(origin.age, 2) : 0);
          offer.active = origin.active;
          offer.listened = origin.listened;
          offer.scrobbled = origin.scrobbled;
          if ((origin.duration && at >= origin.duration) || !player.connectStart(offer, api, at, true)) return send('cancel');
          starting = Date.now();
        }
      }
    }

    function poll() {
      if (closed) return;
      if (!valid()) return start(api, status);
      if (!listen.isConfigured()) return schedule(4000, 'Connect · Revisa Listen');
      var state = player.getPlaybackState();
      var progress = player.connectProgress();
      var track = player.getCurrentTrack() || {};
      var event = player.connectEvent() || '';
      var modes = player.connectModes();
      var queue = player.queueState();
      var request = locked() ? {} : pending || {};
      pending = null;
      function label(value, size) { return Array.from(String(value || '')).slice(0, size).join(''); }
      Object.assign(request, {
        id: id, platform: 'Tizen', controls: 2, locked: locked(), event: event,
        playing: state.isPlaying, position: state.positionSeconds || 0, duration: state.durationSeconds || 0,
        title: label(track.title, 160), artist: label(track.artist, 160), cover: label(track.coverArt, 512),
        active: progress.active, listened: progress.listened, scrobbled: progress.scrobbled,
        revision: queue.revision, count: queue.count, receipts: receipts,
        volume: player.connectVolume(), muted: modes.muted || !player.connectVolume(),
        repeat: modes.repeat, shuffle: modes.shuffle, received: starting && move ? move.id : '',
        ack: received && received.event === event && progress.audible ? received.key : ''
      });
      if (Number.isInteger(offset) && !locked()) {
        request.preview = { offset: offset, rows: JSON.stringify(player.queuePreview(offset)) };
      }
      listen.connect(request).then(function (response) {
        if (closed || !valid()) return schedule(0);
        failures = 0;
        offset = response.previewOffset;
        response.commands.forEach(apply);
        transfer(response);
        schedule(move || response.commands.length || Number.isInteger(offset) ? 250 :
          response.controlled ? 600 : state.isPlaying ? 1500 : 3500,
          response.controlled ? 'Connect · Control remoto' : 'Sonaris Connect');
      }).catch(function () {
        schedule(Math.min(30000, 2000 * Math.pow(2, failures++)), 'Connect · Sin conexión');
      });
    }
    poll();
  }
  root.SonarisTVConnect = { start: start, stop: function () { stop(); } };
})(window);
