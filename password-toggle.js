/* Bouton « œil » sur tous les champs mot de passe : affiche ou masque ce qui a été saisi.
   S'applique aussi aux champs créés plus tard (fenêtres de création de compte, changement de mot de passe). */
(() => {
  const style = document.createElement('style');
  style.textContent = `
    .pw-wrap{position:relative;display:block;width:100%}
    .pw-wrap input{width:100%;padding-right:46px !important;box-sizing:border-box}
    .pw-toggle{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:36px;height:36px;border:0;background:transparent;cursor:pointer;color:#5b6b66;display:flex;align-items:center;justify-content:center;border-radius:8px;padding:0}
    .pw-toggle:hover,.pw-toggle:focus-visible{background:rgba(11,122,91,.08);color:#0b7a5b;outline:none}
    .pw-toggle svg{width:20px;height:20px}`;
  document.head.appendChild(style);
  const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  function enhance(input) {
    if (input.dataset.pw) return;
    input.dataset.pw = '1';
    const wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pw-toggle';
    const set = visible => {
      input.type = visible ? 'text' : 'password';
      button.innerHTML = visible ? eyeOff : eye;
      button.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      button.title = button.getAttribute('aria-label');
    };
    button.addEventListener('click', () => { set(input.type === 'password'); input.focus(); });
    set(false);
    wrap.appendChild(button);
    input._pwHide = () => set(false);
  }
  /* Le mot de passe est toujours remasqué à l'envoi d'un formulaire (écouté avant tout autre traitement). */
  document.addEventListener('submit', event => {
    event.target.querySelectorAll && event.target.querySelectorAll('input[data-pw]').forEach(input => input._pwHide && input._pwHide());
  }, true);
  const scan = root => root.querySelectorAll && root.querySelectorAll('input[type="password"]:not([data-pw])').forEach(enhance);
  scan(document);
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(node => { if (node.nodeType === 1) { if (node.matches && node.matches('input[type="password"]')) enhance(node); scan(node); } })))
    .observe(document.body, { childList: true, subtree: true });
})();
