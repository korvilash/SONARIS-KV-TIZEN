// Controles del administrador: abrir, cerrar el recuento y crear cada Wrapped.
(function (root) {
  'use strict';

  function day(value) {
    return new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function period(edition) {
    var from = 'Cuenta desde el ' + day(edition.from);
    if (!edition.to) return from + '. Abierto hasta que cierres el recuento.';
    if (edition.closed) return from + ' hasta el ' + day(edition.to) + '. Recuento cerrado.';
    return from + '. Deja de contar el ' + day(edition.to) + '.';
  }

  var LAST_YEAR = 9998;

  // Botones disponibles para la edición que se está viendo. `confirm` pide pulsar dos veces.
  function actions(editions, edition) {
    var latest = editions[editions.length - 1];
    var list = [{
      label: edition.unlocked ? 'Volver a bloquear para todos' : 'Desbloquear Wrapped para todos',
      payload: { year: edition.year, unlocked: !edition.unlocked }
    }];
    // Ya lo han visto: pasar a la espera del siguiente, que empieza a contar.
    var next = editions[editions.indexOf(edition) + 1];
    if (edition.year < LAST_YEAR && edition.unlocked && (edition === latest ||
        (next === latest && !latest.unlocked && !latest.announced))) {
      list.push({ label: 'Finalizar Wrapped ' + edition.year, confirm: true,
        payload: { action: 'finish', year: edition.year } });
    }
    if (edition.year !== latest.year) return list;
    list.push(latest.closed
      ? { label: 'Reabrir el recuento de ' + latest.year, payload: { action: 'reopen', year: latest.year } }
      : { label: 'Cerrar el recuento de ' + latest.year, confirm: true,
        payload: { action: 'close', year: latest.year } });
    // El siguiente se crea solo cada año; a mano se puede adelantar hasta el 9998.
    if (latest.year < LAST_YEAR) {
      list.push({ label: 'Crear Wrapped ' + (latest.year + 1), confirm: true,
        payload: { action: 'create', year: latest.year + 1 } });
    }
    if (editions.length > 1) {
      list.push({ label: 'Deshacer Wrapped ' + latest.year, confirm: true,
        payload: { action: 'delete', year: latest.year } });
    }
    return list;
  }

  // Qué ven los demás por defecto: la espera del último o el Wrapped anterior.
  // En la TV no se elige fecha.
  function teaser(latest, previous, node, run) {
    var box = node('div', 'wrapped-admin-teaser');
    box.appendChild(node('p', 'wrapped-admin-period', latest.announced
      ? 'Ahora todos ven por defecto la pantalla de bloqueo de ' + latest.year + '.'
      : 'Ahora todos ven por defecto el Wrapped ' + previous.year + '.'));
    var row = node('div', 'wrapped-admin-actions');
    var change = latest.announced ? { action: 'hide', year: latest.year }
      : { action: 'teaser', year: latest.year, at: 'now' };
    var element = node('button', 'secondary-button', latest.announced
      ? 'Mostrar por defecto el Wrapped ' + previous.year
      : 'Mostrar por defecto la pantalla de bloqueo de ' + latest.year);
    element.type = 'button';
    element.addEventListener('click', function () {
      element.disabled = true;
      run(change).catch(function () { element.disabled = false; });
    });
    row.appendChild(element);
    box.appendChild(row);
    return box;
  }

  // node(tag, className, text) crea elementos; run(payload) devuelve una promesa.
  function panel(editions, edition, node, run) {
    var box = node('section', 'wrapped-admin');
    box.appendChild(node('h3', '', 'Administrar Wrapped ' + edition.year));
    box.appendChild(node('p', 'wrapped-admin-period', period(edition)));
    var buttons = node('div', 'wrapped-admin-actions');
    actions(editions, edition).forEach(function (action) {
      var button = node('button', 'secondary-button', action.label);
      var armed = false;
      button.type = 'button';
      button.addEventListener('click', function () {
        if (action.confirm && !armed) {
          armed = true;
          button.textContent = 'Pulsa otra vez: ' + action.label;
          return;
        }
        button.disabled = true;
        run(action.payload).catch(function () {
          button.disabled = false;
          armed = false;
          button.textContent = action.label;
        });
      });
      button.addEventListener('blur', function () {
        armed = false;
        button.textContent = action.label;
      });
      buttons.appendChild(button);
    });
    box.appendChild(buttons);
    var latest = editions[editions.length - 1];
    if (edition === latest && latest.year < LAST_YEAR) {
      box.appendChild(node('p', 'wrapped-admin-period',
        'Crear el Wrapped ' + (latest.year + 1) + ' cierra en ese momento el recuento de ' + latest.year + '.'));
    }
    if (!latest.unlocked && editions.length > 1) box.appendChild(teaser(latest, editions[editions.length - 2], node, run));
    return box;
  }

  root.SonarisWrappedAdmin = { actions: actions, period: period, panel: panel };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SonarisWrappedAdmin;
})(typeof globalThis !== 'undefined' ? globalThis : this);
