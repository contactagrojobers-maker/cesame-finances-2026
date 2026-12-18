/* Ouverture de WhatsApp avec un message déjà rédigé (numéros camerounais reconnus automatiquement). */
window.CesameWhatsApp = (() => {
  function number(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 9 && /^[62]/.test(d)) d = '237' + d;
    if (d.length === 8) d = '2376' + d;  /* anciens numéros à 8 chiffres */
    return d.length >= 11 && d.length <= 15 ? d : null;
  }
  function open(raw, text) {
    const n = number(raw);
    if (!n) { toast('Numéro de téléphone manquant ou incomplet pour ce contact.'); return false; }
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    return true;
  }
  return { number, open };
})();
