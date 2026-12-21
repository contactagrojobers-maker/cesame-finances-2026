/* Portée d'un module ou d'un formateur : à quelles spécialités il s'adresse.
   - « general »    : tronc commun général, toutes les spécialités ;
   - « department » : tronc commun d'un département (ex. Paramédical) ;
   - « specific »   : une ou plusieurs spécialités choisies.
   Partagé entre le navigateur et le serveur. Compatible avec l'ancien champ unique « specialtyId ». */
(function (root) {
  'use strict';
  var DEFAULT_DEPARTMENTS = ['Paramédical'];

  function normalize(target) {
    target = target || {};
    var ids = Array.isArray(target.specialtyIds) ? target.specialtyIds.filter(Boolean).map(String) : [];
    if (target.scope === 'general') return { scope: 'general', department: '', specialtyIds: [] };
    if (target.scope === 'department' && target.department) return { scope: 'department', department: String(target.department), specialtyIds: [] };
    if (target.scope === 'specific' || ids.length) return { scope: 'specific', department: '', specialtyIds: ids.length ? ids : (target.specialtyId ? [String(target.specialtyId)] : []) };
    if (target.specialtyId) return { scope: 'specific', department: '', specialtyIds: [String(target.specialtyId)] };
    return null; /* rien de précisé */
  }
  function departments(specialties) {
    var seen = {}, out = [];
    DEFAULT_DEPARTMENTS.concat((specialties || []).map(function (s) { return s.department; })).forEach(function (d) { d = String(d || '').trim(); if (d && !seen[d.toLowerCase()]) { seen[d.toLowerCase()] = 1; out.push(d); } });
    return out;
  }
  /* Liste des identifiants de spécialités concernées. */
  function resolve(target, specialties) {
    var n = normalize(target); specialties = specialties || [];
    if (!n) return [];
    if (n.scope === 'general') return specialties.map(function (s) { return s.id; });
    if (n.scope === 'department') return specialties.filter(function (s) { return String(s.department || '').toLowerCase() === n.department.toLowerCase(); }).map(function (s) { return s.id; });
    var known = {}; specialties.forEach(function (s) { known[s.id] = 1; });
    return n.specialtyIds.filter(function (id) { return known[id]; });
  }
  function matches(target, specialtyId, specialties) { return resolve(target, specialties).indexOf(specialtyId) !== -1; }
  function label(target, specialties, empty) {
    var n = normalize(target);
    if (!n) return empty || 'Spécialité non précisée';
    if (n.scope === 'general') return 'Tronc commun général';
    if (n.scope === 'department') return 'Tronc commun ' + n.department;
    var names = n.specialtyIds.map(function (id) { var s = (specialties || []).find(function (x) { return x.id === id; }); return s ? s.name : null; }).filter(Boolean);
    return names.length ? names.join(', ') : (empty || 'Spécialité non précisée');
  }
  /* Champs à enregistrer (le champ « specialtyId » est gardé pour les anciens écrans quand il n'y a qu'une spécialité). */
  function fields(n) {
    n = n || { scope: '', department: '', specialtyIds: [] };
    return { scope: n.scope || '', department: n.department || '', specialtyIds: n.specialtyIds || [], specialtyId: n.scope === 'specific' && n.specialtyIds.length === 1 ? n.specialtyIds[0] : '' };
  }

  /* ---------- Navigateur : sélecteur et lecture du formulaire ---------- */
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function picker(target, specialties, options) {
    options = options || {};
    var n = normalize(target) || { scope: options.defaultScope || 'specific', department: '', specialtyIds: [] };
    var depts = departments(specialties);
    var uid = 'sc' + Math.random().toString(36).slice(2, 8);
    var deptCount = function (d) { return (specialties || []).filter(function (s) { return String(s.department || '').toLowerCase() === d.toLowerCase(); }).length; };
    return '<div class="scope-picker wide" data-scope-picker>' +
      '<b>' + esc(options.title || 'Spécialités concernées') + '</b>' +
      '<label class="scope-opt"><input type="radio" name="' + uid + '" value="general" ' + (n.scope === 'general' ? 'checked' : '') + ' /> <span><b>Tronc commun général</b><small>Toutes les spécialités (' + (specialties || []).length + ')</small></span></label>' +
      '<label class="scope-opt"><input type="radio" name="' + uid + '" value="department" ' + (n.scope === 'department' ? 'checked' : '') + ' /> <span><b>Tronc commun d’un département</b><small><select data-scope-dept>' + depts.map(function (d) { return '<option value="' + esc(d) + '" ' + (d === n.department ? 'selected' : '') + '>' + esc(d) + ' (' + deptCount(d) + ' spécialité' + (deptCount(d) > 1 ? 's' : '') + ')</option>'; }).join('') + '</select></small></span></label>' +
      '<label class="scope-opt"><input type="radio" name="' + uid + '" value="specific" ' + (n.scope === 'specific' ? 'checked' : '') + ' /> <span><b>Une ou plusieurs spécialités</b><small>Cochez celles concernées</small></span></label>' +
      '<div class="scope-list" data-scope-list>' + (specialties || []).map(function (s) { return '<label><input type="checkbox" value="' + esc(s.id) + '" ' + (n.specialtyIds.indexOf(s.id) !== -1 ? 'checked' : '') + ' /> ' + esc(s.name) + (s.department ? ' <small>· ' + esc(s.department) + '</small>' : '') + '</label>'; }).join('') + '</div>' +
      '</div>';
  }
  function wire(container) {
    var box = container && container.querySelector('[data-scope-picker]'); if (!box) return;
    var sync = function () {
      var scope = (box.querySelector('input[type=radio]:checked') || {}).value;
      box.querySelector('[data-scope-list]').classList.toggle('scope-disabled', scope !== 'specific');
    };
    box.addEventListener('change', function (e) {
      if (e.target.matches('[data-scope-list] input')) { var r = box.querySelector('input[type=radio][value=specific]'); r.checked = true; }
      if (e.target.matches('[data-scope-dept]')) { box.querySelector('input[type=radio][value=department]').checked = true; }
      sync();
    });
    box.querySelector('[data-scope-dept]').addEventListener('click', function () { box.querySelector('input[type=radio][value=department]').checked = true; sync(); });
    sync();
  }
  function read(container) {
    var box = container && container.querySelector('[data-scope-picker]'); if (!box) return null;
    var scope = (box.querySelector('input[type=radio]:checked') || {}).value || '';
    if (scope === 'general') return fields({ scope: 'general', department: '', specialtyIds: [] });
    if (scope === 'department') return fields({ scope: 'department', department: box.querySelector('[data-scope-dept]').value, specialtyIds: [] });
    var ids = Array.prototype.map.call(box.querySelectorAll('[data-scope-list] input:checked'), function (i) { return i.value; });
    return fields({ scope: ids.length ? 'specific' : '', department: '', specialtyIds: ids });
  }

  var api = { normalize: normalize, resolve: resolve, matches: matches, label: label, fields: fields, departments: departments, picker: picker, wire: wire, read: read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.CesameScope = api;
    /* Chaque sélecteur affiché dans une fenêtre est activé automatiquement. */
    var start = function () { new MutationObserver(function () { document.querySelectorAll('[data-scope-picker]:not([data-wired])').forEach(function (box) { box.setAttribute('data-wired', '1'); wire(box.parentNode); }); }).observe(document.body, { childList: true, subtree: true }); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
})(typeof window !== 'undefined' ? window : this);
