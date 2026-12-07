(function (root) {
  'use strict';

  // Lo que se elige en los resultados (artista, álbum o canción) queda guardado
  // en la TV, por servidor y usuario. No se guarda el texto escrito.
  var PREFIX = 'sonaris-kv.searches.v1.';
  var MAX_ENTRIES = 20;
  var FIELDS = {
    artist: ['id', 'name', 'coverArt', 'artistImageUrl', 'albumCount'],
    album: ['id', 'name', 'artist', 'artistId', 'coverArt'],
    // suffix y contentType deciden si hay que transcodificar el FLAC.
    song: ['id', 'title', 'artist', 'artists', 'displayArtist', 'album', 'artistId', 'albumId',
      'coverArt', 'duration', 'suffix', 'contentType', 'bitRate', 'version']
  };
  var LABELS = { artist: 'Artista', album: 'Álbum', song: 'Canción' };

  // options: items, getApi, setCover, setMessage, openArtist, openAlbum,
  // playSong, queueSong, onEmptied.
  function create(options) {
    function key() {
      var api = options.getApi();
      return PREFIX + encodeURIComponent(String(api.serverUrl).replace(/\/+$/, '')) + '.' +
        encodeURIComponent(api.username);
    }

    function valid(entry) {
      return Boolean(entry && FIELDS.hasOwnProperty(entry.type) && entry.item && entry.item.id);
    }

    function read() {
      try {
        var saved = JSON.parse(root.localStorage.getItem(key()));
        return Array.isArray(saved) ? saved.filter(valid) : [];
      } catch (error) {
        return [];
      }
    }

    function write(entries) {
      try {
        if (entries.length) root.localStorage.setItem(key(), JSON.stringify(entries));
        else root.localStorage.removeItem(key());
      } catch (error) { /* El historial es opcional. */ }
    }

    function others(type, id) {
      return read().filter(function (entry) {
        return entry.type !== type || String(entry.item.id) !== String(id);
      });
    }

    // Lo último va primero y no se repite.
    function add(type, item) {
      if (!valid({ type: type, item: item })) return;
      var copy = {};
      FIELDS[type].forEach(function (name) {
        if (item[name] !== undefined && item[name] !== null) copy[name] = item[name];
      });
      write([{ type: type, item: copy }].concat(others(type, item.id)).slice(0, MAX_ENTRIES));
    }

    // Anota el elemento al pulsar OK (o mantenerlo) en el control que lo abre.
    function track(control, type, item) {
      function remember() { add(type, item); }
      control.addEventListener('click', remember);
      control.addEventListener('sonaris:longpress', remember);
    }

    function element(tag, className, content) {
      var node = document.createElement(tag);
      node.className = className;
      if (content) node.textContent = content;
      if (tag === 'button') node.type = 'button';
      return node;
    }

    function card(entry, index) {
      var item = entry.item;
      var name = item.name || item.title || 'Sin título';
      var detail = LABELS[entry.type] +
        (entry.type !== 'artist' && item.artist ? ' · ' + item.artist : '');
      var node = element('div', 'recent-search');
      var open = element('button', 'recent-search-open');
      var image = element('img', 'recent-search-cover' + (entry.type === 'artist' ? ' is-artist' : ''));
      // La carátula del servidor llega reducida; la imagen externa, a tamaño completo.
      if (entry.type === 'artist') {
        options.setCover(image, item.coverArt, 128, item.coverArt ? '' : item.artistImageUrl);
      } else {
        options.setCover(image, item.coverArt || item.albumId || item.id, 128);
      }
      var copy = element('span', 'recent-search-copy');
      copy.appendChild(element('span', 'card-title', name));
      copy.appendChild(element('span', 'card-subtitle', detail));
      open.appendChild(image);
      open.appendChild(copy);
      open.addEventListener('click', function () {
        add(entry.type, item);
        if (entry.type === 'artist') options.openArtist(item);
        else if (entry.type === 'album') options.openAlbum(item);
        else options.playSong(item, open);
      });
      if (entry.type === 'song') {
        open.setAttribute('data-long-press', '');
        open.addEventListener('sonaris:longpress', function () { options.queueSong(item); });
      }
      var remove = element('button', 'recent-search-remove', '×');
      remove.setAttribute('aria-label', 'Quitar de las búsquedas recientes: ' + name);
      remove.addEventListener('click', function () {
        write(others(entry.type, item.id));
        render();
        // El foco pasa a la siguiente para seguir quitando con el mando.
        var left = options.items.querySelectorAll('.recent-search-remove');
        if (left.length) left[Math.min(index, left.length - 1)].focus();
        else options.onEmptied();
      });
      node.appendChild(open);
      node.appendChild(remove);
      return node;
    }

    function render() {
      var entries = read();
      options.items.textContent = '';
      options.setMessage(entries.length ? '' :
        'Lo que elijas en los resultados de búsqueda aparecerá aquí.');
      if (!entries.length) return;
      var section = element('section', 'recent-searches');
      var heading = element('div', 'recent-searches-heading');
      var clear = element('button', 'recent-searches-clear', 'Borrar todo');
      clear.addEventListener('click', function () {
        write([]);
        render();
        options.onEmptied();
      });
      heading.appendChild(element('h2', '', 'Búsquedas recientes'));
      heading.appendChild(clear);
      section.appendChild(heading);
      var list = element('div', 'recent-search-list');
      entries.forEach(function (entry, index) { list.appendChild(card(entry, index)); });
      section.appendChild(list);
      options.items.appendChild(section);
    }

    return { add: add, track: track, render: render };
  }

  root.SonarisSearchView = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SonarisSearchView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
