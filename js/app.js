(function () {
  'use strict';

  var connectForm = document.getElementById('connect-form');
  var connectView = document.getElementById('connect-view');
  var connectGallery = document.getElementById('connect-gallery');
  var socialProfileSetup = document.getElementById('social-profile-setup');
  var socialProfileForm = document.getElementById('social-profile-form');
  var socialProfileNickname = document.getElementById('social-profile-nickname');
  var socialProfileError = document.getElementById('social-profile-error');
  var socialProfileSubmit = document.getElementById('social-profile-submit');
  var socialProfileBack = document.getElementById('social-profile-back');
  var appShell = document.getElementById('app-shell');
  var connectGalleryGroups = Array.prototype.slice.call(
    connectGallery.querySelectorAll('.connect-gallery-group')
  );
  var connectGalleryBackdrops = Array.prototype.slice.call(
    connectGallery.querySelectorAll('.connect-gallery-backdrop')
  );
  var connectGalleryImages = Array.prototype.slice.call(
    connectGallery.querySelectorAll('.connect-gallery-image')
  );
  var connectGalleryProgress = Array.prototype.slice.call(
    connectGallery.querySelectorAll('.connect-gallery-progress span')
  );
  var passwordInput = document.getElementById('password');
  var passwordToggle = document.getElementById('password-toggle');
  var serverInput = document.getElementById('server-url');
  var usernameInput = document.getElementById('username');
  var rememberSessionButton = document.getElementById('remember-session');
  var connectError = document.getElementById('connect-error');
  var rememberedLogin = SonarisLoginStorage.read();
  var isRestoringSession = false;
  var libraryView = document.getElementById('library-view');
  var status = document.getElementById('connection-status');
  var message = document.getElementById('library-message');
  var items = document.getElementById('library-items');
  var title = document.getElementById('library-title');
  var libraryHeading = document.querySelector('.library-heading');
  var backButton = document.getElementById('back-button');
  var detailHeader = document.getElementById('detail-header');
  var createPlaylistButton = document.getElementById('create-playlist');
  var api = null;
  var currentUserIsAdmin = false;
  var ritmo = null;
  var social = null;
  var ritmoSnapshot = { active: false, role: 'none', error: '' };
  var socialSnapshot = { ready: false, hasProfile: false, users: [], error: '' };
  var socialSearchQuery = '';
  var ritmoSearch = { query: '', songs: [], message: '' };
  var ritmoTrackCache = Object.create(null);
  var activeSection = 'home';
  var activePlaylist = null;
  var pickerTrack = null;
  var editingPlaylist = null;
  var pendingDeletePlaylist = null;
  var returnPlaylistId = null;
  var currentRoute = { type: 'section', section: 'home' };
  var routeHistory = [];
  var navigationGeneration = 0;
  var codes = window.SonarisCode;
  if (codes) codes.init({
    mode: 'tv',
    api: function () { return api; },
    route: function () { return navigationGeneration; }
  });

  var lastNonOverlayFocus = null;
  var localWelcomeGalleryItems = [];
  var welcomeGalleryItems = [];
  var welcomeGalleryOrder = [];
  var welcomeGalleryOrderIndex = 0;
  var welcomeGalleryActiveLayer = -1;
  var welcomeGalleryCurrentKeys = [];
  var welcomeGalleryGeneration = 0;
  var welcomeGalleryTimer = null;
  var homeFeatureTimer = null;
  var carouselId = 0;
  var carouselUpdates = [];
  var nowPlayingNodes = null;
  var nowPlayingTrackId = null;
  var NOW_PLAYING_LYRIC_WINDOW = 7;
  var appToastTimer = null;
  var playlistRemovalPending = false;
  // Canción de la cola «levantada» para moverla con el mando.
  var liftedSong = null;
  var movingQueueRow = false;
  var playlistsView = SonarisPlaylistsView.create({ items: document.getElementById('library-items') });
  var searchInput = document.getElementById('search-query');
  var searchView = SonarisSearchView.create({
    items: items,
    getApi: function () { return api; },
    setCover: setCover,
    setMessage: setMessage,
    openArtist: function (artist) { openArtist(artist); },
    openAlbum: function (album) { openAlbum(album); },
    playSong: function (song, control) { queueTracksOrSuggest([song], 0, true, control); },
    queueSong: playTrackNext,
    onEmptied: function () { searchInput.focus(); }
  });
  var sectionMemory = SonarisSectionMemory.create();
  var libraryContent = document.querySelector('.library-content');
  var lastPressed = null;
  var pressedGeneration = 0;
  var pendingSpot = null;
  var listenView = SonarisListenView.create({
    items: items,
    title: title,
    clearItems: clearItems,
    setMessage: setMessage,
    navigation: function () { return navigationGeneration; },
    covers: function (decorative) { return randomCovers(decorative); },
    artwork: function (kind, item) { return rankingArtwork(kind, item); },
    streamUrl: function (id) { return api.streamUrl(id); },
    pausePlayer: function () { return pauseForStories(); },
    userName: function () { return api ? api.username : ''; },
    resolveTracks: function (tracks) { return resolveExternalTracks(tracks); },
    playlistApi: function () { return api; },
    extraSongs: function () {
      return api.getRandomSongs().then(function (songs) { return songs.map(function (song) { return song.id; }); });
    },
    albumSong: function (album) { return wrappedAlbumSong(album); },
    artistSong: function (artist, skip) { return wrappedArtistSong(artist, skip); },
    coverUrl: function (kind, item, size) {
      return rankingMatch(kind, item).then(function (match) {
        return match && match.coverArt ? api.coverUrl(match.coverArt, size || 600) : null;
      });
    }
  });
  // Las historias del Wrapped traen su música: se pausa la cola y se devuelve
  // cómo retomarla. false = no se puede tocar el audio (invitado de Ritmo).
  function pauseForStories() {
    if (SonarisKVPlayer.isPlaybackLocked()) return false;
    if (!SonarisKVPlayer.getPlaybackState().isPlaying) return null;
    SonarisKVPlayer.toggle();
    return function () {
      if (!SonarisKVPlayer.getPlaybackState().isPlaying) SonarisKVPlayer.toggle();
    };
  }
  // Las escuchas de otras apps pueden llegar sin ID de Navidrome: se busca la canción.
  function resolveExternalTracks(tracks) {
    return Promise.all(tracks.map(function (track) {
      if (String(track.track_id).indexOf('externo:') !== 0) return null;
      return api.search(track.title + ' ' + track.artist).then(function (found) {
        var song = found.song.filter(function (entry) {
          return entry.title === track.title && entry.artist === track.artist;
        })[0];
        if (song) track.track_id = song.id;
      }).catch(function () { /* Sin ID solo falta la música de esa historia. */ });
    }));
  }
  // Portada de un puesto de Listen, buscada por nombre en Navidrome.
  var artworkSearches = {};
  function rankingMatch(kind, item) {
    if (!api) return Promise.resolve(null);
    var name = kind === 'tracks' ? item.title : item.name;
    var text = kind === 'artists' ? name : name + ' ' + item.artist;
    var key = api.serverUrl + '\n' + text;
    artworkSearches[key] = artworkSearches[key] || api.search(text);
    return artworkSearches[key].then(function (found) {
      var list = kind === 'tracks' ? found.song : kind === 'albums' ? found.album : found.artist;
      var wanted = SonarisPlaylistsView.fold(name);
      var match = list.filter(function (entry) {
        return kind === 'tracks' && entry.id === item.track_id;
      })[0] || list.filter(function (entry) {
        return SonarisPlaylistsView.fold(entry.title && kind === 'tracks' ? entry.title : entry.name) === wanted;
      })[0];
      return match || null;
    });
  }

  function wrappedAlbumSong(album) {
    return rankingMatch('albums', album).then(function (match) {
      return match ? api.getAlbum(match.id) : { song: [] };
    }).then(function (found) {
      var song = found.song[Math.floor(Math.random() * found.song.length)];
      return song ? song.id : '';
    });
  }

  function wrappedArtistSong(artist, skip) {
    var wanted = SonarisPlaylistsView.fold(artist.name);
    return api.search(artist.name).then(function (found) {
      var own = found.song.filter(function (song) {
        var main = song.artists && song.artists[0] && song.artists[0].name;
        return (SonarisPlaylistsView.fold(main || '') === wanted ||
          SonarisPlaylistsView.fold(song.artist || '') === wanted) && skip.indexOf(song.id) < 0;
      });
      var song = own[Math.floor(Math.random() * own.length)];
      return song ? song.id : '';
    });
  }

  function rankingArtwork(kind, item) {
    return rankingMatch(kind, item).then(function (match) {
      if (!match || !(match.coverArt || match.artistImageUrl)) return null;
      var image = document.createElement('img');
      setCover(image, match.coverArt, 300, kind === 'artists' ? match.artistImageUrl : null);
      return image;
    }, function (error) {
      delete artworkSearches[key];
      throw error;
    });
  }
  // Portadas al azar para la pantalla de Wrapped bloqueado.
  function randomCovers(decorative) {
    var client = api;
    if (decorative) {
      return client.getAlbumList('random', 96).then(function (albums) {
        if (client !== api) return [];
        return albums.map(function (album) {
          return { name: album.name, coverArt: album.coverArt, url: function () {
            return client === api ? client.coverUrl(album.coverArt, 300) : null;
          } };
        });
      });
    }
    return api.getAlbumList('random').then(function (albums) {
      return albums.filter(function (album) { return album.coverArt; }).slice(0, 28).map(function (album) {
        var image = document.createElement('img');
        image.className = 'wrapped-wall-cover';
        setCover(image, album.coverArt, 300);
        return image;
      });
    });
  }

  function createIcon(name, className) {
    var image = document.createElement('img');
    image.className = 'ui-icon' + (className ? ' ' + className : '');
    image.src = 'assets/icons/' + name + '.svg?v=3';
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    return image;
  }
  function setIcon(element, name, className) {
    element.textContent = '';
    if (element.tagName === 'BUTTON') element.classList.add('icon-only');
    element.appendChild(createIcon(name, className));
  }
  function setIconText(element, name, label, className) {
    setIcon(element, name, className);
    if (element.tagName === 'BUTTON') element.classList.remove('icon-only');
    element.appendChild(document.createTextNode(' ' + label));
  }

  function setStatus(text) {
    status.textContent = text;
    status.dataset.state = /^Conectado/.test(text) ? 'connected' :
      /Conectando|Preparando/.test(text) ? 'connecting' : 'offline';
  }
  function plural(count, one, many) {
    return count + ' ' + (Number(count) === 1 ? one : many);
  }

  function setMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
  }
  // En «Canción actual» la barra del reproductor lleva todos los controles; en el
  // resto de secciones solo informa (sin botones ni foco).
  function setNowPlayingMode(on) {
    items.classList.toggle('is-now-playing', on);
    var bar = document.getElementById('player-bar');
    if (!bar) return;
    bar.classList.toggle('is-full-controls', on);
    if (on) bar.removeAttribute('inert');
    else bar.setAttribute('inert', '');
  }
  function showToast(text) {
    var toast = document.getElementById('app-toast');
    if (!toast) return;
    if (appToastTimer !== null) window.clearTimeout(appToastTimer);
    toast.textContent = text;
    toast.hidden = false;
    toast.classList.remove('is-visible');
    window.requestAnimationFrame(function () { toast.classList.add('is-visible'); });
    appToastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
      appToastTimer = null;
      window.setTimeout(function () { toast.hidden = true; }, 220);
    }, 4200);
  }
  function isRitmoGuest() {
    return Boolean(ritmo && ritmo.getSnapshot().active && ritmo.getSnapshot().role === 'guest');
  }
  function getVisiblePlaylists() {
    return api.getPlaylists().then(function (playlists) {
      return playlists.filter(function (playlist) {
        return !SonarisKVSocial.isInternalPlaylist(playlist.name);
      });
    });
  }
  function getOwnedPlaylists() {
    return api.getPlaylistsForUser(api.username).then(function (playlists) {
      return playlists.filter(function (playlist) {
        return !SonarisKVSocial.isInternalPlaylist(playlist.name);
      });
    });
  }
  function isOwnedPlaylist(playlist) {
    return Boolean(playlist && typeof playlist.owner === 'string' && api &&
      playlist.owner.toLowerCase() === String(api.username || '').toLowerCase());
  }
  function getCommunityPlaylists() {
    return api.getPlaylists().then(function (playlists) {
      var currentUsername = String(api.username || '').toLowerCase();
      return playlists.filter(function (playlist) {
        return playlist && typeof playlist.id === 'string' && playlist.id &&
          typeof playlist.name === 'string' && playlist.name.trim() &&
          typeof playlist.owner === 'string' &&
          playlist.owner.toLowerCase() !== currentUsername &&
          (currentUserIsAdmin || playlist.public === true) &&
          !SonarisKVSocial.isInternalPlaylist(playlist.name);
      });
    });
  }
  function queueTracksOrSuggest(tracks, index, selectedOnly, control) {
    if (!isRitmoGuest()) {
      SonarisKVPlayer.playQueue(tracks, api, index);
      return;
    }
    var suggestions = selectedOnly ? [tracks[index]] : tracks.slice(index);
    if (!suggestions[0]) {
      setMessage('No hay canciones disponibles para sugerir.');
      return;
    }
    if (suggestions.length !== 1) {
      setMessage('En Ritmo, sugiere las canciones una a una desde sus filas.');
      return;
    }
    if (control && control.disabled) return;
    if (control) control.disabled = true;
    var queueMode = ritmo.getSnapshot().queueMode || 'requests';
    ritmo.suggestTrack(suggestions[0].id).then(function () {
      setMessage('');
      showToast(queueMode === 'open' ?
        'Canción añadida a la cola compartida' : 'Canción solicitada');
    }).catch(function (error) {
      setMessage(error.message);
    }).then(function () {
      if (control) control.disabled = false;
    });
  }
  function refreshRitmoTrackActions() {
    var guest = isRitmoGuest();
    Array.prototype.forEach.call(document.querySelectorAll('.track-row'), function (row) {
      var play = row.querySelector('.track-title-link');
      if (play) {
        var queueMode = ritmoSnapshot.queueMode || 'requests';
        play.setAttribute('aria-label', (guest ?
          (queueMode === 'open' ? 'Añadir a la cola ' : 'Solicitar canción ') : 'Reproducir ') +
          (play.textContent || 'canción'));
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll('#queue-items .queue-row button'), function (button) {
      button.disabled = guest;
    });
  }
  function handleRitmoChange(snapshot) {
    ritmoSnapshot = snapshot || { active: false, role: 'none', error: '' };
    if (!ritmoSnapshot.active) ritmoSearch = { query: '', songs: [], message: '' };
    updateRitmoBadge();
    refreshRitmoTrackActions();
    if (isTyping()) return;
    if (activeSection === 'ritmo' && currentRoute.type === 'section' &&
        currentRoute.section === 'ritmo') renderRitmo(ritmoSnapshot);
  }
  function isTyping() {
    return Boolean(window.SonarisTv && window.SonarisTv.isEditing());
  }
  // Lo que cambió mientras se escribía se dibuja al cerrar el teclado.
  document.addEventListener('sonaris:field-closed', function () {
    window.setTimeout(function () {
      if (isTyping() || currentRoute.type !== 'section') return;
      if (activeSection === 'social' && socialSignature(socialSnapshot) !== socialRendered) {
        renderSocial(socialSnapshot);
      }
    }, 0);
  });
  function updateRitmoBadge() {
    var tab = document.querySelector('.tab[data-section="ritmo"]');
    if (!tab) return;
    var pending = (ritmoSnapshot.invites || []).length;
    if (pending) tab.setAttribute('data-badge', String(pending));
    else tab.removeAttribute('data-badge');
  }

  function formatClock(value) {
    var seconds = Math.max(0, Math.floor(Number(value) || 0));
    return Math.floor(seconds / 60) + ':' + ('0' + (seconds % 60)).slice(-2);
  }

  // Anfitrión e invitados reproducen en local: la barra sigue a este reproductor.
  function updateRitmoProgress() {
    var bar = items.querySelector('.ritmo-progress');
    if (!bar) return;
    var playback = SonarisKVPlayer.getPlaybackState() || {};
    var track = SonarisKVPlayer.getCurrentTrack();
    var duration = Number(playback.durationSeconds) || Number(track && track.duration) || 0;
    var position = Number(playback.positionSeconds) || 0;
    bar.querySelector('.ritmo-progress-fill').style.width =
      (duration ? Math.min(100, position / duration * 100) : 0) + '%';
    bar.querySelector('.ritmo-progress-time').textContent =
      duration ? formatClock(position) + ' / ' + formatClock(duration) : '';
  }
  window.setInterval(updateRitmoProgress, 1000);

  var socialRendered = '';

  // Aviso en la pestaña cuando hay solicitudes de amistad por responder.
  function updateSocialBadge() {
    var tab = document.querySelector('.tab[data-section="social"]');
    if (!tab) return;
    var pending = (socialSnapshot.users || []).filter(function (user) { return user.incomingRequest; }).length;
    if (pending) tab.setAttribute('data-badge', String(pending));
    else tab.removeAttribute('data-badge');
  }

  // lastSeen cambia cada pocos segundos aunque nada visible cambie.
  function socialSignature(snapshot) {
    return JSON.stringify(snapshot, function (key, value) { return key === 'lastSeen' ? undefined : value; });
  }

  function handleSocialChange(snapshot) {
    socialSnapshot = snapshot || { ready: false, hasProfile: false, users: [], error: '' };
    updateSocialBadge();
    if (isTyping()) return;
    if (activeSection === 'social' && currentRoute.type === 'section' &&
        currentRoute.section === 'social' &&
        socialSignature(socialSnapshot) !== socialRendered) renderSocial(socialSnapshot);
    else if (activeSection === 'ritmo' && currentRoute.type === 'section' &&
        currentRoute.section === 'ritmo' && ritmoSnapshot.role === 'host') {
      renderRitmo(ritmoSnapshot);
    }
  }
  function finishRestoring() {
    document.documentElement.classList.remove('is-restoring');
  }
  function enterConnectedLibrary(storageError) {
    finishRestoring();
    socialProfileSetup.hidden = true;
    connectForm.hidden = false;
    connectView.hidden = true;
    libraryView.hidden = false;
    appShell.classList.remove('is-connect-screen');
    setStatus('Conectado · ' + new URL(api.serverUrl).host +
      (storageError ? ' · No se guardó la sesión' : ''));
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.classList.toggle('is-active', tab.dataset.section === 'home');
    });
    var homeTab = document.querySelector('.tab[data-section="home"]');
    if (homeTab) homeTab.focus();
    loadSection('home');
  }
  function isRememberSessionEnabled() {
    return rememberSessionButton.getAttribute('aria-pressed') === 'true';
  }
  function setRememberSessionEnabled(enabled) {
    rememberSessionButton.setAttribute('aria-pressed', String(enabled));
  }
  function applyLoginCredentials(credentials) {
    serverInput.value = credentials.serverUrl;
    usernameInput.value = credentials.username;
    passwordInput.value = '';
  }
  function logLoginStorageError(error) {
    if (error && window.console && typeof window.console.warn === 'function') {
      window.console.warn('No se pudo acceder al almacenamiento local de inicio de sesión.', error);
    }
  }
  function clearItems() {
    items.textContent = '';
    carouselUpdates = carouselUpdates.filter(function (update) {
      return document.documentElement.contains(update.row);
    });
  }
  function contentTarget(target) { return target || items; }
  function formatDuration(seconds) {
    seconds = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(seconds / 60) + ':' + ('0' + (seconds % 60)).slice(-2);
  }
  function setCover(image, id, size, sourceUrl, fallbackId) {
    var coverIds = [];
    if (id) coverIds.push(String(id));
    if (fallbackId && coverIds.indexOf(String(fallbackId)) === -1) {
      coverIds.push(String(fallbackId));
    }
    var coverIndex = 0;
    var refreshed = false;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.hidden = false;
    image.classList.remove('cover-fallback');
    image.onload = function () { image.classList.remove('cover-fallback'); };
    image.onerror = function () {
      if (coverIndex < coverIds.length && api && typeof api.coverUrl === 'function' && !refreshed) {
        refreshed = true;
        image.src = api.coverUrl(coverIds[coverIndex], size, true);
        return;
      }
      coverIndex += 1;
      refreshed = false;
      if (coverIndex < coverIds.length && api && typeof api.coverUrl === 'function') {
        image.src = api.coverUrl(coverIds[coverIndex], size);
        return;
      }
      image.onerror = null;
      image.removeAttribute('src');
      image.classList.add('cover-fallback');
    };
    if (sourceUrl) {
      image.src = sourceUrl;
    } else if (coverIds.length && api) {
      image.src = api.coverUrl(coverIds[0], size);
    } else {
      image.removeAttribute('src');
      image.classList.add('cover-fallback');
    }
  }
  function clearDetail() {
    detailHeader.textContent = '';
    detailHeader.hidden = true;
    libraryHeading.classList.remove('is-in-card');
  }

  function logWelcomeGalleryError(source, error) {
    if (window.console && typeof window.console.warn === 'function') {
      window.console.warn('No se pudieron cargar imágenes para la intro desde ' + source + '.', error);
    }
  }

  function stopWelcomeGallery(clearImages) {
    if (welcomeGalleryTimer) window.clearTimeout(welcomeGalleryTimer);
    welcomeGalleryTimer = null;
    welcomeGalleryGeneration += 1;
    connectGalleryImages.forEach(function (image) {
      image.onload = null;
      image.onerror = null;
      if (clearImages) {
        image.classList.remove('is-active');
        image.removeAttribute('src');
      }
    });
    connectGalleryBackdrops.forEach(function (image) {
      image.onload = null;
      image.onerror = null;
      if (clearImages) {
        image.classList.remove('is-loaded');
        image.removeAttribute('src');
      }
    });
    if (clearImages) {
      connectGallery.hidden = true;
      connectView.classList.remove('has-connect-gallery');
      connectGalleryProgress.forEach(function (progress) {
        progress.classList.remove('is-running');
      });
      welcomeGalleryItems = [];
      welcomeGalleryOrder = [];
      welcomeGalleryOrderIndex = 0;
      welcomeGalleryActiveLayer = -1;
      welcomeGalleryCurrentKeys = [];
      connectGalleryGroups.forEach(function (group) {
        group.classList.remove('is-active');
      });
    }
  }

  function shuffleWelcomeGallery(avoidKeys) {
    var shuffled = welcomeGalleryItems.slice();
    for (var index = shuffled.length - 1; index > 0; index -= 1) {
      var swapIndex = Math.floor(Math.random() * (index + 1));
      var item = shuffled[index];
      shuffled[index] = shuffled[swapIndex];
      shuffled[swapIndex] = item;
    }
    var avoid = {};
    (avoidKeys || []).forEach(function (key) { avoid[key] = true; });
    var preferred = shuffled.filter(function (candidate) { return !avoid[candidate.key]; });
    var recentlyShown = shuffled.filter(function (candidate) { return avoid[candidate.key]; });
    welcomeGalleryOrder = preferred.concat(recentlyShown);
    welcomeGalleryOrderIndex = 0;
  }

  // Con XMLHttpRequest: instalada en la TV la app se carga desde archivos, y
  // fetch no puede leerlos (el estado llega como 0).
  function readLocalJson(path) {
    return new Promise(function (resolve, reject) {
      var request = new window.XMLHttpRequest();
      request.open('GET', path);
      request.onload = function () {
        if (request.status && request.status !== 200) return reject(new Error('HTTP ' + request.status));
        try {
          resolve(JSON.parse(request.responseText));
        } catch (error) {
          reject(error);
        }
      };
      request.onerror = function () { reject(new Error('No se pudo leer ' + path)); };
      request.send();
    });
  }

  function loadLocalWelcomeGallery() {
    return readLocalJson('assets/login-gallery/manifest.json').then(function (manifest) {
      if (!manifest || !Array.isArray(manifest.images)) {
        throw new Error('El manifiesto local debe contener una lista "images".');
      }
      var seen = {};
      return manifest.images.map(function (filename) {
        if (typeof filename !== 'string') return null;
        filename = filename.trim();
        if (!filename || /[\/\\]/.test(filename) || filename === '.' || filename === '..' ||
            !/\.(jpe?g|png|webp)$/i.test(filename)) return null;
        var url = 'assets/login-gallery/' + encodeURIComponent(filename);
        if (seen[url]) return null;
        seen[url] = true;
        return { key: 'local:' + url, url: url };
      }).filter(Boolean);
    }).catch(function (error) {
      logWelcomeGalleryError('el manifiesto local', error);
      return [];
    });
  }

  function getWelcomeGalleryItems(activeApi) {
    function optionalRequest(request, source) {
      return request.catch(function (error) {
        logWelcomeGalleryError(source, error);
        return [];
      });
    }

    return Promise.all([
      optionalRequest(activeApi.getAlbumList('random'), 'Navidrome (álbumes)'),
      optionalRequest(activeApi.getArtists(), 'Navidrome (artistas)')
    ]).then(function (results) {
      var candidates = [];
      var seen = {};
      function addCandidate(id, sourceUrl) {
        if (!id && !sourceUrl) return;
        var key = sourceUrl ? 'url:' + sourceUrl : 'cover:' + id;
        if (seen[key]) return;
        seen[key] = true;
        candidates.push({
          key: key,
          url: sourceUrl || activeApi.coverUrl(id, 640)
        });
      }

      (results[0] || []).forEach(function (album) {
        addCandidate(album.coverArt || album.id, '');
      });
      var artists = [];
      (results[1] || []).forEach(function (group) {
        (group.artist || []).forEach(function (artist) {
          if (artist.artistImageUrl || artist.coverArt) artists.push(artist);
        });
      });
      sampleItems(artists, 12).forEach(function (artist) {
        addCandidate(artist.coverArt, artist.artistImageUrl || '');
      });
      return candidates;
    });
  }

  function startWelcomeGallery(candidates) {
    stopWelcomeGallery(true);
    welcomeGalleryItems = candidates.slice();
    shuffleWelcomeGallery([]);
    connectGalleryGroups.forEach(function (group) {
      group.classList.remove('is-active');
    });
    if (!welcomeGalleryOrder.length) return Promise.resolve(false);

    var generation = welcomeGalleryGeneration;
    return new Promise(function (resolve) {
      var firstFrameResolved = false;
      function showNextFrame() {
        if (generation !== welcomeGalleryGeneration) {
          if (!firstFrameResolved) resolve(false);
          return;
        }
        if (welcomeGalleryOrderIndex >= welcomeGalleryOrder.length) {
          shuffleWelcomeGallery(welcomeGalleryCurrentKeys);
        }
        var groupItems = welcomeGalleryOrder.slice(
          welcomeGalleryOrderIndex,
          welcomeGalleryOrderIndex + connectGalleryImages.length / connectGalleryGroups.length
        );
        welcomeGalleryOrderIndex += groupItems.length;
        if (!groupItems.length) {
          if (!firstFrameResolved) resolve(false);
          return;
        }
        var layer = welcomeGalleryActiveLayer === 0 ? 1 : 0;
        var group = connectGalleryGroups[layer];
        var backdrop = group.querySelector('.connect-gallery-backdrop');
        var images = Array.prototype.slice.call(group.querySelectorAll('.connect-gallery-image'));
        var completed = 0;
        var loadedItems = [];
        backdrop.classList.remove('is-loaded');
        backdrop.onload = null;
        backdrop.onerror = null;
        backdrop.removeAttribute('src');
        backdrop.onload = function () {
          if (generation === welcomeGalleryGeneration) backdrop.classList.add('is-loaded');
        };
        backdrop.onerror = function () {
          backdrop.onload = null;
          backdrop.onerror = null;
        };
        backdrop.src = groupItems[0].url;
        images.forEach(function (image) {
          image.hidden = true;
          image.onload = null;
          image.onerror = null;
          image.removeAttribute('src');
        });

        function discard(item) {
          welcomeGalleryItems = welcomeGalleryItems.filter(function (candidate) {
            return candidate.key !== item.key;
          });
          var removedBeforeCurrent = 0;
          welcomeGalleryOrder = welcomeGalleryOrder.filter(function (candidate, index) {
            if (candidate.key !== item.key) return true;
            if (index < welcomeGalleryOrderIndex) removedBeforeCurrent += 1;
            return false;
          });
          welcomeGalleryOrderIndex = Math.max(0, welcomeGalleryOrderIndex - removedBeforeCurrent);
        }

        function finishSlot(item, loaded) {
          completed += 1;
          if (loaded) loadedItems.push(item);
          if (completed !== groupItems.length) return;
          if (!loadedItems.length) {
            if (welcomeGalleryItems.length) showNextFrame();
            else if (!firstFrameResolved) resolve(false);
            return;
          }
          if (welcomeGalleryActiveLayer >= 0) {
            connectGalleryGroups[welcomeGalleryActiveLayer].classList.remove('is-active');
          }
          group.classList.add('is-active');
          connectGallery.hidden = false;
          connectView.classList.add('has-connect-gallery');
          welcomeGalleryActiveLayer = layer;
          welcomeGalleryCurrentKeys = loadedItems.map(function (item) { return item.key; });
          var progress = group.querySelector('.connect-gallery-progress span');
          progress.classList.remove('is-running');
          void progress.offsetWidth;
          progress.classList.add('is-running');
          if (!firstFrameResolved) {
            firstFrameResolved = true;
            resolve(true);
          }
          if (welcomeGalleryItems.length > loadedItems.length) {
            welcomeGalleryTimer = window.setTimeout(showNextFrame, 3000);
          }
        }

        groupItems.forEach(function (item, index) {
          var image = images[index];
          var frameHandled = false;
          image.onload = function () {
            if (generation !== welcomeGalleryGeneration || frameHandled) return;
            frameHandled = true;
            image.onload = null;
            image.onerror = null;
            image.hidden = false;
            finishSlot(item, true);
          };
          image.onerror = function () {
            if (generation !== welcomeGalleryGeneration || frameHandled) return;
            frameHandled = true;
            image.onload = null;
            image.onerror = null;
            discard(item);
            if (window.console && typeof window.console.warn === 'function') {
              window.console.warn('Se omitió una imagen de la galería que no se pudo cargar.');
            }
            finishSlot(item, false);
          };
          image.src = item.url;
          if (image.complete && image.naturalWidth) image.onload();
        });
      }
      showNextFrame();
    });
  }

  function albumCard(album, target, showReleaseDate) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'library-card';
    var image = document.createElement('img');
    image.className = 'cover';
    image.alt = '';
    image.loading = 'lazy';
    setCover(image, album.coverArt || album.id, 320, '', album.id);
    var name = document.createElement('span');
    name.className = 'card-title';
    name.textContent = album.name || 'Álbum sin título';
    var artist = document.createElement('span');
    artist.className = 'card-subtitle';
    artist.textContent = showReleaseDate ?
      SubsonicApi.albumReleaseDate(album) || album.artist || '' :
      album.artist || 'Artista desconocido';
    artist.hidden = !artist.textContent;
    button.appendChild(image);
    button.appendChild(name);
    button.appendChild(artist);
    button.addEventListener('click', function () { openAlbum(album); });
    contentTarget(target).appendChild(button);
  }

  function artistCard(artist, target) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'library-card artist-card';
    var image = document.createElement('img');
    image.className = 'artist-image';
    image.alt = '';
    image.loading = 'lazy';
    setCover(image, artist.coverArt, 300, artist.artistImageUrl);
    if (!artist.artistImageUrl && !artist.coverArt) {
      image.hidden = true;
      var placeholder = document.createElement('span');
      placeholder.className = 'artist-image-placeholder';
      placeholder.appendChild(createIcon('music-note'));
      button.appendChild(placeholder);
    }
    var name = document.createElement('span');
    name.className = 'card-title';
    name.textContent = artist.name || 'Artista sin nombre';
    var count = document.createElement('span');
    count.className = 'card-subtitle';
    count.textContent = artist.albumCount ? plural(artist.albumCount, 'álbum', 'álbumes') : 'Artista';
    if (!image.hidden) button.appendChild(image);
    button.appendChild(name);
    button.appendChild(count);
    button.addEventListener('click', function () { openArtist(artist); });
    contentTarget(target).appendChild(button);
  }

  function playTrackNext(track) {
    if (isRitmoGuest()) return;
    // Con el reproductor parado no hay cola a la vista: se reproduce ya.
    if (!SonarisKVPlayer.getCurrentTrack()) {
      SonarisKVPlayer.playQueue([track], api, 0);
      return;
    }
    SonarisKVPlayer.insertNext(track);
    showToast('Sonará a continuación: ' + (track.title || 'canción'));
  }

  // Barras de ecualizador: la canción que suena se reconoce de un vistazo (animadas al reproducir,
  // quietas en pausa).
  function equalizer() {
    var bars = document.createElement('span');
    bars.className = 'playing-eq';
    bars.setAttribute('aria-hidden', 'true');
    for (var index = 0; index < 3; index += 1) bars.appendChild(document.createElement('i'));
    return bars;
  }

  function markRow(row, isCurrent, isPlaying) {
    row.classList.toggle('is-playing', isCurrent);
    row.classList.toggle('is-paused', isCurrent && !isPlaying);
    if (isCurrent) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
    var indicator = row.querySelector('.playing-indicator');
    if (indicator) indicator.hidden = !isCurrent;
  }

  // Marca la canción que suena en todas las listas abiertas (álbum, playlist, búsqueda…).
  function markPlayingRows(isPlaying) {
    var current = SonarisKVPlayer.getCurrentTrack();
    var id = current && current.id !== undefined && current.id !== null ? String(current.id) : '';
    if (typeof isPlaying !== 'boolean') isPlaying = Boolean(SonarisKVPlayer.getPlaybackState().isPlaying);
    Array.prototype.forEach.call(document.querySelectorAll('.track-row'), function (row) {
      markRow(row, Boolean(id) && row.getAttribute('data-track-id') === id, isPlaying);
    });
  }

  function trackRow(track, fallbackArtist, contextTracks, index, playlist, target, fallbackArtistId, playAction) {
    var row = document.createElement('div');
    row.className = 'track-row' + (contextTracks ? ' playlist-track-row' : '');
    row.setAttribute('data-track-id', track.id || '');
    var currentTrack = SonarisKVPlayer.getCurrentTrack();
    var indicator = document.createElement('span');
    indicator.className = 'playing-indicator';
    indicator.appendChild(equalizer());
    row.appendChild(indicator);
    markRow(row, Boolean(currentTrack) && String(currentTrack.id) === String(track.id),
      Boolean(SonarisKVPlayer.getPlaybackState().isPlaying));
    var position = document.createElement('span');
    position.className = 'track-number';
    position.textContent = String(index === undefined ? '' : index + 1);
    row.appendChild(position);
    var image = document.createElement('img');
    image.className = 'track-cover';
    setCover(image, track.coverArt || track.albumId, 96);
    row.appendChild(image);
    var card = document.createElement('div');
    card.className = 'track-information';
    var name = document.createElement('button');
    name.type = 'button';
    name.className = 'card-title track-title-link';
    name.textContent = track.title || 'Canción sin título';
    name.setAttribute('aria-label', (isRitmoGuest() ? 'Sugerir ' : 'Reproducir ') +
      (track.title || 'canción'));
    var playSelectedTrack = function () {
      if (playAction) playAction();
      else queueTracksOrSuggest(contextTracks || [track], index || 0, true, name);
    };
    name.addEventListener('click', playSelectedTrack);
    card.appendChild(name);
    // Artista y álbum son solo texto: la tarjeta es un único control. Se llega a
    // ellos desde la barra del reproductor.
    var artistName = track.artist || fallbackArtist || '';
    var artistLink = document.createElement('span');
    artistLink.className = 'card-subtitle track-artist';
    artistLink.textContent = artistName;
    card.appendChild(artistLink);
    var albumName = track.album || '';
    if (albumName) {
      var albumLink = document.createElement('span');
      albumLink.className = 'track-album';
      albumLink.textContent = albumName;
      card.appendChild(albumLink);
    }
    row.appendChild(card);

    // En el título de la canción, OK la reproduce y mantener OK la pone la siguiente.
    name.setAttribute('data-long-press', '');
    name.addEventListener('sonaris:longpress', function () { playTrackNext(track); });

    if (codes) codes.add(row, 's', track);
    if (isOwnedPlaylist(playlist)) {
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'track-queue';
      setIcon(remove, 'remove');
      remove.setAttribute('aria-label', 'Quitar de la playlist: ' + (track.title || 'canción'));
      remove.addEventListener('click', function () {
        // Hasta que la lista se redibuja, los índices son los de antes: otra pulsación
        // quitaría la canción equivocada.
        if (playlistRemovalPending) return;
        playlistRemovalPending = true;
        var generation = navigationGeneration;
        api.updatePlaylist(playlist.id, { songIndexesToRemove: [index] })
          .then(function () {
            showToast('Quitada de la playlist: ' + (track.title || 'canción'));
            if (generation !== navigationGeneration) return;
            return refreshPlaylist(playlist.id, index);
          })
          .catch(showError)
          .then(function () { playlistRemovalPending = false; });
      });
      row.appendChild(remove);
    }

    if (track.duration) {
      var duration = document.createElement('span');
      duration.className = 'track-duration';
      duration.textContent = formatDuration(track.duration);
      row.appendChild(duration);
    }
    contentTarget(target).appendChild(row);
  }

  function homeFavoriteItem(name, coverId, target, play, label) {
    var item = document.createElement('div');
    item.className = 'home-favorite-item';
    var cover = document.createElement('img');
    cover.className = 'home-favorite-item-cover';
    setCover(cover, coverId, 160);
    var title = document.createElement('span');
    title.className = 'home-favorite-item-title';
    title.textContent = name;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'track-play home-favorite-play';
    setIcon(button, 'play');
    button.setAttribute('aria-label', label);
    button.addEventListener('click', play);
    item.appendChild(cover);
    item.appendChild(title);
    item.appendChild(button);
    target.appendChild(item);
  }

  function favoriteSongCard(track, tracks, index, target) {
    var name = track.title || 'Canción sin título';
    homeFavoriteItem(name, track.coverArt || track.albumId, target, function () {
      queueTracksOrSuggest(tracks, index, true);
    }, 'Reproducir ' + name);
  }

  function favoriteAlbumCard(album, target) {
    var name = album.name || 'Álbum sin título';
    homeFavoriteItem(name, album.coverArt || album.id, target, function () {
      api.getAlbum(album.id).then(function (details) {
        var tracks = details.song || details.entry || [];
        if (!Array.isArray(tracks)) tracks = tracks ? [tracks] : [];
        if (!tracks.length) {
          setMessage('Este álbum no contiene canciones.');
          return;
        }
        queueTracksOrSuggest(tracks, 0, false);
      }).catch(showError);
    }, 'Reproducir álbum ' + name);
  }

  function renderDetail(heading, imageId, description, actions, beforeHeading) {
    clearDetail();
    detailHeader.className = 'detail-header';
    var image = document.createElement('img');
    image.className = 'detail-cover';
    setCover(image, imageId, 500);
    var copy = document.createElement('div');
    copy.className = 'detail-copy';
    var label = document.createElement('p');
    label.className = 'eyebrow';
    label.textContent = heading;
    var text = document.createElement('p');
    text.className = 'detail-description';
    text.textContent = description || '';
    // En álbumes, listas y artistas el nombre va dentro de la tarjeta, no encima.
    var named = heading === 'ÁLBUM' || heading === 'PLAYLIST' || heading === 'ARTISTA';
    if (named) {
      var name = document.createElement('h2');
      name.className = 'detail-name';
      name.textContent = title.textContent;
      copy.appendChild(label);
      copy.appendChild(name);
      libraryHeading.classList.add('is-in-card');
    }
    (beforeHeading || []).forEach(function (action) { copy.appendChild(action); });
    if (!named) copy.appendChild(label);
    copy.appendChild(text);
    actions.forEach(function (action) { copy.appendChild(action); });
    detailHeader.appendChild(image);
    detailHeader.appendChild(copy);
    detailHeader.hidden = false;
  }

  function albumFavoriteButton(album) {
    var button = document.createElement('button');
    var starred = Boolean(album.starred);
    function update() {
      button.className = 'detail-action album-favorite' + (starred ? ' is-active' : '');
      setIconText(button, starred ? 'heart-filled' : 'heart',
        starred ? 'En favoritos' : 'Añadir a favoritos', 'button-icon');
      button.setAttribute('aria-pressed', String(starred));
    }
    button.type = 'button';
    update();
    button.addEventListener('click', function () {
      button.disabled = true;
      api.setAlbumStarred(album.id, !starred).then(function () {
        starred = !starred;
        album.starred = starred ? new Date().toISOString() : null;
        update();
        setMessage(starred ? 'Álbum añadido a favoritos' : 'Álbum quitado de favoritos');
      }).catch(showError).then(function () {
        button.disabled = false;
      });
    });
    return button;
  }

  function showTracks(album, playlist) {
    libraryHeading.hidden = false;
    libraryHeading.classList.remove('is-section');
    clearItems();
    items.classList.remove('is-home');
    items.classList.add('is-list');
    setNowPlayingMode(false);
    items.classList.remove('is-search-results');
    title.textContent = album.name || 'Canciones';
    backButton.hidden = false;
    var tracks = album.song || album.entry || [];
    if (!Array.isArray(tracks)) tracks = [tracks];
    var totalDuration = tracks.reduce(function (total, track) { return total + (Number(track.duration) || 0); }, 0);
    if (playlist) {
      activePlaylist = playlist;
      var playAll = document.createElement('button');
      playAll.type = 'button';
      playAll.className = 'primary-button detail-action';
      setIconText(playAll, 'play', 'Reproducir playlist', 'button-icon');
      playAll.disabled = !tracks.length;
      playAll.addEventListener('click', function () { queueTracksOrSuggest(tracks, 0, false); });
      var actions = [playAll];
      if (isOwnedPlaylist(playlist)) {
        var rename = document.createElement('button');
        rename.type = 'button';
        rename.className = 'detail-action';
        rename.textContent = 'Editar';
        rename.addEventListener('click', function () { renamePlaylist(playlist); });
        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'detail-action';
        remove.textContent = 'Eliminar playlist';
        remove.addEventListener('click', function () { deletePlaylist(playlist); });
        actions.push(rename, remove);
      }
      if (codes) codes.add(actions, 'p', playlist);
      renderDetail('PLAYLIST', playlist.coverArt || (tracks[0] && (tracks[0].coverArt || tracks[0].albumId)),
        (playlist.description || playlist.comment || '') + (playlist.description || playlist.comment ? ' · ' : '') +
        plural(tracks.length, 'canción', 'canciones') + ' · ' + formatDuration(totalDuration), actions);
    } else {
      var playAlbum = document.createElement('button');
      playAlbum.type = 'button';
      playAlbum.className = 'primary-button detail-action';
      setIconText(playAlbum, 'play', 'Reproducir álbum', 'button-icon');
      playAlbum.addEventListener('click', function () { queueTracksOrSuggest(tracks, 0, false); });
      var albumArtist = null;
      if (album.artistId) {
        albumArtist = document.createElement('button');
        albumArtist.type = 'button';
        albumArtist.className = 'context-inline-link album-artist-link';
        albumArtist.textContent = album.artist || 'Ver artista';
        albumArtist.addEventListener('click', function () {
          openArtist({ id: album.artistId, name: album.artist });
        });
      }
      renderDetail('ÁLBUM', album.coverArt || album.id,
        plural(tracks.length, 'canción', 'canciones') + ' · ' + formatDuration(totalDuration),
        album.id ? [playAlbum, albumFavoriteButton(album)] : [playAlbum],
        albumArtist ? [albumArtist] : []);
      if (codes) codes.add(detailHeader.querySelector('.detail-copy'), 'a', album);
    }
    setMessage(plural(tracks.length, 'canción', 'canciones') + ' · ' + formatDuration(totalDuration));
    tracks.forEach(function (track, index) {
      trackRow(track, album.artist, tracks, index, playlist, items, album.artistId);
    });
    if (!tracks.length) setMessage('Esta ' + (playlist ? 'playlist' : 'álbum') + ' no contiene canciones.');
    var firstAction = detailHeader.querySelector('.detail-action');
    if (firstAction) firstAction.focus();
    else if (!tracks.length) backButton.focus();
  }

  function openAlbum(album, pushHistory) {
    if (currentRoute.type === 'album' && currentRoute.album.id !== undefined &&
        String(currentRoute.album.id) === String(album.id)) return;
    stopHomeFeatureRotation();
    if (pushHistory !== false) routeHistory.push(currentRoute);
    currentRoute = { type: 'album', album: album };
    activePlaylist = null;
    var generation = ++navigationGeneration;
    setMessage('Cargando canciones…');
    return api.getAlbum(album.id).then(function (details) {
      if (generation === navigationGeneration) showTracks(details);
    }).catch(function (error) {
      if (generation !== navigationGeneration) return;
      if (pushHistory !== false) currentRoute = routeHistory.pop();
      showError(error);
    });
  }

  function openPlaylist(id, pushHistory) {
    stopHomeFeatureRotation();
    var openedFromList = currentRoute.type === 'section' && currentRoute.section === 'playlists';
    if (pushHistory !== false) routeHistory.push(currentRoute);
    currentRoute = { type: 'playlist', id: id };
    var generation = ++navigationGeneration;
    returnPlaylistId = openedFromList ? id : null;
    setMessage('Cargando canciones…');
    return api.getPlaylist(id).then(function (playlist) {
      if (generation !== navigationGeneration) return;
      showTracks(playlist, playlist);
    }).catch(function (error) {
      if (generation !== navigationGeneration) return;
      if (pushHistory !== false) currentRoute = routeHistory.pop();
      showError(error);
    });
  }

  // Vuelve a pintar la playlist abierta y deja el foco en el mismo puesto.
  function refreshPlaylist(id, removedIndex) {
    var returning = returnPlaylistId;
    var loading = openPlaylist(id, false);
    returnPlaylistId = returning;
    var generation = navigationGeneration;
    return loading.then(function () {
      if (generation !== navigationGeneration) return;
      var buttons = items.querySelectorAll('.track-row .track-queue');
      var target = buttons[Math.min(removedIndex, buttons.length - 1)];
      if (target) SonarisTv.focus(target);
    });
  }

  function showArtist(artist) {
    libraryHeading.hidden = false;
    libraryHeading.classList.remove('is-section');
    clearItems();
    items.classList.remove('is-home');
    items.classList.remove('is-list');
    setNowPlayingMode(false);
    items.classList.remove('is-search-results');
    title.textContent = artist.name || 'Artista';
    backButton.hidden = false;
    var albums = artist.album || [];
    var description = plural(albums.length, 'lanzamiento', 'lanzamientos');
    renderDetail('ARTISTA', artist.coverArt, description, []);
    if (codes) codes.add(detailHeader.querySelector('.detail-copy'), 'r', artist);
    if (!albums.length) {
      setMessage('No se encontraron lanzamientos para este artista.');
      return;
    }
    var discographyHeading = document.createElement('h2');
    discographyHeading.className = 'artist-discography-heading';
    discographyHeading.textContent = 'Discografía';
    items.appendChild(discographyHeading);

    var releases = SubsonicApi.groupArtistReleases(albums);
    function renderReleaseGroup(label, group) {
      if (!group.length) return;
      var heading = document.createElement('h3');
      heading.className = 'artist-release-heading';
      heading.textContent = label;
      items.appendChild(heading);
      group.forEach(function (album) { albumCard(album, items, true); });
    }
    renderReleaseGroup('Álbumes', releases.albums);
    renderReleaseGroup('EP', releases.eps);
    renderReleaseGroup('Singles', releases.singles);
    setMessage('Discografía · ' + plural(albums.length, 'lanzamiento', 'lanzamientos'));
    var firstAlbum = items.querySelector('.library-card');
    if (firstAlbum) firstAlbum.focus();
  }

  function updateArtistInfo(artist, info) {
    if (!info) return;
    var artistImage = detailHeader.querySelector('.detail-cover');
    if (info.artistImageUrl && artistImage) {
      setCover(artistImage, artist.coverArt, 500, info.artistImageUrl);
      artistImage.classList.add('artist-detail-image');
    }
    var biography = info.biography || '';
    var description = plural((artist.album || []).length, 'lanzamiento', 'lanzamientos');
    if (biography) description += ' · ' + biography;
    detailHeader.querySelector('.detail-description').textContent = description;
  }

  function openArtist(artist, pushHistory) {
    stopHomeFeatureRotation();
    if (pushHistory !== false) routeHistory.push(currentRoute);
    currentRoute = { type: 'artist', artist: artist };
    var generation = ++navigationGeneration;
    setMessage('Cargando discografía…');
    return api.getArtist(artist.id).then(function (details) {
      if (generation !== navigationGeneration) return;
      showArtist(details);
      api.getArtistInfo(artist.id).then(function (info) {
        if (generation === navigationGeneration) updateArtistInfo(details, info);
      }).catch(function () {
        if (generation === navigationGeneration) {
          setMessage('Discografía cargada. La información adicional no está disponible.');
        }
      });
    }).catch(function (error) {
      if (generation === navigationGeneration) showError(error);
    });
  }

  function navigateBack() {
    var route = routeHistory.pop();
    if (!route) {
      loadSection('home');
      return;
    }
    if (route.type === 'section') {
      document.querySelectorAll('.tab').forEach(function (tab) {
        tab.classList.toggle('is-active', tab.dataset.section === route.section);
      });
      currentRoute = route;
      loadSection(route.section, true);
    } else {
      openRoute(route);
    }
  }

  // Vuelve a pintar una vista de detalle sin tocar el historial.
  function openRoute(route) {
    if (route.type === 'album') return openAlbum(route.album, false);
    if (route.type === 'artist') return openArtist(route.artist, false);
    if (route.type === 'playlist') return openPlaylist(route.id, false);
    if (route.type === 'search') return search(route.query, false);
    return openGenre(route.genre, false);
  }

  function contentControls() {
    return Array.prototype.slice.call(libraryContent.querySelectorAll('button'));
  }

  function inView(element) {
    return Boolean(element) && (items.contains(element) || detailHeader.contains(element));
  }

  function notePressed(element) {
    lastPressed = element;
    pressedGeneration = navigationGeneration;
  }

  // Dónde se estaba: el control enfocado o, si se salió subiendo a las pestañas,
  // el último en el que se pulsó OK. La altura no sirve, porque al llegar a las
  // pestañas la página ya ha vuelto arriba.
  function currentSpot() {
    if (pendingSpot && pendingSpot.generation === navigationGeneration) return pendingSpot.spot;
    var element = document.activeElement;
    if (!inView(element)) element = pressedGeneration === navigationGeneration ? lastPressed : null;
    return inView(element) ? contentControls().indexOf(element) : -1;
  }

  // El foco solo se recupera si no se ha navegado a otro sitio entretanto.
  function restoreSpot(loading, spot) {
    var pending = { generation: navigationGeneration, spot: spot };
    pendingSpot = pending;
    loading.then(function () {
      if (pendingSpot !== pending) return;
      pendingSpot = null;
      if (pending.generation !== navigationGeneration || spot < 0 || SonarisTv.isEditing()) return;
      var target = contentControls()[spot];
      if (!target) return;
      SonarisTv.focus(target);
      notePressed(target);
    });
  }

  // Pulsar la sección en la que ya estás lleva a su portada. «Canción actual»
  // enseña siempre lo que suena.
  function showSection(section) {
    var saved = section === activeSection || section === 'now-playing' ?
      null : sectionMemory.take(section);
    // Con la caja vacía, OK en el buscador vuelve a enseñar las recientes.
    searchInput.value = '';
    loadSection(section, false, saved);
  }

  function playlistCard(playlist, target, compact, readOnly) {
    if (compact) {
      var shortcut = document.createElement('button');
      shortcut.type = 'button';
      shortcut.className = 'library-card playlist-shortcut';
      var shortcutCover = document.createElement('img');
      shortcutCover.className = 'cover';
      setCover(shortcutCover, playlist.coverArt, 300);
      var shortcutName = document.createElement('span');
      shortcutName.className = 'card-title';
      shortcutName.textContent = playlist.name || 'Playlist sin nombre';
      var shortcutCount = document.createElement('span');
      shortcutCount.className = 'card-subtitle';
      shortcutCount.textContent = plural(playlist.songCount || 0, 'canción', 'canciones');
      shortcut.appendChild(shortcutCover);
      shortcut.appendChild(shortcutName);
      shortcut.appendChild(shortcutCount);
      shortcut.addEventListener('click', function () { openPlaylist(playlist.id); });
      contentTarget(target).appendChild(shortcut);
      return;
    }
    var card = document.createElement('article');
    card.className = 'library-card playlist-card' + (readOnly ? ' playlist-card-readonly' : '');
    var image = document.createElement('img');
    image.className = 'cover';
    setCover(image, playlist.coverArt, 300);
    var open = document.createElement('button');
    open.type = 'button';
    open.className = 'playlist-open library-card';
    open.setAttribute('data-playlist-id', playlist.id);
    var name = document.createElement('span');
    name.className = 'card-title';
    name.textContent = playlist.name || 'Playlist sin nombre';
    var summary = document.createElement('span');
    summary.className = 'card-subtitle';
    summary.textContent = plural(playlist.songCount || 0, 'canción', 'canciones') +
      (readOnly && playlist.owner ? ' · ' + playlist.owner : '');
    open.appendChild(image);
    open.appendChild(name);
    open.appendChild(summary);
    open.addEventListener('click', function () { openPlaylist(playlist.id); });
    card.appendChild(open);
    var actions = document.createElement('div');
    actions.className = 'playlist-card-actions';
    function addAction(className, icon, label, run) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      setIcon(button, icon);
      button.title = label;
      button.setAttribute('aria-label', label + ' ' + (playlist.name || 'playlist'));
      button.addEventListener('click', run);
      actions.appendChild(button);
      return button;
    }
    var play = addAction('playlist-quick playlist-quick-play', 'play', 'Reproducir', function () {
      var generation = navigationGeneration;
      play.disabled = true;
      api.getPlaylist(playlist.id).then(function (full) {
        var tracks = [].concat(full.entry || full.song || []);
        // Si ya se cambió de vista, no arrancar música por sorpresa.
        if (generation === navigationGeneration && tracks.length) queueTracksOrSuggest(tracks, 0, false);
      }).catch(function (error) {
        showToast('No se pudo reproducir la playlist: ' + error.message);
      }).then(function () { play.disabled = false; });
    });
    play.disabled = !playlist.songCount;
    if (!readOnly && isOwnedPlaylist(playlist)) {
      addAction('playlist-manage playlist-quick', 'edit', 'Editar', function () { renamePlaylist(playlist); });
      addAction('playlist-manage playlist-quick', 'trash', 'Eliminar', function () { deletePlaylist(playlist); });
    }
    card.appendChild(actions);
    contentTarget(target).appendChild(card);
  }

  function addCarouselControls(row, heading, label) {
    row.id = 'carousel-row-' + (++carouselId);
    row.setAttribute('tabindex', '0');
    row.setAttribute('aria-label', label);

    var controls = document.createElement('div');
    controls.className = 'carousel-controls';
    controls.setAttribute('aria-label', 'Desplazar ' + label);
    var previous = document.createElement('button');
    previous.type = 'button';
    previous.className = 'carousel-arrow';
    setIcon(previous, 'chevron-left');
    previous.setAttribute('aria-label', 'Desplazar ' + label + ' a la izquierda');
    previous.setAttribute('aria-controls', row.id);
    var next = document.createElement('button');
    next.type = 'button';
    next.className = 'carousel-arrow';
    setIcon(next, 'chevron-right');
    next.setAttribute('aria-label', 'Desplazar ' + label + ' a la derecha');
    next.setAttribute('aria-controls', row.id);
    controls.appendChild(previous);
    controls.appendChild(next);
    heading.appendChild(controls);

    function update() {
      var hasOverflow = row.scrollWidth > row.clientWidth + 2;
      controls.hidden = !hasOverflow;
      row.setAttribute('tabindex', hasOverflow ? '0' : '-1');
      previous.disabled = !hasOverflow || row.scrollLeft <= 1;
      next.disabled = !hasOverflow ||
        row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
    }
    update.row = row;
    carouselUpdates.push(update);

    function scroll(direction) {
      var distance = Math.max(row.clientWidth * .8, 160) * direction;
      row.scrollLeft += distance;
    }

    previous.addEventListener('click', function () { scroll(-1); });
    next.addEventListener('click', function () { scroll(1); });
    row.addEventListener('scroll', update);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(update).observe(row, { childList: true });
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(row);
    window.setTimeout(update, 0);
    return update;
  }

  window.addEventListener('resize', function () {
    carouselUpdates = carouselUpdates.filter(function (update) {
      if (!document.documentElement.contains(update.row)) return false;
      update();
      return true;
    });
  });

  function homeSection(label, destination, key) {
    var section = document.createElement('section');
    section.className = 'home-section';
    section.setAttribute('data-home-section', key || label.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    var heading = document.createElement('div');
    heading.className = 'home-section-heading';
    var title = document.createElement('h2');
    title.textContent = label;
    heading.appendChild(title);
    var actions = document.createElement('div');
    actions.className = 'home-heading-actions';
    if (destination) {
      var viewAll = document.createElement('button');
      viewAll.type = 'button';
      viewAll.className = 'home-view-all';
      viewAll.textContent = 'Ver todos';
      viewAll.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (tab) {
          tab.classList.toggle('is-active', tab.dataset.section === destination);
          if (tab.dataset.section === destination) tab.focus();
        });
        loadSection(destination);
      });
      actions.appendChild(viewAll);
    }
    heading.appendChild(actions);
    var row = document.createElement('div');
    row.className = 'home-row';
    addCarouselControls(row, actions, label);
    section.appendChild(heading);
    section.appendChild(row);
    items.appendChild(section);
    return row;
  }

  function stopHomeFeatureRotation() {
    if (homeFeatureTimer) window.clearInterval(homeFeatureTimer);
    homeFeatureTimer = null;
  }

  function renderHomeFeature(albums) {
    stopHomeFeatureRotation();
    if (!albums.length) return;
    var feature = document.createElement('section');
    feature.className = 'home-feature';
    feature.setAttribute('aria-label', 'Carrusel de álbumes destacados');
    var slides = [];
    var thumbButtons = [];
    var pager = document.createElement('div');
    pager.className = 'home-feature-pager';
    pager.setAttribute('role', 'group');
    pager.setAttribute('aria-label', 'Elegir álbum destacado');

    function applyFeaturePalette(image, slide) {
      if (!image.complete || !image.naturalWidth) return;
      var canvas = document.createElement('canvas');
      canvas.width = 24;
      canvas.height = 24;
      var context = canvas.getContext('2d');
      if (!context) return;

      try {
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        var pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        var red = 0, green = 0, blue = 0, totalWeight = 0;
        for (var pixel = 0; pixel < pixels.length; pixel += 4) {
          var r = pixels[pixel], g = pixels[pixel + 1], b = pixels[pixel + 2];
          var brightness = (r + g + b) / 3;
          var saturation = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
          var weight = 0.35 + saturation * 1.8;
          if (brightness < 32) weight *= 0.45;
          if (brightness > 238) weight *= 0.55;
          red += r * weight;
          green += g * weight;
          blue += b * weight;
          totalWeight += weight;
        }
        if (!totalWeight) return;
        slide.style.setProperty('--feature-rgb', [
          Math.round(red / totalWeight),
          Math.round(green / totalWeight),
          Math.round(blue / totalWeight)
        ].join(', '));
      } catch (error) {
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('No se pudo extraer el color de la portada destacada.', error);
        }
      }
    }

    albums.slice(0, 10).forEach(function (album, index) {
      var slide = document.createElement('div');
      slide.className = 'home-feature-slide' + (index === 0 ? ' is-active' : '');
      slide.setAttribute('aria-hidden', String(index !== 0));
      var cover = document.createElement('img');
      cover.className = 'home-feature-cover';
      cover.alt = '';
      cover.crossOrigin = 'anonymous';
      setCover(cover, album.coverArt || album.id, 640);
      cover.addEventListener('load', function () { applyFeaturePalette(cover, slide); });
      if (cover.complete && cover.naturalWidth) applyFeaturePalette(cover, slide);
      cover.loading = 'eager';
      var copy = document.createElement('div');
      copy.className = 'home-feature-copy';
      var eyebrow = document.createElement('p');
      eyebrow.className = 'home-feature-eyebrow';
      eyebrow.textContent = 'ÁLBUM DESTACADO';
      var name = document.createElement('h2');
      name.textContent = album.name || 'Álbum destacado';
      var artist = document.createElement('p');
      artist.className = 'home-feature-artist';
      artist.textContent = album.artist || 'Artista no disponible';
      var detail = document.createElement('p');
      detail.className = 'home-feature-detail';
      detail.textContent = album.songCount ? plural(album.songCount, 'canción', 'canciones') : 'De tu biblioteca';
      var action = document.createElement('button');
      action.type = 'button';
      action.className = 'home-feature-action';
      action.textContent = 'Abrir álbum';
      action.setAttribute('aria-label', 'Abrir álbum ' + (album.name || 'destacado'));
      action.tabIndex = index === 0 ? 0 : -1;
      action.addEventListener('click', function () { openAlbum(album); });
      // Con el mando, izquierda y derecha pasan de un álbum destacado a otro.
      action.setAttribute('data-step', '');
      action.addEventListener('sonaris:step', function (event) {
        var step = event.detail === 'right' ? 1 : -1;
        if (slides.length < 2) return;
        event.preventDefault();
        event.stopPropagation();
        activeIndex = (activeIndex + step + slides.length) % slides.length;
        showSlide(activeIndex);
        slides[activeIndex].querySelector('.home-feature-action').focus({ preventScroll: true });
      });
      copy.appendChild(eyebrow);
      copy.appendChild(name);
      copy.appendChild(artist);
      copy.appendChild(detail);
      copy.appendChild(action);
      slide.appendChild(cover);
      slide.appendChild(copy);
      feature.appendChild(slide);
      slides.push(slide);
    });

    function showSlide(index) {
      slides.forEach(function (slide, slideIndex) {
        var active = slideIndex === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', String(!active));
        slide.querySelector('.home-feature-action').tabIndex = active ? 0 : -1;
      });
      thumbButtons.forEach(function (button, buttonIndex) {
        var active = buttonIndex === index;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }

    albums.slice(0, 10).forEach(function (album, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'home-feature-thumb';
      button.tabIndex = -1;
      button.setAttribute('aria-label', 'Mostrar álbum ' + (album.name || 'destacado'));
      button.setAttribute('aria-pressed', String(index === 0));
      var image = document.createElement('img');
      image.alt = '';
      setCover(image, album.coverArt || album.id, 96);
      image.loading = 'eager';
      button.appendChild(image);
      button.addEventListener('click', function () {
        activeIndex = index;
        showSlide(activeIndex);
        startRotation();
      });
      thumbButtons.push(button);
      pager.appendChild(button);
    });

    var activeIndex = 0;
    // En la TV no rota solo: el cambio constante de portadas gigantes frena el mando.
    function startRotation() {
      stopHomeFeatureRotation();
    }

    showSlide(0);
    feature.appendChild(pager);
    items.appendChild(feature);
    startRotation();
  }

  function renderNowPlayingLyrics(state) {
    if (activeSection !== 'now-playing' || !nowPlayingNodes || !state ||
        currentRoute.type !== 'section' || currentRoute.section !== 'now-playing' ||
        !state.track || String(state.track.id) !== nowPlayingTrackId) return;

    var lines = state.lines || [];
    var hasSyncedLyrics = state.status === 'synced' && lines.length > 0;
    nowPlayingNodes.status.textContent = hasSyncedLyrics ? 'SINCRONIZADAS' :
      state.status === 'loading' ? 'BUSCANDO…' :
        state.status === 'plain' ? 'SIN MARCAS DE TIEMPO' :
          state.status === 'instrumental' ? 'INSTRUMENTAL' :
            state.status === 'unavailable' ? 'NO DISPONIBLES' : '';
    nowPlayingNodes.lyrics.hidden = !hasSyncedLyrics;
    nowPlayingNodes.message.hidden = hasSyncedLyrics;

    if (!hasSyncedLyrics) {
      nowPlayingNodes.sourceLines = null;
      nowPlayingNodes.lines = [];
      nowPlayingNodes.lyrics.textContent = '';
      nowPlayingNodes.message.textContent = state.status === 'loading' ?
        'Buscando letras sincronizadas con marcas de tiempo…' :
        state.status === 'plain' ?
          'Hay letras disponibles, pero no incluyen marcas de tiempo. No se mostrarán como sincronizadas.' :
          state.status === 'instrumental' ?
            'Esta pieza es instrumental y no tiene letra.' :
            'No encontramos letras sincronizadas fiables para esta canción.';
      return;
    }

    if (nowPlayingNodes.sourceLines !== lines) {
      nowPlayingNodes.sourceLines = lines;
      nowPlayingNodes.lines = [];
      nowPlayingNodes.lyrics.textContent = '';
      // Letras fijas: no se puede seleccionar ni desplazar, solo se enseña una
      // ventana de versos alrededor del actual.
      lines.forEach(function (line) {
        var element = document.createElement('div');
        element.className = 'now-playing-lyric-line';
        element.textContent = line.text || ' ';
        element.hidden = true;
        nowPlayingNodes.lyrics.appendChild(element);
        nowPlayingNodes.lines.push(element);
      });
      nowPlayingNodes.activeIndex = -2;
    }

    var active = Math.max(0, state.activeIndex);
    if (nowPlayingNodes.activeIndex === state.activeIndex) return;
    nowPlayingNodes.activeIndex = state.activeIndex;
    var total = nowPlayingNodes.lines.length;
    var size = Math.min(NOW_PLAYING_LYRIC_WINDOW, total);
    var start = Math.max(0, Math.min(active - 2, total - size));
    nowPlayingNodes.lines.forEach(function (line, index) {
      var visible = index >= start && index < start + size;
      if (line.hidden === visible) line.hidden = !visible;
      line.classList.toggle('is-current', index === state.activeIndex);
    });
    // Si los versos visibles no caben (líneas largas), se quitan los últimos.
    var lastVisible = start + size - 1;
    var container = nowPlayingNodes.lyrics;
    while (container.clientHeight > 0 && lastVisible > active && container.scrollHeight > container.clientHeight + 1) {
      nowPlayingNodes.lines[lastVisible].hidden = true;
      lastVisible -= 1;
    }
  }

  function renderNowPlaying(track) {
    clearItems();
    items.classList.remove('is-home');
    items.classList.remove('is-list');
    setNowPlayingMode(true);
    items.classList.remove('is-search-results');
    nowPlayingNodes = null;
    nowPlayingTrackId = track && track.id !== undefined ? String(track.id) : null;

    if (!track) {
      var empty = document.createElement('section');
      empty.className = 'now-playing-empty';
      var emptyTitle = document.createElement('h2');
      emptyTitle.textContent = 'Aún no suena nada';
      var emptyText = document.createElement('p');
      emptyText.textContent = 'Reproduce una canción y aquí verás su portada y sus detalles.';
      empty.appendChild(emptyTitle);
      empty.appendChild(emptyText);
      items.appendChild(empty);
      return;
    }

    var scene = document.createElement('section');
    scene.className = 'now-playing-scene';
    scene.setAttribute('aria-label', 'Canción actual y letras sincronizadas');
    var trackPanel = document.createElement('div');
    trackPanel.className = 'now-playing-track-panel';
    var art = document.createElement('div');
    art.className = 'now-playing-art';
    var image = document.createElement('img');
    image.className = 'now-playing-cover';
    setCover(image, track.coverArt || track.albumId, 700);
    image.alt = 'Portada del álbum ' + (track.album || track.title || 'actual');
    image.addEventListener('load', function () {
      var coverUrl = image.currentSrc || image.src;
      scene.style.setProperty('--now-playing-backdrop',
        'url("' + coverUrl.replace(/["\\\n\r]/g, '\\$&') + '")');
    });
    art.appendChild(image);
    var info = document.createElement('div');
    info.className = 'now-playing-info';
    var title = document.createElement('h2');
    title.className = 'now-playing-title';
    title.textContent = track.title || 'Canción sin título';
    title.title = title.textContent;
    // Los nombres largos usan letra más pequeña para caber bajo la portada.
    if (title.textContent.length > 48) title.classList.add('is-very-long');
    else if (title.textContent.length > 22) title.classList.add('is-long');
    var album = document.createElement('p');
    album.className = 'now-playing-album';
    album.textContent = track.album || '';
    album.hidden = !track.album;
    var artist = document.createElement('p');
    artist.className = 'now-playing-artist';
    artist.textContent = track.artist || 'Artista desconocido';
    info.appendChild(title);
    info.appendChild(album);
    info.appendChild(artist);
    trackPanel.appendChild(art);
    trackPanel.appendChild(info);

    var lyricsPanel = document.createElement('section');
    lyricsPanel.className = 'now-playing-lyrics-panel';
    lyricsPanel.setAttribute('aria-label', 'Letras sincronizadas');
    var lyricsHeader = document.createElement('div');
    lyricsHeader.className = 'now-playing-lyrics-header';
    var lyricsTitle = document.createElement('h2');
    lyricsTitle.textContent = 'Letras';
    var lyricsStatus = document.createElement('span');
    lyricsStatus.className = 'now-playing-lyrics-status';
    lyricsHeader.appendChild(lyricsTitle);
    lyricsHeader.appendChild(lyricsStatus);
    var lyrics = document.createElement('div');
    lyrics.className = 'now-playing-lyrics';
    lyrics.setAttribute('aria-live', 'off');
    lyrics.hidden = true;
    var lyricsMessage = document.createElement('p');
    lyricsMessage.className = 'now-playing-lyrics-message';
    lyricsMessage.setAttribute('role', 'status');
    lyricsPanel.appendChild(lyricsHeader);
    lyricsPanel.appendChild(lyrics);
    lyricsPanel.appendChild(lyricsMessage);
    scene.appendChild(trackPanel);
    scene.appendChild(lyricsPanel);
    items.appendChild(scene);
    nowPlayingNodes = {
      lyrics: lyrics,
      message: lyricsMessage,
      status: lyricsStatus,
      lines: [],
      sourceLines: null
    };
    renderNowPlayingLyrics(SonarisKVPlayer.getLyricsState());
  }

  function appendHomeEmpty(target, text) {
    var empty = document.createElement('p');
    empty.className = 'home-empty';
    empty.textContent = text;
    target.appendChild(empty);
  }

  function homeRequest(promise) {
    return promise.then(function (value) {
      return { value: value, error: null };
    }).catch(function () {
      return { value: null, error: true };
    });
  }

  // El destacado propone algo distinto de lo que ya está en «Escuchado recientemente».
  function pickFeaturedAlbums(recentAlbums, lists) {
    var used = {};
    var picked = [];
    function take(list) {
      list.forEach(function (album) {
        var id = album && album.id !== undefined ? String(album.id) : '';
        if (!id || used[id] || picked.length === 10) return;
        used[id] = true;
        picked.push(album);
      });
    }
    recentAlbums.slice(0, 8).forEach(function (album) { used[String(album.id)] = true; });
    lists.forEach(take);
    // Biblioteca tan pequeña que todo es reciente.
    if (!picked.length) {
      used = {};
      take(recentAlbums);
    }
    return picked;
  }

  // Navidrome solo cuenta reproducciones por álbum: se suman por artista.
  function mostPlayedArtists(frequentAlbums, artistGroups, limit) {
    var plays = {};
    frequentAlbums.forEach(function (album) {
      var id = album && album.artistId;
      if (id) plays[id] = (plays[id] || 0) + (Number(album.playCount) || 0);
    });
    var found = [];
    artistGroups.forEach(function (group) {
      (group.artist || []).forEach(function (artist) {
        if (plays[artist.id] > 0 && !/^(various artists|varios artistas)$/i.test(artist.name || '')) {
          found.push(artist);
        }
      });
    });
    return found.sort(function (left, right) { return plays[right.id] - plays[left.id]; }).slice(0, limit);
  }

  function loadHome(generation) {
    stopHomeFeatureRotation();
    title.textContent = '';
    loaderMessage('Cargando tu biblioteca…');
    return Promise.all([
      homeRequest(api.getAlbumList('recent')),
      homeRequest(getOwnedPlaylists()),
      homeRequest(api.getAlbumList('newest')),
      homeRequest(api.getArtists()),
      homeRequest(api.getStarred()),
      homeRequest(api.getAlbumList('frequent', 500)),
      homeRequest(api.getAlbumList('random'))
    ]).then(function (results) {
      if (generation !== navigationGeneration) return;
      clearItems();
      var recentAlbums = results[0].value || [];
      var playlists = results[1].value || [];
      var albums = results[2].value || [];
      var artistGroups = results[3].value || [];
      var favorites = results[4].value || { song: [], album: [] };
      var frequentAlbums = results[5].value || [];
      var randomAlbums = results[6].value || [];
      var favoriteSongs = favorites.song || [];
      var favoriteAlbums = favorites.album || [];

      var featuredAlbums = pickFeaturedAlbums(recentAlbums, [randomAlbums, albums, frequentAlbums]);
      renderHomeFeature(featuredAlbums);

      var recent = homeSection('Escuchado recientemente', null, 'recent');
      recent.classList.add('home-recent-section');
      if (recentAlbums.length) {
        var recentHeading = document.createElement('div');
        recentHeading.className = 'home-subheading-row';
        var recentLabel = document.createElement('h3');
        recentLabel.className = 'home-subheading';
        recentLabel.textContent = 'Álbumes';
        recentHeading.appendChild(recentLabel);
        var recentAlbumRow = document.createElement('div');
        recentAlbumRow.className = 'home-row home-recent-albums';
        addCarouselControls(recentAlbumRow, recentHeading, 'Álbumes escuchados recientemente');
        recent.appendChild(recentHeading);
        recent.appendChild(recentAlbumRow);
        recentAlbums.slice(0, 8).forEach(function (item) { albumCard(item, recentAlbumRow); });
      }
      if (results[0].error) {
        appendHomeEmpty(recent, 'No se pudo cargar este apartado.');
      } else if (!recentAlbums.length) {
        appendHomeEmpty(recent, 'Aún no hay álbumes escuchados recientemente.');
      }

      var playlistRow = homeSection('Tus playlists', 'playlists');
      playlists.slice(0, 8).forEach(function (playlist) {
        playlistCard(playlist, playlistRow, true);
      });
      if (results[1].error) appendHomeEmpty(playlistRow, 'No se pudo cargar este apartado.');
      else if (!playlists.length) appendHomeEmpty(playlistRow, 'No hay playlists en tu biblioteca.');

      var newestAlbums = homeSection('Últimos álbumes', 'albums');
      albums.slice(0, 8).forEach(function (item) { albumCard(item, newestAlbums); });
      if (results[2].error) appendHomeEmpty(newestAlbums, 'No se pudo cargar este apartado.');
      else if (!albums.length) appendHomeEmpty(newestAlbums, 'No hay álbumes disponibles.');

      var artists = homeSection('Artistas más escuchados', 'artists', 'artistas');
      var topArtists = mostPlayedArtists(frequentAlbums, artistGroups, 8);
      topArtists.forEach(function (item) { artistCard(item, artists); });
      if (results[3].error || results[5].error) {
        appendHomeEmpty(artists, 'No se pudo cargar este apartado.');
      } else if (!topArtists.length) {
        appendHomeEmpty(artists, 'Aún no hay artistas escuchados.');
      }

      var favoriteSongRow = homeSection('Canciones favoritas', 'playlists', 'favorite-songs');
      favoriteSongRow.classList.add('home-favorite-song-row');
      favoriteSongs.slice(0, 6).forEach(function (track, index) {
        favoriteSongCard(track, favoriteSongs, index, favoriteSongRow);
      });
      if (results[4].error) appendHomeEmpty(favoriteSongRow, 'No se pudo cargar este apartado.');
      else if (!favoriteSongs.length) {
        appendHomeEmpty(favoriteSongRow, 'Aún no tienes canciones favoritas.');
      }

      var favoriteAlbumRow = homeSection('Álbumes favoritos', 'playlists', 'favorite-albums');
      favoriteAlbumRow.classList.add('home-favorite-album-row');
      favoriteAlbums.slice(0, 6).forEach(function (item) { favoriteAlbumCard(item, favoriteAlbumRow); });
      if (results[4].error) appendHomeEmpty(favoriteAlbumRow, 'No se pudo cargar este apartado.');
      else if (!favoriteAlbums.length) {
        appendHomeEmpty(favoriteAlbumRow, 'Aún no tienes álbumes favoritos.');
      }

      var topRow = homeSection('Más escuchados', null);
      frequentAlbums.slice(0, 6).forEach(function (item) { albumCard(item, topRow); });
      if (results[5].error) {
        appendHomeEmpty(topRow, 'No se pudo cargar este apartado.');
      } else if (!frequentAlbums.length) {
        appendHomeEmpty(topRow, 'Navidrome aún no ofrece datos de reproducciones populares.');
      }

      var hasUnavailableSections = results.slice(0, 6).some(function (result) { return result.error; });
      setMessage(hasUnavailableSections ? 'Algunos apartados no están disponibles en este momento.' :
        '');
    });
  }

  function loaderMessage(text) { setMessage(text); }

  function discoverySection(label, rowClass) {
    var section = document.createElement('section');
    section.className = 'discovery-section';
    var heading = document.createElement('div');
    heading.className = 'discovery-section-heading';
    var title = document.createElement('h2');
    title.textContent = label;
    heading.appendChild(title);
    var row = document.createElement('div');
    row.className = rowClass || 'home-row discovery-row';
    if (row.classList.contains('home-row')) addCarouselControls(row, heading, label);
    section.appendChild(heading);
    section.appendChild(row);
    items.appendChild(section);
    return row;
  }

  function sampleItems(values, count) {
    var sample = values.slice(0, count);
    for (var index = count; index < values.length; index++) {
      var swapIndex = Math.floor(Math.random() * (index + 1));
      if (swapIndex < count) sample[swapIndex] = values[index];
    }
    return sample;
  }

  function loadDiscovery(generation) {
    loaderMessage('Buscando algo distinto en tu biblioteca…');
    return Promise.all([
      homeRequest(api.getAlbumList('random')),
      homeRequest(api.getRandomSongs()),
      homeRequest(api.getArtists()),
      homeRequest(api.getGenres())
    ]).then(function (results) {
      if (generation !== navigationGeneration) return;
      clearItems();
      var albums = results[0].value || [];
      var songs = results[1].value || [];
      var artistGroups = results[2].value || [];
      var genres = (results[3].value || []).filter(function (genre) {
        return genre && genre.value;
      }).sort(function (left, right) {
        return String(left.value).localeCompare(String(right.value), 'es', {
          sensitivity: 'accent'
        });
      });
      var artists = [];
      artistGroups.forEach(function (group) {
        (group.artist || []).forEach(function (artist) { artists.push(artist); });
      });

      if (albums.length) {
        var featuredAlbum = albums[0];
        var openFeatured = document.createElement('button');
        openFeatured.type = 'button';
        openFeatured.className = 'primary-button detail-action';
        openFeatured.textContent = 'Explorar álbum';
        openFeatured.addEventListener('click', function () { openAlbum(featuredAlbum); });
        renderDetail('ÁLBUM DESTACADO',
          featuredAlbum.coverArt || featuredAlbum.id, '',
          [openFeatured]);
        detailHeader.classList.add('discovery-hero');
        var featureCopy = detailHeader.querySelector('.detail-copy');
        var featureDescription = featureCopy.querySelector('.detail-description');
        var featureTitle = document.createElement('h2');
        featureTitle.className = 'discovery-feature-title';
        featureTitle.textContent = featuredAlbum.name || 'Álbum destacado';
        var featureArtist = document.createElement('p');
        featureArtist.className = 'discovery-feature-artist';
        featureArtist.textContent = featuredAlbum.artist || 'Artista no disponible';
        featureCopy.insertBefore(featureTitle, featureDescription);
        featureCopy.insertBefore(featureArtist, featureDescription);
        featureDescription.remove();
        var albumRow = discoverySection('Más álbumes al azar');
        albums.slice(1, 9).forEach(function (album) { albumCard(album, albumRow); });
      } else {
        var emptyAlbums = discoverySection('Álbumes para explorar');
        appendHomeEmpty(emptyAlbums, results[0].error ?
          'No se pudo cargar esta selección.' : 'Navidrome no encontró álbumes para esta selección.');
      }

      var songList = discoverySection('Canciones aleatorias de tu biblioteca', 'discovery-track-list');
      songs.forEach(function (song, index) {
        trackRow(song, '', songs, index, null, songList);
      });
      if (results[1].error) appendHomeEmpty(songList, 'No se pudieron cargar las canciones.');
      else if (!songs.length) appendHomeEmpty(songList, 'No hay canciones disponibles para descubrir.');

      var artistRow = discoverySection('Artistas para explorar');
      sampleItems(artists, 8).forEach(function (artist) {
        artistCard(artist, artistRow);
      });
      if (results[2].error) appendHomeEmpty(artistRow, 'No se pudieron cargar los artistas.');
      else if (!artists.length) appendHomeEmpty(artistRow, 'No hay artistas disponibles.');

      var genreGrid = discoverySection('Géneros', 'discovery-genre-grid');
      genres.forEach(function (genre) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'discovery-genre';
        var name = document.createElement('span');
        name.className = 'discovery-genre-name';
        name.textContent = genre.value;
        var count = document.createElement('span');
        count.className = 'discovery-genre-count';
        count.textContent = plural(Number(genre.songCount) || 0, 'canción', 'canciones');
        button.appendChild(name);
        button.appendChild(count);
        button.addEventListener('click', function () {
          openGenre(genre.value);
        });
        genreGrid.appendChild(button);
      });
      if (results[3].error) appendHomeEmpty(genreGrid, 'No se pudieron cargar los géneros.');
      else if (!genres.length) appendHomeEmpty(genreGrid, 'Tu biblioteca no incluye géneros para explorar.');

      var anyError = results.some(function (result) { return result.error; });
      var contentCount = albums.length + songs.length + artists.length + genres.length;
      setMessage(anyError ? 'Algunos apartados de Descubrir no están disponibles.' :
        contentCount ? '' : 'No hay contenido disponible para descubrir todavía.');
    });
  }

  function openPlaylistEditor(playlist) {
    editingPlaylist = playlist || null;
    document.getElementById('playlist-editor-title').textContent =
      editingPlaylist ? 'Editar playlist' : 'Crear playlist';
    document.getElementById('playlist-name').value = editingPlaylist ? editingPlaylist.name || '' : '';
    document.getElementById('playlist-description').value =
      editingPlaylist ? editingPlaylist.comment || editingPlaylist.description || '' : '';
    document.getElementById('playlist-editor-message').textContent = '';
    document.getElementById('playlist-editor').hidden = false;
    document.getElementById('playlist-name').focus();
  }

  function renamePlaylist(playlist) {
    openPlaylistEditor(playlist);
  }

  function deletePlaylist(playlist) {
    pendingDeletePlaylist = playlist;
    document.getElementById('playlist-delete-message').textContent =
      '¿Eliminar "' + (playlist.name || '') + '"? Esta acción se sincronizará con Navidrome.';
    document.getElementById('playlist-delete-error').textContent = '';
    document.getElementById('playlist-delete-confirm').hidden = false;
    document.getElementById('playlist-delete-cancel').focus();
  }

  function savePlaylist() {
    var name = document.getElementById('playlist-name').value.trim();
    var description = document.getElementById('playlist-description').value.trim();
    var message = document.getElementById('playlist-editor-message');
    var saveButton = document.getElementById('playlist-editor-save');
    if (!name) {
      message.textContent = 'Escribe un nombre para la playlist.';
      document.getElementById('playlist-name').focus();
      return;
    }
    if (editingPlaylist && name === editingPlaylist.name &&
        description === (editingPlaylist.comment || editingPlaylist.description || '')) {
      document.getElementById('playlist-editor').hidden = true;
      editingPlaylist = null;
      return;
    }
    saveButton.disabled = true;
    var request = editingPlaylist ?
      api.updatePlaylist(editingPlaylist.id, { name: name, comment: description }) :
      api.createPlaylist(name, [], description);
    request.then(function () {
      var editedId = editingPlaylist && editingPlaylist.id;
      document.getElementById('playlist-editor').hidden = true;
      editingPlaylist = null;
      setMessage('Playlist guardada en Navidrome');
      if (editedId && activePlaylist && activePlaylist.id === editedId) openPlaylist(editedId, false);
      else loadSection('playlists');
    }).catch(function (error) {
      message.textContent = error.message;
    }).then(function () {
      saveButton.disabled = false;
    });
  }

  function confirmDeletePlaylist() {
    if (!pendingDeletePlaylist) return;
    var playlist = pendingDeletePlaylist;
    var button = document.getElementById('playlist-delete-submit');
    button.disabled = true;
    api.deletePlaylist(playlist.id).then(function () {
      document.getElementById('playlist-delete-confirm').hidden = true;
      pendingDeletePlaylist = null;
      activePlaylist = null;
      setMessage('Playlist eliminada de Navidrome');
      loadSection('playlists');
      // Otra sección podía tener abierta la playlist que ya no existe.
      sectionMemory.clear();
    }).catch(function (error) {
      document.getElementById('playlist-delete-error').textContent = error.message;
    }).then(function () {
      button.disabled = false;
    });
  }

  function openPlaylistPicker(track) {
    pickerTrack = track;
    var list = document.getElementById('playlist-picker-list');
    var pickerMessage = document.getElementById('playlist-picker-message');
    list.textContent = '';
    pickerMessage.textContent = 'Cargando playlists…';
    document.getElementById('playlist-picker').hidden = false;
    document.getElementById('playlist-picker-close').focus();
    getVisiblePlaylists().then(function (playlists) {
      list.textContent = '';
      playlists.forEach(function (playlist) {
        var option = document.createElement('button');
        option.type = 'button';
        option.className = 'playlist-picker-option';
        option.textContent = playlist.name;
        option.addEventListener('click', function () { addPickedTrack(playlist.id, option); });
        list.appendChild(option);
      });
      pickerMessage.textContent = playlists.length ? '' : 'No hay playlists; crea una desde la sección Listas.';
      if (playlists.length) list.firstChild.focus();
    }).catch(function (error) {
      pickerMessage.textContent = error.message;
    });
  }

  function addPickedTrack(playlistId, control) {
    var pickerMessage = document.getElementById('playlist-picker-message');
    if (!pickerTrack) return;
    control.disabled = true;
    api.updatePlaylist(playlistId, { songIdsToAdd: [pickerTrack.id] }).then(function () {
      pickerMessage.textContent = 'Canción añadida a la playlist';
    }).catch(function (error) {
      pickerMessage.textContent = error.message;
    }).then(function () {
      control.disabled = false;
      control.focus();
    });
  }

  function renderSocial(snapshot) {
    snapshot = snapshot || { ready: false, users: [], error: '' };
    var previousFocus = document.activeElement && items.contains(document.activeElement) ?
      document.activeElement.getAttribute('data-social-focus') : '';
    var previousValue = document.activeElement && typeof document.activeElement.value === 'string' ?
      document.activeElement.value : '';
    var previousCaret = previousFocus ? document.activeElement.selectionStart : null;
    socialRendered = socialSignature(snapshot);
    clearItems();
    items.classList.add('is-social');

    var panel = document.createElement('section');
    panel.className = 'social-dashboard social-dashboard--desktop';

    function text(tag, className, value) {
      var element = document.createElement(tag);
      element.className = className || '';
      element.textContent = value || '';
      return element;
    }

    function avatar(username, nickname, showCurrentAvatar) {
      var container = text('span', 'social-avatar', '');
      var initials = text('span', 'social-avatar-initials',
        (nickname || username || '?').trim().slice(0, 1).toUpperCase());
      container.appendChild(initials);
      if (showCurrentAvatar && api && typeof api.avatarUrl === 'function') {
        var image = document.createElement('img');
        image.className = 'social-avatar-image';
        image.alt = '';
        image.setAttribute('aria-hidden', 'true');
        image.src = api.avatarUrl(api.username);
        image.addEventListener('load', function () { container.classList.add('has-image'); });
        image.addEventListener('error', function () {
          if (image.parentNode) image.parentNode.removeChild(image);
        });
        container.appendChild(image);
      }
      return container;
    }

    function action(label, callback, focusKey, primary) {
      var control = document.createElement('button');
      control.type = 'button';
      control.className = primary ? 'primary-button social-action' : 'social-action';
      control.textContent = label;
      if (focusKey) control.setAttribute('data-social-focus', focusKey);
      control.addEventListener('click', callback);
      return control;
    }

    function appendListeningStatus(target, listening) {
      if (!listening) return;
      var status = document.createElement('div');
      status.className = 'social-listening';
      if (listening.coverArt) {
        var cover = document.createElement('img');
        cover.className = 'social-listening-cover';
        setCover(cover, listening.coverArt, 96);
        status.appendChild(cover);
      }
      var copy = document.createElement('div');
      copy.className = 'social-listening-copy';
      var listeningTrack = text('span', 'social-user-track', '');
      setIconText(listeningTrack, listening.playing ? 'playing' : 'pause',
        listening.title + (listening.artist ? ' · ' + listening.artist : ''));
      copy.appendChild(listeningTrack);
      var duration = Math.max(0, Number(listening.durationSeconds) || 0);
      var position = Math.max(0, Number(listening.positionSeconds) || 0);
      if (duration > 0) {
        var progress = document.createElement('div');
        progress.className = 'social-listening-progress';
        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-valuemin', '0');
        progress.setAttribute('aria-valuemax', String(Math.round(duration)));
        progress.setAttribute('aria-valuenow', String(Math.round(position)));
        var fill = document.createElement('span');
        fill.style.width = Math.min(100, duration ? position / duration * 100 : 0) + '%';
        progress.appendChild(fill);
        copy.appendChild(progress);
        var clock = function (value) {
          var seconds = Math.floor(value);
          return Math.floor(seconds / 60) + ':' + ('0' + (seconds % 60)).slice(-2);
        };
        copy.appendChild(text('span', 'social-listening-time', clock(position) + ' / ' + clock(duration)));
      }
      status.appendChild(copy);
      if (listening.id) {
        status.appendChild(action('Escuchar', function () {
          api.getSong(listening.id).then(function (song) {
            if (!song) throw new Error('Esa canción ya no está disponible.');
            queueTracksOrSuggest([song], 0, false);
          }).catch(function (error) {
            setMessage('No se pudo reproducir: ' + error.message);
          });
        }, 'play-' + listening.id));
      }
      target.appendChild(status);
    }

    function runAction(control, operation, successMessage) {
      control.disabled = true;
      operation().then(function () {
        setMessage(successMessage || '');
      }).catch(function (error) {
        setMessage('No se pudo completar la acción: ' + error.message);
      }).then(function () {
        control.disabled = false;
      });
    }

    if (!snapshot.hasProfile) {
      var setup = text('section', 'social-section social-discovery-section', '');
      if (!snapshot.ready) {
        setup.appendChild(text('h3', 'social-subheading', 'Social necesita Sonaris Listen'));
        setup.appendChild(text('p', 'social-copy', snapshot.error ||
          'Conéctalo en la pestaña Listen y vuelve aquí. Tu música sigue funcionando igual.'));
      } else {
        setup.appendChild(text('h3', 'social-subheading', 'Elige tu nick'));
        setup.appendChild(text('p', 'social-copy', 'Es único: nadie más puede tener el mismo.'));
        var setupForm = text('form', 'social-search', '');
        var setupInput = document.createElement('input');
        setupInput.type = 'text';
        setupInput.minLength = 2;
        setupInput.maxLength = 24;
        setupInput.value = snapshot.suggestedNickname || '';
        setupInput.setAttribute('aria-label', 'Nick');
        setupInput.setAttribute('data-social-focus', 'nickname-new');
        var setupButton = text('button', 'primary-button social-action', 'Crear mi perfil');
        setupButton.type = 'submit';
        setupForm.appendChild(setupInput);
        setupForm.appendChild(setupButton);
        setupForm.addEventListener('submit', function (event) {
          event.preventDefault();
          setupButton.disabled = true;
          social.createProfile(setupInput.value).then(function () {
            setMessage('');
          }).catch(function (error) {
            setMessage(error.message);
            setupButton.disabled = false;
          });
        });
        setup.appendChild(setupForm);
      }
      panel.appendChild(setup);
      items.appendChild(panel);
      return;
    }

    var profileHero = document.createElement('header');
    profileHero.className = 'social-profile-hero';
    var profileIdentity = document.createElement('div');
    profileIdentity.className = 'social-profile-identity';
    profileIdentity.appendChild(avatar(api && api.username, snapshot.profile && snapshot.profile.nickname, true));
    var friends = snapshot.users.filter(function (user) { return user.isFriend; });
    var incomingCount = snapshot.users.filter(function (user) { return user.incomingRequest; }).length;
    var outgoingCount = snapshot.users.filter(function (user) { return user.requested; }).length;
    var metrics = document.createElement('div');
    metrics.className = 'social-profile-metrics';
    [
      { value: friends.length, label: 'Amigos' },
      { value: incomingCount, label: 'Recibidas' },
      { value: outgoingCount, label: 'Enviadas' }
    ].forEach(function (metric) {
      var item = document.createElement('div');
      item.className = 'social-profile-metric';
      item.appendChild(text('strong', '', String(metric.value)));
      item.appendChild(text('span', '', metric.label));
      metrics.appendChild(item);
    });
    var profileCopy = document.createElement('div');
    profileCopy.className = 'social-profile-copy';
    profileCopy.appendChild(text('p', 'ritmo-eyebrow', 'PERFIL SONARIS-KV'));
    profileCopy.appendChild(text('h2', '', snapshot.profile ? snapshot.profile.nickname : 'Perfil social'));
    profileCopy.appendChild(text('p', 'social-copy',
      'Tu nick es único: nadie más puede usarlo.'));
    profileIdentity.appendChild(profileCopy);
    profileHero.appendChild(profileIdentity);
    profileHero.appendChild(metrics);
    if (snapshot.profile) {
      var nicknameForm = document.createElement('form');
      nicknameForm.className = 'social-search social-nickname-form';
      var nicknameInput = document.createElement('input');
      nicknameInput.type = 'text';
      nicknameInput.maxLength = 24;
      nicknameInput.minLength = 2;
      nicknameInput.value = snapshot.profile.nickname;
      nicknameInput.setAttribute('aria-label', 'Cambiar nick');
      nicknameInput.setAttribute('data-social-focus', 'nickname-edit');
      var nicknameButton = document.createElement('button');
      nicknameButton.type = 'submit';
      nicknameButton.className = 'social-action';
      nicknameButton.textContent = 'Cambiar nick';
      nicknameForm.appendChild(nicknameInput);
      nicknameForm.appendChild(nicknameButton);
      nicknameForm.addEventListener('submit', function (event) {
        event.preventDefault();
        runAction(nicknameButton, function () {
          return social.updateNickname(nicknameInput.value);
        }, 'Nick actualizado');
      });
      profileHero.appendChild(nicknameForm);
    }
    profileHero.appendChild(text('p', 'social-warning',
      'Tu nick lo ven los usuarios de este servidor; la canción que escuchas, solo tus amigos.'));
    panel.appendChild(profileHero);

    var friendsSection = document.createElement('section');
    friendsSection.className = 'social-section social-friends-section';
    friendsSection.appendChild(text('h3', 'social-subheading', 'Amigos (' + friends.length + ')'));
    if (!friends.length) {
      friendsSection.appendChild(text('p', 'social-copy', 'Aún no tienes amigos. Busca su nick para enviar una solicitud.'));
    }
    // Primero quien está escuchando, luego quien está en línea.
    function rank(user) { return user.listening && user.listening.playing ? 0 : user.online ? 1 : 2; }
    friends.slice().sort(function (left, right) {
      return rank(left) - rank(right) || left.nickname.localeCompare(right.nickname);
    }).forEach(function (user) {
      var row = document.createElement('div');
      row.className = 'social-user social-user-card';
      row.appendChild(avatar(user.username, user.nickname, false));
      var details = document.createElement('div');
      details.className = 'social-user-details social-friend-details';
      var identity = text('div', 'social-user-identity', '');
      identity.appendChild(text('strong', 'social-user-name', user.nickname));
      var state = text('span', 'social-user-state ' + (user.online ? 'is-online' : 'is-offline'),
        user.online ? 'En línea' : 'Desconectado');
      identity.appendChild(state);
      details.appendChild(identity);
      if (user.listening) {
        appendListeningStatus(details, user.listening);
      } else if (user.online) {
        details.appendChild(text('span', 'social-user-track', 'No comparte una canción ahora'));
      }
      row.appendChild(details);
      row.appendChild(action('Eliminar amigo', function () {
        // Pide una segunda pulsación para no perder una amistad sin querer.
        if (this.textContent !== '¿Seguro? Pulsa otra vez') {
          this.textContent = '¿Seguro? Pulsa otra vez';
          return;
        }
        runAction(this, function () { return social.removeFriend(user.username); }, 'Amigo eliminado');
      }, 'remove-' + user.username));
      friendsSection.appendChild(row);
    });
    panel.appendChild(friendsSection);

    var incomingRequests = snapshot.users.filter(function (user) { return user.incomingRequest; });
    var outgoingRequests = snapshot.users.filter(function (user) { return user.requested; });
    function renderRequestSection(sectionClass, heading, users, incoming) {
      if (!users.length) return;
      var section = document.createElement('section');
      section.className = 'social-section ' + sectionClass;
      section.appendChild(text('h3', 'social-subheading', heading + ' (' + users.length + ')'));
      users.forEach(function (user) {
        var row = document.createElement('div');
        row.className = 'social-user social-user-card social-request-card';
        row.appendChild(avatar(user.username, user.nickname, false));
        var details = document.createElement('div');
        details.className = 'social-user-details';
        details.appendChild(text('strong', 'social-user-name', user.nickname));
        details.appendChild(text('span', 'social-request-state',
          incoming ? 'Quiere conectar contigo' : user.declined ? 'No aceptada' : 'Esperando respuesta'));
        row.appendChild(details);
        if (incoming) {
          row.appendChild(action('Aceptar solicitud', function () {
            runAction(this, function () { return social.acceptRequest(user.username); }, 'Solicitud aceptada');
          }, 'accept-' + user.username, true));
          row.appendChild(action('Rechazar', function () {
            runAction(this, function () { return social.rejectRequest(user.username); }, 'Solicitud rechazada');
          }, 'reject-' + user.username));
        } else {
          row.appendChild(action('Cancelar solicitud', function () {
            runAction(this, function () { return social.cancelRequest(user.username); }, 'Solicitud cancelada');
          }, 'cancel-' + user.username));
        }
        section.appendChild(row);
      });
      panel.appendChild(section);
    }
    renderRequestSection('social-incoming-section', 'Solicitudes recibidas', incomingRequests, true);
    renderRequestSection('social-outgoing-section', 'Solicitudes enviadas', outgoingRequests, false);

    var searchSection = document.createElement('section');
    searchSection.className = 'social-section social-discovery-section';
    searchSection.appendChild(text('h3', 'social-subheading', 'Descubrir personas'));
    var searchForm = document.createElement('form');
    searchForm.className = 'social-search';
    var searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.maxLength = 24;
    searchInput.value = socialSearchQuery;
    searchInput.placeholder = 'Escribe un nick';
    searchInput.setAttribute('aria-label', 'Buscar perfiles por nick');
    searchInput.setAttribute('data-social-focus', 'search');
    searchForm.appendChild(searchInput);
    searchForm.addEventListener('submit', function (event) { event.preventDefault(); });
    // Se filtra al cerrar el teclado: redibujar al escribir lo cerraría.
    searchInput.addEventListener('change', function () {
      if (socialSearchQuery === searchInput.value) return;
      socialSearchQuery = searchInput.value;
      renderSocial(socialSnapshot);
    });
    searchSection.appendChild(searchForm);

    var query = socialSearchQuery.trim().toLowerCase();
    var results = snapshot.users.filter(function (user) {
      return (!query || user.nickname.toLowerCase().indexOf(query) !== -1) &&
        !user.isFriend && !user.incomingRequest && !user.requested;
    });
    results.sort(function (left, right) {
      return left.nickname.toLowerCase().localeCompare(right.nickname.toLowerCase());
    });
    if (!results.length) {
      searchSection.appendChild(text('p', 'social-copy', query ?
        'No se encontraron perfiles con ese nick.' : 'No hay más perfiles disponibles en este servidor.'));
    }
    results.forEach(function (user) {
      var row = document.createElement('div');
      row.className = 'social-user social-user-card';
      row.appendChild(avatar(user.username, user.nickname, false));
      var details = document.createElement('div');
      details.className = 'social-user-details';
      details.appendChild(text('strong', 'social-user-name', user.nickname));
      details.appendChild(text('span', 'social-user-state ' + (user.online ? 'is-online' : 'is-offline'),
        user.online ? 'En línea' : 'Desconectado'));
      var control;
      control = action(user.restoreFriend ? 'Volver a añadir' : 'Añadir amigo', function () {
        runAction(this, function () { return social.requestFriend(user.username); },
          user.restoreFriend ? 'Amigo añadido' : 'Solicitud enviada');
      }, 'add-' + user.username, true);
      row.appendChild(details);
      row.appendChild(control);
      searchSection.appendChild(row);
    });
    panel.appendChild(searchSection);

    if (snapshot.error) panel.appendChild(text('p', 'ritmo-error', snapshot.error));
    items.appendChild(panel);
    if (previousFocus) {
      Array.prototype.some.call(items.querySelectorAll('[data-social-focus]'), function (element) {
        if (element.getAttribute('data-social-focus') !== previousFocus) return false;
        if (element.tagName === 'INPUT' && previousValue) element.value = previousValue;
        element.focus();
        // Los campos de búsqueda y texto conservan la posición del cursor.
        if (typeof previousCaret === 'number' && element.setSelectionRange) {
          element.setSelectionRange(previousCaret, previousCaret);
        }
        return true;
      });
    }
  }

  function renderRitmo(snapshot) {
    snapshot = snapshot || { active: false, role: 'none' };
    var previousFocus = document.activeElement && items.contains(document.activeElement) ?
      document.activeElement.getAttribute('data-ritmo-focus') : '';
    var previousValue = document.activeElement && typeof document.activeElement.value === 'string' ?
      document.activeElement.value : '';
    var previousSelection = document.activeElement && document.activeElement.selectionStart;
    clearItems();
    items.classList.add('is-ritmo');

    var panel = document.createElement('section');
    panel.className = 'ritmo-dashboard ritmo-dashboard--desktop';

    function text(tag, className, value) {
      var element = document.createElement(tag);
      element.className = className || '';
      element.textContent = value || '';
      return element;
    }

    function button(label, action, focusKey, primary) {
      var control = document.createElement('button');
      control.type = 'button';
      control.className = primary ? 'primary-button ritmo-action' : 'ritmo-action';
      control.textContent = label;
      if (focusKey) control.setAttribute('data-ritmo-focus', focusKey);
      control.addEventListener('click', action);
      return control;
    }

    if (!snapshot.active) {
      panel.classList.add('ritmo-dashboard--lobby');
      var lobbyHero = document.createElement('header');
      lobbyHero.className = 'ritmo-hero';
      lobbyHero.appendChild(text('p', 'ritmo-eyebrow', 'ESCUCHA COMPARTIDA'));
      lobbyHero.appendChild(text('h2', '', 'Escuchad la misma canción a la vez'));
      lobbyHero.appendChild(text('p', 'ritmo-copy',
        'El anfitrión controla la reproducción; los invitados escuchan sincronizados y pueden sugerir canciones.'));
      lobbyHero.appendChild(text('p', 'ritmo-warning',
        'Todos deben usar cuentas distintas en este mismo Navidrome y tener Sonaris Listen conectado.'));
      panel.appendChild(lobbyHero);

      var invitations = snapshot.invites || [];
      var invitationSection = document.createElement('section');
      invitationSection.className = 'ritmo-card ritmo-invitations-card';
      invitationSection.hidden = !invitations.length;
      invitationSection.appendChild(text('h3', 'ritmo-subheading', 'Invitaciones recibidas'));
      invitations.forEach(function (invitation, index) {
        var inviter = socialSnapshot.users.filter(function (user) {
          return user.username === invitation.host;
        })[0];
        var row = document.createElement('div');
        row.className = 'ritmo-suggestion ritmo-invitation-row';
        row.appendChild(text('span', '', (invitation.name || 'Sala Ritmo') +
          ' · te invita ' + (inviter ? inviter.nickname : invitation.host)));
        row.appendChild(button('Aceptar', function () {
          var control = this;
          control.disabled = true;
          ritmo.joinInvitedSession(invitation.sessionId).then(function () {
            setMessage('');
          }).catch(function (error) {
            setMessage('No se pudo aceptar la invitación: ' + error.message);
          }).then(function () { control.disabled = false; });
        }, 'direct-invite-' + index, true));
        row.appendChild(button('Rechazar', function () {
          var control = this;
          control.disabled = true;
          ritmo.rejectInvite(invitation.sessionId).then(function () {
            setMessage('');
          }).catch(function (error) {
            setMessage('No se pudo rechazar la invitación: ' + error.message);
            control.disabled = false;
          });
        }, 'reject-invite-' + index));
        invitationSection.appendChild(row);
      });
      panel.appendChild(invitationSection);

      var joinCards = document.createElement('div');
      joinCards.className = 'ritmo-lobby-grid';
      var createCard = document.createElement('section');
      createCard.className = 'ritmo-card ritmo-create-card';
      createCard.appendChild(text('h3', 'ritmo-subheading', 'Crear una sala'));
      var createLabel = text('label', 'ritmo-label', 'Nombre de la sala');
      var nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.maxLength = 80;
      nameInput.value = 'Sala de escucha';
      nameInput.className = 'ritmo-input';
      nameInput.setAttribute('data-ritmo-focus', 'create-name');
      createLabel.appendChild(nameInput);
      nameInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') createCard.querySelector('button').click();
      });
      createCard.appendChild(createLabel);
      createCard.appendChild(button('Crear sala', function () {
        var createButton = this;
        createButton.disabled = true;
        ritmo.createSession(nameInput.value).then(function () {
          setMessage('');
        }).catch(function (error) {
          setMessage('No se pudo crear Ritmo: ' + error.message);
        }).then(function () { createButton.disabled = false; });
      }, 'create'));

      var joinCard = document.createElement('section');
      joinCard.className = 'ritmo-card ritmo-join-card';
      joinCard.appendChild(text('h3', 'ritmo-subheading', 'Unirse a una sala'));
      var joinLabel = text('label', 'ritmo-label', 'Código de Ritmo');
      var joinInput = document.createElement('input');
      joinInput.type = 'text';
      joinInput.autocomplete = 'off';
      joinInput.placeholder = '8 caracteres';
      joinInput.className = 'ritmo-input';
      joinInput.setAttribute('data-ritmo-focus', 'join-code');
      joinLabel.appendChild(joinInput);
      joinInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') joinCard.querySelector('button').click();
      });
      joinCard.appendChild(joinLabel);
      joinCard.appendChild(button('Unirse a la sala', function () {
        var joinButton = this;
        joinButton.disabled = true;
        ritmo.joinSession(joinInput.value).then(function () {
          setMessage('');
        }).catch(function (error) {
          setMessage('No se pudo unir a Ritmo: ' + error.message);
        }).then(function () { joinButton.disabled = false; });
      }, 'join', true));
      createCard.querySelector('button').classList.add('primary-button');
      joinCards.appendChild(createCard);
      joinCards.appendChild(joinCard);
      panel.appendChild(joinCards);
    } else {
      panel.classList.add('ritmo-dashboard--active');
      var sessionHero = document.createElement('header');
      sessionHero.className = 'ritmo-hero ritmo-session-hero';
      sessionHero.appendChild(text('p', 'ritmo-eyebrow', snapshot.role === 'host' ? 'ANFITRIÓN' : 'INVITADO'));
      sessionHero.appendChild(text('h2', '', snapshot.name || 'Sala Ritmo'));
      sessionHero.appendChild(text('p', 'ritmo-copy',
        snapshot.role === 'host' ?
          'Tú controlas la música. La sala se cierra sola si todos los invitados se van.' :
          'Escuchas lo mismo que el anfitrión. Pide canciones desde el buscador.'));
      function displayName(user) {
        var found = socialSnapshot.users.filter(function (item) { return item.username === user; })[0];
        if (found) return found.nickname;
        return user === api.username && socialSnapshot.profile ? socialSnapshot.profile.nickname : user;
      }
      panel.appendChild(sessionHero);
      var shareCard = document.createElement('section');
      shareCard.className = 'ritmo-card ritmo-share-card';
      shareCard.appendChild(text('p', 'ritmo-label', 'Código para unirse'));
      shareCard.appendChild(text('strong', 'ritmo-code', snapshot.sessionId));
      panel.appendChild(shareCard);

      var participantNames = [snapshot.host].concat(snapshot.participants.map(function (participant) {
        return participant.user;
      }));
      var participantSection = document.createElement('section');
      participantSection.className = 'ritmo-card ritmo-participants-card';
      participantSection.appendChild(text('h3', 'ritmo-subheading',
        'Participantes (' + participantNames.length + ')'));
      var participantList = document.createElement('div');
      participantList.className = 'ritmo-participant-list';
      participantNames.forEach(function (username) {
        var participant = document.createElement('div');
        participant.className = 'ritmo-participant-chip';
        participant.appendChild(text('span', 'ritmo-participant-avatar',
          displayName(username).slice(0, 1).toUpperCase()));
        var name = text('span', 'ritmo-participant-name', displayName(username));
        participant.appendChild(name);
        participant.appendChild(text('span', 'ritmo-participant-role',
          username === snapshot.host ? 'Anfitrión' : 'Escuchando'));
        if (snapshot.role === 'host' && username !== snapshot.host) {
          var kick = button('Expulsar', function () {
            if (kick.textContent !== '¿Seguro?') {
              kick.textContent = '¿Seguro?';
              return;
            }
            kick.disabled = true;
            ritmo.kickUser(username).then(function () {
              setMessage(displayName(username) + ' ya no está en la sala');
            }).catch(function (error) {
              setMessage('No se pudo expulsar: ' + error.message);
              kick.disabled = false;
            });
          }, 'kick-' + username);
          participant.appendChild(kick);
        }
        participantList.appendChild(participant);
      });
      participantSection.appendChild(participantList);
      panel.appendChild(participantSection);

      var queueMode = snapshot.queueMode === 'open' ? 'open' : 'requests';
      var queueModeCard = document.createElement('section');
      queueModeCard.className = 'ritmo-card ritmo-queue-mode-card';
      queueModeCard.appendChild(text('h3', 'ritmo-subheading', 'Modo de cola compartida'));
      queueModeCard.appendChild(text('p', 'ritmo-copy', queueMode === 'open' ?
        'Cola abierta: los miembros añaden canciones directamente.' :
        'Cola cerrada: los miembros solicitan canciones y tú decides.'));
      if (snapshot.role === 'host') {
        var modeControls = document.createElement('div');
        modeControls.className = 'ritmo-queue-mode-controls';
        [
          { mode: 'requests', label: 'Solicitudes' },
          { mode: 'open', label: 'Cola abierta' }
        ].forEach(function (option) {
          var modeButton = button(option.label, function () {
            if (option.mode === queueMode) return;
            modeControls.querySelectorAll('button').forEach(function (control) {
              control.disabled = true;
            });
            ritmo.setQueueMode(option.mode).then(function () {
              setMessage(option.mode === 'open' ?
                'Cola abierta para todos los participantes' : 'Cola cerrada: solicitudes al líder');
            }).catch(function (error) {
              setMessage('No se pudo cambiar el modo de cola: ' + error.message);
            }).then(function () {
              modeControls.querySelectorAll('button').forEach(function (control) {
                control.disabled = false;
              });
            });
          }, 'queue-mode-' + option.mode, option.mode === queueMode);
          modeButton.classList.add('ritmo-queue-mode-button');
          modeButton.setAttribute('aria-pressed', String(option.mode === queueMode));
          modeControls.appendChild(modeButton);
        });
        queueModeCard.appendChild(modeControls);
      } else {
        var modeStatus = text('span', 'ritmo-queue-mode-status',
          queueMode === 'open' ? 'Abierta' : 'Solicitudes');
        modeStatus.setAttribute('aria-label', 'Modo actual: ' +
          (queueMode === 'open' ? 'cola abierta' : 'solicitudes al líder'));
        queueModeCard.appendChild(modeStatus);
      }
      panel.appendChild(queueModeCard);

      if (snapshot.role === 'host') {
        var sentInvitations = document.createElement('section');
        sentInvitations.className = 'ritmo-card ritmo-sent-invitations-card';
        sentInvitations.appendChild(text('h3', 'ritmo-subheading', 'Invitaciones enviadas'));
        var friends = socialSnapshot.users.filter(function (user) { return user.isFriend; });
        if (!friends.length) {
          sentInvitations.appendChild(text('p', 'ritmo-copy',
            'Añade amigos desde Social para poder invitarlos directamente a esta sala.'));
        }
        friends.slice().sort(function (left, right) {
          return Number(right.online) - Number(left.online) || left.nickname.localeCompare(right.nickname);
        }).forEach(function (friend, index) {
          var isInvited = (snapshot.invited || []).indexOf(friend.username) !== -1;
          var isRejected = (snapshot.rejected || []).indexOf(friend.username) !== -1;
          var participant = snapshot.participants.some(function (participant) {
            return participant.user === friend.username;
          });
          var invitationStatus = participant ? 'accepted' :
            (isRejected ? 'rejected' : (isInvited ? 'pending' : 'none'));
          var row = document.createElement('div');
          row.className = 'ritmo-suggestion ritmo-invitation-row';
          row.appendChild(text('span', '', friend.nickname + (friend.online ? ' · en línea' : '')));
          if (invitationStatus !== 'none') {
            var statusLabels = {
              pending: 'Pendiente de aceptación',
              accepted: 'Aceptada',
              rejected: 'Rechazada'
            };
            var badge = text('span', 'ritmo-invite-status is-' + invitationStatus,
              statusLabels[invitationStatus]);
            badge.setAttribute('aria-label', 'Invitación ' + statusLabels[invitationStatus].toLowerCase());
            row.appendChild(badge);
          }
          row.appendChild(button(
            invitationStatus === 'rejected' ? 'Volver a invitar' : 'Invitar a Ritmo',
            function () {
              var control = this;
              control.disabled = true;
              ritmo.inviteUser(friend.username).then(function () {
                setMessage('Invitación enviada a ' + friend.nickname);
              }).catch(function (error) {
                setMessage('No se pudo invitar a ' + friend.nickname + ': ' + error.message);
              }).then(function () { control.disabled = false; });
            },
            'invite-friend-' + index
          ));
          if (invitationStatus === 'pending' || invitationStatus === 'accepted') {
            row.lastChild.disabled = true;
          }
          sentInvitations.appendChild(row);
        });
        panel.appendChild(sentInvitations);
      }

      var currentTrackId = snapshot.currentTrack && snapshot.currentTrack.trackId;
      var currentTrack = currentTrackId && ritmoTrackCache[currentTrackId];
      var nowPlaying = currentTrack ?
        currentTrack.title + ' · ' + (currentTrack.artist || 'Artista desconocido') :
        (currentTrackId ? 'Cargando canción…' : 'Nada en reproducción');
      var nowPlayingElement = text('p', 'ritmo-current-track', '');
      setIconText(nowPlayingElement, snapshot.isPlaying ? 'playing' : 'pause', nowPlaying);
      var nowPlayingCard = document.createElement('section');
      nowPlayingCard.className = 'ritmo-card ritmo-now-playing-card';
      nowPlayingCard.appendChild(text('h3', 'ritmo-subheading', 'Reproducción compartida'));
      var nowPlayingDetails = document.createElement('div');
      nowPlayingDetails.className = 'ritmo-now-playing-details';
      var nowPlayingCover = document.createElement('img');
      nowPlayingCover.className = 'ritmo-track-cover';
      nowPlayingCover.alt = '';
      nowPlayingCover.setAttribute('aria-hidden', 'true');
      setCover(nowPlayingCover, currentTrack && (currentTrack.coverArt || currentTrack.albumId), 240);
      nowPlayingDetails.appendChild(nowPlayingCover);
      var nowPlayingCopy = document.createElement('div');
      nowPlayingCopy.className = 'ritmo-track-copy';
      nowPlayingCopy.appendChild(nowPlayingElement);
      if (currentTrack) {
        setIconText(nowPlayingElement, snapshot.isPlaying ? 'playing' : 'pause',
          currentTrack.title || 'Canción sin título');
        nowPlayingCopy.appendChild(text('span', 'ritmo-track-artist',
          currentTrack.artist || 'Artista desconocido'));
      }
      var progress = document.createElement('div');
      progress.className = 'ritmo-progress';
      var track = text('span', 'ritmo-progress-track', '');
      track.appendChild(text('span', 'ritmo-progress-fill', ''));
      progress.appendChild(track);
      progress.appendChild(text('span', 'ritmo-progress-time', ''));
      progress.hidden = !currentTrackId;
      nowPlayingDetails.appendChild(nowPlayingCopy);
      nowPlayingCard.appendChild(nowPlayingDetails);
      nowPlayingCopy.appendChild(progress);
      panel.appendChild(nowPlayingCard);

      // Rellena título y portada de una canción, consultándola solo una vez.
      function describeTrack(trackId, label, detail, cover) {
        function show(song) {
          label.textContent = song.title || 'Canción sin título';
          detail.textContent = (song.artist || 'Artista desconocido') + detail.getAttribute('data-suffix');
          setCover(cover, song.coverArt || song.albumId, 128);
        }
        if (ritmoTrackCache[trackId]) {
          show(ritmoTrackCache[trackId]);
          return;
        }
        label.textContent = 'Cargando canción…';
        api.getSong(trackId).then(function (song) {
          if (!song) throw new Error('Canción no disponible');
          ritmoTrackCache[trackId] = song;
          show(song);
        }).catch(function () { label.textContent = 'Canción no disponible'; });
      }

      function songRow(parent) {
        var row = document.createElement('div');
        row.className = 'ritmo-song-row';
        var cover = document.createElement('img');
        cover.className = 'ritmo-track-cover ritmo-suggestion-cover';
        cover.alt = '';
        row.appendChild(cover);
        var copy = document.createElement('div');
        copy.className = 'ritmo-track-copy';
        var label = text('strong', 'ritmo-suggestion-title', '');
        var detail = text('span', 'ritmo-track-artist', '');
        copy.appendChild(label);
        copy.appendChild(detail);
        row.appendChild(copy);
        parent.appendChild(row);
        return { row: row, cover: cover, label: label, detail: detail };
      }

      var upNextCard = document.createElement('section');
      upNextCard.className = 'ritmo-card ritmo-up-next-card';
      var upcoming = snapshot.playQueue || [];
      upNextCard.appendChild(text('h3', 'ritmo-subheading', 'A continuación (' + upcoming.length + ')'));
      if (!upcoming.length) {
        upNextCard.appendChild(text('p', 'ritmo-copy', 'No hay más canciones en la cola.'));
      }
      upcoming.slice(0, 8).forEach(function (item) {
        var parts = songRow(upNextCard);
        parts.detail.setAttribute('data-suffix', ' · añadida por ' + displayName(item.addedBy));
        describeTrack(item.trackId, parts.label, parts.detail, parts.cover);
      });

      var searchCard = document.createElement('section');
      searchCard.className = 'ritmo-card ritmo-search-card';
      var guest = snapshot.role === 'guest';
      var actionLabel = !guest ? 'Añadir a la cola' : queueMode === 'open' ? 'Añadir' : 'Pedir';
      searchCard.appendChild(text('h3', 'ritmo-subheading', guest ? 'Pedir una canción' : 'Añadir canciones'));
      var searchForm = document.createElement('form');
      searchForm.className = 'ritmo-search-form';
      var searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'ritmo-input';
      searchInput.placeholder = 'Título o artista';
      searchInput.value = ritmoSearch.query;
      searchInput.setAttribute('aria-label', 'Buscar canciones para la sala');
      searchInput.setAttribute('data-ritmo-focus', 'room-search');
      searchInput.addEventListener('input', function () { ritmoSearch.query = searchInput.value; });
      var searchSubmit = document.createElement('button');
      searchSubmit.type = 'submit';
      searchSubmit.className = 'ritmo-action';
      searchSubmit.textContent = 'Buscar';
      searchForm.appendChild(searchInput);
      searchForm.appendChild(searchSubmit);
      searchForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var query = searchInput.value.trim();
        if (!query) return;
        var search = ritmoSearch = { query: query, songs: [], message: 'Buscando…' };
        function done() {
          if (search === ritmoSearch && activeSection === 'ritmo') renderRitmo(ritmoSnapshot);
        }
        done();
        api.search(query).then(function (result) {
          search.songs = (result.song || []).slice(0, 8);
          search.message = search.songs.length ? '' : 'No se encontraron canciones.';
          done();
        }).catch(function (error) {
          search.message = 'No se pudo buscar: ' + error.message;
          done();
        });
      });
      searchCard.appendChild(searchForm);
      if (ritmoSearch.message) searchCard.appendChild(text('p', 'ritmo-copy', ritmoSearch.message));
      ritmoSearch.songs.forEach(function (song) {
        var parts = songRow(searchCard);
        setCover(parts.cover, song.coverArt || song.albumId, 128);
        parts.label.textContent = song.title || 'Canción sin título';
        parts.detail.textContent = song.artist || 'Artista desconocido';
        var add = button(actionLabel, function () {
          if (guest) {
            queueTracksOrSuggest([song], 0, true, add);
            return;
          }
          if (SonarisKVPlayer.getCurrentTrack()) SonarisKVPlayer.addToQueue(song);
          else SonarisKVPlayer.playQueue([song], api, 0);
          showToast('Canción añadida a la sala');
          ritmo.poll();
        }, 'room-add-' + song.id);
        parts.row.appendChild(add);
      });
      panel.appendChild(upNextCard);
      panel.appendChild(searchCard);

      if (currentTrackId && !currentTrack) {
        api.getSong(currentTrackId).then(function (track) {
          if (!track) throw new Error('No se encontró la canción actual en Navidrome.');
          ritmoTrackCache[currentTrackId] = track;
          var live = ritmo.getSnapshot();
          if (!items.contains(nowPlayingElement) || !live.active || !live.currentTrack ||
              String(live.currentTrack.trackId) !== String(currentTrackId)) return;
          setIconText(nowPlayingElement, live.isPlaying ? 'playing' : 'pause',
            track.title || 'Canción sin título');
          nowPlayingCopy.appendChild(text('span', 'ritmo-track-artist',
            track.artist || 'Artista desconocido'));
          setCover(nowPlayingCover, track.coverArt || track.albumId, 240);
        }).catch(function (error) {
          if (items.contains(nowPlayingElement)) {
            nowPlayingElement.textContent = 'No se pudo cargar la canción: ' + error.message;
          }
        });
      }

      if (snapshot.role === 'host' && snapshot.suggestions.length) {
        var suggestionsSection = document.createElement('section');
        suggestionsSection.className = 'ritmo-card ritmo-suggestions-card';
        suggestionsSection.appendChild(text('h3', 'ritmo-subheading', 'Sugerencias pendientes'));
        snapshot.suggestions.forEach(function (suggestion, index) {
          var suggestionKey = suggestion.addedBy + '\u0000' +
            (suggestion.requestId || suggestion.trackId);
          var row = document.createElement('div');
          row.className = 'ritmo-suggestion ritmo-pending-suggestion';
          var cover = document.createElement('img');
          cover.className = 'ritmo-track-cover ritmo-suggestion-cover';
          cover.alt = '';
          cover.setAttribute('aria-hidden', 'true');
          var cached = ritmoTrackCache[suggestion.trackId];
          setCover(cover, cached && (cached.coverArt || cached.albumId), 128);
          row.appendChild(cover);
          var details = document.createElement('div');
          details.className = 'ritmo-suggestion-details';
          var label = text('strong', 'ritmo-suggestion-title',
            cached ? (cached.title || 'Canción sin título') : 'Cargando canción…');
          var artistLabel = text('span', 'ritmo-track-artist',
            cached ? (cached.artist || 'Artista desconocido') : '');
          var requester = text('span', 'ritmo-suggestion-requester',
            'Solicitada por ' + displayName(suggestion.addedBy));
          details.appendChild(label);
          details.appendChild(artistLabel);
          details.appendChild(requester);
          row.appendChild(details);
          var accept = button('Añadir a la cola', function () {
            accept.disabled = true;
            ritmo.acceptSuggestion(suggestion).then(function () {
              setMessage('Canción añadida a la cola compartida');
            }).catch(function (error) {
              setMessage('No se pudo añadir la sugerencia: ' + error.message);
              accept.disabled = false;
            });
          }, 'suggestion-' + index);
          var reject = button('Rechazar', function () {
            accept.disabled = true;
            reject.disabled = true;
            ritmo.rejectSuggestion(suggestion).then(function () {
              setMessage('Solicitud rechazada');
            }).catch(function (error) {
              setMessage('No se pudo rechazar la solicitud: ' + error.message);
              accept.disabled = false;
              reject.disabled = false;
            });
          }, 'reject-suggestion-' + index);
          row.appendChild(accept);
          row.appendChild(reject);
          suggestionsSection.appendChild(row);
          if (cached) {
            setCover(cover, cached.coverArt || cached.albumId, 128);
          } else {
            api.getSong(suggestion.trackId).then(function (track) {
              if (!track) throw new Error('Canción no disponible');
              ritmoTrackCache[suggestion.trackId] = track;
              label.textContent = track.title || 'Canción sin título';
              artistLabel.textContent = track.artist || 'Artista desconocido';
              setCover(cover, track.coverArt || track.albumId, 128);
            }).catch(function () {
              label.textContent = 'Canción no disponible';
            });
          }
          accept.setAttribute('data-suggestion-key', suggestionKey);
        });
        panel.appendChild(suggestionsSection);
      }
      if (snapshot.role === 'guest' && snapshot.pending.length) {
        var pendingSection = document.createElement('section');
        pendingSection.className = 'ritmo-card ritmo-pending-card';
        pendingSection.appendChild(text('h3', 'ritmo-subheading', 'Tus sugerencias pendientes'));
        snapshot.pending.forEach(function (suggestion) {
          var parts = songRow(pendingSection);
          parts.detail.setAttribute('data-suffix', ' · esperando al anfitrión');
          describeTrack(suggestion.trackId || suggestion.id, parts.label, parts.detail, parts.cover);
        });
        panel.appendChild(pendingSection);
      }
      var leaveButton = button(snapshot.role === 'host' ? 'Cerrar sala' : 'Salir de Ritmo', function () {
        this.disabled = true;
        ritmo.leave().then(function () { setMessage(''); }).catch(function (error) {
          setMessage('No se pudo salir de Ritmo: ' + error.message);
        });
      }, 'leave');
      leaveButton.classList.add('ritmo-leave-action');
      // Arriba, a mano, sin tener que bajar hasta el final.
      sessionHero.appendChild(leaveButton);
    }

    if (snapshot.error) {
      panel.appendChild(text('p', 'ritmo-error', snapshot.error));
    }
    items.appendChild(panel);
    updateRitmoProgress();
    if (previousFocus) {
      Array.prototype.some.call(items.querySelectorAll('[data-ritmo-focus]'), function (element) {
        if (element.getAttribute('data-ritmo-focus') !== previousFocus) return false;
        if (element.tagName === 'INPUT' && previousValue) {
          element.value = previousValue;
          if (typeof previousSelection === 'number' && element.setSelectionRange) {
            element.setSelectionRange(previousSelection, previousSelection);
          }
        }
        element.focus();
        return true;
      });
    }
  }

  var queueFocus = null;

  function restoreQueueFocus(queueItems) {
    if (!queueFocus) return;
    var wanted = queueFocus;
    queueFocus = null;
    var row = queueItems.querySelector('[data-queue-index="' + wanted.index + '"]') ||
      queueItems.lastElementChild;
    var target = row && (row.querySelector('[aria-label="' + wanted.label + '"]:not([disabled])') ||
      row.querySelector('button:not([disabled])'));
    (target || document.getElementById('queue-close')).focus();
  }

  // La que suena no se mueve y ninguna puede colocarse por encima de ella.
  function updateQueueButtons(row, currentIndex, total) {
    var index = Number(row.getAttribute('data-queue-index'));
    var fixed = SonarisKVPlayer.isPlaybackLocked() || index === currentIndex;
    row.querySelector('.queue-up').disabled = fixed || index - 1 <= currentIndex || index - 1 < 0;
    row.querySelector('.queue-down').disabled = fixed || index + 1 >= total;
  }

  function dropSong() {
    if (!liftedSong) return;
    liftedSong.row.classList.remove('is-lifted');
    liftedSong.row.querySelector('.queue-song').removeAttribute('data-lifted');
    liftedSong = null;
  }

  function liftSong(row, track, quiet) {
    var index = Number(row.getAttribute('data-queue-index'));
    if (SonarisKVPlayer.isPlaybackLocked()) return showToast('En Ritmo la cola la lleva el anfitrión');
    dropSong();
    liftedSong = { row: row, track: track, index: index };
    row.classList.add('is-lifted');
    row.querySelector('.queue-song').setAttribute('data-lifted', '');
    if (!quiet) showToast('Arriba y abajo para moverla · OK para soltarla');
  }

  // Se mueve la vecina, no la levantada: así esta no pierde el foco ni hay que redibujar la cola.
  function moveLifted(direction) {
    if (!liftedSong || (direction !== 'up' && direction !== 'down')) return;
    var row = liftedSong.row;
    var other = direction === 'up' ? row.previousElementSibling : row.nextElementSibling;
    if (!other || !other.classList.contains('queue-row')) return;
    var from = Number(row.getAttribute('data-queue-index'));
    var to = Number(other.getAttribute('data-queue-index'));
    movingQueueRow = true;
    SonarisKVPlayer.moveInQueue(from, to);
    movingQueueRow = false;
    row.parentNode.insertBefore(other, direction === 'up' ? row.nextSibling : row);
    row.setAttribute('data-queue-index', String(to));
    other.setAttribute('data-queue-index', String(from));
    var queue = SonarisKVPlayer.getQueue();
    var total = queue.tracks.length - (queue.index >= 0 ? 1 : 0);
    updateQueueButtons(row, -1, total);
    updateQueueButtons(other, -1, total);
    liftedSong.index = to;
    SonarisTv.focus(row.querySelector('.queue-song'));
  }

  function queueRow(track, index, currentIndex, total) {
    var row = document.createElement('div');
    row.className = 'queue-row' + (index === currentIndex ? ' is-current' : '');
    row.setAttribute('data-queue-index', String(index));
    function at() { return Number(row.getAttribute('data-queue-index')); }
    var cover = document.createElement('img');
    cover.className = 'queue-track-cover';
    cover.alt = '';
    cover.setAttribute('aria-hidden', 'true');
    setCover(cover, track.coverArt || track.albumId, 72);
    row.appendChild(cover);
    var song = document.createElement('button');
    song.type = 'button';
    song.className = 'queue-track-info queue-song';
    var name = document.createElement('span');
    name.className = 'queue-track-name';
    var trackTitle = track.title || 'Canción sin título';
    if (index === currentIndex) setIconText(name, 'playing', trackTitle);
    else name.textContent = trackTitle;
    song.appendChild(name);
    if (track.artist) {
      var artist = document.createElement('span');
      artist.className = 'queue-track-artist';
      artist.textContent = track.artist;
      song.appendChild(artist);
    }
    song.setAttribute('data-long-press', '');
    song.addEventListener('sonaris:longpress', function () { liftSong(row, track); });
    song.addEventListener('sonaris:step', function (event) { moveLifted(event.detail); });
    song.addEventListener('sonaris:drop', function () {
      dropSong();
      showToast('Canción colocada');
    });
    song.addEventListener('click', function () { showToast('Mantén OK para moverla'); });
    row.appendChild(song);
    [['queue-up', 'move-up', -1, 'Mover hacia arriba'],
      ['queue-down', 'move-down', 1, 'Mover hacia abajo']].forEach(function (control) {
      var move = document.createElement('button');
      move.type = 'button';
      move.className = control[0];
      setIcon(move, control[1]);
      move.setAttribute('aria-label', control[3]);
      move.addEventListener('click', function () {
        var from = at();
        queueFocus = { index: from + control[2], label: control[3] };
        SonarisKVPlayer.moveInQueue(from, from + control[2]);
      });
      row.appendChild(move);
    });
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'queue-remove';
    setIcon(remove, 'remove');
    remove.setAttribute('aria-label', 'Quitar de la cola');
    remove.disabled = SonarisKVPlayer.isPlaybackLocked();
    remove.addEventListener('click', function () {
      queueFocus = { index: at(), label: 'Quitar de la cola' };
      SonarisKVPlayer.removeFromQueue(at());
    });
    row.appendChild(remove);
    updateQueueButtons(row, currentIndex, total);
    return row;
  }

  // La cola solo se dibuja mientras está abierta: con cientos de canciones, rehacerla en
  // cada cambio de canción congelaba la TV.
  function renderQueue(tracks, currentIndex) {
    var queueCount = document.getElementById('queue-count');
    if (queueCount) queueCount.textContent = String(tracks.length);
    markPlayingRows();
    // Moviendo una canción las filas ya se recolocan solas.
    if (movingQueueRow) return;
    var queueItems = document.getElementById('queue-items');
    var lifted = liftedSong;
    liftedSong = null;
    queueItems.textContent = '';
    if (document.getElementById('queue-panel').hidden) return;
    // La vista recibe solo las canciones pendientes.
    var first = Math.max(0, currentIndex);
    var fragment = document.createDocumentFragment();
    for (var index = first; index < tracks.length; index += 1) {
      fragment.appendChild(queueRow(tracks[index], index, currentIndex, tracks.length));
    }
    queueItems.appendChild(fragment);
    if (!tracks.length) {
      var empty = document.createElement('p');
      empty.className = 'card-subtitle';
      empty.textContent = 'La cola está vacía.';
      queueItems.appendChild(empty);
    }
    restoreQueueFocus(queueItems);
    // Si la cola cambia sola (acaba una canción), la levantada sigue en la mano.
    if (lifted) {
      var at = tracks[lifted.index] === lifted.track ? lifted.index : tracks.indexOf(lifted.track);
      var row = at > currentIndex && queueItems.querySelector('[data-queue-index="' + at + '"]');
      if (row) {
        liftSong(row, lifted.track, true);
        SonarisTv.focus(row.querySelector('.queue-song'));
      }
    }
  }

  function drawOpenQueue() {
    var queue = SonarisKVPlayer.getQueue();
    renderQueue(queue.tracks.slice(queue.index + 1), -1);
    // El foco entra en la lista de canciones: así abajo recorre canciones, no botones.
    var first = !document.getElementById('queue-panel').hidden &&
      document.querySelector('#queue-items .queue-song');
    if (first) SonarisTv.focus(first);
  }

  function showError(error) {
    if (window.console && typeof window.console.error === 'function') {
      window.console.error('No se pudo cargar el contenido de Navidrome.', error);
    }
    setMessage('No se pudo cargar el contenido. Comprueba la conexión con Navidrome.');
  }

  function loadSection(section, restoreRoute, saved) {
    if (section !== 'home') stopHomeFeatureRotation();
    if (!restoreRoute && activeSection !== section) {
      sectionMemory.save(activeSection, currentRoute, routeHistory, currentSpot());
    }
    navigationGeneration += 1;
    var generation = navigationGeneration;
    if (!restoreRoute) {
      routeHistory = [];
      currentRoute = { type: 'section', section: section };
    }
    activeSection = section;
    // Cada sección tiene su color en la hoja de estilos.
    appShell.setAttribute('data-section', section);
    document.documentElement.setAttribute('data-section', section);
    activePlaylist = null;
    libraryHeading.hidden = section === 'home';
    // La barra de secciones ya dice dónde estás: el título no se repite a la vista.
    libraryHeading.classList.add('is-section');
    backButton.hidden = true;
    createPlaylistButton.hidden = section !== 'playlists';
    clearDetail();
    clearItems();
    items.classList.toggle('is-home', section === 'home');
    items.classList.toggle('is-list', section === 'favorites' || section === 'playlists');
    items.classList.toggle('is-albums', section === 'albums');
    items.classList.toggle('is-artists', section === 'artists');
    setNowPlayingMode(section === 'now-playing');
    items.classList.toggle('is-ritmo', section === 'ritmo');
    items.classList.toggle('is-social', section === 'social');
    items.classList.toggle('is-listen', section === 'listen' || section === 'wrapped');
    items.classList.remove('is-search-results');
    if (saved && saved.route.type !== 'section') {
      routeHistory = saved.history;
      currentRoute = { type: 'section', section: section };
      restoreSpot(openRoute(saved.route), saved.spot);
      return;
    }
    setMessage('Cargando…');
    var loader;
    if (section === 'home') {
      loader = loadHome(generation);
    } else if (section === 'albums') {
      title.textContent = 'Todos los álbumes';
      loader = api.getAlbums().then(function (albums) {
        if (generation !== navigationGeneration) return;
        albums.forEach(function (album) { albumCard(album, items); });
        setMessage(albums.length ? plural(albums.length, 'álbum', 'álbumes') + ' en tu biblioteca' :
          'No se encontraron álbumes.');
      });
    } else if (section === 'artists') {
      title.textContent = 'Artistas';
      loader = api.getArtists().then(function (groups) {
        if (generation !== navigationGeneration) return;
        groups.forEach(function (group) {
          (group.artist || []).forEach(function (artist) { artistCard(artist, items); });
        });
        setMessage('');
      });
    } else if (section === 'search') {
      // Se llega desde el buscador, no desde una pestaña.
      document.querySelectorAll('.tab').forEach(function (tab) { tab.classList.remove('is-active'); });
      title.textContent = 'Buscar';
      libraryHeading.classList.remove('is-section');
      searchView.render();
      var firstRecent = restoreRoute && items.querySelector('.recent-search-open');
      if (firstRecent) firstRecent.focus();
      loader = Promise.resolve();
    } else if (section === 'now-playing') {
      title.textContent = 'Canción actual';
      renderNowPlaying(SonarisKVPlayer.getCurrentTrack());
      setMessage('');
      loader = Promise.resolve();
    } else if (section === 'wrapped') {
      title.textContent = 'Wrapped';
      loader = listenView.loadWrapped(generation);
    } else if (section === 'listen') {
      title.textContent = 'Sonaris Listen';
      loader = listenView.loadListen(generation);
    } else if (section === 'ritmo') {
      title.textContent = 'Ritmo · Escucha compartida';
      renderRitmo(ritmo ? ritmo.getSnapshot() : ritmoSnapshot);
      setMessage('');
      loader = ritmo ? ritmo.refreshInvites().then(function (snapshot) {
        ritmoSnapshot = snapshot;
        if (generation === navigationGeneration) renderRitmo(snapshot);
      }) : Promise.resolve();
    } else if (section === 'social') {
      title.textContent = 'Social · Amigos';
      renderSocial(social ? social.getSnapshot() : socialSnapshot);
      setMessage('');
      loader = social ? social.refresh() : Promise.reject(new Error('El perfil social no está disponible.'));
    } else if (section === 'playlists') {
      title.textContent = 'Listas';
      items.classList.add('is-list');
      loader = Promise.all([
        getOwnedPlaylists(),
        api.getStarred(),
        getCommunityPlaylists()
      ]).then(function (results) {
        if (generation !== navigationGeneration) return;
        var playlists = results[0] || [];
        var starred = results[1] || { song: [], album: [] };
        var communityPlaylists = results[2] || [];

        playlistsView.render([{
          key: 'playlists', label: 'Mis playlists', title: 'Mis playlists',
          listClass: 'library-items-list-grid', emptyText: 'No hay playlists creadas.',
          fill: function (list) {
            playlists.forEach(function (playlist) { playlistCard(playlist, list); });
          }
        }, {
          key: 'community-playlists', label: 'Comunidad', title: 'Playlists de la comunidad',
          listClass: 'library-items-list-grid', emptyText: 'No hay playlists musicales de otros usuarios.',
          fill: function (list) {
            communityPlaylists.forEach(function (playlist) { playlistCard(playlist, list, false, true); });
          }
        }, {
          key: 'favorite-songs', label: 'Canciones favoritas', title: 'Canciones favoritas',
          listClass: 'lists-favorite-songs-grid', emptyText: 'Aún no tienes canciones favoritas.',
          fill: function (list) {
            var songs = starred.song || [];
            songs.forEach(function (song, index) { trackRow(song, '', songs, index, null, list); });
          }
        }, {
          key: 'favorite-albums', label: 'Álbumes favoritos', title: 'Álbumes favoritos',
          listClass: 'library-items-card-grid', emptyText: 'Aún no tienes álbumes favoritos.',
          fill: function (list) {
            (starred.album || []).forEach(function (album) { albumCard(album, list); });
          }
        }]);

        var returnButton = null;
        Array.prototype.some.call(items.querySelectorAll('.playlist-open'), function (button) {
          if (button.getAttribute('data-playlist-id') === String(returnPlaylistId)) {
            returnButton = button;
            return true;
          }
          return false;
        });
        if (returnButton) returnButton.focus();
        returnPlaylistId = null;
        setMessage('');
      });
    } else {
      title.textContent = 'Descubrir';
      loader = loadDiscovery(generation);
    }
    var loading = loader.then(function () {
      if (restoreRoute && generation === navigationGeneration && section !== 'playlists') {
        var tabs = document.querySelectorAll('.tab');
        var tabToFocus = null;
        Array.prototype.some.call(tabs, function (tab) {
          if (tab.dataset.section !== section) return false;
          tabToFocus = tab;
          return true;
        });
        if (tabToFocus) tabToFocus.focus();
      }
    }).catch(function (error) {
      if (generation === navigationGeneration) showError(error);
    });
    if (saved) restoreSpot(loading, saved.spot);
  }

  function openNowPlaying() {
    var nowPlayingTab = document.querySelector('.tab[data-section="now-playing"]');
    if (!nowPlayingTab) return;
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.classList.toggle('is-active', tab === nowPlayingTab);
    });
    nowPlayingTab.focus();
    loadSection('now-playing');
  }

  function renderSearch(result) {
    libraryHeading.hidden = false;
    libraryHeading.classList.remove('is-section');
    clearItems();
    items.classList.remove('is-home');
    items.classList.remove('is-list');
    setNowPlayingMode(false);
    items.classList.remove('is-ritmo');
    items.classList.remove('is-social');
    items.classList.add('is-search-results');
    clearDetail();
    backButton.hidden = false;
    title.textContent = 'Resultados de búsqueda';
    var songs = result.song || [];
    var albums = result.album || [];
    var artists = result.artist || [];
    // Las canciones de un género usan esta misma vista, pero no son una búsqueda.
    var fromSearch = currentRoute.type === 'search';
    albums.forEach(function (album) {
      albumCard(album, items);
      if (fromSearch) searchView.track(items.lastChild, 'album', album);
    });
    songs.forEach(function (song) {
      trackRow(song);
      if (fromSearch) {
        searchView.track(items.lastChild.querySelector('.track-title-link'), 'song', song);
      }
    });
    artists.forEach(function (artist) {
      artistCard(artist, items);
      if (fromSearch) searchView.track(items.lastChild, 'artist', artist);
    });
    var count = songs.length + albums.length + artists.length;
    setMessage(count ? plural(count, 'resultado', 'resultados') : 'No se encontraron resultados.');
  }

  function search(query, pushHistory) {
    if (!query.trim()) return;
    if (pushHistory !== false) routeHistory.push(currentRoute);
    currentRoute = { type: 'search', query: query.trim() };
    var generation = ++navigationGeneration;
    setMessage('Buscando…');
    return api.search(query.trim()).then(function (result) {
      if (generation === navigationGeneration) renderSearch(result);
    }).catch(function (error) {
      if (generation === navigationGeneration) showError(error);
    });
  }

  function openGenre(genre, pushHistory) {
    genre = typeof genre === 'string' ? genre.trim() : '';
    if (!genre) return;
    if (pushHistory !== false) routeHistory.push(currentRoute);
    currentRoute = { type: 'genre', genre: genre };
    var generation = ++navigationGeneration;
    document.getElementById('search-query').value = genre;
    backButton.hidden = false;
    backButton.focus();
    setMessage('Cargando canciones del género ' + genre + '…');
    return api.getSongsByGenre(genre).then(function (songs) {
      if (generation !== navigationGeneration) return;
      renderSearch({ song: songs });
      title.textContent = 'Género: ' + genre;
      setMessage(songs.length ? plural(songs.length, 'canción', 'canciones') + ' en este género.' :
        'No hay canciones disponibles para este género.');
    }).catch(function (error) {
      if (generation === navigationGeneration) showError(error);
    });
  }

  passwordToggle.addEventListener('click', function () {
    var revealing = passwordInput.type === 'password';
    passwordInput.type = revealing ? 'text' : 'password';
    passwordToggle.setAttribute('aria-pressed', String(revealing));
    passwordToggle.setAttribute('aria-label', revealing ? 'Ocultar contraseña' : 'Mostrar contraseña');
    passwordToggle.querySelector('.connect-password-eye').src =
      'assets/icons/' + (revealing ? 'eye-off' : 'eye') + '.svg?v=3';
  });

  rememberSessionButton.addEventListener('click', function () {
    var enableRemember = !isRememberSessionEnabled();
    connectError.textContent = '';
    if (!enableRemember) {
      var clearError = SonarisLoginStorage.clear();
      if (clearError) {
        logLoginStorageError(clearError);
        connectError.textContent = 'No se pudo borrar la sesión guardada en este dispositivo.';
        return;
      }
      rememberedLogin.credentials = null;
    }
    setRememberSessionEnabled(enableRemember);
  });

  connectForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var restoringSession = isRestoringSession;
    isRestoringSession = false;
    var data = new FormData(connectForm);
    var serverUrl = String(data.get('serverUrl') || '').trim().replace(/\/+$/, '');
    var username = String(data.get('username') || '').trim();
    var password = String(data.get('password') || '');
    var shouldRememberSession = isRememberSessionEnabled();
    var storageError = null;
    connectError.textContent = '';
    socialProfileSetup.hidden = true;
    connectForm.hidden = false;
    if (!/^https?:\/\//i.test(serverUrl)) {
      connectError.textContent = 'La dirección debe comenzar con http:// o https://';
      return;
    }
    try {
      var parsedServerUrl = new URL(serverUrl);
      if (!parsedServerUrl.hostname || parsedServerUrl.username || parsedServerUrl.password ||
          parsedServerUrl.search || parsedServerUrl.hash) {
        connectError.textContent = 'La URL del servidor no puede incluir credenciales, parámetros ni fragmentos.';
        return;
      }
    } catch (urlError) {
      connectError.textContent = 'La URL del servidor no es válida.';
      return;
    }
    if (codes) codes.close();
    api = new SubsonicApi({ serverUrl: serverUrl, username: username, password: password });
    currentUserIsAdmin = false;
    setStatus('Conectando…');
    connectForm.querySelector('button[type="submit"]').disabled = true;
    rememberSessionButton.disabled = true;
    api.ping().then(function () {
      var connectedApi = api;
      var listenReady = SonarisListen.setIdentity(serverUrl, username, function () {
        return connectedApi.sessionProof();
      });
      var adminRoleRequest = connectedApi.getUser(username).then(function (user) {
        currentUserIsAdmin = Boolean(user && user.adminRole === true);
      }).catch(function (error) {
        currentUserIsAdmin = false;
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('No se pudo confirmar el rol de administrador; se omite la sección comunitaria.', error);
        }
      });
      ritmo = SonarisKVRitmo.create({
        api: connectedApi,
        listen: SonarisListen,
        player: SonarisKVPlayer,
        username: username,
        onChange: handleRitmoChange,
        onNotice: showToast
      });
      social = SonarisKVSocial.create({
        api: connectedApi,
        listen: SonarisListen,
        player: SonarisKVPlayer,
        username: username,
        onChange: handleSocialChange
      });
      socialSearchQuery = '';
      // Social vive en Listen: se le da un momento para conectar sin frenar la entrada.
      var listenSoon = Promise.race([
        Promise.resolve(listenReady).catch(function () {}),
        new Promise(function (resolve) { window.setTimeout(resolve, 6000); })
      ]);
      return Promise.all([adminRoleRequest, listenSoon]).then(function () {
        return social.initialize();
      }).then(function () {
        if (shouldRememberSession) {
          storageError = SonarisLoginStorage.save({
            serverUrl: serverUrl,
            username: username
          });
          if (!storageError) {
            rememberedLogin.credentials = {
              serverUrl: serverUrl,
              username: username
            };
            storageError = SonarisLoginStorage.savePassword({
              serverUrl: serverUrl,
              username: username,
              password: password
            });
          }
        }
        setStatus('Preparando tu biblioteca…');
        // El inicio automático entra directo, sin la intro de imágenes.
        if (restoringSession) return null;
        return getWelcomeGalleryItems(connectedApi).then(function (candidates) {
          var allCandidates = candidates.concat(localWelcomeGalleryItems);
          var seen = {};
          allCandidates = allCandidates.filter(function (candidate) {
            if (seen[candidate.key]) return false;
            seen[candidate.key] = true;
            return true;
          });
          return startWelcomeGallery(allCandidates);
        }).then(function (hasGalleryImage) {
          if (!hasGalleryImage) return;
          return new Promise(function (resolve) { window.setTimeout(resolve, 3900); });
        }).catch(function (galleryError) {
          logWelcomeGalleryError('Navidrome', galleryError);
          return startWelcomeGallery(localWelcomeGalleryItems);
        });
      }).then(function () {
        stopWelcomeGallery(true);
        if (storageError) logLoginStorageError(storageError);
        if (socialSnapshot.ready && !socialSnapshot.hasProfile) {
          socialProfileNickname.value = socialSnapshot.suggestedNickname || '';
          if (socialSnapshot.suggestedNickname) {
            socialProfileError.textContent = 'Tu nick anterior ya está en uso. Elige otro.';
          }
          finishRestoring();
          connectForm.hidden = true;
          connectGallery.hidden = true;
          connectView.classList.remove('has-connect-gallery');
          socialProfileSetup.hidden = false;
          setStatus('Conectado · Elige tu nick');
          socialProfileNickname.focus();
          return;
        }
        enterConnectedLibrary(storageError);
      });
    }).catch(function (connectionError) {
      finishRestoring();
      stopWelcomeGallery(true);
      if (social) {
        social.close().catch(function (error) {
          if (window.console && typeof window.console.warn === 'function') {
            window.console.warn('No se pudo cerrar el perfil social tras un error.', error);
          }
        });
        social = null;
      }
      if (ritmo) {
        ritmo.close().catch(function (error) {
          if (window.console && typeof window.console.warn === 'function') {
            window.console.warn('No se pudo cerrar Ritmo tras un error.', error);
          }
        });
        ritmo = null;
      }
      if (codes) codes.close();
      api = null;
      currentUserIsAdmin = false;
      socialSnapshot = { ready: false, hasProfile: false, users: [], error: '' };
      ritmoSnapshot = { active: false, role: 'none', error: '' };
      startWelcomeGallery(localWelcomeGalleryItems);
      connectError.textContent = restoringSession ?
        'No se pudo restaurar la sesión. Comprueba la conexión e inténtalo de nuevo.' :
        connectionError.message + ' Comprueba la URL, el usuario y el acceso CORS del servidor.';
      setStatus('Sin conexión');
      if (restoringSession) serverInput.focus();
    }).then(function () {
      connectForm.querySelector('button[type="submit"]').disabled = false;
      rememberSessionButton.disabled = false;
    });
  });

  socialProfileForm.addEventListener('submit', function (event) {
    event.preventDefault();
    socialProfileError.textContent = '';
    socialProfileSubmit.disabled = true;
    socialProfileBack.disabled = true;
    social.createProfile(socialProfileNickname.value).then(function () {
      enterConnectedLibrary(null);
    }).catch(function (error) {
      socialProfileError.textContent = error.message;
      socialProfileNickname.focus();
    }).then(function () {
      socialProfileSubmit.disabled = false;
      socialProfileBack.disabled = false;
    });
  });

  socialProfileBack.addEventListener('click', function () {
    if (social) {
      social.close().catch(function (error) {
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('No se pudo cerrar el perfil social al volver al acceso.', error);
        }
      });
      social = null;
    }
    if (ritmo) {
      ritmo.close().catch(function (error) {
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('No se pudo cerrar Ritmo al volver al acceso.', error);
        }
      });
      ritmo = null;
    }
    if (codes) codes.close();
    api = null;
    currentUserIsAdmin = false;
    socialSnapshot = { ready: false, hasProfile: false, users: [], error: '' };
    ritmoSnapshot = { active: false, role: 'none', error: '' };
    socialProfileSetup.hidden = true;
    connectForm.hidden = false;
    startWelcomeGallery(localWelcomeGalleryItems);
    setStatus('Sin conexión');
    serverInput.focus();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !social) return;
    social.publishPresence().catch(function (error) {
      showError(error);
    });
    social.refresh().catch(function (error) {
      showError(error);
    });
  });

  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (item) { item.classList.remove('is-active'); });
      tab.classList.add('is-active');
      showSection(tab.dataset.section);
    });
  });

  // Las pulsaciones se anotan antes de que cambien la vista.
  ['click', 'sonaris:longpress'].forEach(function (type) {
    libraryContent.addEventListener(type, function (event) {
      var control = event.target.closest('button');
      if (control) notePressed(control);
    }, true);
  });

  function openNowPlayingFromControl(event) {
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
    if (event.type === 'keydown') event.preventDefault();
    openNowPlaying();
  }
  ['player-cover', 'player-title'].forEach(function (id) {
    var control = document.getElementById(id);
    control.addEventListener('click', openNowPlayingFromControl);
    control.addEventListener('keydown', openNowPlayingFromControl);
  });

  document.getElementById('search-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (searchInput.value.trim()) search(searchInput.value);
    else showRecentSearches();
  });

  // Pulsar OK en el buscador vacío, o borrarlo, enseña las búsquedas recientes.
  function showRecentSearches() {
    if (searchInput.value.trim() ||
        (activeSection === 'search' && currentRoute.type === 'section')) return;
    loadSection('search');
  }
  searchInput.addEventListener('click', showRecentSearches);
  searchInput.addEventListener('input', function () {
    if (activeSection === 'search' || currentRoute.type === 'search') showRecentSearches();
  });

  createPlaylistButton.addEventListener('click', function () { openPlaylistEditor(); });
  document.getElementById('playlist-editor-cancel').addEventListener('click', function () {
    document.getElementById('playlist-editor').hidden = true;
    editingPlaylist = null;
  });
  document.getElementById('playlist-editor-save').addEventListener('click', savePlaylist);
  document.getElementById('playlist-delete-cancel').addEventListener('click', function () {
    document.getElementById('playlist-delete-confirm').hidden = true;
    pendingDeletePlaylist = null;
  });
  document.getElementById('playlist-delete-submit').addEventListener('click', confirmDeletePlaylist);
  document.getElementById('playlist-picker-close').addEventListener('click', function () {
    document.getElementById('playlist-picker').hidden = true;
    pickerTrack = null;
  });
  SonarisKVPlayer.setQueueListener(renderQueue);
  // Van después de los del reproductor, que son los que abren y cierran el panel.
  document.getElementById('queue-open').addEventListener('click', drawOpenQueue);
  document.getElementById('queue-close').addEventListener('click', drawOpenQueue);
  SonarisKVPlayer.setPlayStateListener(markPlayingRows);
  SonarisKVPlayer.setPlaybackListener(function (track) {
    markPlayingRows();
    if (social) {
      social.publishPresence().catch(function (error) {
        if (window.console && typeof window.console.warn === 'function') {
          window.console.warn('No se pudo actualizar la escucha compartida.', error);
        }
      });
    }
    if (currentRoute.type === 'section' && currentRoute.section === 'now-playing' &&
        activeSection === 'now-playing') {
      renderNowPlaying(track);
    }
  });
  SonarisKVPlayer.setLyricsListener(renderNowPlayingLyrics);
  SonarisKVPlayer.setContextHandler(function (type, id, name) {
    if (type === 'artist') openArtist({ id: id, name: name });
    else if (type === 'album') openAlbum({ id: id, name: name });
  });

  window.addEventListener('pagehide', function () {
    if (!ritmo) return;
    var closingRitmo = ritmo;
    ritmo = null;
    closingRitmo.close().catch(function (error) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('No se pudo cerrar Ritmo al salir de la aplicación.', error);
      }
    });
  });

  backButton.addEventListener('click', function () {
    navigateBack();
  });

  document.getElementById('disconnect-button').addEventListener('click', function () {
    var keepCredentials = isRememberSessionEnabled();
    var sessionCredentials = keepCredentials && api ? {
      serverUrl: api.serverUrl,
      username: api.username
    } : null;
    stopHomeFeatureRotation();
    stopWelcomeGallery(true);
    if (ritmo) {
      ritmo.close().catch(function (error) {
        if (window.console && typeof window.console.error === 'function') {
          window.console.error('No se pudo cerrar Ritmo al desconectar.', error);
        }
      });
      ritmo = null;
    }
    if (social) {
      social.close().catch(function (error) {
        if (window.console && typeof window.console.error === 'function') {
          window.console.error('No se pudo cerrar el perfil social al desconectar.', error);
        }
      });
      social = null;
    }
    ritmoSnapshot = { active: false, role: 'none', error: '' };
    socialSnapshot = { ready: false, hasProfile: false, users: [], error: '' };
    socialSearchQuery = '';
    ritmoSearch = { query: '', songs: [], message: '' };
    updateRitmoBadge();
    updateSocialBadge();
    ritmoTrackCache = Object.create(null);
    SonarisKVPlayer.stop();
    SonarisListen.setIdentity(null, null);
    listenView.reset();
    playlistsView.reset();
    sectionMemory.clear();
    activeSection = 'home';
    searchInput.value = '';
    if (codes) codes.close();
    api = null;
    connectForm.reset();
    connectForm.hidden = false;
    socialProfileSetup.hidden = true;
    socialProfileError.textContent = '';
    socialProfileForm.reset();
    passwordInput.type = 'password';
    passwordToggle.setAttribute('aria-pressed', 'false');
    passwordToggle.setAttribute('aria-label', 'Mostrar contraseña');
    passwordToggle.querySelector('.connect-password-eye').src = 'assets/icons/eye.svg?v=3';
    if (sessionCredentials) {
      applyLoginCredentials(sessionCredentials);
      passwordInput.value = SonarisLoginStorage.readPassword(sessionCredentials);
    }
    libraryView.hidden = true;
    connectView.hidden = false;
    appShell.classList.add('is-connect-screen');
    appShell.removeAttribute('data-section');
    document.documentElement.removeAttribute('data-section');
    setStatus('Sin conexión');
    startWelcomeGallery(localWelcomeGalleryItems);
    document.getElementById('server-url').focus();
  });

  loadLocalWelcomeGallery().then(function (galleryItems) {
    localWelcomeGalleryItems = galleryItems;
    if (!api && !connectView.hidden) startWelcomeGallery(localWelcomeGalleryItems);
  });
  if (rememberedLogin.error) {
    logLoginStorageError(rememberedLogin.error);
    connectError.textContent = 'No se pudo restaurar la sesión guardada en este dispositivo.';
  }
  if (rememberedLogin.credentials) {
    applyLoginCredentials(rememberedLogin.credentials);
    setRememberSessionEnabled(true);
    passwordInput.value = SonarisLoginStorage.readPassword(rememberedLogin.credentials);
    if (passwordInput.value) {
      isRestoringSession = true;
      connectForm.requestSubmit();
      // Si el formulario no llegó a enviarse, no hay nada que esperar.
      if (!api) finishRestoring();
    } else {
      finishRestoring();
      connectError.textContent = 'Se recordó el servidor y el usuario. Introduce la contraseña para conectar.';
      passwordInput.focus();
    }
  } else {
    finishRestoring();
    serverInput.focus();
  }

  document.addEventListener('focusin', function (event) {
    if (!event.target.closest('.overlay-panel')) lastNonOverlayFocus = event.target;
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      var overlays = ['playlist-delete-confirm', 'playlist-editor', 'playlist-picker', 'queue-panel', 'full-player'];
      for (var index = 0; index < overlays.length; index++) {
        var overlay = document.getElementById(overlays[index]);
        if (!overlay.hidden) {
          overlay.hidden = true;
          if (overlays[index] === 'playlist-picker') pickerTrack = null;
          if (overlays[index] === 'playlist-editor') editingPlaylist = null;
          if (overlays[index] === 'playlist-delete-confirm') pendingDeletePlaylist = null;
          if (lastNonOverlayFocus && document.documentElement.contains(lastNonOverlayFocus) &&
              lastNonOverlayFocus.getClientRects().length) {
            lastNonOverlayFocus.focus();
          }
          return;
        }
      }
      if (!libraryView.hidden && !backButton.hidden) backButton.click();
    }
  });
})();
