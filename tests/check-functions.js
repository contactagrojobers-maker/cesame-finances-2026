/* L'offre gratuite de Vercel accepte au maximum 12 fonctions serveur (fichiers de /api ne commençant pas par « _ »).
   Au-delà, la mise en ligne échoue : ce test le signale avant. */
const fs = require('fs'), path = require('path');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const fns = walk(path.join(__dirname, '..', 'api')).filter(f => f.endsWith('.js') && !path.basename(f).startsWith('_'));
console.log(`${fns.length} fonctions serveur :`, fns.map(f => path.relative(path.join(__dirname, '..'), f)).join(', '));
if (fns.length > 12) { console.error('❌ Plus de 12 fonctions : la mise en ligne sur Vercel (offre gratuite) échouera.'); process.exit(1); }
console.log('✅ Limite de 12 fonctions respectée.');
