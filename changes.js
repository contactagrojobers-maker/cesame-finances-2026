/* Calcul et application des modifications, partagé entre le navigateur et le serveur.
   Au lieu d'envoyer toutes les données, le navigateur n'envoie que ce qui a changé
   (éléments ajoutés, modifiés ou supprimés, repérés par leur identifiant).
   Le serveur applique ces changements sur la version la plus récente :
   deux personnes peuvent travailler en même temps sans s'écraser. */
(function (root) {
  'use strict';
  var LISTS = ['incomes', 'expenses', 'planned', 'teachers', 'requests', 'trainingModules',
    'schooling.specialties', 'schooling.learners', 'schooling.payments'];
  var MAX_ITEMS = 5000;
  var MAX_AUDIT = 100;

  function getList(doc, path) {
    var parts = path.split('.');
    var holder = doc;
    for (var i = 0; i < parts.length - 1; i++) {
      holder = holder && typeof holder[parts[i]] === 'object' ? holder[parts[i]] : null;
    }
    var list = holder ? holder[parts[parts.length - 1]] : null;
    return Array.isArray(list) ? list : [];
  }
  function setList(doc, path, list) {
    var parts = path.split('.');
    var holder = doc;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!holder[parts[i]] || typeof holder[parts[i]] !== 'object' || Array.isArray(holder[parts[i]])) holder[parts[i]] = {};
      holder = holder[parts[i]];
    }
    holder[parts[parts.length - 1]] = list;
  }
  /* Texte JSON « canonique » : clés triées, pour comparer le contenu sans tenir compte de l'ordre
     (la base de données range les clés dans son propre ordre). */
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).filter(function (k) { return value[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(value[k]); }).join(',') + '}';
    }
    return value === undefined ? 'null' : JSON.stringify(value);
  }
  function key(item) { return item && item.id !== undefined && item.id !== null ? String(item.id) : null; }

  /* Ce qui a changé entre « avant » (dernière version reçue du serveur) et « après » (écran actuel). */
  function diff(before, after) {
    var changes = { upsert: {}, remove: {}, tail: {}, audit: [] };
    LISTS.forEach(function (path) {
      var oldMap = {};
      getList(before, path).forEach(function (item) { var k = key(item); if (k) oldMap[k] = stable(item); });
      var seen = {};
      var upserts = [];
      var list = getList(after, path);
      var lastOld = -1;
      list.forEach(function (item, i) { var k = key(item); if (k && oldMap[k] !== undefined) lastOld = i; });
      var tail = [];
      list.forEach(function (item, i) {
        var k = key(item); if (!k) return;
        seen[k] = true;
        if (oldMap[k] !== stable(item)) {
          upserts.push(item);
          /* nouvel élément ajouté en fin de liste (et non en tête) */
          if (oldMap[k] === undefined && lastOld !== -1 && i > lastOld) tail.push(k);
        }
      });
      var removed = Object.keys(oldMap).filter(function (k) { return !seen[k]; });
      if (upserts.length) changes.upsert[path] = upserts;
      if (tail.length) changes.tail[path] = tail;
      if (removed.length) changes.remove[path] = removed;
    });
    var oldAudit = {};
    (Array.isArray(before && before.audit) ? before.audit : []).forEach(function (e) { oldAudit[stable(e)] = true; });
    changes.audit = (Array.isArray(after && after.audit) ? after.audit : []).filter(function (e) { return !oldAudit[stable(e)]; });
    return changes;
  }

  function isEmpty(changes) {
    return !changes || (!Object.keys(changes.upsert || {}).length && !Object.keys(changes.remove || {}).length && !(changes.audit || []).length);
  }

  /* Applique les changements sur un document (modifié sur place, puis renvoyé). */
  function apply(doc, changes) {
    if (isEmpty(changes)) return doc;
    LISTS.forEach(function (path) {
      var upserts = (changes.upsert || {})[path] || [];
      var removed = (changes.remove || {})[path] || [];
      if (!upserts.length && !removed.length) return;
      var removeSet = {};
      removed.forEach(function (id) { removeSet[String(id)] = true; });
      var list = getList(doc, path).filter(function (item) { return !removeSet[key(item)]; });
      var index = {};
      list.forEach(function (item, i) { var k = key(item); if (k) index[k] = i; });
      var tailSet = {};
      ((changes.tail || {})[path] || []).forEach(function (id) { tailSet[String(id)] = true; });
      var front = [], back = [];
      upserts.forEach(function (item) {
        var k = key(item); if (!k || removeSet[k]) return;
        if (index[k] !== undefined) list[index[k]] = item; else (tailSet[k] ? back : front).push(item);
      });
      setList(doc, path, front.concat(list, back));
    });
    if ((changes.audit || []).length) {
      doc.audit = changes.audit.concat(Array.isArray(doc.audit) ? doc.audit : []).slice(0, MAX_AUDIT);
    }
    return doc;
  }

  /* Contrôle côté serveur : refuse tout ce qui n'a pas la forme attendue. */
  function validate(changes) {
    if (!changes || typeof changes !== 'object') return 'Modifications invalides.';
    var parts = ['upsert', 'remove', 'tail'];
    for (var p = 0; p < parts.length; p++) {
      var group = changes[parts[p]] || {};
      if (typeof group !== 'object' || Array.isArray(group)) return 'Modifications invalides.';
      var paths = Object.keys(group);
      for (var i = 0; i < paths.length; i++) {
        if (LISTS.indexOf(paths[i]) === -1) return 'Rubrique inconnue : ' + paths[i];
        var values = group[paths[i]];
        if (!Array.isArray(values) || values.length > MAX_ITEMS) return 'Modifications invalides.';
        for (var j = 0; j < values.length; j++) {
          var v = values[j];
          if (parts[p] === 'upsert' && (!v || typeof v !== 'object' || Array.isArray(v) || !key(v) || key(v).length > 120)) return 'Élément invalide.';
          if (parts[p] !== 'upsert' && (typeof v !== 'string' && typeof v !== 'number')) return 'Élément invalide.';
        }
      }
    }
    if (changes.audit !== undefined && (!Array.isArray(changes.audit) || changes.audit.length > MAX_AUDIT)) return 'Historique invalide.';
    return null;
  }

  /* Les rubriques synchronisées, extraites d'un document complet. */
  function pick(doc) {
    doc = doc || {};
    var s = doc.schooling && typeof doc.schooling === 'object' ? doc.schooling : {};
    return {
      incomes: getList(doc, 'incomes'), expenses: getList(doc, 'expenses'), planned: getList(doc, 'planned'),
      teachers: getList(doc, 'teachers'), requests: getList(doc, 'requests'), audit: getList(doc, 'audit'),
      schooling: Object.assign({}, s, { specialties: getList(doc, 'schooling.specialties'), learners: getList(doc, 'schooling.learners'), payments: getList(doc, 'schooling.payments') }),
      trainingModules: getList(doc, 'trainingModules')
    };
  }

  var api = { stable: stable, diff: diff, apply: apply, isEmpty: isEmpty, validate: validate, pick: pick, LISTS: LISTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CesameChanges = api;
})(typeof window !== 'undefined' ? window : this);
