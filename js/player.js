(function (root) {
  'use strict';

  var audio = document.createElement('audio');
  audio.preload = 'none';
  var bar = document.getElementById('player-bar');
  var title = document.getElementById('player-title');
  var artist = document.getElementById('player-artist');
  var album = document.getElementById('player-album');
  var fullArtist = document.getElementById('full-player-artist');
  var fullAlbum = document.getElementById('full-player-album');
  var message = document.getElementById('playback-message');
  var playButton = document.getElementById('play-toggle');
  var previousButton = document.getElementById('previous-track');
  var nextButton = document.getElementById('next-track');
  var shuffleButton = document.getElementById('shuffle-toggle');
  var repeatButton = document.getElementById('repeat-toggle');
  var queueButton = document.getElementById('queue-open');
  var fullPlayerButton = document.getElementById('full-player-open');
  var cover = document.getElementById('player-cover');
  var seekBar = document.getElementById('seek-bar');
  var timeLabel = document.getElementById('playback-time');
  var elapsedLabel = document.getElementById('elapsed-time');
  var fullCover = document.getElementById('full-player-cover');
  var fullPlayButton = document.getElementById('full-toggle');
  var fullSeekBar = document.getElementById('full-seek');
  var repeatOneMark = document.getElementById('repeat-one-mark');
  var lyricsContent = document.getElementById('lyrics-content');
  var transcodeButton = document.getElementById('transcode-button');
  var lyricsService = root.SonarisKVLyrics ? root.SonarisKVLyrics.create() : null;
  var playbackMessageTimer = null;
  var PLAYBACK_MESSAGE_DURATION_MS = 4500;
  var currentTrack = null;
  var queue = [];
  var queueIndex = -1;
  var originalQueue = [];
  var currentQueueEntry = null;
  var pendingQueue = [];
  var previousQueueEntries = [];
  var playedQueueEntries = [];
  var removedQueueEntries = [];
  var queueEntryId = 0;
  var shuffle = false;
  var repeat = 'off';
  var activeSeekBar = null;
  var playbackLocked = false;
  var synchronizedPlayback = null;
  var positionSeconds = 0;
  var queueListener = null;
  var playbackListener = null;
  var playStateListener = null;
  var lyricsListener = null;
  var contextHandler = null;
  var recentTracks = [];
  var currentApi = null;
  var loaded = false;
  var fallbackUsed = false;
  var nowPlayingSent = false;
  var trackFinished = false;
  var scrobbled = false;
  var scrobblePending = false;
  var nextScrobbleAttempt = 0;
  var trackStartedAt = 0;
  var playbackGeneration = 0;
  // Lo que quiere el usuario (sonar o pausa) y si la carga actual ya llegó a sonar.
  var wantsPlay = true;
  var started = false;
  var listenedSeconds = 0;
  var lastObservedPosition = null;
  var pausedPosition = null;
  var lastObservedAt = 0;
  var trackHadSeek = false;
  var listenEventId = null;
  // Listen guarda totales acumulados. Navidrome mantiene su reloj y umbral propios.
  var activeSeconds = 0;
  var activePosition = null;
  var activeAt = 0;
  var savedSeconds = 0;
  var listenRetryAfter = 0;
  var currentLyrics = null;
  var lyricsStatus = 'empty';
  var plainLyrics = '';
  var lyricNodes = [];
  var activeLyricIndex = -1;

  function setMessage(text) {
    if (playbackMessageTimer !== null) {
      root.clearTimeout(playbackMessageTimer);
      playbackMessageTimer = null;
    }
    message.textContent = text || '';
    message.hidden = !text;
    if (!text) return;
    playbackMessageTimer = root.setTimeout(function () {
      playbackMessageTimer = null;
      message.textContent = '';
      message.hidden = true;
    }, PLAYBACK_MESSAGE_DURATION_MS);
  }
  function setPlayButton(isPlaying) {
    [playButton, fullPlayButton].forEach(function (button) {
      button.setAttribute('data-playing', String(Boolean(isPlaying)));
      button.setAttribute('aria-label', isPlaying ? 'Pausar' : 'Reproducir');
      button.setAttribute('title', isPlaying ? 'Pausar' : 'Reproducir');
    });
    if (playStateListener) playStateListener(Boolean(isPlaying));
  }

  function getDuration() {
    if (loaded && isFinite(audio.duration)) return audio.duration;
    return Math.max(0, Number(currentTrack && currentTrack.duration) || 0);
  }

  function showSeekPreview(value) {
    var fraction = Math.max(0, Math.min(1000, Number(value) || 0)) / 1000;
    var duration = getDuration();
    var previewPosition = duration * fraction;
    seekBar.value = String(Math.round(fraction * 1000));
    fullSeekBar.value = seekBar.value;
    seekBar.style.setProperty('--seek-progress', fraction * 100 + '%');
    fullSeekBar.style.setProperty('--seek-progress', fraction * 100 + '%');
    elapsedLabel.textContent = clock(previewPosition);
    document.getElementById('full-elapsed').textContent = clock(previewPosition);
    timeLabel.textContent = clock(duration);
  }

  function bindSeekBar(control) {
    ['pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function (eventName) {
      control.addEventListener(eventName, function () {
        activeSeekBar = control;
        control._seekStartValue = control.value;
      });
    });
    control.addEventListener('input', function () {
      activeSeekBar = control;
      showSeekPreview(control.value);
    });
    control.addEventListener('change', function () {
      if (activeSeekBar !== control) return;
      seek(control.value);
      activeSeekBar = null;
      showSeekPreview(control.value);
    });
    ['pointerup', 'mouseup', 'touchend', 'touchcancel'].forEach(function (eventName) {
      control.addEventListener(eventName, function () {
        if (activeSeekBar !== control) return;
        if (String(control.value) !== String(control._seekStartValue)) {
          seek(control.value);
          showSeekPreview(control.value);
        } else {
          updateProgress(positionSeconds, getDuration());
        }
        activeSeekBar = null;
      });
    });
  }

  function paintBarArt(source) {
    if (!bar || !bar.style || typeof bar.style.setProperty !== 'function') return;
    bar.style.setProperty('--player-art',
      source ? 'url("' + String(source).replace(/"/g, '%22') + '")' : 'none');
  }

  function setCoverImage(image, id, size) {
    image._coverGeneration = (image._coverGeneration || 0) + 1;
    var generation = image._coverGeneration;
    var refreshed = false;
    image.hidden = false;
    image.classList.remove('cover-fallback');
    if (image === cover) paintBarArt('');
    image.onload = function () {
      if (generation !== image._coverGeneration) return;
      image.classList.remove('cover-fallback');
      if (image === cover) paintBarArt(image.src);
    };
    image.onerror = function () {
      if (generation !== image._coverGeneration) return;
      if (id && currentApi && typeof currentApi.coverUrl === 'function' && !refreshed) {
        refreshed = true;
        image.src = currentApi.coverUrl(id, size, true);
        return;
      }
      image.onerror = null;
      image.removeAttribute('src');
      image.classList.add('cover-fallback');
    };
    if (id && currentApi) {
      image.src = currentApi.coverUrl(id, size);
    } else {
      image.removeAttribute('src');
      image.classList.add('cover-fallback');
    }
  }

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(seconds / 60) + ':' + ('0' + (seconds % 60)).slice(-2);
  }

  // Un stream sin tamaño conocido anuncia duración infinita: vale la de la biblioteca.
  function knownDuration(duration) {
    return duration > 0 && isFinite(duration) ? duration : getDuration();
  }

  function updateProgress(position, duration) {
    position = Math.max(0, Number(position) || 0);
    duration = knownDuration(duration);
    positionSeconds = position;
    accumulatePlayedSeconds(position);
    if (!activeSeekBar) {
      seekBar.value = duration ? Math.round((position / duration) * 1000) : 0;
      fullSeekBar.value = seekBar.value;
      seekBar.style.setProperty('--seek-progress', (duration ? position / duration * 100 : 0) + '%');
      fullSeekBar.style.setProperty('--seek-progress', (duration ? position / duration * 100 : 0) + '%');
      elapsedLabel.textContent = clock(position);
      document.getElementById('full-elapsed').textContent = clock(position);
      document.getElementById('full-duration').textContent = clock(duration);
      timeLabel.textContent = clock(duration);
    }
    updateActiveLyric(position);
    maybeScrobble(position, duration, false);
  }

  function updateActiveLyric(position) {
    if (!currentLyrics || !currentLyrics.lines.length) return;
    var index = root.SonarisKVLyrics.activeLine(currentLyrics.lines, position);
    if (index === activeLyricIndex) return;
    if (activeLyricIndex >= 0 && lyricNodes[activeLyricIndex]) {
      lyricNodes[activeLyricIndex].className = 'lyrics-line';
    }
    activeLyricIndex = index;
    notifyLyrics();
    if (index < 0 || !lyricNodes[index]) return;
    var active = lyricNodes[index];
    active.className = 'lyrics-line is-current';
    lyricsContent.scrollTop = Math.max(0, active.offsetTop - lyricsContent.offsetTop -
      lyricsContent.clientHeight / 3);
  }

  function loadLyrics(track, generation) {
    currentLyrics = null;
    plainLyrics = '';
    lyricNodes = [];
    activeLyricIndex = -1;
    lyricsStatus = track ? 'loading' : 'empty';
    lyricsContent.textContent = track ? 'Buscando letras automáticamente…' : '';
    notifyLyrics();
    if (!track) return;
    if (!lyricsService) {
      lyricsStatus = 'unavailable';
      lyricsContent.textContent = 'Las letras no están disponibles en esta versión.';
      notifyLyrics();
      return;
    }
    lyricsService.get(track, currentApi).then(function (result) {
      if (generation !== playbackGeneration || currentTrack !== track) return;
      lyricsContent.textContent = '';
      if (result.instrumental) {
        lyricsStatus = 'instrumental';
        lyricsContent.textContent = 'Canción instrumental.';
        notifyLyrics();
        return;
      }
      var lines = root.SonarisKVLyrics.parseLrc(result.syncedLyrics);
      if (lines.length) {
        currentLyrics = { lines: lines };
        lyricsStatus = 'synced';
        lines.forEach(function (line) {
          var element = document.createElement('span');
          element.className = 'lyrics-line';
          element.textContent = line.text || '\u00a0';
          lyricsContent.appendChild(element);
          lyricNodes.push(element);
        });
        notifyLyrics();
        updateActiveLyric(positionSeconds);
      } else if (result.plainLyrics) {
        lyricsStatus = 'plain';
        plainLyrics = result.plainLyrics;
        lyricsContent.textContent = result.plainLyrics;
        notifyLyrics();
      } else if (result.unavailableSources && result.unavailableSources.length) {
        lyricsStatus = 'unavailable';
        lyricsContent.textContent = 'No se pudieron consultar todas las fuentes de letras.';
        notifyLyrics();
      } else {
        lyricsStatus = 'unavailable';
        lyricsContent.textContent = 'No hay letras disponibles para esta canción.';
        notifyLyrics();
      }
    }).catch(function () {
      if (generation === playbackGeneration && currentTrack === track) {
        lyricsStatus = 'unavailable';
        lyricsContent.textContent = 'No se pudieron obtener las letras en este momento.';
        notifyLyrics();
      }
    });
  }

  function maybeScrobble(position, duration, completed) {
    if (!currentTrack) return;
    duration = knownDuration(duration);
    if (completed && trackStartedAt) countListenTime(position);
    submitListenScrobble(duration, completed);
    if (completed && !trackHadSeek && duration > 0) listenedSeconds = Math.max(listenedSeconds, duration);
    if (duration <= 0 || listenedSeconds < Math.min(duration / 2, 240)) return;

    if (connectWaiting || scrobbled || scrobblePending || Date.now() < nextScrobbleAttempt) return;

    var trackId = currentTrack.id;
    var generation = playbackGeneration;
    scrobblePending = true;
    nextScrobbleAttempt = Date.now() + 30000;
    currentApi.scrobble(trackId, trackStartedAt || Date.now(), true).then(function () {
      if (generation !== playbackGeneration) return;
      scrobbled = true;
      setMessage('Escucha registrada en Navidrome');
    }).catch(function (error) {
      if (generation !== playbackGeneration) return;
      setMessage('No se pudo registrar la escucha: ' + error.message);
    }).then(function () {
      if (generation === playbackGeneration) scrobblePending = false;
    });
  }

  function startPlaybackClock(position) {
    trackStartedAt = connectStartedAt || Date.now();
    connectStartedAt = 0;
    lastObservedPosition = Math.max(0, Number(position) || 0);
    lastObservedAt = trackStartedAt;
    activePosition = lastObservedPosition;
    activeAt = trackStartedAt;
    // Entrar a mitad de canción (Ritmo) no permite acreditarla entera al terminar.
    if (lastObservedPosition > 1) trackHadSeek = true;
  }

  function countListenTime(position) {
    var now = Date.now();
    if (activePosition !== null && trackStartedAt && isFinite(position)) {
      var delta = position - activePosition;
      // No contar saltos, el tiempo en pausa ni los cortes de red.
      if (delta > 0 && delta <= Math.max(1.25, (now - activeAt) / 1000 * 1.1 + 0.25)) {
        activeSeconds += delta;
      }
    }
    activePosition = position;
    activeAt = now;
  }

  function saveListenTime() {
    if (!currentTrack || !trackStartedAt) return;
    if (loaded && !audio.seeking && (!audio.paused || audio.ended)) countListenTime(audio.currentTime);
    submitListenScrobble(getDuration(), true);
  }

  function accumulatePlayedSeconds(position) {
    var now = Date.now();
    var playing = loaded && !audio.paused;
    if ((playing || audio.ended) && trackStartedAt) countListenTime(position);
    else activePosition = null;
    if (!playing || !trackStartedAt) {
      var previous = lastObservedPosition !== null ? lastObservedPosition : pausedPosition;
      if (previous !== null) {
        if (Math.abs(position - previous) > 3) trackHadSeek = true;
        pausedPosition = position;
      }
      lastObservedPosition = null;
      lastObservedAt = now;
      return;
    }

    pausedPosition = null;
    if (lastObservedPosition !== null) {
      var positionDelta = position - lastObservedPosition;
      var elapsed = Math.max(0, (now - lastObservedAt) / 1000);
      if (positionDelta > 0 && positionDelta <= Math.max(3, elapsed * 2.5)) {
        listenedSeconds += positionDelta;
      } else if (positionDelta < 0 || positionDelta > Math.max(3, elapsed * 2.5)) {
        trackHadSeek = true;
      }
    }
    lastObservedPosition = position;
    lastObservedAt = now;
  }

  function createEventId() {
    var bytes = new Uint8Array(16);
    var secureRandomAvailable = false;
    if (root.crypto && root.crypto.getRandomValues) {
      try {
        root.crypto.getRandomValues(bytes);
        secureRandomAvailable = true;
      } catch (error) {
        secureRandomAvailable = false;
      }
    }
    if (!secureRandomAvailable) {
      for (var index = 0; index < bytes.length; index += 1) {
        bytes[index] = Math.floor(Math.random() * 256);
      }
    }
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    var hex = Array.prototype.map.call(bytes, function (value) {
      return ('0' + value.toString(16)).slice(-2);
    }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) +
      '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  function submitListenScrobble(duration, flush) {
    // Más de 20 minutos no es una canción: Listen no la guarda.
    // No redondear 29,9 s hasta el umbral. Al cerrar sí conservar el último segundo.
    var seconds = Math.min(86400, flush && activeSeconds >= 30 ?
      Math.round(activeSeconds) : Math.floor(activeSeconds + 0.000001));
    if (!(duration > 0) || Math.round(duration) > 1200 || activeSeconds < 30 ||
        seconds <= savedSeconds || (!flush && savedSeconds && seconds < savedSeconds + 15) ||
        !root.SonarisListen || typeof root.SonarisListen.submit !== 'function') return;
    if (!flush && Date.now() < listenRetryAfter) return;
    var previous = savedSeconds;
    savedSeconds = seconds;
    var track = currentTrack;
    var generation = playbackGeneration;
    root.SonarisListen.submit({
      event_id: listenEventId,
      progress: true,
      track_id: String(track.id),
      title: track.title || 'Canción sin título',
      artist: track.artist || 'Artista desconocido',
      main_artist: track.artists && track.artists[0] && track.artists[0].name || null,
      album: track.album || '',
      artist_id: track.artistId ? String(track.artistId) : null,
      album_id: track.albumId ? String(track.albumId) : null,
      version: track.version || null,
      duration_seconds: Math.max(1, Math.round(duration)),
      listened_seconds: seconds,
      started_at: new Date(trackStartedAt || Date.now()).toISOString(),
      scrobbled_at: new Date().toISOString()
    }).then(function (status) {
      if (generation !== playbackGeneration) return;
      if (status && status.error && root.console && typeof root.console.warn === 'function') {
        root.console.warn('La escucha quedó pendiente de sincronización con Sonaris Listen.', status.error);
      }
    }).catch(function (error) {
      if (generation !== playbackGeneration || savedSeconds !== seconds) return;
      savedSeconds = previous;
      listenRetryAfter = Date.now() + 5000;
      setMessage('No se pudo guardar la escucha: ' + error.message);
    });
  }

  function reportNowPlaying() {
    if (!currentTrack || !currentApi || nowPlayingSent) return;
    nowPlayingSent = true;
    var generation = playbackGeneration;
    currentApi.scrobble(currentTrack.id, trackStartedAt || Date.now(), false).catch(function (error) {
      if (generation !== playbackGeneration) return;
      setMessage('Navidrome no pudo actualizar la reproducción: ' + error.message);
    });
  }

  function showPlaybackError(error) {
    if (error && error.name === 'AbortError') return;
    var detail = error && error.message ? error.message : String(error || 'Error desconocido');
    setMessage('No se pudo reproducir: ' + detail);
    transcodeButton.hidden = fallbackUsed;
  }

  var loadToken = 0;
  var loadWatchdog = null;
  var streamMode = '';
  var STREAM_START_TIMEOUT_MS = 12000;
  var TRANSCODES = {
    mp3: { format: 'mp3', maxBitRate: 320, estimateContentLength: 'true' },
    opus: { format: 'opus', maxBitRate: 192, estimateContentLength: 'true' }
  };

  function clearWatchdog() {
    if (loadWatchdog !== null) root.clearTimeout(loadWatchdog);
    loadWatchdog = null;
  }

  // Directo -> MP3 -> Opus. Devuelve false si ya no quedan alternativas.
  function retryWithCompatibility() {
    var next = streamMode === '' ? 'mp3' : streamMode === 'mp3' ? 'opus' : '';
    if (!next) return false;
    fallbackUsed = true;
    setMessage(next === 'mp3' ? 'Formato no admitido directamente; probando transcodificación MP3…' :
      'El MP3 no arrancó; probando transcodificación Opus…');
    loadAudio(next);
    return true;
  }

  // Una conversión en curso puede ignorar Range y devolver el audio desde cero.
  // Solo se consulta si hay un salto pendiente, nunca por el mero hecho de sonar.
  var SETTLE_POLL_MS = 1000;
  var SETTLE_TRIES = 90;
  var seekReady = true;
  var heldSeek = null;
  var resumeAt = null;
  var settleTimer = null;

  function stopSettling() {
    if (settleTimer !== null) root.clearTimeout(settleTimer);
    settleTimer = null;
    seekReady = true;
    heldSeek = null;
    resumeAt = null;
  }

  function transcodeAddress() {
    return currentApi.streamUrl(currentTrack.id, TRANSCODES[streamMode]);
  }

  // Solo con la conversión terminada responde a un rango (206).
  function acceptsRanges(url) {
    var controller = root.AbortController ? new root.AbortController() : null;
    return root.fetch(url, { headers: { Range: 'bytes=0-1' }, signal: controller ? controller.signal : undefined })
      .then(function (response) {
        var ready = response.status === 206;
        // Solo interesa el estado: sin cortar aquí se descargaría la canción entera.
        if (controller) controller.abort();
        return ready;
      });
  }

  function allowSeeking() {
    if (heldSeek === null || audio.ended) return;
    var target = heldSeek;
    heldSeek = null;
    if (syncRef && syncRef.playing) target = clampToTrack(hostPosition());
    audio.currentTime = target;
  }

  function reloadConverted(token) {
    var playing = !audio.paused;
    if (heldSeek === null) return;
    resumeAt = heldSeek;
    if (syncRef && syncRef.playing) resumeAt = clampToTrack(hostPosition());
    heldSeek = null;
    seekReady = true;
    audio.src = transcodeAddress();
    if (!playing) return;
    audio.play().catch(function (error) {
      if (token === loadToken) showPlaybackError(error);
    });
  }

  function canSeekTo(target) {
    var ranges = audio.seekable;
    if (!ranges) return false;
    for (var i = 0; i < ranges.length; i += 1) {
      if (target >= ranges.start(i) && target <= ranges.end(i)) return true;
    }
    return false;
  }

  function watchConversion(token, tries, failures) {
    if (token !== loadToken || heldSeek === null || audio.ended) return;
    if (canSeekTo(heldSeek)) return allowSeeking();
    function again(failed) {
      // Si no se puede averiguar, o no termina nunca, se salta como siempre.
      if (tries >= SETTLE_TRIES || failed >= 3) return allowSeeking();
      settleTimer = root.setTimeout(function () {
        settleTimer = null;
        watchConversion(token, tries + 1, failed);
      }, SETTLE_POLL_MS);
    }
    acceptsRanges(transcodeAddress()).then(function (ready) {
      if (token !== loadToken) return;
      if (heldSeek === null || audio.ended) return;
      if (canSeekTo(heldSeek)) return allowSeeking();
      if (!ready) return again(0);
      reloadConverted(token);
    }).catch(function () {
      if (token === loadToken) again(failures + 1);
    });
  }

  function jumpTo(target) {
    if (resumeAt !== null) resumeAt = target;
    else if (!seekReady) {
      var pending = heldSeek !== null;
      heldSeek = target;
      if (!pending) watchConversion(loadToken, 0, 0);
    } else {
      audio.currentTime = target;
      return;
    }
    // La barra y la letra marcan ya el punto pedido.
    updateProgress(target, getDuration());
  }

  // En Ritmo el audio se coloca en el punto del anfitrión en cuanto hay metadatos, antes de que
  // suene nada: empezar desde 0:00 y saltar después se oye como un tropiezo.
  var startPending = false;

  function applySyncStart() {
    if (!startPending) return;
    startPending = false;
    var target = syncRef ? hostPosition() : (synchronizedPlayback ? synchronizedPlayback.positionSeconds : 0);
    if (target > 0.3) jumpTo(target);
  }

  function loadAudio(mode) {
    loaded = true;
    startPending = Boolean(synchronizedPlayback);
    streamMode = mode === true ? 'mp3' : (mode || '');
    // Cada carga nueva (otra canción o el reintento transcodificado) cancela el
    // play() anterior: su rechazo no es un fallo real y no debe mostrarse.
    loadToken += 1;
    clearWatchdog();
    stopSettling();
    var token = loadToken;
    started = false;
    audio.src = currentApi.streamUrl(currentTrack.id, streamMode ? TRANSCODES[streamMode] : undefined);
    // En pausa no se pide audio ni se vigila el arranque: se cargará al dar a reproducir.
    if (!wantsPlay) {
      setPlayButton(false);
      setMessage('');
      return;
    }
    seekReady = !(streamMode && root.fetch);
    // Si el audio no llega a sonar (la TV a veces se queda esperando), se prueba el siguiente formato.
    loadWatchdog = root.setTimeout(function () {
      loadWatchdog = null;
      if (token !== loadToken) return;
      if (!retryWithCompatibility()) showPlaybackError(new Error('el servidor no envía audio'));
    }, STREAM_START_TIMEOUT_MS);
    audio.play().then(function () {
      if (token !== loadToken) return;
      started = true;
      clearWatchdog();
      if (synchronizedPlayback) {
        applySyncStart();
        if (!synchronizedPlayback.isPlaying) audio.pause();
      }
      startPlaybackClock(synchronizedPlayback ? synchronizedPlayback.positionSeconds : 0);
      reportNowPlaying();
      setPlayButton(!synchronizedPlayback || synchronizedPlayback.isPlaying);
      transcodeButton.hidden = true;
      setMessage('');
    }).catch(function (error) {
      if (token !== loadToken) return;
      showPlaybackError(error);
    });
  }

  function updateTrackDisplay(track) {
    var trackTitle = track.title || 'Canción sin título';
    title.textContent = trackTitle;
    title.setAttribute('aria-label', 'Abrir Canción actual: ' + trackTitle);
    cover.setAttribute('aria-label', 'Abrir Canción actual: ' + trackTitle);
    artist.textContent = track.artist || '';
    artist.hidden = !track.artist;
    artist.disabled = !track.artistId;
    album.textContent = track.album || '';
    album.hidden = !track.album;
    album.disabled = !track.albumId;
    fullArtist.textContent = track.artist || '';
    fullArtist.hidden = !track.artist;
    fullArtist.disabled = !track.artistId;
    fullAlbum.textContent = track.album || '';
    fullAlbum.hidden = !track.album;
    fullAlbum.disabled = !track.albumId;
    var coverArt = track.coverArt || track.albumId;
    setCoverImage(cover, coverArt, 160);
    setCoverImage(fullCover, coverArt, 700);
    document.getElementById('full-player-title').textContent = track.title || 'Canción sin título';
    lyricsContent.textContent = '';
  }

  function refreshQueueState() {
    queue = currentQueueEntry ? [currentQueueEntry.track] : [];
    pendingQueue.forEach(function (entry) { queue.push(entry.track); });
    queueIndex = currentQueueEntry ? 0 : -1;
  }

  function makeQueueEntries(tracks) {
    return (tracks || []).map(function (track, index) {
      return { id: ++queueEntryId, track: track, sourceIndex: index };
    });
  }

  function shuffleEntries(entries) {
    var shuffled = entries.slice();
    for (var index = shuffled.length - 1; index > 0; index -= 1) {
      var randomIndex = Math.floor(Math.random() * (index + 1));
      var value = shuffled[index];
      shuffled[index] = shuffled[randomIndex];
      shuffled[randomIndex] = value;
    }
    return shuffled;
  }

  function orderEntriesByTemplate(template, entries) {
    var remaining = entries.slice();
    var ordered = [];
    (template || []).forEach(function (entry) {
      for (var index = 0; index < remaining.length; index += 1) {
        if (remaining[index].id !== entry.id) continue;
        ordered.push(remaining.splice(index, 1)[0]);
        break;
      }
    });
    return ordered.concat(remaining);
  }

  function queueEntryIds(entries) {
    var ids = Object.create(null);
    (entries || []).forEach(function (entry) { ids[entry.id] = true; });
    return ids;
  }

  function rememberPlayed(entry) {
    if (!entry || playedQueueEntries.some(function (played) { return played.id === entry.id; })) return;
    playedQueueEntries.push(entry);
  }

  function collectPendingFromOriginal() {
    var candidates = pendingQueue.slice();
    var queuedIds = queueEntryIds(candidates);
    var playedIds = queueEntryIds(playedQueueEntries);
    var removedIds = queueEntryIds(removedQueueEntries);
    originalQueue.forEach(function (entry) {
      if (currentQueueEntry && entry.id === currentQueueEntry.id) return;
      if (queuedIds[entry.id] || playedIds[entry.id] || removedIds[entry.id]) return;
      candidates.push(entry);
      queuedIds[entry.id] = true;
    });
    return candidates;
  }

  function pendingInCollectionOrder() {
    var pending = collectPendingFromOriginal();
    var currentSourceIndex = currentQueueEntry ? currentQueueEntry.sourceIndex : null;
    if (currentSourceIndex === null || currentSourceIndex < 0) {
      return orderEntriesByTemplate(originalQueue, pending);
    }

    var wrapsPlaylist = repeat === 'all';
    pending = pending.filter(function (entry) {
      if (entry.sourceIndex === null) return true;
      return entry.sourceIndex > currentSourceIndex ||
        (wrapsPlaylist && entry.sourceIndex < currentSourceIndex);
    });
    var template = originalQueue.slice(currentSourceIndex + 1);
    if (wrapsPlaylist) template = template.concat(originalQueue.slice(0, currentSourceIndex));
    return orderEntriesByTemplate(template, pending);
  }

  function repeatCycleEntries() {
    var removedIds = queueEntryIds(removedQueueEntries);
    var entries;
    if (shuffle) {
      entries = previousQueueEntries.concat(currentQueueEntry ? [currentQueueEntry] : []);
    } else {
      entries = originalQueue.slice();
      var knownIds = queueEntryIds(entries);
      previousQueueEntries.concat(currentQueueEntry ? [currentQueueEntry] : []).forEach(function (entry) {
        if (entry.sourceIndex !== null || knownIds[entry.id]) return;
        entries.push(entry);
        knownIds[entry.id] = true;
      });
    }
    return entries.filter(function (entry) { return !removedIds[entry.id]; });
  }
  var queueRevision = 0;
  var connectWaiting = false;
  var connectStartedAt = 0;
  function notifyQueue() {
    queueRevision += 1;
    refreshQueueState();
    if (queueListener) queueListener(pendingQueue.map(function (entry) { return entry.track; }), -1);
  }

  function notifyPlayback() {
    if (playbackListener) playbackListener(currentTrack, recentTracks.slice());
  }

  function notifyLyrics() {
    if (!lyricsListener) return;
    lyricsListener({
      track: currentTrack,
      lines: currentLyrics ? currentLyrics.lines : [],
      activeIndex: activeLyricIndex,
      plainLyrics: plainLyrics,
      status: lyricsStatus
    });
  }

  function startTrack(track, compatibilityStream, syncState, paused) {
    // Sin sesión (aún no se ha reproducido nada o ya se desconectó) no hay de dónde pedir el audio.
    if (!track || !currentApi) return;
    saveListenTime();
    playbackGeneration += 1;
    currentTrack = track;
    // Tizen no reproduce bien el FLAC directo: se pide ya transcodificado.
    var lossless = /flac/i.test(String(track.suffix || track.contentType || ''));
    fallbackUsed = !!compatibilityStream || lossless;
    synchronizedPlayback = syncState || null;
    syncRef = syncState ? { position: syncState.positionSeconds, at: Date.now(), playing: syncState.isPlaying } : null;
    setSyncRate(1);
    nowPlayingSent = false;
    wantsPlay = !paused;
    trackFinished = false;
    scrobbled = false;
    scrobblePending = false;
    nextScrobbleAttempt = 0;
    trackStartedAt = 0;
    listenedSeconds = 0;
    lastObservedPosition = null;
    pausedPosition = null;
    lastObservedAt = 0;
    trackHadSeek = false;
    connectWaiting = Boolean(syncState && syncState.waitForSource);
    var relay = syncState && syncState.connect;
    connectStartedAt = relay && Number(relay.started) || 0;
    listenEventId = relay ? relay.event : createEventId();
    activeSeconds = 0;
    activePosition = null;
    savedSeconds = 0;
    if (relay) {
      activeSeconds = Number(relay.active) || 0;
      savedSeconds = Number(relay.saved) || 0;
      listenedSeconds = Number(relay.listened) || 0;
      scrobbled = Boolean(relay.scrobbled);
    }
    listenRetryAfter = 0;
    activeSeekBar = null;
    if (track.id && (!recentTracks.length || recentTracks[0].id !== track.id)) {
      recentTracks.unshift(track);
      if (recentTracks.length > 12) recentTracks.length = 12;
    }
    positionSeconds = 0;
    bar.hidden = false;
    seekBar.value = 0;
    fullSeekBar.value = 0;
    seekBar.style.setProperty('--seek-progress', '0%');
    fullSeekBar.style.setProperty('--seek-progress', '0%');
    timeLabel.textContent = clock(track.duration);
    elapsedLabel.textContent = '0:00';
    document.getElementById('full-elapsed').textContent = '0:00';
    document.getElementById('full-duration').textContent = clock(track.duration);
    transcodeButton.hidden = true;
    setMessage('Preparando reproducción…');
    // Dar prioridad al stream antes de pedir las dos portadas, la vista actual y la letra.
    loadAudio(fallbackUsed ? 'mp3' : '');
    updateTrackDisplay(track);
    notifyPlayback();
    loadLyrics(track, playbackGeneration);
  }

  function play(track, api, compatibilityStream) {
    if (playbackLocked || !api) return;
    currentApi = api;
    originalQueue = makeQueueEntries([track]);
    currentQueueEntry = originalQueue[0];
    pendingQueue = [];
    previousQueueEntries = [];
    playedQueueEntries = [currentQueueEntry];
    removedQueueEntries = [];
    notifyQueue();
    startTrack(track, compatibilityStream);
  }

  function playQueue(tracks, api, startIndex, shuffleFromBeginning) {
    if (playbackLocked || !api) return;
    currentApi = api;
    originalQueue = makeQueueEntries(tracks);
    if (!originalQueue.length) {
      currentQueueEntry = null;
      pendingQueue = [];
      previousQueueEntries = [];
      playedQueueEntries = [];
      removedQueueEntries = [];
      notifyQueue();
      return;
    }

    var requestedIndex = Math.max(0,
      Math.min(Math.floor(Number(startIndex) || 0), originalQueue.length - 1));
    var randomizedStart = Boolean(shuffleFromBeginning && shuffle);
    if (randomizedStart) {
      var firstRun = shuffleEntries(originalQueue);
      currentQueueEntry = firstRun[0];
      pendingQueue = firstRun.slice(1);
      previousQueueEntries = [];
    } else {
      currentQueueEntry = originalQueue[requestedIndex];
      previousQueueEntries = (shuffle || repeat === 'all') ? [] : originalQueue.slice(0, requestedIndex);
      pendingQueue = [];
    }
    playedQueueEntries = [currentQueueEntry];
    removedQueueEntries = [];
    if (!randomizedStart) {
      pendingQueue = shuffle ? shuffleEntries(originalQueue.filter(function (entry) {
        return entry.id !== currentQueueEntry.id;
      })) : pendingInCollectionOrder();
    }
    notifyQueue();
    startTrack(currentQueueEntry.track);
  }

  function playShuffledQueue(tracks, api) {
    if (playbackLocked || !api) return;
    shuffle = true;
    setShuffleButton(true);
    playQueue(tracks, api, 0, true);
  }

  function next(manual) {
    if (playbackLocked) return;
    if (repeat === 'one' && !manual && currentQueueEntry) {
      startTrack(currentQueueEntry.track);
      return;
    }
    if (pendingQueue.length) {
      if (currentQueueEntry) previousQueueEntries.push(currentQueueEntry);
      currentQueueEntry = pendingQueue.shift();
      rememberPlayed(currentQueueEntry);
      notifyQueue();
      startTrack(currentQueueEntry.track);
      return;
    }
    if (repeat === 'all') {
      var cycle = repeatCycleEntries();
      if (cycle.length) {
        currentQueueEntry = cycle[0];
        pendingQueue = cycle.slice(1);
        previousQueueEntries = [];
        playedQueueEntries = [currentQueueEntry];
        notifyQueue();
        startTrack(currentQueueEntry.track);
        return;
      }
    }
    pausePlayback();
    setMessage('Reproducción finalizada');
  }

  function previous() {
    if (playbackLocked) return;
    if (positionSeconds > 3) {
      seek(0);
      return;
    }
    if (previousQueueEntries.length) {
      var previousEntry = previousQueueEntries.pop();
      if (currentQueueEntry) pendingQueue.unshift(currentQueueEntry);
      currentQueueEntry = previousEntry;
      rememberPlayed(currentQueueEntry);
      notifyQueue();
      startTrack(currentQueueEntry.track);
      return;
    }
    if (repeat === 'all' && currentQueueEntry) {
      var cycle = repeatCycleEntries();
      if (cycle.length > 1) {
        currentQueueEntry = cycle[cycle.length - 1];
        pendingQueue = cycle.slice(0, -1);
        previousQueueEntries = [];
        playedQueueEntries = [currentQueueEntry];
        notifyQueue();
        startTrack(currentQueueEntry.track);
        return;
      }
    }
    if (!currentQueueEntry) {
      if (pendingQueue.length) {
        pendingQueue.unshift(pendingQueue.pop());
        notifyQueue();
      }
      return;
    }
    seek(0);
  }

  function finishTrack() {
    if (repeat === 'one' && currentQueueEntry) {
      startTrack(currentQueueEntry.track);
      return;
    }
    if (pendingQueue.length || repeat === 'all') {
      next(false);
      return;
    }
    trackFinished = true;
    setPlayButton(false);
    setMessage('Reproducción finalizada');
  }

  function addToQueue(track) {
    if (playbackLocked) return;
    pendingQueue.push({ id: ++queueEntryId, track: track, sourceIndex: null });
    notifyQueue();
  }

  function insertNext(track) {
    if (playbackLocked || !track) return;
    pendingQueue.unshift({ id: ++queueEntryId, track: track, sourceIndex: null });
    notifyQueue();
  }

  function removeFromQueue(index) {
    if (playbackLocked || index < 0 || index >= pendingQueue.length) return;
    var removedEntry = pendingQueue.splice(index, 1)[0];
    if (removedEntry.sourceIndex !== null) removedQueueEntries.push(removedEntry);
    notifyQueue();
  }

  function moveInQueue(from, to) {
    if (playbackLocked || from < 0 || from >= pendingQueue.length ||
        to < 0 || to >= pendingQueue.length || from === to) return;
    var moved = pendingQueue.splice(from, 1)[0];
    pendingQueue.splice(to, 0, moved);
    notifyQueue();
  }

  function setShuffle(enabled) {
    if (playbackLocked) return;
    var nextShuffle = Boolean(enabled);
    if (nextShuffle !== shuffle) {
      shuffle = nextShuffle;
      if (shuffle) {
        var playedIds = queueEntryIds(playedQueueEntries);
        previousQueueEntries = previousQueueEntries.filter(function (entry) { return playedIds[entry.id]; });
        pendingQueue = shuffleEntries(collectPendingFromOriginal());
      } else {
        pendingQueue = pendingInCollectionOrder();
        var played = queueEntryIds(playedQueueEntries);
        previousQueueEntries = previousQueueEntries.filter(function (entry) { return played[entry.id]; });
      }
      notifyQueue();
    }
    setShuffleButton(shuffle);
  }

  function setShuffleButton(enabled) {
    shuffleButton.classList[enabled ? 'add' : 'remove']('is-active');
    shuffleButton.setAttribute('aria-pressed', String(enabled));
    shuffleButton.setAttribute('aria-label', enabled ? 'Desactivar aleatorio' : 'Activar aleatorio');
    shuffleButton.setAttribute('title', enabled ? 'Desactivar aleatorio' : 'Activar aleatorio');
  }

  function cycleRepeat() {
    if (playbackLocked) return;
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    if (!shuffle) {
      pendingQueue = pendingInCollectionOrder();
      notifyQueue();
    }
    paintRepeat();
  }

  function paintRepeat() {
    repeatOneMark.hidden = repeat !== 'one';
    repeatButton.classList[repeat !== 'off' ? 'add' : 'remove']('is-active');
    repeatButton.setAttribute('aria-pressed', String(repeat !== 'off'));
    repeatButton.setAttribute('aria-label', repeat === 'one' ? 'Repetir canción' :
      repeat === 'all' ? 'Repetir playlist' : 'Repetición desactivada');
    repeatButton.setAttribute('title', repeat === 'one' ? 'Repetir canción' :
      repeat === 'all' ? 'Repetir playlist' : 'Repetición desactivada');
  }

  function pausePlayback() {
    wantsPlay = false;
    // Una carga a medias no debe arrancar sola al vencer su plazo.
    if (!started) clearWatchdog();
    audio.pause();
    setPlayButton(false);
  }

  function resumePlayback() {
    wantsPlay = true;
    if (!started) {
      loadAudio(streamMode);
      setPlayButton(true);
      return;
    }
    audio.play().then(function () { setPlayButton(true); }).catch(showPlaybackError);
  }

  function toggle() {
    if (playbackLocked) return;
    if (!currentTrack) return;
    if (audio.paused) resumePlayback();
    else pausePlayback();
  }

  function seek(value) {
    if (playbackLocked) return;
    trackHadSeek = true;
    activePosition = null;
    var fraction = Math.max(0, Math.min(1000, Number(value) || 0)) / 1000;
    // Un stream transcodificado puede no tener duración finita.
    var duration = resumeAt !== null ? getDuration() : audio.duration;
    if (isFinite(duration)) jumpTo(duration * fraction);
  }

  function seekToPosition(targetSeconds) {
    if (playbackLocked || !currentTrack) return;
    trackHadSeek = true;
    activePosition = null;
    targetSeconds = Math.max(0, Number(targetSeconds) || 0);
    var duration = resumeAt !== null ? getDuration() : audio.duration;
    if (loaded && isFinite(duration)) jumpTo(Math.min(targetSeconds, Math.max(0, duration - 1)));
  }

  function setPlaybackLocked(locked) {
    playbackLocked = Boolean(locked);
    if (!playbackLocked) endSync();
    [
      playButton, fullPlayButton, previousButton, nextButton, shuffleButton, repeatButton,
      document.getElementById('full-previous'), document.getElementById('full-next'),
      seekBar, fullSeekBar
    ].forEach(function (control) {
      control.disabled = playbackLocked;
    });
  }

  function setPlayingState(shouldPlay) {
    if (!currentTrack) return;
    if (loaded) {
      if (synchronizedPlayback) synchronizedPlayback.isPlaying = Boolean(shouldPlay);
      if (shouldPlay && audio.paused) resumePlayback();
      else if (!shouldPlay && (!audio.paused || !started)) pausePlayback();
    }
    setPlayButton(Boolean(shouldPlay));
  }

  // Seguimiento del anfitrión (Ritmo). En vez de saltar cada vez que hay diferencia, el invitado
  // acelera o frena un poco (como mucho un 8 %, sin cambiar el tono) hasta alcanzarlo, y solo
  // salta si la diferencia es grande. La posición del anfitrión se extrapola con el reloj local,
  // así se sigue corrigiendo entre una actualización de Listen y la siguiente.
  // La medición de la latencia tiene ruido (cientos de ms en datos móviles). Para no cambiar de
  // velocidad por cada vibración: zona muerta amplia, velocidades fijas, un tiempo mínimo entre
  // cambios y una referencia que filtra el ruido en vez de seguir cada muestra.
  var SYNC_START = 0.3;
  var SYNC_SETTLED = 0.08;
  var SYNC_RATE_SMALL = 0.04;
  var SYNC_RATE_BIG = 0.07;
  var SYNC_RATE_MIN_MS = 2000;
  var SYNC_SMOOTH = 0.5;
  var SYNC_ADOPT = 0.6;
  var lastRateChangeAt = 0;
  // Cambiar la velocidad se oye como cortes en algunos equipos: solo se corrige con saltos.
  var SYNC_USE_RATE = false;
  var SYNC_HARD = 2.5;
  var SYNC_HARD_COOLDOWN_MS = 8000;
  var SYNC_PAUSED_TOLERANCE = 0.3;
  var syncRef = null;
  var lastHardSeekAt = 0;

  function hostPosition() {
    return syncRef.position + (syncRef.playing ? (Date.now() - syncRef.at) / 1000 : 0);
  }

  function setSyncRate(rate) {
    if ((audio.playbackRate || 1) === rate) return;
    lastRateChangeAt = Date.now();
    try { audio.playbackRate = rate; } catch (error) { /* Sin cambio de velocidad en este navegador. */ }
  }

  // Nueva medida de la posición del anfitrión. Si solo difiere un poco de lo esperado es ruido de la
  // red: la referencia se acerca poco a poco. Si difiere mucho es un cambio real y se adopta entera.
  function updateSyncRef(position, playing) {
    if (syncRef && syncRef.playing && playing) {
      var gap = position - hostPosition();
      if (Math.abs(gap) <= SYNC_ADOPT) position = hostPosition() + gap * SYNC_SMOOTH;
    }
    syncRef = { position: position, at: Date.now(), playing: playing };
  }

  function endSync() {
    syncRef = null;
    setSyncRate(1);
  }

  function followHost() {
    if (!syncRef || !loaded || !currentTrack || resumeAt !== null) return;
    if (!syncRef.playing || audio.paused) {
      setSyncRate(1);
      return;
    }
    var drift = hostPosition() - audio.currentTime;
    var size = Math.abs(drift);
    if (size > SYNC_HARD) {
      setSyncRate(1);
      if (Date.now() - lastHardSeekAt > SYNC_HARD_COOLDOWN_MS && (audio.duration || resumeAt !== null)) {
        lastHardSeekAt = Date.now();
        trackHadSeek = true;
        jumpTo(clampToTrack(hostPosition()));
      }
      return;
    }
    if (!SYNC_USE_RATE) {
      setSyncRate(1);
      return;
    }
    var rate = audio.playbackRate || 1;
    var wanted = 1;
    if (rate === 1) {
      if (size >= SYNC_START) wanted = 1 + (drift > 0 ? 1 : -1) * (size > 1 ? SYNC_RATE_BIG : SYNC_RATE_SMALL);
    } else if (size > SYNC_SETTLED && (drift > 0) === (rate > 1)) {
      // Sigue corrigiendo hasta quedar casi igualado.
      wanted = 1 + (drift > 0 ? 1 : -1) * (size > 1 ? SYNC_RATE_BIG : SYNC_RATE_SMALL);
    }
    // Volver a la velocidad normal es inmediato; empezar o cambiar de ritmo espera un poco.
    if (wanted !== 1 && wanted !== rate && Date.now() - lastRateChangeAt < SYNC_RATE_MIN_MS) return;
    setSyncRate(wanted);
  }

  function clampToTrack(target) {
    var length = getDuration();
    return length ? Math.min(target, Math.max(0, length - 1)) : target;
  }

  function setSynchronizedQueue(tracks) {
    originalQueue = makeQueueEntries(tracks);
    currentQueueEntry = null;
    pendingQueue = originalQueue.slice();
    previousQueueEntries = [];
    playedQueueEntries = [];
    removedQueueEntries = [];
    notifyQueue();
  }

  function setSynchronizedPlayback(track, api, targetPositionSeconds, shouldPlay, upcomingTracks) {
    if (!track || !track.id) return;
    targetPositionSeconds = Math.max(0, Number(targetPositionSeconds) || 0);
    currentApi = api;
    var syncState = {
      positionSeconds: targetPositionSeconds,
      isPlaying: Boolean(shouldPlay)
    };
    var synchronizedQueue = [track].concat(upcomingTracks || []);
    function resetSynchronizedQueue() {
      originalQueue = makeQueueEntries(synchronizedQueue);
      currentQueueEntry = originalQueue[0];
      pendingQueue = originalQueue.slice(1);
      previousQueueEntries = [];
      playedQueueEntries = [currentQueueEntry];
      removedQueueEntries = [];
    }
    if (!currentTrack || currentTrack.id !== track.id) {
      resetSynchronizedQueue();
      notifyQueue();
      startTrack(track, false, syncState);
      return;
    }
    if (upcomingTracks) {
      resetSynchronizedQueue();
      notifyQueue();
    }
    updateSyncRef(targetPositionSeconds, Boolean(shouldPlay));
    var wasPlaying = loaded && !audio.paused;
    if (!shouldPlay) setPlayingState(false);
    // Parado, o a punto de reanudar, el salto no se oye: se coloca en el punto exacto antes de sonar.
    if ((!shouldPlay || !wasPlaying) && Math.abs(positionSeconds - targetPositionSeconds) > SYNC_PAUSED_TOLERANCE &&
        (audio.duration || resumeAt !== null)) {
      trackHadSeek = true;
      jumpTo(clampToTrack(targetPositionSeconds));
    }
    if (shouldPlay) setPlayingState(true);
    followHost();
  }

  function stop() {
    saveListenTime();
    playbackGeneration += 1;
    syncRef = null;
    setSyncRate(1);
    loadToken += 1;
    clearWatchdog();
    stopSettling();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    currentTrack = null;
    currentApi = null;
    synchronizedPlayback = null;
    recentTracks = [];
    loaded = false;
    scrobblePending = false;
    bar.hidden = true;
    setPlayButton(false);
    activeSeekBar = null;
    positionSeconds = 0;
    originalQueue = [];
    currentQueueEntry = null;
    pendingQueue = [];
    previousQueueEntries = [];
    playedQueueEntries = [];
    removedQueueEntries = [];
    queue = [];
    queueIndex = -1;
    updateTrackDisplay({});
    currentLyrics = null;
    lyricsStatus = 'empty';
    plainLyrics = '';
    lyricNodes = [];
    activeLyricIndex = -1;
    notifyPlayback();
    notifyLyrics();
    notifyQueue();
  }

  audio.addEventListener('timeupdate', function () {
    // Con un salto pendiente o recargando, la posición del audio aún no es la buena.
    if (loaded && heldSeek === null && resumeAt === null) updateProgress(audio.currentTime, audio.duration);
    followHost();
  });
  if (root.addEventListener) root.addEventListener('pagehide', saveListenTime);
  audio.addEventListener('pause', function () {
    saveListenTime();
    if (syncRef) setSyncRate(1);
  });
  audio.addEventListener('loadedmetadata', function () {
    if (resumeAt === null) {
      applySyncStart();
      return;
    }
    audio.currentTime = resumeAt;
    resumeAt = null;
  });
  audio.addEventListener('play', function () {
    // Dar a play tras acabar la última canción reanuda el mismo <audio> desde 0:00;
    // sin una pista nueva se reutilizaban el scrobble y el «now playing» ya enviados.
    if (trackFinished && currentTrack) startTrack(currentTrack, fallbackUsed);
  });
  audio.addEventListener('ended', function () {
    stopSettling();
    maybeScrobble(audio.currentTime, audio.duration, true);
    finishTrack();
  });
  audio.addEventListener('error', function () {
    if (!currentTrack || !loaded) return;
    var code = audio.error ? audio.error.code : 0;
    clearWatchdog();
    if ((code === 3 || code === 4) && retryWithCompatibility()) return;
    showPlaybackError(new Error('Error de audio ' + code +
      (audio.error && audio.error.message ? ' (' + audio.error.message + ')' : '')));
  });

  playButton.addEventListener('click', toggle);
  fullPlayButton.addEventListener('click', toggle);
  document.addEventListener('keydown', function (event) {
    if ((event.code !== 'Space' && event.key !== ' ' && event.keyCode !== 32) ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    var target = event.target;
    if (target && (target.isContentEditable ||
        (typeof target.closest === 'function' &&
          target.closest('input, textarea, select, button, a[href], [role="button"], [contenteditable="true"]')))) {
      return;
    }
    if (!currentTrack || playbackLocked) return;
    event.preventDefault();
    if (!event.repeat) toggle();
  });
  previousButton.addEventListener('click', previous);
  document.getElementById('full-previous').addEventListener('click', previous);
  nextButton.addEventListener('click', function () { next(true); });
  document.getElementById('full-next').addEventListener('click', function () { next(true); });
  shuffleButton.addEventListener('click', function () { setShuffle(!shuffle); });
  repeatButton.addEventListener('click', cycleRepeat);
  queueButton.addEventListener('click', function () {
    document.getElementById('queue-panel').hidden = !document.getElementById('queue-panel').hidden;
    if (!document.getElementById('queue-panel').hidden) document.getElementById('queue-close').focus();
  });
  document.getElementById('queue-close').addEventListener('click', function () {
    document.getElementById('queue-panel').hidden = true;
    queueButton.focus();
  });
  fullPlayerButton.addEventListener('click', function () {
    document.getElementById('full-player').hidden = false;
    document.getElementById('full-player-close').focus();
  });
  document.getElementById('full-player-close').addEventListener('click', function () {
    document.getElementById('full-player').hidden = true;
    fullPlayerButton.focus();
  });
  bindSeekBar(seekBar);
  bindSeekBar(fullSeekBar);
  [artist, fullArtist].forEach(function (button) {
    button.addEventListener('click', function () {
      if (contextHandler && currentTrack && currentTrack.artistId) {
        contextHandler('artist', currentTrack.artistId, currentTrack.artist);
      }
    });
  });
  [album, fullAlbum].forEach(function (button) {
    button.addEventListener('click', function () {
      if (contextHandler && currentTrack && currentTrack.albumId) {
        contextHandler('album', currentTrack.albumId, currentTrack.album);
      }
    });
  });
  transcodeButton.addEventListener('click', function () {
    if (!currentTrack) return;
    fallbackUsed = true;
    wantsPlay = true;
    setMessage('Solicitando transcodificación MP3…');
    loadAudio(true);
  });

  function queuePreview(offset) {
    return pendingQueue.slice(offset, offset + 25).map(function (entry) {
      return {
        cover: String(entry.track.coverArt || entry.track.albumId || '').slice(0, 256),
        title: Array.from(String(entry.track.title || 'Sin título')).slice(0, 180).join(''),
        artist: Array.from(String(entry.track.artist || '')).slice(0, 120).join('')
      };
    });
  }

  function editQueue(edit, client) {
    if (playbackLocked || !client) return false;
    if (edit.kind === 'append' || edit.kind === 'prepend') {
      if (!edit.track || typeof edit.track.id !== 'string' || !edit.track.id) return false;
      if (!currentTrack) currentApi = client;
      if (edit.kind === 'append') addToQueue(publicTrack(edit.track));
      else insertNext(publicTrack(edit.track));
      return true;
    }
    var index = edit.index;
    if (edit.revision !== queueRevision || !Number.isInteger(index) || index < 0 || index >= pendingQueue.length) return false;
    if (edit.kind === 'remove') removeFromQueue(index);
    else if (edit.kind === 'jump') {
      if (!currentTrack) currentApi = client;
      moveInQueue(index, 0);
      next(true);
    } else if (edit.kind === 'move' && Number.isInteger(edit.to) && edit.to >= 0 && edit.to < pendingQueue.length) {
      moveInQueue(index, edit.to);
    } else return false;
    return true;
  }

  function publicTrack(source) {
    var track = {};
    ['id', 'title', 'artist', 'artistId', 'album', 'albumId', 'coverArt', 'duration',
      'suffix', 'contentType', 'bitRate', 'year', 'genre', 'track', 'version'].forEach(function (field) {
      var value = source[field];
      if (typeof value === 'string' || typeof value === 'number') track[field] = value;
    });
    var artist = source.artists && source.artists[0];
    if (artist && typeof artist.name === 'string') track.artists = [{ name: artist.name }];
    return track;
  }

  // Índices compartidos para conservar duplicados, historial y orden al desactivar el aleatorio.
  function connectSnapshot() {
    if (!currentTrack || playbackLocked || !currentQueueEntry) return null;
    var entries = originalQueue.slice();
    var ids = Object.create(null);
    entries.forEach(function (entry, i) { ids[entry.id] = i; });
    function index(entry) {
      if (ids[entry.id] === undefined) {
        ids[entry.id] = entries.length;
        entries.push(entry);
      }
      return ids[entry.id];
    }
    var state = {
      original: originalQueue.length, current: index(currentQueueEntry),
      pending: pendingQueue.map(index), previous: previousQueueEntries.map(index),
      played: playedQueueEntries.map(index), removed: removedQueueEntries.map(index),
      shuffle: shuffle, repeat: repeat, event: listenEventId, active: activeSeconds,
      saved: savedSeconds, listened: listenedSeconds, scrobbled: scrobbled, started: trackStartedAt
    };
    state.tracks = entries.map(function (entry) { return publicTrack(entry.track); });
    return state;
  }

  function connectStart(state, api, position, waitForSource) {
    if (playbackLocked || !api || !state || !Array.isArray(state.tracks) || !state.event ||
        !Number.isInteger(state.original) || state.original < 0 || state.original > state.tracks.length ||
        state.tracks.some(function (track) { return !track || typeof track.id !== 'string' || !track.id; })) return false;
    var entries = makeQueueEntries(state.tracks.map(publicTrack));
    entries.slice(state.original).forEach(function (entry) { entry.sourceIndex = null; });
    function entryAt(i) {
      if (!Number.isInteger(i) || !entries[i]) throw new Error('Cola incompleta');
      return entries[i];
    }
    var current = entryAt(state.current);
    var lists = [state.pending, state.previous, state.played, state.removed].map(function (list) {
      return list.map(entryAt);
    });
    currentApi = api;
    currentQueueEntry = current;
    originalQueue = entries.slice(0, state.original);
    pendingQueue = lists[0];
    previousQueueEntries = lists[1];
    playedQueueEntries = lists[2];
    removedQueueEntries = lists[3];
    shuffle = Boolean(state.shuffle);
    repeat = state.repeat === 'all' || state.repeat === 'one' ? state.repeat : 'off';
    setShuffleButton(shuffle);
    paintRepeat();
    notifyQueue();
    var sync = { positionSeconds: position, isPlaying: true, createdAt: Date.now(), connect: state, waitForSource: waitForSource };
    startTrack(current.track, false, sync);
    syncRef = null;
    return true;
  }

  root.SonarisKVPlayer = {
    // Hasta recibir el último estado del origen, solo él envía el scrobble.
    connectFinish: function (event, source) {
      if (!connectWaiting || event !== listenEventId) return;
      connectWaiting = false;
      if (!source || source.event !== event || !currentTrack) return;
      activeSeconds = Math.max(activeSeconds, source.active);
      listenedSeconds = Math.max(listenedSeconds, source.listened);
      scrobbled = scrobbled || source.scrobbled;
      if (trackStartedAt) maybeScrobble(positionSeconds, getDuration(), false);
    },
    connectSnapshot: connectSnapshot,
    connectProgress: function () {
      return { active: activeSeconds, listened: listenedSeconds, scrobbled: scrobbled, pending: scrobblePending, audible: loaded && !audio.paused && !audio.ended && audio.currentTime > 0 };
    },
    connectStart: connectStart,
    connectEvent: function () { return currentTrack ? listenEventId : null; },
    queueState: function () { return { revision: queueRevision, count: pendingQueue.length }; },
    queuePreview: queuePreview,
    editQueue: editQueue,
    connectTrack: publicTrack,
    connectVolume: function () { return Math.round(audio.volume * 100); },
    connectLevel: function (level) {
      audio.volume = Math.max(0, Math.min(1, level / 100));
      audio.muted = false;
    },
    connectMute: function (muted) {
      if (!muted && !audio.volume) audio.volume = 0.5;
      audio.muted = muted;
    },
    connectModes: function () { return { shuffle: shuffle, repeat: repeat, muted: audio.muted }; },
    play: play,
    playQueue: playQueue,
    playShuffledQueue: playShuffledQueue,
    addToQueue: addToQueue,
    insertNext: insertNext,
    removeFromQueue: removeFromQueue,
    moveInQueue: moveInQueue,
    setShuffle: setShuffle,
    cycleRepeat: cycleRepeat,
    setQueueListener: function (listener) { queueListener = listener; notifyQueue(); },
    // Avisa al pausar o reanudar, para que la lista muestre si la canción marcada suena o está en pausa.
    setPlayStateListener: function (listener) { playStateListener = listener; },
    setPlaybackListener: function (listener) { playbackListener = listener; notifyPlayback(); },
    setLyricsListener: function (listener) { lyricsListener = listener; notifyLyrics(); },
    getLyricsState: function () {
      return {
        track: currentTrack,
        lines: currentLyrics ? currentLyrics.lines : [],
        activeIndex: activeLyricIndex,
        plainLyrics: plainLyrics,
        status: lyricsStatus
      };
    },
    setContextHandler: function (handler) { contextHandler = handler; },
    getQueue: function () { return { tracks: queue.slice(), index: queueIndex }; },
    getPlaybackState: function () {
      var isPlaying = loaded && !audio.paused && !audio.ended;
      return {
        isPlaying: isPlaying,
        positionSeconds: positionSeconds,
        durationSeconds: getDuration()
      };
    },
    setPlaybackLocked: setPlaybackLocked,
    setSynchronizedQueue: setSynchronizedQueue,
    setSynchronizedPlayback: setSynchronizedPlayback,
    isPlaybackLocked: function () { return playbackLocked; },
    getCurrentTrack: function () { return currentTrack; },
    next: function () { next(true); },
    previous: previous,
    toggle: toggle,
    seek: seek,
    seekToPosition: seekToPosition,
    stop: stop
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
